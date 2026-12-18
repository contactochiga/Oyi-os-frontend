import CryptoKit
import Foundation
import Security

/// A pinned hardware key is not App Attest: the server must approve the
/// installation ID and SPKI digest out of band before accepting this credential.
protocol NativeVoiceInstallationKey {
    var installationId: UUID { get }
    var publicKeySPKI: Data { get }
    func sign(_ message: Data) -> Data?
}

final class SecureEnclaveVoiceInstallation: NativeVoiceInstallationKey {
    private struct Record: Codable { let id: UUID; let wrappedKey: Data }
    enum Failure: Error { case unavailable, invalidRecord, keychain(OSStatus) }
    private static let locator: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.ochiga.oyios.native-voice.sandbox",
        kSecAttrAccount as String: "pinned-installation-v1",
        kSecAttrSynchronizable as String: false
    ]
    private let key: SecureEnclave.P256.Signing.PrivateKey
    let installationId: UUID
    // ANSI X9.62 EC-P256 algorithm identifier + uncompressed point bit string.
    // The key fingerprint is over this SPKI DER, not the raw point.
    var publicKeySPKI: Data {
        Data([0x30,0x59,0x30,0x13,0x06,0x07,0x2a,0x86,0x48,0xce,0x3d,0x02,0x01,
              0x06,0x08,0x2a,0x86,0x48,0xce,0x3d,0x03,0x01,0x07,0x03,0x42,0x00]) +
            key.publicKey.x963Representation
    }
    var publicKeyFingerprint: String { SHA256.hash(data: publicKeySPKI).map { String(format: "%02x", $0) }.joined() }

    private init(record: Record) throws {
        installationId = record.id
        key = try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: record.wrappedKey)
    }

    /// Invoke only from a native, explicitly approved sandbox enrollment screen.
    /// System restore, inaccessible Keychain or damaged records never rotate a pin.
    static func loadOrCreate(allowCreate: Bool = false) throws -> SecureEnclaveVoiceInstallation {
        guard SecureEnclave.isAvailable else { throw Failure.unavailable }
        var read = locator
        read[kSecReturnData as String] = true
        read[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(read as CFDictionary, &result)
        if status == errSecSuccess {
            guard let bytes = result as? Data else { throw Failure.invalidRecord }
            return try .init(record: JSONDecoder().decode(Record.self, from: bytes))
        }
        guard status == errSecItemNotFound && allowCreate else { throw Failure.keychain(status) }
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
                                                          .privateKeyUsage, nil) else { throw Failure.unavailable }
        let key = try SecureEnclave.P256.Signing.PrivateKey(compactRepresentable: false, accessControl: access)
        let record = Record(id: UUID(), wrappedKey: key.dataRepresentation)
        var item = locator
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        item[kSecValueData as String] = try JSONEncoder().encode(record)
        let inserted = SecItemAdd(item as CFDictionary, nil)
        if inserted == errSecDuplicateItem { return try loadOrCreate() }
        guard inserted == errSecSuccess else { throw Failure.keychain(inserted) }
        return try .init(record: record)
    }

    func sign(_ message: Data) -> Data? { try? key.signature(for: message).derRepresentation }
}

/// Values come from trusted *native* session code. The actor/session UUIDs
/// only detect a local identity change and are not sent as proof of identity.
struct NativeVoiceConsumerSession {
    let actorId: UUID
    let sessionId: UUID
    let bearer: String
    let expiresAt: Date
}

struct NativeVoiceEnrollmentGeneration {
    let nativeToken: String
    let expiresAt: Date
}

struct NativeVoiceEnrollmentChallenge {
    let challengeId: UUID
    let challenge: Data
    let expiresAt: Date
}

struct NativeVoiceEnrollmentRegistration {
    let challengeId: UUID
    let publicKeySPKI: String
    let signature: String
    let token: String
}

