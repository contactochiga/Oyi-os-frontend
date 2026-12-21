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

/// The only Credential crossing from the signed-in WebView. Short-lived,
/// one-use and pinned server-side to this installation and resident session.
struct NativeVoiceForegroundPermit {
    let permit: String
    let expiresAt: Date
}

struct NativeVoiceEnrollmentGeneration {
    let nativeToken: String
    let nativeActorAssertion: String
    let expiresAt: Date
}

/// Local defense-in-depth for the dedicated assertion returned over trusted
/// HTTPS. This does not verify the server's signature or create authority.
enum NativeVoiceLeaseReceipt {
    static func issuedAt(_ grant: NativeVoiceEnrollmentGeneration, installation: UUID,
                         requestedAt: Date, receivedAt: Date) -> Date? {
        let assertion = grant.nativeActorAssertion
        let skew: TimeInterval = 5
        guard NativeVoiceColdTicket.assertionIsWellFormed(assertion) else { return nil }
        let parts = assertion.split(separator: ".")
        guard parts.count == 3, let payload = decode(parts[1]),
              let obj = (try? JSONSerialization.jsonObject(with: payload)) as? [String: Any],
              obj["iss"] as? String == "oyi-native-voice-sandbox",
              obj["aud"] as? String == "oyi-sandbox-voice-only",
              obj["install"] as? String == installation.uuidString.lowercased(),
              let issuedMs = obj["iatMs"] as? Int64, let expiryMs = obj["expMs"] as? Int64,
              issuedMs > 0, expiryMs > issuedMs, expiryMs - issuedMs <= 600_000 else { return nil }
        let issued = Date(timeIntervalSince1970: Double(issuedMs) / 1000)
        let expiry = Date(timeIntervalSince1970: Double(expiryMs) / 1000)
        guard issued >= requestedAt.addingTimeInterval(-skew), issued <= receivedAt.addingTimeInterval(skew),
              expiry > receivedAt, expiry <= receivedAt.addingTimeInterval(600 + skew),
              abs(expiry.timeIntervalSince(grant.expiresAt)) < 0.0005 else { return nil }
        return issued
    }

    private static func decode(_ value: Substring) -> Data? {
        let padded = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/") +
            String(repeating: "=", count: (4 - value.utf8.count % 4) % 4)
        return Data(base64Encoded: padded)
    }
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
    func exchange(installationId: UUID, bootstrap: String, permit: String, signature: String,
                  done: @escaping (NativeVoiceEnrollmentGeneration?) -> Void)
    func challenge(installationId: UUID,
                   generation: NativeVoiceEnrollmentGeneration,
                   done: @escaping (NativeVoiceEnrollmentChallenge?) -> Void)
    func register(installationId: UUID,
                  generation: NativeVoiceEnrollmentGeneration, registration: NativeVoiceEnrollmentRegistration,
                  done: @escaping (Date?) -> Void)
    // Revoke precisely the prior generation, never a replacement installation.
    func revoke(installationId: UUID,
                generation: NativeVoiceEnrollmentGeneration)
}

enum NativeVoiceEnrollmentPhase: String {
    case session = "Checking your fresh Oyi sign-in…"
    case exchange = "Checking the voucher and this iPhone’s approved pairing…"
    case push = "Voucher accepted. Waiting for the iPhone’s private VoIP registration…"
    case register = "Verifying device registration with Oyi…"
}

/// Private flight state machine. Keep all credentials and PushKit tokens in
/// native memory. No automatic enrollment/reregistration across process death.
final class NativeVoiceEnrollment {
    private let key: NativeVoiceInstallationKey
    private let edge: NativeVoiceEnrollmentEdge
    private let contextEpoch: () -> UUID?
    private let requestPermit: (UUID, @escaping (NativeVoiceForegroundPermit?) -> Void) -> Void
    private let coordinatorReady: () -> Bool
    private let endLocalSeat: () -> Void
    private let recovery: NativeVoiceColdRecovery?
    private var generation: NativeVoiceEnrollmentGeneration?
    private var owner: UUID?
    private var epoch = UUID()
    private var token: Data?
    private var acknowledgedToken: Data?
    private var registrationExpiry: Date?
    private var exchangeStarted: Date?
    private var busy = false
    private var expires: DispatchWorkItem?
    private var onExchangeVerified: (() -> Void)?
    private var progress: ((NativeVoiceEnrollmentPhase) -> Void)?
    private var completion: ((Bool) -> Void)?
    private var enrollmentTimeout: DispatchWorkItem?

