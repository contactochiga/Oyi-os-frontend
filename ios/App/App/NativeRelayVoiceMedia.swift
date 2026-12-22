import AVFoundation
import WebRTC

/// One native answering seat. All methods and callbacks are serialized on main.
/// The owner must redeem the native handoff and supply only authenticated,
/// call-scoped signal events and a short-lived relay configuration.
final class NativeRelayVoiceMedia: NSObject, RTCPeerConnectionDelegate, RTCAudioSessionDelegate {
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
    private var muted = false
    private var audioUnitState = "waiting"
    private var sessionEpoch = 0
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
        // Track exists for signaling only; no enabled microphone before CallKit activation.
        track.isEnabled = false
        peer = pc
        microphone = track
        flow(.connecting)
        armDeadline(seconds: 25)
        return true
    }

    func applyOffer(_ sdp: String) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let pc = peer, !hasRemote else { return }
        guard let remoteMid = Self.bidirectionalAudioMID(sdp) else { fail(); return }
        hasRemote = true
        pc.setRemoteDescription(RTCSessionDescription(type: .offer, sdp: sdp)) { [weak self, weak pc] error in
            DispatchQueue.main.async {
                guard let self, let pc, self.peer === pc else { return }
                guard error == nil, let microphone = self.microphone,
                      let transceiver = pc.transceivers.first(where: {
                          $0.mediaType == .audio && $0.mid == remoteMid && !$0.isStopped
                      }) else { self.fail(); return }
                // Reuse the negotiated offer's single audio m-line; do not create
                // a second, disassociated local transceiver on the answering side.
                let sender = transceiver.sender
                sender.track = microphone
                sender.streamIds = ["oyi-native-voice"]
                var directionError: NSError?
                transceiver.setDirection(.sendRecv, error: &directionError)
                guard directionError == nil, sender.track?.trackId == microphone.trackId,
                      transceiver.direction == .sendRecv else { self.fail(); return }
                let queued = self.remoteCandidates
                self.remoteCandidates.removeAll()
                queued.forEach { pc.add($0) { _ in } }
                pc.answer(for: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)) { answer, error in
                    DispatchQueue.main.async {
                        guard self.peer === pc else { return }
                        guard let answer, error == nil, Self.bidirectionalAudioMID(answer.sdp) == remoteMid else { self.fail(); return }
                        pc.setLocalDescription(answer) { error in
                            DispatchQueue.main.async {
                                guard self.peer === pc else { return }
                                var negotiated = RTCRtpTransceiverDirection.inactive
                                guard error == nil, transceiver.currentDirection(&negotiated),
                                      negotiated == .sendRecv else { self.fail(); return }
                                self.send(.answer(answer.sdp)) { ok in
                                    DispatchQueue.main.async {
                                        guard self.peer === pc else { return }
                                        guard ok else { self.fail(); return }
                                        self.acceptedAnswer = true
                                        self.publishConnectedIfReady()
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

    /// Return only the MID of exactly one enabled, bidirectional audio section.
    /// An omitted media direction inherits the session direction (sendrecv by default).
    static func bidirectionalAudioMID(_ sdp: String) -> String? {
        guard sdp.utf8.count <= 32768 else { return nil }
        let directions: Set<Substring> = ["a=sendrecv", "a=sendonly", "a=recvonly", "a=inactive"]
        let lines = sdp.split(whereSeparator: \.isNewline)
        let sections = lines.indices.filter { lines[$0].hasPrefix("m=") }
        guard sections.count == 1, let start = sections.first else { return nil }
        let m = lines[start].split(separator: " ")
        guard m.count >= 4, m[0] == "m=audio", let port = Int(m[1]), (1...65535).contains(port) else { return nil }
        let sessionDirection = lines[..<start].filter { directions.contains($0) }
        let media = lines[(start+1)...]
        let mediaDirection = media.filter { directions.contains($0) }
        guard sessionDirection.count <= 1, mediaDirection.count <= 1,
              (mediaDirection.first ?? sessionDirection.first ?? "a=sendrecv") == "a=sendrecv" else { return nil }
        let mids = media.filter { $0.hasPrefix("a=mid:") }
        guard mids.count == 1, let mid = mids.first?.dropFirst(6), (1...64).contains(mid.utf8.count),
              mid.utf8.allSatisfy({ (33...126).contains($0) }) else { return nil }
        return String(mid)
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
        sessionEpoch += 1
        audioUnitState = "starting"
        audio.add(self)
        audio.audioSessionDidActivate(session)
        microphone?.isEnabled = !muted
        audio.isAudioEnabled = true
            publishConnectedIfReady()
    }

    func deactivate() {
        dispatchPrecondition(condition: .onQueue(.main))
            guard let session = activation else { return }
        activation = nil
        sessionEpoch += 1
        microphone?.isEnabled = false
        audioUnitState = "waiting"
        if connected && peer != nil { flow(.reconnecting); armDeadline(seconds: 10) }
        let audio = RTCAudioSession.sharedInstance()
        audio.isAudioEnabled = false
        audio.audioSessionDidDeactivate(session)
        audio.remove(self)
    }

    func mute(_ muted: Bool) {
        dispatchPrecondition(condition: .onQueue(.main))
        self.muted = muted
        microphone?.isEnabled = activation != nil && !muted
    }

    func audioSessionDidStartPlayOrRecord(_ session: RTCAudioSession) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.activation != nil else { return }
            self.audioUnitState = "started"
        }
    }

    func audioSessionDidStopPlayOrRecord(_ session: RTCAudioSession) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.activation != nil else { return }
            self.audioUnitState = "stopped"
        }
    }

    func audioSession(_ session: RTCAudioSession, audioUnitStartFailedWithError error: Error) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.activation != nil else { return }
            self.audioUnitState = "failed"
        }
    }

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
        muted = false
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
        guard peer?.connectionState == .connected, acceptedAnswer, activation != nil else { return }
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
    func previewCaller(_ invite: VerifiedNativeInvite, completion: @escaping (NativeVoiceCallerIdentity?) -> Void)
    func cancelPreview(_ id: UUID)
    func claim(_ invite: VerifiedNativeInvite,
               completion: @escaping (NativeVoiceSeatChannel?) -> Void)
}