/// No live HTTP implementation in this draft. Implementations must use
/// scoped HTTPS and must never log the voucher, tokens or proofs.
protocol NativeVoiceEnrollmentEdge: AnyObject {
    func exchange(session: NativeVoiceConsumerSession, installationId: UUID, bootstrap: String,
                  done: @escaping (NativeVoiceEnrollmentGeneration?) -> Void)
    func challenge(session: NativeVoiceConsumerSession, installationId: UUID,
                   generation: NativeVoiceEnrollmentGeneration,
                   done: @escaping (NativeVoiceEnrollmentChallenge?) -> Void)
    func register(session: NativeVoiceConsumerSession, installationId: UUID,
                  generation: NativeVoiceEnrollmentGeneration, registration: NativeVoiceEnrollmentRegistration,
                  done: @escaping (Date?) -> Void)
    // Revoke precisely the prior generation, never a replacement installation.
    func revoke(session: NativeVoiceConsumerSession, installationId: UUID,
                generation: NativeVoiceEnrollmentGeneration)
}

/// Private flight state machine. Keep all credentials and PushKit tokens in
/// native memory. No automatic enrollment/reregistration across process death.
final class NativeVoiceEnrollment {
    private let key: NativeVoiceInstallationKey
    private let edge: NativeVoiceEnrollmentEdge
    private let session: () -> NativeVoiceConsumerSession?
    private let coordinatorReady: () -> Bool
    private let endLocalSeat: () -> Void
    private var generation: NativeVoiceEnrollmentGeneration?
    private var owner: NativeVoiceConsumerSession?
    private var epoch = UUID()
    private var token: Data?
    private var acknowledgedToken: Data?
    private var registrationExpiry: Date?
    private var busy = false
    private var expires: DispatchWorkItem?

    init(key: NativeVoiceInstallationKey, edge: NativeVoiceEnrollmentEdge,
         session: @escaping () -> NativeVoiceConsumerSession?, coordinatorReady: @escaping () -> Bool,
         endLocalSeat: @escaping () -> Void) {
        self.key = key
        self.edge = edge
        self.session = session
        self.coordinatorReady = coordinatorReady
        self.endLocalSeat = endLocalSeat
    }

