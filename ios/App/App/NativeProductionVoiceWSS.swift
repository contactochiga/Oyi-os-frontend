import Foundation

/// Separate production wire, never invokes sandbox WSS or exposes WebView tokens.
/// Frames/headers are never logged or sent through normal application telemetry.
@MainActor protocol NativeProductionVoicePhysicalSocket: AnyObject {
    func open(onText: @escaping (String) -> Void, onClose: @escaping () -> Void)
    func send(_ value: String)
    func close()
}

private final class NativeProductionVoiceNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession,task: URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,
                    newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void) {completionHandler(nil)}
}

@MainActor final class NativeProductionVoiceURLSocket: NativeProductionVoicePhysicalSocket {
    private let session: URLSession
    private let task: URLSessionWebSocketTask
    private var text: ((String)->Void)?
    private var ended: (() -> Void)?
    private var closed=false
    init(_ request: URLRequest) {
        let config=URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies=false;config.httpCookieStorage=nil
        config.urlCredentialStorage=nil;config.urlCache=nil
        session=URLSession(configuration:config,delegate:NativeProductionVoiceNoRedirect(),delegateQueue:nil)
        task=session.webSocketTask(with:request)
    }
    func open(onText:@escaping (String)->Void,onClose:@escaping ()->Void) {
        text=onText;ended=onClose
        task.maximumMessageSize=32_768;task.resume();read()
    }
    private func read() {
        task.receive { [weak self] result in
            DispatchQueue.main.async {
                guard let self,!self.closed else {return}
                guard case .success(.string(let raw))=result,raw.utf8.count<=32_768 else {self.close();return}
                self.text?(raw)
                if !self.closed {self.read()}
            }
        }
    }
    func send(_ value:String) {
        guard !closed,value.utf8.count<=32_768 else {close();return}
        task.send(.string(value)){[weak self] error in
            if error != nil {DispatchQueue.main.async {self?.close()}}
        }
    }
    func close() {
        guard !closed else {return}
        closed=true
        let callback=ended;ended=nil;text=nil
        task.cancel(with:.normalClosure,reason:nil);session.invalidateAndCancel()
        callback?()
    }
}

@MainActor final class NativeProductionVoiceWSSEdge: NativeProductionVoiceIncomingEdge {
    private let endpoint:URL
    private let authority:() -> NativeProductionVoiceReceiveAuthority?
    private let deviceKey:() -> NativeVoiceInstallationKey?
    private let token:(Data?)->Void
    private let gate:()->Bool
    private let socketFactory:(URLRequest)->NativeProductionVoicePhysicalSocket
    private var active:NativeProductionVoiceWSSCall?
    var verifiedReady:Bool {gate()}

