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
SWIFT
sed -n '/^protocol NativeVoiceInstallationKey/,/^final class SecureEnclaveVoiceInstallation/{ /^final class SecureEnclaveVoiceInstallation/d; p; }' \
  "$root/ios/App/App/NativeVoiceEnrollment.swift" >> "$tmp/main.swift"
sed -n '/^\/\/\/ The only Credential/,/^struct NativeVoiceColdKeychain/{ /^struct NativeVoiceColdKeychain/d; p; }' "$root/ios/App/App/NativeVoiceEnrollment.swift" >> "$tmp/main.swift"
sed -n '/^final class NativeVoiceColdRecovery/,$p' "$root/ios/App/App/NativeVoiceEnrollment.swift" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'
final class FixtureKey: NativeVoiceInstallationKey {
    let installationId = UUID()
    let publicKeySPKI = Data([0x30, 0x01])
    var signed: [String] = []
    func sign(_ message: Data) -> Data? {
        signed.append(String(decoding: message, as: UTF8.self))
        return Data([0x30, 0x02])
    }
}
final class FixtureEdge: NativeVoiceEnrollmentEdge {
    var challengeCount = 0
    var registrations: [NativeVoiceEnrollmentRegistration] = []
    var revocations: [String] = []
    var onExchange: ((NativeVoiceEnrollmentGeneration?) -> Void)?
    var onChallenge: ((NativeVoiceEnrollmentChallenge?) -> Void)?
    var onRegister: ((Date?) -> Void)?
    var exchangeCount = 0
    func exchange(installationId: UUID, bootstrap: String, permit: String, signature: String,
                  done: @escaping (NativeVoiceEnrollmentGeneration?) -> Void) {
        assert(signature == "MAI" && bootstrap == voucher && permit == foregroundPermit)
        exchangeCount += 1
        onExchange = done
    }
    func challenge(installationId: UUID,
                   generation: NativeVoiceEnrollmentGeneration,
                   done: @escaping (NativeVoiceEnrollmentChallenge?) -> Void) { challengeCount += 1; onChallenge = done }
    func register(installationId: UUID, generation: NativeVoiceEnrollmentGeneration,
                  registration: NativeVoiceEnrollmentRegistration, done: @escaping (Date?) -> Void) {
        registrations.append(registration); onRegister = done
    }
    func revoke(installationId: UUID, generation: NativeVoiceEnrollmentGeneration) {
        revocations.append(generation.nativeToken)
    }
}
let key = FixtureKey()
let edge = FixtureEdge()
var identity: UUID? = UUID()
var coordinator = false
var ended = 0
let foregroundPermit = String(repeating: "A", count: 43)
let enrollment = NativeVoiceEnrollment(key: key, edge: edge, contextEpoch: { identity }, coordinatorReady: { coordinator },
    requestPermit: { installation, done in
        assert(installation == key.installationId)
        done(.init(permit: foregroundPermit, expiresAt: Date().addingTimeInterval(30)))
    }, endLocalSeat: { ended += 1 })
let voucher = String(repeating: "B", count: 43)
let secret = String(repeating: "T", count: 43)
let tokenA = Data(repeating: 0x10, count: 32)
let tokenB = Data(repeating: 0x20, count: 32)
let generation = NativeVoiceEnrollmentGeneration(nativeToken: secret, nativeActorAssertion: String(repeating: "a", count: 43), expiresAt: Date().addingTimeInterval(180))
let challenge = NativeVoiceEnrollmentChallenge(challengeId: UUID(), challenge: Data(repeating: 0, count: 32), expiresAt: Date().addingTimeInterval(20))
let expiry = Date().addingTimeInterval(100)

enrollment.updateToken(tokenA)
enrollment.exchange(bootstrap: voucher)
assert(edge.exchangeCount == 0 && enrollment.currentGrant() == nil)
coordinator = true
enrollment.exchange(bootstrap: voucher)
enrollment.exchange(bootstrap: voucher)
DispatchQueue.main.async {
    assert(edge.exchangeCount == 1)
    edge.onExchange?(generation)
    DispatchQueue.main.async {
    assert(edge.challengeCount == 1 && enrollment.currentGrant() == nil)
    edge.onChallenge?(challenge)
    DispatchQueue.main.async {
        let expected = ["oyi-native-voip-register-v1", challenge.challengeId.uuidString.lowercased(),
                        String(repeating: "A", count: 43), key.installationId.uuidString.lowercased(),
                        String(repeating: "10", count: 32)].joined(separator: "\n")
        assert(key.signed == [["oyi-native-voip-exchange-v1", foregroundPermit, key.installationId.uuidString.lowercased(), voucher]
            .joined(separator: "\n"), expected])
        assert(edge.registrations[0].publicKeySPKI == "MAE" && edge.registrations[0].signature == "MAI")
        enrollment.updateToken(tokenB)
        assert(edge.challengeCount == 1 && enrollment.currentGrant() == nil)
        edge.onRegister?(expiry)
        DispatchQueue.main.async {
            assert(edge.challengeCount == 2 && enrollment.currentGrant() == nil)
            edge.onChallenge?(challenge)
            DispatchQueue.main.async {
                assert(edge.registrations.last?.token == String(repeating: "20", count: 32))
                edge.onRegister?(expiry)
                DispatchQueue.main.async {
                    let grant = enrollment.currentGrant()
                    assert(grant?.installation == key.installationId && grant?.pilot == secret && grant?.bearer != "fixture")
                    identity = UUID()
                    enrollment.reconcileContext()
                    assert(edge.revocations == [secret] && ended == 1 && enrollment.currentGrant() == nil)
                    assert(grant?.sign(Data("stale".utf8)) == nil)
                    enrollment.exchange(bootstrap: voucher)
                    DispatchQueue.main.async {
                        assert(edge.exchangeCount == 2)
                        enrollment.invalidate()
                        edge.onExchange?(generation)
                        DispatchQueue.main.async {
                            assert(edge.revocations == [secret, secret] && enrollment.currentGrant() == nil)
                            print("Native split enrollment synthetic fixture passed")
                            exit(0)
                        }
                    }
                }
            }
        }
    }
}
}
dispatchMain()
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/fixture"
"$tmp/fixture"
