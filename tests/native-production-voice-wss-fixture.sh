#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/Fixture.swift" <<'SWIFT'
import Foundation

protocol NativeVoiceInstallationKey {
    var installationId: UUID { get }
    var publicKeySPKI: Data { get }
    func sign(_ message: Data) -> Data?
}
struct VerifiedNativeInvite { let id: UUID; let expiresAt: Date; let handoff: String }
struct NativeVoiceCallerIdentity {
    let displayName:String
    init?(_ raw:Any?) {guard let value=(raw as? [String:Any])?["displayName"] as? String else {return nil};displayName=value}
}
enum NativeRelayVoiceMedia {
    struct Relay {let urls:[String];let username:String;let credential:String}
    enum Event {case answer(String),candidate(String,String?,Int32)}
}
enum NativeVoiceSeatInbound {
    case accepted([NativeRelayVoiceMedia.Relay],expiresAt:Date)
    case offer(String),candidate(String,String?,Int32),ended(remoteHangup:Bool)
}
struct NativeVoiceSeatScope: Equatable { let callId:UUID; let threadId:UUID; let homeId:UUID }
protocol NativeVoiceSeatChannel: AnyObject {
    var scope: NativeVoiceSeatScope { get }
    var authenticatedCallerIdentity:NativeVoiceCallerIdentity? {get}
    func receive(_ fn:@escaping (NativeVoiceSeatScope,NativeVoiceSeatInbound)->Void)
    func accept(completion:@escaping (Bool)->Void)
    func mediaState(connected:Bool,completion:@escaping (Bool)->Void)
    func signal(_ output:NativeRelayVoiceMedia.Event,completion:@escaping (Bool)->Void)
    func close(informPeer:Bool)
}
protocol NativeVoiceSeatRouter {
    var permitsInvites:Bool { get }
    func updateInstallationToken(_ value:Data?)
    func previewCaller(_ invite:VerifiedNativeInvite,completion:@escaping (NativeVoiceCallerIdentity?)->Void)
    func claim(_ invite:VerifiedNativeInvite,completion:@escaping (NativeVoiceSeatChannel?)->Void)
}
final class NativeVoiceBridge {}
final class NativeClaimedVoiceTransport {}
@MainActor final class Socket: NativeProductionVoicePhysicalSocket {
    var output:[[String:Any]]=[]
    var handler:((String)->Void)?
    var ended:(()->Void)?
    var stopped=false
    func open(onText:@escaping (String)->Void,onClose:@escaping ()->Void){handler=onText;ended=onClose}
    func send(_ value:String){output.append(try! JSONSerialization.jsonObject(with:Data(value.utf8)) as! [String:Any])}
    func close(){stopped=true;let cb=ended;self.ended=nil;handler=nil;cb?()}
    func emit(_ value:[String:Any]){
        var frame=value;frame["v"]=1
        handler?(String(data:try! JSONSerialization.data(withJSONObject:frame),encoding:.utf8)!)
    }
}
final class Device:NativeVoiceInstallationKey {
    let installationId:UUID
    let publicKeySPKI=Data(repeating:1,count:91)
    var proofs:[String]=[]
    init(_ id:UUID){installationId=id}
    func sign(_ message:Data)->Data? {
        proofs.append(String(decoding:message,as:UTF8.self))
        return Data(repeating:7,count:70)
    }
}
@main struct Fixture {
    @MainActor static func main() async throws {
        let now=Date(),installation=UUID(),call=UUID(),home=UUID(),thread=UUID(),codec=NativeVoiceWireCodec.self
        let id=codec.uuid(call),secret=codec.b64url(Data(repeating:1,count:32)),challenge=codec.b64url(Data(repeating:2,count:32))
        let scope=ProductionVoiceSession(actor:UUID(),session:UUID(),installation:installation,estate:UUID(),home:home,surface:.consumer,expiresAt:now.addingTimeInterval(600))
        let authority=NativeProductionVoiceReceiveAuthority(scope:scope,leaseExpiresAt:now.addingTimeInterval(550))
        var live=true
        let device=Device(installation),socket=Socket()
        var connectCount=0
        let edge=NativeProductionVoiceWSSEdge(endpoint:URL(string:"wss://voice.example.test/voice/production/socket")!,
            allowedHost:"voice.example.test",gate:{live},authority:{live ? authority : nil},
            deviceKey:{device},updateToken:{_ in},socketFactory:{request in
            connectCount+=1
            precondition(request.value(forHTTPHeaderField:"X-Oyi-Voice-Installation")==codec.uuid(installation))
            precondition(request.value(forHTTPHeaderField:"X-Oyi-Voice-Call")==id)
            precondition(request.value(forHTTPHeaderField:"X-Oyi-Voice-Handoff")==secret)
            for field in ["Origin","Cookie","Authorization"] {precondition(request.value(forHTTPHeaderField:field)==nil)}
            return socket
        })!
        let fmt=ISO8601DateFormatter();fmt.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        let ring=fmt.date(from:fmt.string(from:now.addingTimeInterval(20)))!
        let invite=VerifiedNativeInvite(id:call,expiresAt:ring,handoff:secret)
        func yield() async {for _ in 0..<50 {await Task.yield()}}
        let preview=Task{@MainActor in await edge.previewCaller(invite,authority:authority)}
        await yield()
        socket.emit(["t":"challenge","challenge":challenge,"expiresAt":fmt.string(from:now.addingTimeInterval(8))])
        precondition(socket.output.count==1 && socket.output[0]["t"] as? String=="preview")
        let signatureFields=[challenge,id,secret,codec.uuid(installation),codec.uuid(scope.session)]
        precondition(device.proofs==[(["oyi-production-voice-handoff-preview-v1"]+signatureFields).joined(separator:"\n")])
        // Simulated user accepts while the lookup is still waiting: no second socket or early bind.
        let answer=Task{@MainActor in await edge.redeem(invite,authority:authority)}
        await yield()
        precondition(socket.output.count==1 && connectCount==1)
        socket.emit(["t":"previewed","requestId":socket.output[0]["requestId"]!,"callId":id,
                     "expiresAt":fmt.string(from:ring),"callerIdentity":["displayName":"Verified fixture"]])
        let name=await preview.value
        precondition(name?.displayName=="Verified fixture")
        precondition(socket.output.count==2 && socket.output[1]["t"] as? String=="bind" && connectCount==1)
        precondition(device.proofs.last==(["oyi-production-voice-handoff-bind-v1"]+signatureFields).joined(separator:"\n"))
        let keys:[String:Any]=["callId":id,"threadId":codec.uuid(thread),"homeId":codec.uuid(home)]
        socket.emit(keys.merging(["t":"bound","requestId":socket.output[1]["requestId"]!,"expiresAt":fmt.string(from:ring),
                   "callerIdentity":["displayName":"Bound fixture"]]){_,new in new})
        let result=await answer.value
        let seat=result!.channel
        precondition(seat.authenticatedCallerIdentity?.displayName=="Bound fixture" && socket.output.count==2)
        var mediaReady=false,ended=false
        seat.receive {_,event in
            if case .accepted=event {mediaReady=true}
            if case .ended=event {ended=true}
        }
        var accepted=false
        seat.accept {accepted=$0}
        precondition(socket.output[2]["name"] as? String=="accept" && !mediaReady)
        let acceptId=socket.output[2]["requestId"]!
        var body=keys as [String:Any]
        body["state"]="accepted";body["expiresAt"]=fmt.string(from:now.addingTimeInterval(150))
        body["ice"]=["iceTransportPolicy":"relay","iceServers":[["urls":["turn:fixture.invalid"],"username":"u","credential":"p"]]]
        socket.emit(["t":"event","name":"state","body":body])
        socket.emit(["t":"ack","requestId":acceptId,"ok":true])
        precondition(accepted && mediaReady)
        live=false
        socket.emit(["t":"event","name":"state","body":body])
        precondition(ended && socket.stopped)
        print("Production WSS mock: scoped AAD headers/proofs, absolute no bind before answer, single socket, bind distinct from accept, relay event, stale authority cleanup.")
    }
}
SWIFT
swiftc -parse-as-library "$root/ios/App/App/NativeProductionVoiceRegistration.swift" "$root/ios/App/App/NativeProductionVoiceEnrollmentWire.swift" "$root/ios/App/App/NativeProductionVoiceRevocation.swift" "$root/ios/App/App/NativeProductionVoiceLease.swift" "$root/ios/App/App/NativeProductionVoiceIncoming.swift" "$root/ios/App/App/NativeProductionVoiceWSS.swift" "$tmp/Fixture.swift" -o "$tmp/fixture"
"$tmp/fixture"