    init?(endpoint:URL,allowedHost:String,gate:@escaping ()->Bool,
          authority:@escaping ()->NativeProductionVoiceReceiveAuthority?,deviceKey:@escaping ()->NativeVoiceInstallationKey?,
          updateToken:@escaping (Data?)->Void,
          socketFactory:((URLRequest)->NativeProductionVoicePhysicalSocket)? = nil) {
        guard let url=URLComponents(url:endpoint,resolvingAgainstBaseURL:false),url.scheme=="wss",
              !allowedHost.isEmpty,url.host==allowedHost,url.port==nil,url.query==nil,url.fragment==nil,
              url.user==nil,url.password==nil,url.percentEncodedPath=="/voice/production/socket" else {return nil}
        self.endpoint=endpoint;self.gate=gate;self.authority=authority;self.deviceKey=deviceKey;self.token=updateToken
        self.socketFactory=socketFactory ?? {NativeProductionVoiceURLSocket($0)}
    }
    private func prepare(_ invite:VerifiedNativeInvite,_ exact:NativeProductionVoiceReceiveAuthority)->NativeProductionVoiceWSSCall? {
        guard verifiedReady, authority()==exact,let device=deviceKey(),device.installationId==exact.scope.installation,
              invite.expiresAt>Date(),invite.expiresAt<=exact.leaseExpiresAt,
              NativeVoiceWireCodec.canonical32(invite.handoff) else {return nil}
        if let active {
            return active.invite.id==invite.id && exact.retains(active.exact) &&
                active.invite.handoff==invite.handoff && active.invite.expiresAt==invite.expiresAt ? active : nil
        }
        let codec=NativeVoiceWireCodec.self
        var request=URLRequest(url:endpoint,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:10)
        request.setValue(codec.uuid(exact.scope.installation),forHTTPHeaderField:"X-Oyi-Voice-Installation")
        request.setValue(codec.uuid(invite.id),forHTTPHeaderField:"X-Oyi-Voice-Call")
        request.setValue(invite.handoff,forHTTPHeaderField:"X-Oyi-Voice-Handoff")
        let value=NativeProductionVoiceWSSCall(physical:socketFactory(request),invite:invite,exact:exact,
            signer:device,stillCurrent:{[weak self] in self?.gate()==true && self?.authority()?.retains(exact)==true},
            detach:{[weak self] in self?.active=nil})
        active=value
        return value
    }
    func previewCaller(_ invite:VerifiedNativeInvite,authority:NativeProductionVoiceReceiveAuthority) async -> NativeVoiceCallerIdentity? {
        guard let value=prepare(invite,authority) else {return nil}
        return await withCheckedContinuation {reply in value.preview {reply.resume(returning:$0)}}
    }
    func redeem(_ invite:VerifiedNativeInvite,authority:NativeProductionVoiceReceiveAuthority) async -> NativeProductionVoiceSeatAdmission? {
        guard let value=prepare(invite,authority) else {return nil}
        // Reuses that same physical socket if a preview is pending. No competing
        // socket and never send bind until the real CallKit answer invokes this.
        return await withCheckedContinuation {reply in value.bind {reply.resume(returning:$0.map { .init(authority:authority,channel:$0) })}}
    }
    func closeProductionSeat() {active?.close(informPeer:false)}
    func abandon(_ id:UUID) {
        if active?.invite.id==id {active?.close(informPeer:false)}
    }
    func updateVoipToken(_ value:Data?) {
        if value==nil {active?.close(informPeer:false)}
        token(value)
    }
}

@MainActor private final class NativeProductionVoiceWSSCall: @preconcurrency NativeVoiceSeatChannel {
    typealias JSON=[String:Any]
    enum Phase { case idle, opening, ready, previewing, binding, bound, ended }
    let invite:VerifiedNativeInvite
    let exact:NativeProductionVoiceReceiveAuthority
    private let physical:NativeProductionVoicePhysicalSocket
    private let signer:NativeVoiceInstallationKey
    private let stillCurrent:()->Bool
    private let detach:()->Void
    private var phase=Phase.idle
    private var deadline:DispatchWorkItem?
    private var nonce:String?
    private var expires:Date
    private var previewReply:((NativeVoiceCallerIdentity?)->Void)?
    private var bindReply:((NativeVoiceSeatChannel?)->Void)?
    private var requestID:String?
    private var bound:NativeVoiceSeatScope?
    private var event:((NativeVoiceSeatScope,NativeVoiceSeatInbound)->Void)?
    private var commands:[String:(Bool)->Void]=[:]
    private var didAccept=false
    private var issuedAccept=false
    private(set) var authenticatedCallerIdentity:NativeVoiceCallerIdentity?
    var scope:NativeVoiceSeatScope {bound!}

