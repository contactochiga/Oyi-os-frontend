import AVFoundation
import WebRTC

/// One native answering seat. All methods and callbacks are serialized on main.
/// The owner must redeem the native handoff and supply only authenticated,
/// call-scoped signal events and a short-lived relay configuration.
final class NativeRelayVoiceMedia: NSObject, RTCPeerConnectionDelegate {
    enum State { case connecting, connected, reconnecting, failed }
    enum Event {
        case answer(String)
        case candidate(String, String?, Int32)
    }
    struct Relay {
        let urls: [String]
        let username: String
        let credential: String
    }
    private let factory = RTCPeerConnectionFactory()
    private var peer: RTCPeerConnection?
    private var microphone: RTCAudioTrack?
    private var remoteCandidates: [RTCIceCandidate] = []
    private var localCandidates: [RTCIceCandidate] = []
    private var hasRemote = false
    private var acceptedAnswer = false
    private var activation: AVAudioSession?
    private var deadline: DispatchWorkItem?
    private var connected = false
    private let send: (Event, @escaping (Bool) -> Void) -> Void
    private let flow: (State) -> Void

    init(send: @escaping (Event, @escaping (Bool) -> Void) -> Void, flow: @escaping (State) -> Void) {
        self.send = send
        self.flow = flow
    }

    func prepare(relays: [Relay]) -> Bool {
        dispatchPrecondition(condition: .onQueue(.main))
        guard peer == nil, !relays.isEmpty, relays.count <= 8,
              relays.reduce(0, { $0 + $1.urls.count }) <= 16,
              relays.allSatisfy({ relay in
                  !relay.urls.isEmpty &&
                  relay.urls.allSatisfy({ $0.hasPrefix("turn:") || $0.hasPrefix("turns:") }) &&
                  !relay.username.isEmpty && !relay.credential.isEmpty
              }) else { return false }
        let audio = RTCAudioSession.sharedInstance()
        audio.useManualAudio = true
        audio.isAudioEnabled = false
        let config = RTCConfiguration()
        config.iceTransportPolicy = .relay
        config.sdpSemantics = .unifiedPlan
        config.iceServers = relays.map { RTCIceServer(urlStrings: $0.urls, username: $0.username, credential: $0.credential) }
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let pc = factory.peerConnection(with: config, constraints: constraints, delegate: self) else { return false }
        let track = factory.audioTrack(with: factory.audioSource(with: constraints), trackId: "oyi-native-audio")
        guard pc.add(track, streamIds: ["oyi-native-voice"]) != nil else { pc.close(); return false }
        peer = pc
        microphone = track
        flow(.connecting)
        armDeadline(seconds: 25)
        return true
    }