extension NativeVoiceSeatRouter {
    func cancelPreview(_ id: UUID) {}
    func previewCaller(_ invite: VerifiedNativeInvite, completion: @escaping (NativeVoiceCallerIdentity?) -> Void) {
        completion(nil)
    }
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

/// No WebView credentials or call signaling are exposed by this read-only snapshot.
struct NativeActiveVoicePresentation {
    let scope: NativeVoiceSeatScope
    let callerName: String
    let connectedAt: Date?
    let connected: Bool
    let muted: Bool
    var audioEvidence: String? = nil
    func withMedia(connected: Bool) -> Self {
        .init(scope: scope, callerName: callerName, connectedAt: connectedAt ?? (connected ? Date() : nil), connected: connected, muted: muted, audioEvidence: audioEvidence)
    }
    func withMute(_ muted: Bool) -> Self {
        .init(scope: scope, callerName: callerName, connectedAt: connectedAt, connected: connected, muted: muted, audioEvidence: audioEvidence)
    }
}

/// Real CallKit-to-WebRTC orchestration behind a deliberately unconfigured router.
/// Neither a push nor an accept ack alone can activate audio or report media connected.
final class NativeClaimedVoiceTransport: NativeVoiceTransport {
    var callerIdentityChanged: ((UUID, NativeVoiceCallerIdentity) -> Void)?
    var remoteEnd: ((UUID, Bool) -> Void)?
    // App UI reflects the native seat only after authenticated claim and accept.
    var presentationChanged: (() -> Void)?
    private(set) var presentation: NativeActiveVoicePresentation?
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

    func previewRingingCaller(_ invite: VerifiedNativeInvite) {
        guard permitsInvite(invite) else { return }
        router.previewCaller(invite) { [weak self] name in
            guard let self, let name, self.permitsInvite(invite) else { return }
            self.callerIdentityChanged?(invite.id, name)
        }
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
                    if let current = self.presentation {
                        self.presentation = current.withMedia(connected: connected)
                        self.presentationChanged?()
                    }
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
        if let seat = channel {
            presentation = NativeActiveVoicePresentation(scope: seat.scope, callerName: seat.authenticatedCallerIdentity?.displayName ?? "Oyi voice call", connectedAt: nil, connected: false, muted: false)
            presentationChanged?()
        }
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
        if let current = presentation { presentation = current.withMute(muted); presentationChanged?() }
        return true
    }

    func setSpeaker(_ enabled: Bool) -> Bool {
        guard activation != nil, let media else { return false }
        return media.speaker(enabled)
    }

    func end(id: UUID) {
        guard id == activeId else {router.cancelPreview(id);return}
        finish(notifyPeer: true, report: false)
    }

    func reset() { finish(notifyPeer: true, report: false) }

    private func finish(notifyPeer: Bool, report: Bool = true, remoteHangup: Bool = false) {
        let id = activeId
        let done = pending
        let closing = channel
        let closingMedia = media
        activeId = nil
        presentation = nil
        presentationChanged?()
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
