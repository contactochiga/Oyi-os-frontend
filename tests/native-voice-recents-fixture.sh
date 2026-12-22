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
final class CXCallUpdate { var remoteHandle: CXHandle?; var localizedCallerName: String? }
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
final class CXStartCallAction: CXCallAction {
    var isVideo = false
    init(call: UUID, handle: CXHandle) { super.init(call) }
}
final class CXTransaction { init(action: CXAction) {} }
final class CXCallController { func request(_ transaction: CXTransaction, completion: (Error?) -> Void) { completion(nil) } }
final class CXAnswerCallAction: CXCallAction {}
final class CXEndCallAction: CXCallAction {}
final class CXSetMutedCallAction: CXCallAction { let isMuted = true }
final class CXProvider {
    static var current: CXProvider!
    var reported: [UUID] = []
    var ended: [(UUID, CXCallEndedReason)] = []
    var nameUpdates: [(UUID, String?)] = []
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
    func reportCall(with id: UUID, updated: CXCallUpdate) { nameUpdates.append((id, updated.localizedCallerName)) }
    func reportOutgoingCall(with id: UUID, connectedAt: Date) {}
    func reportOutgoingCall(with id: UUID, startedConnectingAt: Date) {}
    func reportCall(with id: UUID, endedAt: Date, reason: CXCallEndedReason) {
        ended.append((id, reason))
    }
}
struct FixtureIdentity { let displayName: String }
final class NativeClaimedVoiceTransport: NativeVoiceTransport {
    var remoteEnd: ((UUID, Bool) -> Void)?
    var callerIdentityChanged: ((UUID, FixtureIdentity) -> Void)?
    var previews: [UUID] = []
    func previewRingingCaller(_ invite: VerifiedNativeInvite) { previews.append(invite.id) }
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
let bridge = NativeVoiceBridge(transport: transport,productionInviteDecoder:{ dictionary in
    guard let raw=dictionary["callId"] as? String, let id=UUID(uuidString:raw),
          let expiry=dictionary["expiresAt"] as? String,let handoff=dictionary["handoff"] as? String else {return nil}
    let iso=ISO8601DateFormatter();iso.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
    guard let expires=iso.date(from:expiry),expires>Date() else {return nil}
    return VerifiedNativeInvite(id:id,expiresAt:expires,handoff:handoff)
})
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
transport.callerIdentityChanged?(UUID(), .init(displayName:"Not this call"))
transport.callerIdentityChanged?(missed, .init(displayName:"Verified caller"))
transport.callerIdentityChanged?(missed, .init(displayName:"Verified caller"))
deliver(missed)
precondition(provider.nameUpdates.count == 1 && provider.nameUpdates[0].0 == missed &&
             provider.nameUpdates[0].1 == "Verified caller")
precondition(transport.previews == [missed])
DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
    precondition(provider.reported == [missed, missed])
    precondition(provider.ended.count == 1 && provider.ended[0].0 == missed && provider.ended[0].1 == .unanswered)
    precondition(transport.ended == [missed])
    transport.callerIdentityChanged?(missed, .init(displayName:"Too late"))
    precondition(provider.nameUpdates.count == 1)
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
            print("Incoming Recents lifecycle, scoped name update and duplicate/late guards passed (no Apple device used)")
            exit(0)
        }
    }
}
dispatchMain()
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/check"
"$tmp/check"
