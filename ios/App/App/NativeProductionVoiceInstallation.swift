import CryptoKit
import Foundation
import Security

/// Device-only production proof key. Production server enrollment also verifies
/// App Attest and current exact installation/scope independently.
protocol NativeVoiceInstallationKey {
    var installationId: UUID { get }
    var publicKeySPKI: Data { get }
    func sign(_ message: Data) -> Data?
}

final class SecureEnclaveVoiceInstallation: NativeVoiceInstallationKey {
    private struct Record: Codable { let id: UUID; let wrappedKey: Data }
    enum Failure: Error { case unavailable, invalidRecord, keychain(OSStatus) }
    enum Purpose { case production }
    private static func locator(_ purpose: Purpose) -> [String: Any] { [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.ochiga.oyios.native-voice.production",
        kSecAttrAccount as String: "pinned-installation-v1",
        kSecAttrSynchronizable as String: false
    ] }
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

    /// Used only by the native production enrollment canary.
    /// System restore, inaccessible Keychain or damaged records never rotate a pin.
    static func loadOrCreate(allowCreate: Bool = false, purpose: Purpose = .production) throws -> SecureEnclaveVoiceInstallation {
        let locator = locator(purpose)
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
        if inserted == errSecDuplicateItem { return try loadOrCreate(purpose:purpose) }
        guard inserted == errSecSuccess else { throw Failure.keychain(inserted) }
        return try .init(record: record)
    }

    func sign(_ message: Data) -> Data? { try? key.signature(for: message).derRepresentation }
}