    init(key: NativeVoiceInstallationKey, edge: NativeVoiceEnrollmentEdge,
         contextEpoch: @escaping () -> UUID?, coordinatorReady: @escaping () -> Bool,
         requestPermit: @escaping (UUID, @escaping (NativeVoiceForegroundPermit?) -> Void) -> Void,
         endLocalSeat: @escaping () -> Void, recovery: NativeVoiceColdRecovery? = nil) {
        self.key = key
        self.edge = edge
        self.contextEpoch = contextEpoch
        self.requestPermit = requestPermit
        self.coordinatorReady = coordinatorReady
        self.endLocalSeat = endLocalSeat
        self.recovery = recovery
    }

    /// An explicit one-use private enrollment voucher, entered natively.
    /// Caller must first confirm the displayed installation ID/SPKI pin was approved.
    func exchange(bootstrap: String, onExchangeVerified: (() -> Void)? = nil, progress: ((NativeVoiceEnrollmentPhase) -> Void)? = nil, done: ((Bool) -> Void)? = nil) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard !busy, generation == nil, coordinatorReady(), let consumer = contextEpoch(),
              Self.identifier(bootstrap) else { done?(false); return }
        self.onExchangeVerified = onExchangeVerified
        self.progress = progress
        progress?(.session)
        completion = done
        let attempt = epoch
        busy = true
        let timeout = DispatchWorkItem { [weak self] in
            guard let self, self.epoch == attempt, self.completion != nil else { return }
            self.invalidate()
        }
        enrollmentTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 25, execute: timeout)
        let installationId = key.installationId
        requestPermit(installationId) { [weak self] reply in
            DispatchQueue.main.async {
                guard let self, attempt == self.epoch else { return }
                guard self.sameIdentity(consumer), let reply, Self.permitIsValid(reply),
                      let proof = self.makeExchangeProof(permit: reply.permit, bootstrap: bootstrap) else {
                    self.busy = false
                    self.finishEnrollment(false)
                    return
                }
                self.progress?(.exchange)
                self.sendExchange(installationId: installationId, bootstrap: bootstrap,
                                  permit: reply.permit, proof: proof, owner: consumer, attempt: attempt)
            }
        }
    }

    private static func permitIsValid(_ reply: NativeVoiceForegroundPermit) -> Bool {
        reply.expiresAt > Date() && reply.expiresAt.timeIntervalSinceNow <= 60 &&
        reply.permit.utf8.count == 43 && reply.permit.last.map({ "AEIMQUYcgkosw048".contains($0) }) == true &&
        Self.identifier(reply.permit)
    }

    private func makeExchangeProof(permit: String, bootstrap: String) -> String? {
        let exact = Data(["oyi-native-voip-exchange-v1", permit, key.installationId.uuidString.lowercased(), bootstrap]
            .joined(separator: "\n").utf8)
        return key.sign(exact).map(Self.base64URL)
    }

    private func sendExchange(installationId: UUID, bootstrap: String, permit: String, proof: String,
                              owner consumer: UUID, attempt: UUID) {
        let edge = self.edge
        let requestedAt = Date()
        edge.exchange(installationId: installationId, bootstrap: bootstrap, permit: permit, signature: proof) { [weak self, weak edge] result in
            DispatchQueue.main.async {
                guard let self, attempt == self.epoch, self.sameIdentity(consumer) else {
                    if let result, Self.identifier(result.nativeToken) {
                        edge?.revoke(installationId: installationId, generation: result)
                    }
                    return
                }
                self.busy = false
                guard let result, Self.identifier(result.nativeToken),
                      let issuedAt = NativeVoiceLeaseReceipt.issuedAt(result, installation: installationId,
                          requestedAt: requestedAt, receivedAt: Date()) else {
                    if let result, Self.identifier(result.nativeToken) {
                        edge?.revoke(installationId: installationId, generation: result)
                    }
                    self.finishEnrollment(false)
                    return
                }
                self.exchangeStarted = issuedAt
                self.owner = consumer
                self.generation = result
                let deadline = DispatchWorkItem { [weak self] in self?.invalidate() }
                self.expires = deadline
                DispatchQueue.main.asyncAfter(deadline: .now() + result.expiresAt.timeIntervalSinceNow, execute: deadline)
                self.progress?(.push)
                let verified = self.onExchangeVerified
                self.onExchangeVerified = nil
                verified?()
                self.registerIfReady()
            }
        }
    }

    func updateToken(_ value: Data?) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let value, (16...128).contains(value.count) else { invalidate(); return }
        if value != token && acknowledgedToken != nil {
            do { try recovery?.revokeLocal() } catch { invalidate(); return }
            endLocalSeat()
        }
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
        guard let (generation, token) = ready(), acknowledgedToken == token,
              let expiry = registrationExpiry, expiry > Date() else { return nil }
        let attempt = epoch
        return .init(bearer: generation.nativeActorAssertion, pilot: generation.nativeToken, installation: key.installationId,
                     expiry: min(generation.expiresAt, expiry)) { [weak self] message in
            guard let self, self.epoch == attempt, let (_, readyToken) = self.ready(),
                  self.acknowledgedToken == readyToken, self.registrationExpiry.map({ $0 > Date() }) == true else { return nil }
            return self.key.sign(message)
        }
    }

    /// Run on native sign-out/session replacement, token invalidation or explicit revoke.
    /// Local use stops immediately even if the authenticated network request fails.
    func invalidate(requestRemote: Bool = true) {
        dispatchPrecondition(condition: .onQueue(.main))
        finishEnrollment(false)
        let cold = recovery?.recoverForRevalidation()
        let previous = generation ?? cold.map {
            NativeVoiceEnrollmentGeneration(nativeToken: $0.token, nativeActorAssertion: $0.nativeActorAssertion,
                                            expiresAt: $0.expiresAt)
        }
        let activeOrEnrolling = busy || previous != nil
        epoch = UUID()
        expires?.cancel()
        expires = nil
        busy = false
        generation = nil
        owner = nil
        token = nil
        acknowledgedToken = nil
        registrationExpiry = nil
        exchangeStarted = nil
        // Even if local deletion fails, the matching server generation is revoked.
        try? recovery?.revokeLocal()
        if activeOrEnrolling { endLocalSeat() }
        if requestRemote, let previous {
            edge.revoke(installationId: key.installationId, generation: previous)
        }
    }

    private func sameIdentity(_ previous: UUID) -> Bool {
        coordinatorReady() && contextEpoch() == previous
    }

    private func ready() -> (NativeVoiceEnrollmentGeneration, Data)? {
        guard let owner, sameIdentity(owner),
              let generation, generation.expiresAt > Date(), let token else { return nil }
        return (generation, token)
    }

    private func registerIfReady() {
        guard !busy, let (generation, token) = ready(),
              acknowledgedToken != token || registrationExpiry.map({ $0 <= Date() }) != false else { return }
        let attempt = epoch
        busy = true
        progress?(.register)
        edge.challenge(installationId: key.installationId, generation: generation) { [weak self] response in
            DispatchQueue.main.async {
                guard let self, self.epoch == attempt else { return }
                guard let (generation, latest) = self.ready() else { self.invalidate(); return }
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
                self.edge.register(installationId: self.key.installationId, generation: generation,
                                   registration: registration) { [weak self] expiry in
                    DispatchQueue.main.async {
                        guard let self, self.epoch == attempt else { return }
                        guard let (generation, latest) = self.ready(), let expiry, expiry > Date(),
                              expiry <= generation.expiresAt else { self.invalidate(); return }
                        self.busy = false
                        self.acknowledgedToken = token
                        self.registrationExpiry = expiry
                        if latest != token { self.registerIfReady(); return }
                        if let recovery = self.recovery, let issuedAt = self.exchangeStarted {
                            do {
                                try recovery.installFromEnrollment(pilotToken: generation.nativeToken,
                                    nativeActorAssertion: generation.nativeActorAssertion,
                                    issuedAt: issuedAt, expiresAt: expiry)
                            } catch { self.invalidate(); return }
                        }
                        self.finishEnrollment(true)
                    }
                }
            }
        }
    }

    private func finishEnrollment(_ verified: Bool) {
        enrollmentTimeout?.cancel()
        enrollmentTimeout = nil
        onExchangeVerified = nil
        progress = nil
        let notify = completion
        completion = nil
        notify?(verified)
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

/// Narrow native-only recovery credentials. The server issuer must pin them
/// to the Secure Enclave key and original *revocable* Consumer session, cap
/// TTL, and verify a fresh signature before socket bind. Never store an app
/// bearer, refresh token, room target, APNs token or voucher here.
struct NativeVoiceColdTicket: Codable {
    let token: String
    let nativeActorAssertion: String
    let installationId: UUID
    let keyFingerprint: String
    let issuedAt: Date
    let expiresAt: Date

    // Syntax only. This is not an offline signature or audience check; the
    // native-only server issuer and admission verifier own both.
    static func assertionIsWellFormed(_ value: String) -> Bool {
        (32...2048).contains(value.utf8.count) && value.utf8.allSatisfy {
            (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 95 || $0 == 45 || $0 == 46
        }
    }

    func isUsable(installationId: UUID, keyFingerprint: String, now: Date) -> Bool {
        self.installationId == installationId &&
            self.keyFingerprint == keyFingerprint &&
            keyFingerprint.utf8.count == 64 &&
            keyFingerprint.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) &&
            Self.assertionIsWellFormed(nativeActorAssertion) &&
            token.utf8.count == 43 &&
            token.last.map({ "AEIMQUYcgkosw048".contains($0) }) == true &&
            token.utf8.allSatisfy {
                (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 95 || $0 == 45
            } &&
            issuedAt <= now && now < expiresAt &&
            expiresAt.timeIntervalSince(issuedAt) <= 600
    }
}

protocol NativeVoiceColdTicketStorage {
    func load() throws -> NativeVoiceColdTicket?
    func save(_ ticket: NativeVoiceColdTicket) throws
    func remove() throws
}

struct NativeVoiceColdKeychain: NativeVoiceColdTicketStorage {
    private let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.ochiga.oyios.native-voice.sandbox",
        kSecAttrAccount as String: "short-native-recovery-v1",
        kSecAttrSynchronizable as String: false
    ]

    func load() throws -> NativeVoiceColdTicket? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var value: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &value)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw SecureEnclaveVoiceInstallation.Failure.keychain(status) }
        guard let data = value as? Data else { throw SecureEnclaveVoiceInstallation.Failure.invalidRecord }
        return try JSONDecoder().decode(NativeVoiceColdTicket.self, from: data)
    }

    func save(_ ticket: NativeVoiceColdTicket) throws {
        let data = try JSONEncoder().encode(ticket)
        let replacement = [kSecValueData as String: data]
        let status = SecItemUpdate(query as CFDictionary, replacement as CFDictionary)
        if status == errSecSuccess { return }
        guard status == errSecItemNotFound else { throw SecureEnclaveVoiceInstallation.Failure.keychain(status) }
        var item = query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        item[kSecValueData as String] = data
        let added = SecItemAdd(item as CFDictionary, nil)
        guard added == errSecSuccess else { throw SecureEnclaveVoiceInstallation.Failure.keychain(added) }
    }

    func remove() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw SecureEnclaveVoiceInstallation.Failure.keychain(status)
        }
    }
}