    init(physical:NativeProductionVoicePhysicalSocket,invite:VerifiedNativeInvite,exact:NativeProductionVoiceReceiveAuthority,
         signer:NativeVoiceInstallationKey,stillCurrent:@escaping ()->Bool,detach:@escaping ()->Void) {
        self.physical=physical;self.invite=invite;self.exact=exact;self.signer=signer;self.stillCurrent=stillCurrent
        self.detach=detach;expires=invite.expiresAt
    }
    var current:Bool {phase != .ended && stillCurrent() && expires>Date()}
    func preview(_ cb:@escaping (NativeVoiceCallerIdentity?)->Void) {
        guard current,phase == .idle || phase == .opening,previewReply==nil,bindReply==nil else {cb(nil);return}
        previewReply=cb
        start()
    }
    func bind(_ cb:@escaping (NativeVoiceSeatChannel?)->Void) {
        guard current,phase != .bound,phase != .binding,bindReply==nil else {cb(nil);return}
        bindReply=cb
        if phase == .ready {sendProof(preview:false)} else {start()}
    }
    private func start() {
        guard phase == .idle else {return}
        phase = .opening
        arm(min(invite.expiresAt,Date().addingTimeInterval(9)))
        physical.open(onText:{[weak self] raw in self?.take(raw)},onClose:{[weak self] in self?.end()})
    }
    private func take(_ raw:String) {
        guard current,raw.utf8.count<=32_768,let f=(try? JSONSerialization.jsonObject(with:Data(raw.utf8))) as? JSON,
              f["v"] as? Int==1,handle(f) else {end();return}
    }
    private func handle(_ f:JSON)->Bool {
        let codec=NativeVoiceWireCodec.self
        switch f["t"] as? String {
        case "challenge":
            guard phase == .opening,let challenge=f["challenge"] as? String,codec.canonical32(challenge),
                  let raw=f["expiresAt"] as? String,let challengeExpiry=codec.exactDate(raw),
                  challengeExpiry>Date(),challengeExpiry.timeIntervalSinceNow<=10 else {return false}
            nonce=challenge
            arm(min(invite.expiresAt,challengeExpiry))
            sendProof(preview:bindReply==nil)
        case "previewed":
            guard phase == .previewing,let rid=requestID,f["requestId"] as? String==rid,
                  codec.strictUUID(f["callId"])==invite.id,let raw=f["expiresAt"] as? String,
                  let newDeadline=codec.exactDate(raw),newDeadline>Date(),newDeadline<=invite.expiresAt,
                  newDeadline<=exact.leaseExpiresAt else {return false}
            phase = .ready;requestID=nil;expires=newDeadline;arm(newDeadline)
            let reply=previewReply;previewReply=nil
            reply?(NativeVoiceCallerIdentity(f["callerIdentity"]))
            if bindReply != nil {sendProof(preview:false)}
        case "bound":
            guard phase == .binding,let rid=requestID,f["requestId"] as? String==rid,
                  let scope=parseScope(f),scope.callId==invite.id,scope.homeId==exact.scope.home,
                  let raw=f["expiresAt"] as? String,let admitted=codec.exactDate(raw),
                  admitted>Date(),admitted<=invite.expiresAt,admitted<=exact.leaseExpiresAt else {return false}
            bound=scope;phase = .bound;requestID=nil;nonce=nil;expires=admitted;arm(admitted)
            authenticatedCallerIdentity=NativeVoiceCallerIdentity(f["callerIdentity"])
            let reply=bindReply;bindReply=nil;reply?(self)
        case "ack":
            guard phase == .bound,let id=f["requestId"] as? String,let result=f["ok"] as? Bool,
                  let callback=commands.removeValue(forKey:id) else {return false}
            callback(result)
        case "event":
            guard phase == .bound,let body=f["body"] as? JSON,let scope=bound,parseScope(body)==scope else {return false}
            if f["name"] as? String=="state" {
                switch body["state"] as? String {
                case "ended":end(remote:body["reason"] as? String=="hangup")
                case "accepted":
                    guard issuedAccept,!didAccept,let ice=body["ice"] as? JSON,ice["iceTransportPolicy"] as? String=="relay",
                          let servers=ice["iceServers"] as? [JSON],!servers.isEmpty,servers.count<=8,
                          let raw=body["expiresAt"] as? String,let acceptedExpiry=codec.exactDate(raw),
                          acceptedExpiry>Date(),acceptedExpiry.timeIntervalSinceNow<=305,
                          acceptedExpiry<=exact.leaseExpiresAt,acceptedExpiry<=exact.scope.expiresAt else {return false}
                    var relays:[NativeRelayVoiceMedia.Relay]=[]
                    for item in servers {
                        guard let urls=item["urls"] as? [String],!urls.isEmpty,urls.count<=16,
                              urls.allSatisfy({$0.hasPrefix("turn:")||$0.hasPrefix("turns:")}),
                              let user=item["username"] as? String,!user.isEmpty,
                              let password=item["credential"] as? String,!password.isEmpty else {return false}
                        relays.append(.init(urls:urls,username:user,credential:password))
                    }
                    didAccept=true;expires=acceptedExpiry;arm(acceptedExpiry)
                    event?(scope,.accepted(relays,expiresAt:acceptedExpiry))
                default:return false
                }
            } else if f["name"] as? String=="signal" {
                guard didAccept,let value=body["data"] as? JSON else {return false}
                switch body["kind"] as? String {
                case "offer":
                    guard value["type"] as? String=="offer",let sdp=value["sdp"] as? String,sdp.utf8.count<=32_768 else {return false}
                    event?(scope,.offer(sdp))
                case "ice":
                    guard let candidate=value["candidate"] as? String,let line=value["sdpMLineIndex"] as? Int32,
                          candidate.utf8.count<=2048,line==0 else {return false}
                    event?(scope,.candidate(candidate,value["sdpMid"] as? String,line))
                default:return false
                }
            } else if f["name"] as? String != "history" {return false}
        default:return false
        }
        return true
    }
    private func parseScope(_ raw:JSON)->NativeVoiceSeatScope? {
        guard let call=NativeVoiceWireCodec.strictUUID(raw["callId"]),let thread=NativeVoiceWireCodec.strictUUID(raw["threadId"]),
              let home=NativeVoiceWireCodec.strictUUID(raw["homeId"]) else {return nil}
        return .init(callId:call,threadId:thread,homeId:home)
    }
    private func sendProof(preview:Bool) {
        let codec=NativeVoiceWireCodec.self
        guard current,let nonce,preview ? previewReply != nil : bindReply != nil else {end();return}
        let name=preview ? "preview":"bind",call=codec.uuid(invite.id)
        let data=Data(["oyi-production-voice-handoff-\(name)-v1",nonce,call,invite.handoff,
            codec.uuid(exact.scope.installation),codec.uuid(exact.scope.session)].joined(separator:"\n").utf8)
        guard let proof=signer.sign(data),(8...72).contains(proof.count) else {end();return}
        if !preview {
            let pending=previewReply;previewReply=nil;pending?(nil)
        }
        phase=preview ? .previewing:.binding
        let id=codec.uuid(UUID());requestID=id
        write(["t":name,"requestId":id,"callId":call,"handoff":invite.handoff,"signature":codec.b64url(proof)])
    }
    func receive(_ fn:@escaping (NativeVoiceSeatScope,NativeVoiceSeatInbound)->Void) {event=fn}
    func accept(completion:@escaping (Bool)->Void) {
        guard current,phase == .bound,!issuedAccept else {completion(false);return}
        issuedAccept=true;command("accept",[:],completion)
    }
    func mediaState(connected:Bool,completion:@escaping (Bool)->Void) {
        guard didAccept else {completion(false);return}
        command("media",["state":connected ? "connected":"reconnecting"],completion)
    }
    func signal(_ output:NativeRelayVoiceMedia.Event,completion:@escaping (Bool)->Void) {
        guard didAccept else {completion(false);return}
        switch output {
        case .answer(let sdp):command("signal",["kind":"answer","data":["type":"answer","sdp":sdp]],completion)
        case .candidate(let raw,let mid,let line):
            let value:JSON=["candidate":raw,"sdpMid":(mid as Any?) ?? NSNull(),"sdpMLineIndex":line]
            command("signal",["kind":"ice","data":value],completion)
        }
    }
    private func command(_ name:String,_ values:JSON,_ cb:@escaping (Bool)->Void) {
        guard current,phase == .bound,let scope=bound,commands.count<32 else {cb(false);return}
        let id=NativeVoiceWireCodec.uuid(UUID())
        commands[id]=cb
        var body=values
        body["callId"]=NativeVoiceWireCodec.uuid(scope.callId);body["threadId"]=NativeVoiceWireCodec.uuid(scope.threadId)
        write(["t":"command","name":name,"requestId":id,"body":body])
        DispatchQueue.main.asyncAfter(deadline:.now()+4){[weak self] in self?.commands.removeValue(forKey:id)?(false)}
    }
    private func write(_ payload:JSON) {
        var row=payload;row["v"]=1
        guard let bytes=try? JSONSerialization.data(withJSONObject:row),let raw=String(data:bytes,encoding:.utf8) else {end();return}
        physical.send(raw)
    }
    private func arm(_ time:Date) {
        deadline?.cancel()
        let task=DispatchWorkItem{[weak self] in self?.end()}
        deadline=task
        DispatchQueue.main.asyncAfter(deadline:.now()+max(0,time.timeIntervalSinceNow),execute:task)
    }
    func close(informPeer:Bool) {
        if informPeer,current,phase == .bound {command("hangup",[:]){[weak self] _ in self?.end()}}
        else {end()}
    }
    private func end(remote:Bool=false) {
        guard phase != .ended else {return}
        phase = .ended;deadline?.cancel();deadline=nil
        let callbacks=commands;commands.removeAll()
        let preview=previewReply;previewReply=nil
        let reply=bindReply;bindReply=nil
        let receive=event;event=nil
        nonce=nil;requestID=nil
        detach()
        physical.close()
        preview?(nil);reply?(nil)
        if let bound {receive?(bound,.ended(remoteHangup:remote))}
        callbacks.values.forEach{$0(false)}
    }
}
