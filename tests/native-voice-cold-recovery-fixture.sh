#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/main.swift" <<'SWIFT'
import Foundation
import CryptoKit
enum NativeVoiceWireRouter {
    struct Grant {
        let bearer: String
        let pilot: String
        let installation: UUID
        let expiry: Date
        let sign: (Data) -> Data?
    }
}
protocol NativeVoiceInstallationKey {
    var installationId: UUID { get }
    var publicKeySPKI: Data { get }
    func sign(_ bytes: Data) -> Data?
}
SWIFT
p="$root/ios/App/App/NativeVoiceEnrollment.swift"
sed -n '/^struct NativeVoiceEnrollmentGeneration/,/^struct NativeVoiceEnrollmentChallenge/{ /^struct NativeVoiceEnrollmentChallenge/d; p; }' "$p" >> "$tmp/main.swift"
sed -n '/^struct NativeVoiceColdTicket:/,/^struct NativeVoiceColdKeychain/{ /^struct NativeVoiceColdKeychain/d; p; }' "$p" >> "$tmp/main.swift"
sed -n '/^final class NativeVoiceColdRecovery/,$p' "$p" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'
final class FixtureStore: NativeVoiceColdTicketStorage {
    enum NotAccessible: Error { case locked }
    var stored: NativeVoiceColdTicket?
    var inaccessible = false
    func load() throws -> NativeVoiceColdTicket? {
        if inaccessible { throw NotAccessible.locked }
        return stored
    }
    func save(_ ticket: NativeVoiceColdTicket) throws {
        if inaccessible { throw NotAccessible.locked }
        stored = ticket
    }
    func remove() throws {
        if inaccessible { throw NotAccessible.locked }
        stored = nil
    }
}
let key = UUID()
let pin = String(repeating: "f", count: 64)
let store = FixtureStore()
let now = Date()
let usable = NativeVoiceColdTicket(token: String(repeating: "A", count: 43), nativeActorAssertion: String(repeating: "B", count: 43), installationId: key,
                                  keyFingerprint: pin, issuedAt: now, expiresAt: now.addingTimeInterval(120))
let recovered = NativeVoiceColdRecovery(storage: store, installationId: key, keyFingerprint: pin)
assert(recovered.recoverForRevalidation(at: now) == nil)
try recovered.installFromEnrollment(usable, at: now)
let restarted = NativeVoiceColdRecovery(storage: store, installationId: key, keyFingerprint: pin)
assert(restarted.recoverForRevalidation(at: now)?.token == usable.token)
assert(restarted.recoverForRevalidation(at: usable.expiresAt) == nil)
assert(restarted.recoverForRevalidation(at: now.addingTimeInterval(-1)) == nil)
let otherInstallation = NativeVoiceColdRecovery(storage: store, installationId: UUID(), keyFingerprint: pin)
assert(otherInstallation.recoverForRevalidation(at: now) == nil)
let otherFingerprint = NativeVoiceColdRecovery(storage: store, installationId: key, keyFingerprint: String(repeating: "a", count: 64))
assert(otherFingerprint.recoverForRevalidation(at: now) == nil)
let roundedNow = Date(timeIntervalSince1970: floor(now.timeIntervalSince1970 * 1000)/1000)
let afterConsume = roundedNow.addingTimeInterval(1)
let issuedMs = Int64(round(afterConsume.timeIntervalSince1970 * 1000))
let decodedLease = try JSONSerialization.data(withJSONObject: ["iss":"oyi-native-voice-sandbox","aud":"oyi-sandbox-voice-only",
    "install":key.uuidString.lowercased(),"iatMs":issuedMs,"expMs":issuedMs+600_000] as [String:Any])
let assertion = "header." + decodedLease.base64EncodedString().replacingOccurrences(of:"=",with:"")
    .replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_") + ".signature"
let grant = NativeVoiceEnrollmentGeneration(nativeToken:usable.token,nativeActorAssertion:assertion,
    expiresAt:Date(timeIntervalSince1970:Double(issuedMs+600_000)/1000))
let arrived = roundedNow.addingTimeInterval(2)
let issued = NativeVoiceLeaseReceipt.issuedAt(grant,installation:key,requestedAt:roundedNow,receivedAt:arrived)!
try recovered.installFromEnrollment(pilotToken: grant.nativeToken, nativeActorAssertion: assertion, issuedAt: issued,
    expiresAt: grant.expiresAt, at: arrived)
assert(restarted.recoverForRevalidation(at: arrived)?.expiresAt == grant.expiresAt)
let tooLong = NativeVoiceColdTicket(token: usable.token, nativeActorAssertion: usable.nativeActorAssertion, installationId: key, keyFingerprint: pin,
                                  issuedAt: now, expiresAt: now.addingTimeInterval(601))
do { try recovered.installFromEnrollment(tooLong, at: now); fatalError("unsafe TTL accepted") } catch {}
store.inaccessible = true
assert(restarted.recoverForRevalidation(at: now) == nil)
do { try restarted.revokeLocal(); fatalError("expected Keychain failure") } catch {}
store.inaccessible = false
assert(restarted.recoverForRevalidation(at: now) == nil) // memory fence despite failed removal
try restarted.revokeLocal()
assert(NativeVoiceColdRecovery(storage: store, installationId: key, keyFingerprint: pin).recoverForRevalidation(at: now) == nil)
print("Native cold recovery synthetic fixture passed")
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/fixture"
"$tmp/fixture"