/// Safe local gate; the result still has no application or socket authority.
/// A future native router may use it only to request signed server revalidation.
final class NativeVoiceColdRecovery {
    private let storage: NativeVoiceColdTicketStorage
    private let installationId: UUID
    private let keyFingerprint: String
    private var locallyRevoked = false

    init(storage: NativeVoiceColdTicketStorage, installationId: UUID, keyFingerprint: String) {
        self.storage = storage
        self.installationId = installationId
        self.keyFingerprint = keyFingerprint
    }

    func installFromEnrollment(pilotToken: String, nativeActorAssertion: String, issuedAt: Date, expiresAt: Date,
                               at now: Date = Date()) throws {
        let ticket = NativeVoiceColdTicket(token: pilotToken, nativeActorAssertion: nativeActorAssertion,
                                          installationId: installationId, keyFingerprint: keyFingerprint,
                                          issuedAt: issuedAt, expiresAt: expiresAt)
        try installFromEnrollment(ticket, at: now)
    }

    func installFromEnrollment(_ ticket: NativeVoiceColdTicket, at now: Date = Date()) throws {
        guard ticket.isUsable(installationId: installationId, keyFingerprint: keyFingerprint, now: now) else {
            throw RecoveryFailure.unusable
        }
        try storage.save(ticket)
        locallyRevoked = false
    }

