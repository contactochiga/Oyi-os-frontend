import Foundation
import Security

/// Only this scoped opaque revoke-only capability can survive ordinary logout.
/// No actor/home, session bearer, enrollment credential, PushKit token or renewal
/// credential is serialized by the recovery queue.
struct NativeProductionVoiceRevocationReceipt: Codable, Equatable {
    let installation: UUID
    let expiresAt: Date
    let secret: String
}

struct NativeProductionVoiceDeliveryLease: Codable, Equatable {
    let receipt: NativeProductionVoiceRevocationReceipt
    let renewalCredential: String
}

@MainActor protocol NativeProductionVoiceRecoveryStore {
    func read() throws -> [NativeProductionVoiceRevocationReceipt]
    func save(_ records: [NativeProductionVoiceRevocationReceipt]) throws
}

@MainActor final class NativeProductionVoiceRecoveryKeychain: NativeProductionVoiceRecoveryStore {
    private var locator: [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.ochiga.oyios.native-voice.production.recovery",
         kSecAttrAccount as String:"scoped-revocation-v1",kSecAttrSynchronizable as String:false]
    }
    func read() throws -> [NativeProductionVoiceRevocationReceipt] {
        var request=locator;request[kSecReturnData as String]=true;request[kSecMatchLimit as String]=kSecMatchLimitOne
        var value:CFTypeRef?
        let status=SecItemCopyMatching(request as CFDictionary,&value)
        if status==errSecItemNotFound {return []}
        guard status==errSecSuccess,let bytes=value as? Data,bytes.count<=4096 else {throw NativeVoiceWireFailure.state}
        return try JSONDecoder().decode([NativeProductionVoiceRevocationReceipt].self,from:bytes)
    }
    func save(_ records:[NativeProductionVoiceRevocationReceipt]) throws {
        if records.isEmpty {
            let status=SecItemDelete(locator as CFDictionary)
            guard status==errSecSuccess||status==errSecItemNotFound else {throw NativeVoiceWireFailure.state}
            return
        }
        let data=try JSONEncoder().encode(records)
        let update=[kSecValueData as String:data]
        var row=locator.merging(update){_,v in v};row[kSecAttrAccessible as String]=kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status=SecItemAdd(row as CFDictionary,nil)
        guard status==errSecSuccess||(status==errSecDuplicateItem&&SecItemUpdate(locator as CFDictionary,update as CFDictionary)==errSecSuccess)
        else {throw NativeVoiceWireFailure.state}
    }
}

@MainActor final class NativeProductionVoiceRevocationRecovery {
    private let store: NativeProductionVoiceRecoveryStore
    private let revoke: (NativeProductionVoiceRevocationReceipt) async -> Bool
    private let now: () -> Date
    private var draining=false

    init(store: NativeProductionVoiceRecoveryStore,now: @escaping () -> Date = Date.init,
         revoke: @escaping (NativeProductionVoiceRevocationReceipt) async -> Bool) {
        self.store=store;self.now=now;self.revoke=revoke
    }
    private func live(_ receipt: NativeProductionVoiceRevocationReceipt) -> Bool {
        NativeVoiceWireCodec.canonical32(receipt.secret) && receipt.expiresAt>now() && receipt.expiresAt.timeIntervalSince(now())<=86_400
    }

    /// Call after immediate local teardown, with no general credentials. The
    /// caller may attempt a bounded online drain; offline the exact receipt is
    /// harmless beyond the ≤24 hour server delivery window.
    func keep(_ receipt: NativeProductionVoiceRevocationReceipt) {
        guard live(receipt),var rows=try? store.read().filter(live) else {return}
        guard !rows.contains(where:{$0.secret==receipt.secret}) else {return}
        rows.append(receipt)
        try? store.save(Array(rows.suffix(8)))
    }
    func drainWhenOnline() async {
        guard !draining,let snapshot=try? store.read() else {return}
        draining=true
        defer {draining=false}
        for item in snapshot.prefix(8) {
            let remove: Bool
            if live(item) {remove=await revoke(item)} else {remove=true}
            if remove,let current=try? store.read() {
                // Reload after awaiting: never clear a new generation's receipt.
                try? store.save(current.filter{$0 != item})
            }
        }
    }
}
