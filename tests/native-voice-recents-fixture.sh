#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/main.swift" <<'SWIFT'
import Foundation

final class AVAudioSession {}
protocol PKPushRegistryDelegate {}
struct PKPushType: Equatable { static let voIP = Self() }
final class PKPushCredentials { var token = Data() }
struct PKPushPayload { let dictionaryPayload: [AnyHashable: Any] }
final class PKPushRegistry {
    var delegate: PKPushRegistryDelegate?
    var desiredPushTypes: [PKPushType] = []
    init(queue: DispatchQueue) {}
}
protocol CXProviderDelegate {}
enum CXHandleType: Hashable { case generic }
struct CXHandle { init(type: CXHandleType, value: String) {} }
final class CXCallUpdate { var remoteHandle: CXHandle? }
enum CXCallEndedReason: Equatable { case unanswered, failed, remoteEnded }
final class CXProviderConfiguration {
    var includesCallsInRecents = false
    var supportsVideo = false
    var maximumCallGroups = 0
    var maximumCallsPerCallGroup = 0
    var supportedHandleTypes: Set<CXHandleType> = []
    init() {}
    init(localizedName: String) {}
}
class CXAction {
    private(set) var fulfilled = false
    private(set) var failed = false
    func fulfill() { fulfilled = true }
    func fail() { failed = true }
}
class CXCallAction: CXAction {
    let callUUID: UUID
    init(_ id: UUID) { callUUID = id }
}
final class CXAnswerCallAction: CXCallAction {}
final class CXEndCallAction: CXCallAction {}
final class CXSetMutedCallAction: CXCallAction { let isMuted = true }
final class CXProvider {
    static var current: CXProvider!
    var reported: [UUID] = []
    var ended: [(UUID, CXCallEndedReason)] = []
    init(configuration: CXProviderConfiguration) {
        precondition(configuration.includesCallsInRecents)
        Self.current = self
    }
    func setDelegate(_ delegate: CXProviderDelegate, queue: DispatchQueue) {}
    func invalidate() {}
    func reportNewIncomingCall(with id: UUID, update: CXCallUpdate, completion: (Error?) -> Void) {
        reported.append(id)
        completion(nil)
    }
    func reportCall(with id: UUID, endedAt: Date, reason: CXCallEndedReason) {
        ended.append((id, reason))
    }
}
final class NativeClaimedVoiceTransport: NativeVoiceTransport {
    var remoteEnd: ((UUID) -> Void)?
    var ended: [UUID] = []
    func rotateVoIPToken(_ token: Data?) {}
    func permitsInvite(_ invite: VerifiedNativeInvite) -> Bool { true }
    func prepareAnswer(invite: VerifiedNativeInvite, completion: @escaping (Bool) -> Void) { completion(true) }
    func end(id: UUID) { ended.append(id) }
    func activateAudio(_ session: AVAudioSession) {}
    func deactivateAudio() {}
    func reset() {}
    func setMuted(_ value: Bool) -> Bool { true }
}
SWIFT
sed '/^import /d' "$root/ios/App/App/NativeVoiceBridge.swift" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'

let transport = NativeClaimedVoiceTransport()
let bridge = NativeVoiceBridge(transport: transport)
let provider = CXProvider.current!
let registry = PKPushRegistry(queue: .main)
let format = ISO8601DateFormatter()
format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
func deliver(_ id: UUID, seconds: TimeInterval = 0.15) {
    let payload = PKPushPayload(dictionaryPayload: [
        "v": 1, "callId": id.uuidString.lowercased(),
        "expiresAt": format.string(from: Date().addingTimeInterval(seconds)),
        "handoff": String(repeating: "a", count: 43)
    ])
    bridge.pushRegistry(registry, didReceiveIncomingPushWith: payload, for: .voIP) {}
}
let missed = UUID()
deliver(missed)
deliver(missed)
DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
    precondition(provider.reported == [missed, missed])
    precondition(provider.ended.count == 1 && provider.ended[0].0 == missed && provider.ended[0].1 == .unanswered)
    precondition(transport.ended == [missed])
    let answered = UUID()
    deliver(answered)
    let answer = CXAnswerCallAction(answered)
    bridge.provider(provider, perform: answer)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
        precondition(answer.fulfilled && provider.ended.count == 1)
        bridge.remoteEnded(id: answered, reason: .remoteEnded)
        precondition(provider.ended.count == 2 && provider.ended[1].0 == answered && provider.ended[1].1 == .remoteEnded)
        let cancelled = UUID()
        deliver(cancelled)
        bridge.stop()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
            precondition(provider.ended.count == 2)
            print("Incoming Recents lifecycle fixture passed (no Apple device used)")
            exit(0)
        }
    }
}
dispatchMain()
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/check"
"$tmp/check"