    func recoverForRevalidation(at now: Date = Date()) -> NativeVoiceColdTicket? {
        guard !locallyRevoked, let ticket = try? storage.load(),
              ticket.isUsable(installationId: installationId, keyFingerprint: keyFingerprint, now: now) else { return nil }
        return ticket
    }

    /// The server revalidates this scope-bound credential and fresh signature
    /// before assigning a seat. A local Keychain read never proves server authority.
    func socketGrant(key: NativeVoiceInstallationKey) -> NativeVoiceWireRouter.Grant? {
        let actualPin = SHA256.hash(data: key.publicKeySPKI).map { String(format: "%02x", $0) }.joined()
        guard key.installationId == installationId, actualPin == keyFingerprint,
              let ticket = recoverForRevalidation() else { return nil }
        return .init(bearer: ticket.nativeActorAssertion, pilot: ticket.token, installation: installationId,
                     expiry: ticket.expiresAt) { [weak self] message in
            guard let current = self?.recoverForRevalidation(), current.token == ticket.token,
                  current.nativeActorAssertion == ticket.nativeActorAssertion else { return nil }
            return key.sign(message)
        }
    }

    /// Block immediately in this process even if iOS reports the Keychain locked.
    /// The caller must also revoke server-side; deleting local state is not proof
    /// that a restarted app no longer carries the ticket.
    func revokeLocal() throws {
        locallyRevoked = true
        try storage.remove()
    }

    enum RecoveryFailure: Error { case unusable }
}
