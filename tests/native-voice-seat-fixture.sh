#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/main.swift" <<'SWIFT'
import Foundation

final class AVAudioSession {}
struct VerifiedNativeInvite {
    let id: UUID
    let expiresAt: Date
    let handoff: String
}
protocol NativeVoiceTransport: AnyObject {}
final class NativeRelayVoiceMedia {
    enum State { case connecting, connected, reconnecting, failed }
    enum Event { case answer(String), candidate(String, String?, Int32) }
    struct Relay { let urls: [String]; let username: String; let credential: String }
    static var calls: [String] = []
    let flow: (State) -> Void
    init(send: @escaping (Event, @escaping (Bool) -> Void) -> Void,
         flow: @escaping (State) -> Void) { self.flow = flow }
    func prepare(relays: [Relay]) -> Bool { Self.calls.append("prepare"); return true }
    func applyOffer(_ value: String) { Self.calls.append("offer") }
    func applyCandidate(sdp: String, mid: String?, line: Int32) { Self.calls.append("candidate") }
    func activate(_ session: AVAudioSession) { Self.calls.append("activate"); flow(.connected) }
    func deactivate() {}
    func mute(_ value: Bool) { Self.calls.append("mute") }
    func reset() { Self.calls.append("reset") }
}
SWIFT
sed -n '/^\/\/\/ The router is native-only/,/^\/\/\/ Cold-start wire client/{ /^\/\/\/ Cold-start wire client/d; p; }' \
  "$root/ios/App/App/NativeRelayVoiceMedia.swift" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'

final class Seat: NativeVoiceSeatChannel {
    let scope: NativeVoiceSeatScope
    var authenticatedCallerIdentity: NativeVoiceCallerIdentity? = .init(["displayName":"  Ana  Example  "])
    var onReceive: ((NativeVoiceSeatScope, NativeVoiceSeatInbound) -> Void)?
    var onAck: ((Bool) -> Void)?
    var reportedMedia: [Bool] = []
    var peerOnClose: [Bool] = []
    init(scope: NativeVoiceSeatScope) { self.scope = scope }
    func receive(_ receiver: @escaping (NativeVoiceSeatScope, NativeVoiceSeatInbound) -> Void) { onReceive = receiver }
    func accept(completion: @escaping (Bool) -> Void) { onAck = completion }
    func signal(_ event: NativeRelayVoiceMedia.Event, completion: @escaping (Bool) -> Void) { completion(true) }
    func mediaState(connected: Bool, completion: @escaping (Bool) -> Void) { reportedMedia.append(connected); completion(true) }
    func close(informPeer: Bool) { peerOnClose.append(informPeer) }
}
final class Router: NativeVoiceSeatRouter {
    var permitsInvites = true
    var onClaim: ((NativeVoiceSeatChannel?) -> Void)?
    func updateInstallationToken(_ token: Data?) {}
    func claim(_ invite: VerifiedNativeInvite, completion: @escaping (NativeVoiceSeatChannel?) -> Void) { onClaim = completion }
}
let invite = VerifiedNativeInvite(id: UUID(), expiresAt: Date().addingTimeInterval(30), handoff: "test")
let seat = Seat(scope: .init(callId: invite.id, threadId: UUID(), homeId: UUID()))
let foreign = NativeVoiceSeatScope(callId: invite.id, threadId: UUID(), homeId: UUID())
let router = Router()
let flow = NativeClaimedVoiceTransport(router: router)
var answers: [Bool] = []
var identities: [String] = []
flow.callerIdentityChanged = { id, value in
    assert(id == invite.id)
    identities.append(value.displayName)
}
assert(NativeVoiceCallerIdentity(["displayName":"A\u{202E}B"]) == nil)
assert(NativeVoiceCallerIdentity(["displayName":String(repeating:"X", count:81)]) == nil)
assert(NativeVoiceCallerIdentity(["estateRoleLabel":"Manager"]) == nil)
var ended: [UUID] = []
var hangups: [Bool] = []
flow.remoteEnd = { ended.append($0); hangups.append($1) }
let relay = NativeRelayVoiceMedia.Relay(urls: ["turn:fixture.invalid"], username: "test", credential: "test")
let accepted = NativeVoiceSeatInbound.accepted([relay], expiresAt: Date().addingTimeInterval(100))
flow.prepareAnswer(invite: invite) { answers.append($0) }
router.onClaim?(seat)
DispatchQueue.main.async {
    assert(identities == ["Ana Example"])
    seat.onReceive?(foreign, accepted)
    assert(NativeRelayVoiceMedia.calls.isEmpty)
    seat.onReceive?(seat.scope, accepted)
    seat.onReceive?(seat.scope, .offer("test"))
    flow.activateAudio(AVAudioSession())
    assert(answers.isEmpty && seat.reportedMedia.isEmpty)
    seat.onAck?(true)
    DispatchQueue.main.async {
        assert(answers == [true] && seat.reportedMedia.isEmpty)
        flow.activateAudio(AVAudioSession())
        assert(seat.reportedMedia == [true])
        assert(flow.setMuted(true))
        seat.onReceive?(foreign, .ended(remoteHangup: true))
        assert(ended.isEmpty)
        seat.onReceive?(seat.scope, .ended(remoteHangup: false))
        assert(ended == [invite.id] && hangups == [false] && seat.peerOnClose == [false])
        assert(NativeRelayVoiceMedia.calls == ["prepare", "offer", "activate", "mute", "reset"])
        let reattempt = VerifiedNativeInvite(id: UUID(), expiresAt: Date().addingTimeInterval(15), handoff: "test")
        let wrong = Seat(scope: .init(callId: UUID(), threadId: UUID(), homeId: UUID()))
        flow.prepareAnswer(invite: reattempt) { answers.append($0) }
        router.onClaim?(wrong)
        DispatchQueue.main.async {
            assert(identities == ["Ana Example"])
            assert(answers == [true, false] && wrong.peerOnClose == [false])
            print("Native voice coordinator synthetic seat fixture passed")
            exit(0)
        }
    }
}
dispatchMain()
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/fixture"
"$tmp/fixture"