    /// An explicit one-use private enrollment voucher, entered natively.
    /// Caller must first confirm the displayed installation ID/SPKI pin was approved.
    func exchange(bootstrap: String) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard !busy, generation == nil, coordinatorReady(), let consumer = session(),
              consumer.expiresAt > Date(), Self.identifier(bootstrap) else { return }
        let attempt = epoch
        let requestedAt = Date()
        busy = true
        let edge = self.edge
        let installationId = key.installationId
        edge.exchange(session: consumer, installationId: installationId, bootstrap: bootstrap) { [weak self, weak edge] result in
            DispatchQueue.main.async {
                guard let self, attempt == self.epoch, self.sameIdentity(consumer) else {
                    if let result, Self.identifier(result.nativeToken) {
                        edge?.revoke(session: consumer, installationId: installationId, generation: result)
                    }
                    return
                }
                self.busy = false
                guard let result, Self.identifier(result.nativeToken), result.expiresAt > Date(),
                      result.expiresAt <= requestedAt.addingTimeInterval(605) else {
                    if let result, Self.identifier(result.nativeToken) {
                        edge?.revoke(session: consumer, installationId: installationId, generation: result)
                    }
                    return
                }
                self.owner = consumer
                self.generation = result
                let deadline = DispatchWorkItem { [weak self] in self?.invalidate() }
                self.expires = deadline
                DispatchQueue.main.asyncAfter(deadline: .now() + result.expiresAt.timeIntervalSinceNow, execute: deadline)
                self.registerIfReady()
            }
        }
    }

    func updateToken(_ value: Data?) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let value, (16...128).contains(value.count) else { invalidate(); return }
        if value != token && acknowledgedToken != nil { endLocalSeat() }
        token = value
        registerIfReady()
    }

    /// Session-owner hooks call this synchronously whenever trusted native identity
    /// or the private coordinator changes; no polling or web signals are trusted.
    func reconcileContext() {
        dispatchPrecondition(condition: .onQueue(.main))
        if let owner, !sameIdentity(owner) { invalidate(); return }
        registerIfReady()
    }

    func currentGrant() -> NativeVoiceWireRouter.Grant? {
        dispatchPrecondition(condition: .onQueue(.main))
        if let owner, !sameIdentity(owner) { invalidate(); return nil }
        guard let (current, generation, token) = ready(), acknowledgedToken == token,
              let expiry = registrationExpiry, expiry > Date() else { return nil }
        let attempt = epoch
        return .init(bearer: current.bearer, pilot: generation.nativeToken, installation: key.installationId,
                     expiry: min(current.expiresAt, generation.expiresAt, expiry)) { [weak self] message in
            guard let self, self.epoch == attempt, let (_, _, readyToken) = self.ready(),
                  self.acknowledgedToken == readyToken, self.registrationExpiry.map({ $0 > Date() }) == true else { return nil }
            return self.key.sign(message)
        }
    }

    /// Run on native sign-out/session replacement, token invalidation or explicit revoke.
    /// Local use stops immediately even if the authenticated network request fails.
    func invalidate() {
        dispatchPrecondition(condition: .onQueue(.main))
        let previous = generation
        let previousOwner = owner
        let activeOrEnrolling = busy || generation != nil
        epoch = UUID()
        expires?.cancel()
        expires = nil
        busy = false
        generation = nil
        owner = nil
        token = nil
        acknowledgedToken = nil
        registrationExpiry = nil
        if activeOrEnrolling { endLocalSeat() }
        if let previous, let previousOwner {
            edge.revoke(session: previousOwner, installationId: key.installationId, generation: previous)
        }
    }

    private func sameIdentity(_ previous: NativeVoiceConsumerSession) -> Bool {
        guard coordinatorReady(), let current = session(), current.expiresAt > Date() else { return false }
        return current.actorId == previous.actorId && current.sessionId == previous.sessionId
    }

    private func ready() -> (NativeVoiceConsumerSession, NativeVoiceEnrollmentGeneration, Data)? {
        guard let owner, sameIdentity(owner), let current = session(),
              let generation, generation.expiresAt > Date(), let token else { return nil }
        return (current, generation, token)
    }

    private func registerIfReady() {
        guard !busy, let (current, generation, token) = ready(),
              acknowledgedToken != token || registrationExpiry.map({ $0 <= Date() }) != false else { return }
        let attempt = epoch
        busy = true
        edge.challenge(session: current, installationId: key.installationId, generation: generation) { [weak self] response in
            DispatchQueue.main.async {
                guard let self, self.epoch == attempt else { return }
                guard let (current, generation, latest) = self.ready() else { self.invalidate(); return }
                guard latest == token else { self.busy = false; self.registerIfReady(); return }
                guard let response, response.challenge.count == 32, response.expiresAt > Date(),
                      response.expiresAt.timeIntervalSinceNow <= 60 else { self.invalidate(); return }
                let challengeId = response.challengeId.uuidString.lowercased()
                let tokenHex = token.map { String(format: "%02x", $0) }.joined()
                let bytes = Data(["oyi-native-voip-register-v1", challengeId, Self.base64URL(response.challenge),
                                  self.key.installationId.uuidString.lowercased(), tokenHex].joined(separator: "\n").utf8)
                guard let signature = self.key.sign(bytes) else { self.invalidate(); return }
                let registration = NativeVoiceEnrollmentRegistration(challengeId: response.challengeId,
                    publicKeySPKI: Self.base64URL(self.key.publicKeySPKI), signature: Self.base64URL(signature), token: tokenHex)
                self.edge.register(session: current, installationId: self.key.installationId, generation: generation,
                                   registration: registration) { [weak self] expiry in
                    DispatchQueue.main.async {
                        guard let self, self.epoch == attempt else { return }
                        guard let (_, generation, latest) = self.ready(), let expiry, expiry > Date(),
                              expiry <= generation.expiresAt else { self.invalidate(); return }
                        self.busy = false
                        self.acknowledgedToken = token
                        self.registrationExpiry = expiry
                        if latest != token { self.registerIfReady() }
                    }
                }
            }
        }
    }

    private static func base64URL(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "=", with: "")
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
    }

    private static func identifier(_ value: String) -> Bool {
        (32...128).contains(value.utf8.count) && value.utf8.allSatisfy {
            (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 95 || $0 == 45
        }
    }
}