    func applyOffer(_ sdp: String) {
        dispatchPrecondition(condition: .onQueue(.main))
        let media = sdp.split(whereSeparator: \.isNewline).filter { $0.hasPrefix("m=") }
        guard let pc = peer, !hasRemote, sdp.utf8.count <= 32768,
              media.count == 1, media[0].hasPrefix("m=audio ") else { return }
        hasRemote = true
        pc.setRemoteDescription(RTCSessionDescription(type: .offer, sdp: sdp)) { [weak self, weak pc] error in
            DispatchQueue.main.async {
                guard let self, let pc, self.peer === pc else { return }
                guard error == nil else { self.fail(); return }
                let queued = self.remoteCandidates
                self.remoteCandidates.removeAll()
                queued.forEach { pc.add($0) { _ in } }
                pc.answer(for: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)) { answer, error in
                    DispatchQueue.main.async {
                        guard self.peer === pc else { return }
                        guard let answer, error == nil else { self.fail(); return }
                        pc.setLocalDescription(answer) { error in
                            DispatchQueue.main.async {
                                guard self.peer === pc else { return }
                                guard error == nil else { self.fail(); return }
                                self.send(.answer(answer.sdp)) { ok in
                                    DispatchQueue.main.async {
                                        guard self.peer === pc else { return }
                                        guard ok else { self.fail(); return }
                                        self.acceptedAnswer = true
                                        let queued = self.localCandidates
                                        self.localCandidates.removeAll()
                                        queued.forEach(self.emitCandidate)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    func applyCandidate(sdp: String, mid: String?, line: Int32) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let pc = peer, line == 0, sdp.hasPrefix("candidate:"), sdp.utf8.count <= 2048,
              (mid?.utf8.count ?? 0) <= 64 else { return }
        let candidate = RTCIceCandidate(sdp: sdp, sdpMLineIndex: line, sdpMid: mid)
        if pc.remoteDescription != nil { pc.add(candidate) { _ in } }
        else if remoteCandidates.count < 48 { remoteCandidates.append(candidate) }
    }

    func activate(_ session: AVAudioSession) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard peer != nil, activation == nil else { return }
        let audio = RTCAudioSession.sharedInstance()
        // Configure only inside CallKit's activation callback, not at push,
        // ring or WebView answer. CallKit owns setActive; do not call it here.
        audio.lockForConfiguration()
        do {
            try audio.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
        } catch {
            audio.unlockForConfiguration()
            fail()
            return
        }
        audio.unlockForConfiguration()
        activation = session
        audio.audioSessionDidActivate(session)
        audio.isAudioEnabled = true
        publishConnectedIfReady()
    }

    func deactivate() {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let session = activation else { return }
        activation = nil
        if connected && peer != nil { flow(.reconnecting); armDeadline(seconds: 10) }
        let audio = RTCAudioSession.sharedInstance()
        audio.isAudioEnabled = false
        audio.audioSessionDidDeactivate(session)
    }

    func mute(_ muted: Bool) { dispatchPrecondition(condition: .onQueue(.main)); microphone?.isEnabled = !muted }

    @discardableResult
    func speaker(_ enabled: Bool) -> Bool {
        dispatchPrecondition(condition: .onQueue(.main))
        guard activation != nil else { return false }
        let audio = RTCAudioSession.sharedInstance()
        audio.lockForConfiguration()
        defer { audio.unlockForConfiguration() }
        do { try audio.overrideOutputAudioPort(enabled ? .speaker : .none); return true }
        catch { return false }
    }

    func reset() {
        dispatchPrecondition(condition: .onQueue(.main))
        deadline?.cancel()
        deadline = nil
        connected = false
        if activation != nil { _ = speaker(false) }
        deactivate()
        microphone?.isEnabled = false
        microphone = nil
        let closing = peer
        peer = nil
        closing?.close()
        hasRemote = false
        acceptedAnswer = false
        connected = false
        localCandidates.removeAll()
        remoteCandidates.removeAll()
    }

    private func fail() {
        guard peer != nil else { return }
        reset()
        flow(.failed)
    }

    private func armDeadline(seconds: Int) {
        deadline?.cancel()
        let next = DispatchWorkItem { [weak self] in self?.fail() }
        deadline = next
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(seconds), execute: next)
    }

    private func emitCandidate(_ candidate: RTCIceCandidate) {
        send(.candidate(candidate.sdp, candidate.sdpMid, candidate.sdpMLineIndex)) { _ in }
    }

    private func publishConnectedIfReady() {
        guard peer?.connectionState == .connected, activation != nil else { return }
        deadline?.cancel()
        connected = true
        flow(.connected)
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCPeerConnectionState) {
        DispatchQueue.main.async { [weak self, weak peerConnection] in
            guard let self, let peerConnection, self.peer === peerConnection else { return }
            switch newState {
            case .connected: self.publishConnectedIfReady()
            case .disconnected where self.connected:
                self.flow(.reconnecting)
                self.armDeadline(seconds: 10)
            case .failed, .closed: self.fail()
            default: break
            }
        }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
        DispatchQueue.main.async { [weak self, weak peerConnection] in
            guard let self, let peerConnection, self.peer === peerConnection,
                  candidate.sdp.contains(" typ relay") else { return }
            if self.acceptedAnswer { self.emitCandidate(candidate) }
            else if self.localCandidates.count < 48 { self.localCandidates.append(candidate) }
        }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
}

/// The router is native-only. Its implementation must prove a pinned installation
/// against the authenticated Consumer session and redeem a one-time invite on the
/// same authenticated socket that owns the call seat. No URL or token is inferred here.
protocol NativeVoiceSeatRouter: AnyObject {
    var permitsInvites: Bool { get }
    // Invalidation must revoke the old token binding. Proof and storage stay native.
    func updateInstallationToken(_ token: Data?)
    func claim(_ invite: VerifiedNativeInvite,
               completion: @escaping (NativeVoiceSeatChannel?) -> Void)
}

struct NativeVoiceSeatScope: Equatable {
    let callId: UUID
    let threadId: UUID
    let homeId: UUID
}
enum NativeVoiceSeatInbound {
    case accepted([NativeRelayVoiceMedia.Relay], expiresAt: Date)
    case offer(String)
    case candidate(String, String?, Int32)
    case ended(remoteHangup: Bool)
}
/// Only constructed from the authenticated native seat's validated bound
/// frame, never from APNs metadata, WebView, contact book, or JWT role claims.
struct NativeVoiceCallerIdentity: Equatable {
    let displayName: String

    init?(_ value: Any?) {
        guard let row = value as? [String: Any], let raw = row["displayName"] as? String,
              raw.utf8.count <= 320,
              !raw.unicodeScalars.contains(where: {
                  [.format, .control, .lineSeparator, .paragraphSeparator].contains($0.properties.generalCategory)
              }) else { return nil }
        let name = raw.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard !name.isEmpty, name.count <= 80 else { return nil }
        displayName = name
    }
}
protocol NativeVoiceSeatChannel: AnyObject {
    var scope: NativeVoiceSeatScope { get }
    var authenticatedCallerIdentity: NativeVoiceCallerIdentity? { get }
    // These callbacks preserve ordered server delivery on main. The implementation
    // subscribes before sending accept and fails/ends on an authenticated disconnect.
    func receive(_ receiver: @escaping (NativeVoiceSeatScope, NativeVoiceSeatInbound) -> Void)
    func accept(completion: @escaping (Bool) -> Void)
    func signal(_ event: NativeRelayVoiceMedia.Event, completion: @escaping (Bool) -> Void)
    func mediaState(connected: Bool, completion: @escaping (Bool) -> Void)
    // When informPeer is true, send hangup with this exact seat scope before closing.
    func close(informPeer: Bool)
}

extension NativeVoiceSeatChannel {
    var authenticatedCallerIdentity: NativeVoiceCallerIdentity? { nil }
}

/// Real CallKit-to-WebRTC orchestration behind a deliberately unconfigured router.
/// Neither a push nor an accept ack alone can activate audio or report media connected.
final class NativeClaimedVoiceTransport: NativeVoiceTransport {
    var callerIdentityChanged: ((UUID, NativeVoiceCallerIdentity) -> Void)?
    var remoteEnd: ((UUID, Bool) -> Void)?
    private let router: NativeVoiceSeatRouter
    private var activeId: UUID?
    private var pending: ((Bool) -> Void)?
    private var channel: NativeVoiceSeatChannel?
    private var media: NativeRelayVoiceMedia?
    private var deadline: DispatchWorkItem?
    private var acknowledged = false
    private var lastMediaState: Bool?
    private var activation: AVAudioSession?

    init(router: NativeVoiceSeatRouter) { self.router = router }

    func rotateVoIPToken(_ token: Data?) {
        dispatchPrecondition(condition: .onQueue(.main))
        router.updateInstallationToken(token)
        if token == nil { reset() }
    }

    func permitsInvite(_ invite: VerifiedNativeInvite) -> Bool {
        router.permitsInvites && activeId == nil && invite.expiresAt > Date()
    }

    func prepareAnswer(invite: VerifiedNativeInvite, completion: @escaping (Bool) -> Void) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard permitsInvite(invite) else { completion(false); return }
        let id = invite.id
        activeId = id
        pending = completion
        arm(seconds: min(8, invite.expiresAt.timeIntervalSinceNow), id: id)
        router.claim(invite) { [weak self] seat in
            DispatchQueue.main.async {
                guard let self, self.activeId == id, self.channel == nil,
                      invite.expiresAt > Date(), self.router.permitsInvites else {
                    seat?.close(informPeer: true); return
                }
                guard let seat, seat.scope.callId == id else {
                    seat?.close(informPeer: false); self.finish(notifyPeer: false); return
                }
                self.channel = seat
                if let identity = seat.authenticatedCallerIdentity { self.callerIdentityChanged?(id, identity) }
                seat.receive { [weak self, weak seat] scope, event in
                    guard let self, let seat, self.channel === seat, seat.scope == scope else { return }
                    self.receive(event, seat: seat)
                }
                seat.accept { [weak self, weak seat] ok in
                    DispatchQueue.main.async {
                        guard let self, let seat, self.channel === seat else { return }
                        guard ok else { self.finish(notifyPeer: true); return }
                        self.acknowledged = true
                        self.fulfillIfPrepared()
                    }
                }
            }
        }
    }

    private func receive(_ event: NativeVoiceSeatInbound, seat: NativeVoiceSeatChannel) {
        dispatchPrecondition(condition: .onQueue(.main))
        switch event {
        case .accepted(let relays, let expiresAt):
            guard media == nil else { return }
            let remaining = expiresAt.timeIntervalSinceNow
            guard remaining > 0, remaining <= 305 else { finish(notifyPeer: true); return }
            let peer = NativeRelayVoiceMedia(send: { [weak self, weak seat] event, done in
                guard let self, let seat, self.channel === seat else { done(false); return }
                seat.signal(event, completion: done)
            }, flow: { [weak self, weak seat] state in
                guard let self, let seat, self.channel === seat else { return }
                switch state {
                case .failed: self.finish(notifyPeer: true)
                case .connected, .reconnecting:
                    let connected = state == .connected
                    guard self.lastMediaState != connected,
                          connected || self.lastMediaState == true else { return }
                    self.lastMediaState = connected
                    seat.mediaState(connected: connected) { [weak self, weak seat] ok in
                        DispatchQueue.main.async {
                            guard let self, let seat, self.channel === seat, !ok else { return }
                            self.finish(notifyPeer: true)
                        }
                    }
                default: break
                }
            })
            guard peer.prepare(relays: relays) else { finish(notifyPeer: true); return }
            media = peer
            fulfillIfPrepared()
            // Keep the short claim/ack timeout until both accept proofs arrive.
            if pending == nil { arm(seconds: remaining, id: seat.scope.callId) }
            else { acceptedExpiry = expiresAt }
        case .offer(let sdp): media?.applyOffer(sdp)
        case .candidate(let sdp, let mid, let line): media?.applyCandidate(sdp: sdp, mid: mid, line: line)
        case .ended(let remoteHangup): finish(notifyPeer: false, remoteHangup: remoteHangup)
        }
    }

    private var acceptedExpiry: Date?
    private func fulfillIfPrepared() {
        guard acknowledged, media != nil, let done = pending else { return }
        if let expiresAt = acceptedExpiry, let id = activeId {
            arm(seconds: expiresAt.timeIntervalSinceNow, id: id)
        }
        pending = nil
        done(true)
    }

    private func arm(seconds: TimeInterval, id: UUID) {
        deadline?.cancel()
        let next = DispatchWorkItem { [weak self] in
            guard let self, self.activeId == id else { return }
            self.finish(notifyPeer: true)
        }
        deadline = next
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, seconds), execute: next)
    }

    func activateAudio(_ session: AVAudioSession) {
        guard pending == nil, let media else { return }
        activation = session
        media.activate(session)
    }

    func deactivateAudio() {
        activation = nil
        media?.deactivate()
    }

    func setMuted(_ muted: Bool) -> Bool {
        guard activation != nil, let media else { return false }
        media.mute(muted)
        return true
    }

    func end(id: UUID) {
        guard id == activeId else { return }
        finish(notifyPeer: true, report: false)
    }

    func reset() { finish(notifyPeer: true, report: false) }

    private func finish(notifyPeer: Bool, report: Bool = true, remoteHangup: Bool = false) {
        let id = activeId
        let done = pending
        let closing = channel
        let closingMedia = media
        activeId = nil
        pending = nil
        channel = nil
        media = nil
        activation = nil
        acknowledged = false
        lastMediaState = nil
        acceptedExpiry = nil
        deadline?.cancel()
        deadline = nil
        closingMedia?.reset()
        closing?.close(informPeer: notifyPeer)
        done?(false)
        if report, done == nil, let id { remoteEnd?(id, remoteHangup) }
    }
}

/// Cold-start wire client. The credential provider must read only a native,
/// revocable, pinned installation grant and sign using its non-exportable key.
/// URL, credential provider and registration worker are deliberately not configured.
final class NativeVoiceWireRouter: NativeVoiceSeatRouter {
    struct Grant {
        let bearer: String
        let pilot: String
        let installation: UUID
        let expiry: Date
        let sign: (Data) -> Data?
    }
    private let endpoint: URL
    private let currentGrant: () -> Grant?
    private let registerToken: (Data?) -> Void

    init?(endpoint: URL, allowedHost: String, currentGrant: @escaping () -> Grant?,
          registerToken: @escaping (Data?) -> Void) {
        guard let url = URLComponents(url: endpoint, resolvingAgainstBaseURL: false),
              url.scheme == "wss", url.host == allowedHost, !allowedHost.isEmpty,
              url.percentEncodedPath == "/voice/native/socket", url.port == nil,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil else { return nil }
        self.endpoint = endpoint
        self.currentGrant = currentGrant
        self.registerToken = registerToken
    }

    var permitsInvites: Bool { currentGrant().map { $0.expiry > Date() } ?? false }
    func updateInstallationToken(_ token: Data?) { registerToken(token) }

    func claim(_ invite: VerifiedNativeInvite, completion: @escaping (NativeVoiceSeatChannel?) -> Void) {
        guard let grant = currentGrant(), grant.expiry > Date(),
              !grant.bearer.isEmpty, !grant.pilot.isEmpty,
              [grant.bearer, grant.pilot].allSatisfy({ !$0.contains(where: { $0.isNewline }) }) else {
            completion(nil); return
        }
        var request = URLRequest(url: endpoint)
        request.setValue("Bearer " + grant.bearer, forHTTPHeaderField: "Authorization")
        request.setValue(grant.pilot, forHTTPHeaderField: "X-Oyi-Native-Pilot")
        request.setValue(grant.installation.uuidString.lowercased(), forHTTPHeaderField: "X-Oyi-Native-Installation")
        let session = URLSession(configuration: .ephemeral, delegate: NativeVoiceNoRedirect(), delegateQueue: nil)
        let socket = session.webSocketTask(with: request)
        let wire = NativeVoiceWireSeat(session: session, socket: socket, invite: invite, grant: grant, completion: completion)
        wire.open()
    }

}

private final class NativeVoiceNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private final class NativeVoiceWireSeat: NativeVoiceSeatChannel {
    private let session: URLSession
    private let socket: URLSessionWebSocketTask
    private let invite: VerifiedNativeInvite
    private var grant: NativeVoiceWireRouter.Grant?
    private let grantExpiry: Date
    private var accepted = false
    private var binding: ((NativeVoiceSeatChannel?) -> Void)?
    private var expiryTask: DispatchWorkItem?
    private var receiveEvent: ((NativeVoiceSeatScope, NativeVoiceSeatInbound) -> Void)?
    private var pending: [String: (Bool) -> Void] = [:]
    private var bindRequestId: String?
    private var boundScope: NativeVoiceSeatScope?
    private(set) var authenticatedCallerIdentity: NativeVoiceCallerIdentity?
    private var closed = false
    var scope: NativeVoiceSeatScope { boundScope! } // exposed only after a validated bound frame

    init(session: URLSession, socket: URLSessionWebSocketTask, invite: VerifiedNativeInvite,
         grant: NativeVoiceWireRouter.Grant, completion: @escaping (NativeVoiceSeatChannel?) -> Void) {
        self.session = session
        self.socket = socket
        self.invite = invite
        self.grant = grant
        self.grantExpiry = grant.expiry
        self.binding = completion
    }

    func open() {
        socket.maximumMessageSize = 65_536
        socket.resume()
        expire(min(invite.expiresAt, Date().addingTimeInterval(8), grant?.expiry ?? Date()))
        read()
    }

    private func read() {
        socket.receive { result in
            DispatchQueue.main.async {
                guard !self.closed else { return }
                guard case .success(.string(let value)) = result,
                      let frame = (try? JSONSerialization.jsonObject(with: Data(value.utf8))) as? [String: Any],
                      frame["v"] as? Int == 1, self.consume(frame) else { self.terminate(); return }
                self.read()
            }
        }
    }

    private func consume(_ frame: [String: Any]) -> Bool {
        switch frame["t"] as? String {
        case "challenge":
            guard bindRequestId == nil, let grant, let challenge = frame["challenge"] as? String,
                  Self.base64URL32(challenge), let expiry = Self.date(frame["expiresAt"]),
                  expiry > Date(), expiry.timeIntervalSinceNow <= 10,
                  invite.expiresAt > Date(), grant.expiry > Date() else { return false }
            let callId = invite.id.uuidString.lowercased()
            let canonical = Data(["oyi-native-voip-bind-v1", challenge, callId, invite.handoff,
                                  grant.installation.uuidString.lowercased()].joined(separator: "\n").utf8)
            guard let signature = grant.sign(canonical), (8...72).contains(signature.count) else { return false }
            let request = UUID().uuidString.lowercased()
            bindRequestId = request
            send(["t": "bind", "requestId": request, "callId": callId, "handoff": invite.handoff,
                  "signature": signature.base64EncodedString().replacingOccurrences(of: "=", with: "")
                    .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "+", with: "-")])
        case "bound":
            guard boundScope == nil, let id = bindRequestId, frame["requestId"] as? String == id,
                  let grant, let scope = Self.scope(frame), scope.callId == invite.id,
                  invite.expiresAt > Date(), let expiry = Self.date(frame["expiresAt"]),
                  expiry > Date(), expiry <= grant.expiry else { return false }
            self.grant = nil
            boundScope = scope
            authenticatedCallerIdentity = NativeVoiceCallerIdentity(frame["callerIdentity"])
            expire(expiry)
            let completion = binding
            binding = nil
            completion?(self)
        case "ack":
            guard boundScope != nil, let request = frame["requestId"] as? String,
                  let callback = pending.removeValue(forKey: request), let ok = frame["ok"] as? Bool else { return false }
            callback(ok)
        case "event":
            guard let scope = boundScope, let body = frame["body"] as? [String: Any],
                  Self.scope(body) == scope else { return false }
            switch frame["name"] as? String {
            case "state":
                switch body["state"] as? String {
                case "accepted":
                    guard let ice = body["ice"] as? [String: Any], ice["iceTransportPolicy"] as? String == "relay",
                          let servers = ice["iceServers"] as? [[String: Any]], !servers.isEmpty, servers.count <= 8,
                          !accepted, let expiry = Self.date(body["expiresAt"]),
                          expiry > Date(), expiry <= grantExpiry else { return false }
                    var relays: [NativeRelayVoiceMedia.Relay] = []
                    for server in servers {
                        guard let urls = server["urls"] as? [String], let username = server["username"] as? String,
                              let credential = server["credential"] as? String else { return false }
                        relays.append(.init(urls: urls, username: username, credential: credential))
                    }
                    accepted = true
                    expire(expiry)
                    receiveEvent?(scope, .accepted(relays, expiresAt: expiry))
                case "ended": terminate(remoteHangup: body["reason"] as? String == "hangup")
                default: return false
                }
            case "signal":
                guard let data = body["data"] as? [String: Any] else { return false }
                switch body["kind"] as? String {
                case "offer":
                    guard data["type"] as? String == "offer", let sdp = data["sdp"] as? String else { return false }
                    receiveEvent?(scope, .offer(sdp))
                case "ice":
                    guard let candidate = data["candidate"] as? String, let line = data["sdpMLineIndex"] as? Int32 else { return false }
                    receiveEvent?(scope, .candidate(candidate, data["sdpMid"] as? String, line))
                default: return false
                }
            case "history": break // authorized read path owns durable history
            default: return false
            }
        default: return false
        }
        return true
    }

    func receive(_ receiver: @escaping (NativeVoiceSeatScope, NativeVoiceSeatInbound) -> Void) { receiveEvent = receiver }
    func accept(completion: @escaping (Bool) -> Void) { command("accept", [:], completion) }
    func mediaState(connected: Bool, completion: @escaping (Bool) -> Void) { command("media", ["state": connected ? "connected" : "reconnecting"], completion) }
    func signal(_ event: NativeRelayVoiceMedia.Event, completion: @escaping (Bool) -> Void) {
        switch event {
        case .answer(let sdp): command("signal", ["kind": "answer", "data": ["type": "answer", "sdp": sdp]], completion)
        case .candidate(let candidate, let mid, let line):
            let data: [String: Any] = ["candidate": candidate, "sdpMid": (mid as Any?) ?? NSNull(), "sdpMLineIndex": line]
            command("signal", ["kind": "ice", "data": data], completion)
        }
    }

    private func command(_ name: String, _ extra: [String: Any], _ completion: @escaping (Bool) -> Void) {
        guard !closed, let scope = boundScope, pending.count < 64 else { completion(false); return }
        var body = extra
        body["threadId"] = scope.threadId.uuidString.lowercased()
        body["callId"] = scope.callId.uuidString.lowercased()
        let id = UUID().uuidString.lowercased()
        pending[id] = completion
        send(["t": "command", "requestId": id, "name": name, "body": body])
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            self?.pending.removeValue(forKey: id)?(false)
        }
    }

    private func send(_ value: [String: Any]) {
        var frame = value
        frame["v"] = 1
        guard let data = try? JSONSerialization.data(withJSONObject: frame),
              let text = String(data: data, encoding: .utf8) else { terminate(); return }
        socket.send(.string(text)) { [weak self] error in
            if error != nil { DispatchQueue.main.async { self?.terminate() } }
        }
    }

    func close(informPeer: Bool) {
        receiveEvent = nil
        if informPeer && !closed && boundScope != nil {
            command("hangup", [:]) { [weak self] _ in self?.terminate() }
        } else { terminate() }
    }

    private func expire(_ time: Date) {
        expiryTask?.cancel()
        let next = DispatchWorkItem { [weak self] in self?.terminate() }
        expiryTask = next
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, time.timeIntervalSinceNow), execute: next)
    }

    private func terminate(remoteHangup: Bool = false) {
        guard !closed else { return }
        closed = true
        expiryTask?.cancel()
        grant = nil
        let reply = binding
        binding = nil
        let events = receiveEvent
        receiveEvent = nil
        let callbacks = Array(pending.values)
        pending.removeAll()
        socket.cancel(with: .goingAway, reason: nil)
        session.invalidateAndCancel()
        reply?(nil)
        if let scope = boundScope { events?(scope, .ended(remoteHangup: remoteHangup)) }
        callbacks.forEach { $0(false) }
    }

    private static func scope(_ value: [String: Any]) -> NativeVoiceSeatScope? {
        guard let call = uuid(value["callId"]), let thread = uuid(value["threadId"]),
              let home = uuid(value["homeId"]) else { return nil }
        return .init(callId: call, threadId: thread, homeId: home)
    }

    private static func uuid(_ value: Any?) -> UUID? {
        guard let raw = value as? String, let id = UUID(uuidString: raw), raw == id.uuidString.lowercased() else { return nil }
        return id
    }

    private static func date(_ value: Any?) -> Date? {
        guard let raw = value as? String, raw.hasSuffix("Z") else { return nil }
        let exact = ISO8601DateFormatter()
        exact.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return exact.date(from: raw) ?? ISO8601DateFormatter().date(from: raw)
    }

    private static func base64URL32(_ value: String) -> Bool {
        guard value.utf8.count == 43, let decoded = Data(base64Encoded: value.replacingOccurrences(of: "_", with: "/")
            .replacingOccurrences(of: "-", with: "+") + "="), decoded.count == 32 else { return false }
        return decoded.base64EncodedString().dropLast().replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "+", with: "-") == value
    }
}
