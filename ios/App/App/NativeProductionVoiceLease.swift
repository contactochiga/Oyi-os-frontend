import Foundation
import Security

struct NativeProductionVoiceReceiveAuthority: Equatable {
    let scope: ProductionVoiceSession
    let leaseExpiresAt: Date

    /// A renewed bounded lease may outlive the original signaling socket, but
    /// never changes its installation/scope or revives its own deadline.
    func retains(_ earlier:Self) -> Bool {scope==earlier.scope && leaseExpiresAt>=earlier.leaseExpiresAt}
}

/// Only native Keychain holds the opaque renewable lease plus its exact scope.
struct NativeProductionVoiceLeaseRecord: Codable, Equatable {
    private let actor:UUID
    private let session:UUID
    private let estate:UUID
    private let home:UUID
    private let scopeExpiry:Date
    let lease:NativeProductionVoiceDeliveryLease
    var scope:ProductionVoiceSession {.init(actor:actor,session:session,installation:lease.receipt.installation,
        estate:estate,home:home,surface:.consumer,expiresAt:scopeExpiry)}
    init(scope:ProductionVoiceSession,lease:NativeProductionVoiceDeliveryLease) {
        actor=scope.actor;session=scope.session;estate=scope.estate;home=scope.home;scopeExpiry=scope.expiresAt;self.lease=lease
    }
}

@MainActor protocol NativeProductionVoiceLeaseStore {
    func read() throws -> NativeProductionVoiceLeaseRecord?
    func replace(_ record:NativeProductionVoiceLeaseRecord?) throws
}

@MainActor final class NativeProductionVoiceLeaseKeychain:NativeProductionVoiceLeaseStore {
    private let locator:[String:Any]=[kSecClass as String:kSecClassGenericPassword,
        kSecAttrService as String:"com.ochiga.oyios.native-voice.production.lease",
        kSecAttrAccount as String:"current-delivery-lease-v1",kSecAttrSynchronizable as String:false]
    // Nonsensitive local teardown fence: written before deleting Keychain
    // data; private Swift never transfers this or the credential to WK.
    private let enabledKey="oyi.production.voice.lease.local-authority"
    func read() throws -> NativeProductionVoiceLeaseRecord? {
        guard UserDefaults.standard.bool(forKey:enabledKey) else {return nil}
        var query=locator;query[kSecReturnData as String]=true;query[kSecMatchLimit as String]=kSecMatchLimitOne
        var result:CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&result)
        if status==errSecItemNotFound {return nil}
        guard status==errSecSuccess,let data=result as? Data,data.count<=4096 else {throw NativeVoiceWireFailure.state}
        return try JSONDecoder().decode(NativeProductionVoiceLeaseRecord.self,from:data)
    }
    func replace(_ record:NativeProductionVoiceLeaseRecord?) throws {
        guard let record else {
            UserDefaults.standard.removeObject(forKey:enabledKey)
            let status=SecItemDelete(locator as CFDictionary)
            guard status==errSecSuccess||status==errSecItemNotFound else {throw NativeVoiceWireFailure.state}
            return
        }
        let data=try JSONEncoder().encode(record),update=[kSecValueData as String:data]
        var attrs=locator.merging(update){_,v in v};attrs[kSecAttrAccessible as String]=kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status=SecItemAdd(attrs as CFDictionary,nil)
        guard status==errSecSuccess||(status==errSecDuplicateItem&&SecItemUpdate(locator as CFDictionary,update as CFDictionary)==errSecSuccess)
        else {throw NativeVoiceWireFailure.state}
        UserDefaults.standard.set(true,forKey:enabledKey)
    }
}

@available(iOS 15.0, *)
@MainActor final class NativeProductionVoiceLeaseOwner {
    private let store:NativeProductionVoiceLeaseStore
    private let keyStore:NativeProductionAttestKeyStore
    private let apple:NativeProductionAppleProof
    private let edge:NativeProductionVoiceHTTP
    private let key:()->NativeVoiceInstallationKey?
    private let allowed:()->Bool
    private let stopCalls:()->Void
    private let recovery:NativeProductionVoiceRevocationRecovery
    private let now:()->Date
    private var value:NativeProductionVoiceLeaseRecord?
    private var changing=false
    private var epoch=UUID()

    init(store:NativeProductionVoiceLeaseStore,keyStore:NativeProductionAttestKeyStore,apple:NativeProductionAppleProof,
         edge:NativeProductionVoiceHTTP,key:@escaping ()->NativeVoiceInstallationKey?,allowed:@escaping ()->Bool,
         recovery:NativeProductionVoiceRevocationRecovery,stopCalls:@escaping ()->Void,now:@escaping ()->Date=Date.init) {
        self.store=store;self.keyStore=keyStore;self.apple=apple;self.edge=edge;self.key=key;self.allowed=allowed
        self.recovery=recovery;self.stopCalls=stopCalls;self.now=now
    }
    var authority:NativeProductionVoiceReceiveAuthority? {
        guard allowed(),let value,valid(value),value.lease.receipt.expiresAt>now() else {return nil}
        return .init(scope:value.scope,leaseExpiresAt:value.lease.receipt.expiresAt)
    }
    func restoreFromProtectedStorage() {
        guard allowed(),let existing=try? store.read(),valid(existing) else {return}
        value=existing // WSS independently rechecks every proof and server generation
    }
    func accept(_ scope:ProductionVoiceSession,_ lease:NativeProductionVoiceDeliveryLease)->Bool {
        guard allowed(),scope.installation==lease.receipt.installation else {return false}
        let next=NativeProductionVoiceLeaseRecord(scope:scope,lease:lease)
        guard valid(next),lease.receipt.expiresAt>now() else {return false}
        do {
            try store.replace(next)
            epoch=UUID()
            if let prior=value,prior.scope != scope {recovery.keep(prior.lease.receipt)}
            value=next
            return true
        }catch{return false}
    }
    func renewIfNeeded() async {
        guard allowed(),!changing,let value,valid(value),value.lease.receipt.expiresAt.timeIntervalSince(now())<=3_600,
              let device=key(),let appleKey=try? keyStore.load(installation:value.scope.installation),appleKey.serverAttested else {return}
        changing=true;defer{changing=false}
        let prior=epoch
        do {
            let fresh=try await edge.renewLease(value,deviceKey:device,apple:apple,attestKey:appleKey)
            guard prior==epoch,self.value==value,allowed() else {
                if self.value?.scope != value.scope {recovery.keep(fresh.receipt)}
                return
            }
            _=accept(value.scope,fresh)
        }catch{/* No implicit retries, fallback token or logged request. */}
    }
    func signOut() {
        epoch=UUID()
        let prior=value;value=nil
        stopCalls()
        // Local authority is fenced independently of the server or Keychain
        // deletion result. Recovery persists only the narrow receipt.
        try? store.replace(nil)
        if let prior {recovery.keep(prior.lease.receipt)}
    }
    private func valid(_ record:NativeProductionVoiceLeaseRecord)->Bool {
        record.scope.installation==key()?.installationId && record.scope.expiresAt>now() &&
        record.lease.receipt.expiresAt<=record.scope.expiresAt &&
        record.lease.receipt.expiresAt.timeIntervalSince(now())<=86_400 &&
        NativeVoiceWireCodec.canonical32(record.lease.renewalCredential)&&NativeVoiceWireCodec.canonical32(record.lease.receipt.secret)
    }
}
