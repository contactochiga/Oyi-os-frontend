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

    func prepare(relay: Relay) -> Bool {
        dispatchPrecondition(condition: .onQueue(.main))
        guard peer == nil, !relay.urls.isEmpty, relay.urls.count <= 8,
              relay.urls.allSatisfy({ $0.hasPrefix("turn:") || $0.hasPrefix("turns:") }),
              !relay.username.isEmpty, !relay.credential.isEmpty else { return false }
        let audio = RTCAudioSession.sharedInstance()
        audio.useManualAudio = true
        audio.isAudioEnabled = false
        let config = RTCConfiguration()
        config.iceTransportPolicy = .relay
        config.sdpSemantics = .unifiedPlan
        config.iceServers = [RTCIceServer(urlStrings: relay.urls, username: relay.username, credential: relay.credential)]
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
        activation = session
        let audio = RTCAudioSession.sharedInstance()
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
