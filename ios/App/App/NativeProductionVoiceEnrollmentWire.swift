import CryptoKit
#if os(iOS)
import DeviceCheck
#endif
import Foundation
import Security

/// These values come only from a future trusted native login/credential owner.
/// Do not construct them from a WebView message, decoded unverified claims or APS.
struct NativeVoiceEnrollmentPrincipal {
    let scope: ProductionVoiceSession
    let credential: String
    let credentialExpiry: Date
    let deviceKey: NativeVoiceInstallationKey
}

enum NativeVoiceWireFailure: Error { case denied, unsupported, state }

enum NativeVoiceWireCodec {
    static func uuid(_ value: UUID) -> String { value.uuidString.lowercased() }
    static func hex(_ value: Data) -> String { value.map { String(format:"%02x",$0) }.joined() }
    static func digest(_ value: Data) -> String { hex(Data(SHA256.hash(data:value))) }
    static func b64url(_ value: Data) -> String {
        value.base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
    }

    static func nonce() throws -> String {
        var bytes=[UInt8](repeating:0,count:32)
        let count=bytes.count
        guard SecRandomCopyBytes(kSecRandomDefault,count,&bytes)==errSecSuccess else {throw NativeVoiceWireFailure.state}
        return b64url(Data(bytes))
    }
    static func canonical32(_ value: String) -> Bool {
        guard value.utf8.count==43,
              let decoded=Data(base64Encoded:value.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")+"="),
              decoded.count==32 else {return false}
        return value==b64url(decoded)
    }
    static func exactDate(_ value: String) -> Date? {
        guard value.hasSuffix("Z") else {return nil}
        let iso=ISO8601DateFormatter();iso.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        return iso.date(from:value) ?? ISO8601DateFormatter().date(from:value)
    }
    static func strictUUID(_ value: Any?) -> UUID? {
        guard let raw=value as? String,let id=UUID(uuidString:raw),raw==uuid(id) else {return nil}
        return id
    }

    static func transcript(_ scope: ProductionVoiceSession, _ id: UUID, _ challenge: String, _ tokenHex: String) -> Data {
        Data(["oyi-production-voice-install-v1",uuid(id),challenge,uuid(scope.installation),uuid(scope.actor),
              uuid(scope.session),uuid(scope.estate),uuid(scope.home),"consumer",digest(Data(tokenHex.utf8))].joined(separator:"\n").utf8)
    }

    static func attestHash(transcript: Data, spki: Data) -> Data {
        Data(SHA256.hash(data:Data("oyi-app-attest-install-v1\n\(digest(transcript))\n\(digest(spki))".utf8)))
    }
}

private final class NativeVoiceEnrollmentNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@available(iOS 15.0, *)
@MainActor final class NativeProductionVoiceHTTP {
    private let endpoint: URL
    private let session: URLSession
    private let now: () -> Date
    private let transmit: ((URLRequest) async throws -> (Data, URLResponse))?

    init?(endpoint: URL, allowedHost: String, now: @escaping () -> Date = Date.init,
          transmit: ((URLRequest) async throws -> (Data, URLResponse))? = nil) {
        guard let url=URLComponents(url:endpoint,resolvingAgainstBaseURL:false),
              url.scheme=="https", url.host==allowedHost, !allowedHost.isEmpty, url.port==nil,
              url.user==nil,url.password==nil,url.query==nil,url.fragment==nil,
              url.percentEncodedPath.isEmpty else { return nil }
        self.endpoint=endpoint; self.now=now; self.transmit=transmit
        let config=URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies=false
        config.httpCookieStorage=nil
        config.urlCredentialStorage=nil
        config.urlCache=nil
        config.timeoutIntervalForRequest=10
        self.session=URLSession(configuration:config,delegate:NativeVoiceEnrollmentNoRedirect(),delegateQueue:nil)
    }

    struct Permit {
        let id: UUID
        let secret: String
        let expiresAt: Date
    }
    struct ExpectedScope: Equatable {
        let actor: UUID
        let estate: UUID
        let home: UUID
    }

    func consume(_ permit: Permit,nonce: String,key: NativeVoiceInstallationKey,expected: ExpectedScope) async throws -> NativeVoiceEnrollmentPrincipal {
        let codec=NativeVoiceWireCodec.self
        let install=codec.uuid(key.installationId)
        guard permit.expiresAt>now(),codec.canonical32(nonce),codec.canonical32(permit.secret),key.publicKeySPKI.count==91 else {throw NativeVoiceWireFailure.denied}
        let id=codec.uuid(permit.id)
        let transcript=Data(["oyi-production-voice-permit-consume-v1",id,permit.secret,install,nonce,codec.digest(key.publicKeySPKI)].joined(separator:"\n").utf8)
        guard let signature=key.sign(transcript),(8...72).contains(signature.count) else {throw NativeVoiceWireFailure.denied}
        let url=endpoint.appendingPathComponent("auth/voice/production/permit/consume")
        var request=URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:10)
        request.httpMethod="POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.httpBody=try JSONSerialization.data(withJSONObject:[
            "permitId":id,"permit":permit.secret,"installationId":install,"nonce":nonce,"signature":codec.b64url(signature)
        ])
        let result=try await read(request)
        guard Set(result.keys)==["credential","scope","expiresAt"],let credential=result["credential"] as? String,codec.canonical32(credential),
              let rawExpiry=result["expiresAt"] as? String,let expiry=codec.exactDate(rawExpiry),expiry>now(),expiry.timeIntervalSince(now())<=300,
              let raw=result["scope"] as? [String:Any],Set(raw.keys)==["actorId","estateId","homeId","installationId","sessionId","surface","expires"],
              let actor=codec.strictUUID(raw["actorId"]),actor==expected.actor,
              let estate=codec.strictUUID(raw["estateId"]),estate==expected.estate,
              let home=codec.strictUUID(raw["homeId"]),home==expected.home,
              let session=codec.strictUUID(raw["sessionId"]),codec.strictUUID(raw["installationId"])==key.installationId,
              raw["surface"] as? String=="consumer",let ms=raw["expires"] as? Int64 else {throw NativeVoiceWireFailure.denied}
        let scopeExpiry=Date(timeIntervalSince1970:Double(ms)/1000)
        guard scopeExpiry>=expiry,scopeExpiry.timeIntervalSince(now())<=31*86_400 else {throw NativeVoiceWireFailure.denied}
        return .init(scope:.init(actor:actor,session:session,installation:key.installationId,estate:estate,home:home,
                                  surface:.consumer,expiresAt:scopeExpiry),credential:credential,credentialExpiry:expiry,deviceKey:key)
    }

    struct Challenge {
        let id: UUID
        let value: String
        let expires: Date
    }
    struct Attestation {
        let keyID: String
        let object: Data
        let initial: Bool
    }

    func challenge(_ principal: NativeVoiceEnrollmentPrincipal) async throws -> Challenge {
        let result=try await post(principal,"challenge",[:])
        guard Set(result.keys)==["challengeId","challenge","expiresAt"],
              let raw=result["challengeId"] as? String,let id=UUID(uuidString:raw),raw==NativeVoiceWireCodec.uuid(id),
              let challenge=result["challenge"] as? String,challenge.utf8.count==43,
              let data=Data(base64Encoded:challenge.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")+"="),
              data.count==32,challenge==NativeVoiceWireCodec.b64url(data),
              let expiry=result["expiresAt"] as? String,expiry.hasSuffix("Z") else { throw NativeVoiceWireFailure.denied }
        let formatter=ISO8601DateFormatter()
        formatter.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        guard let expires=formatter.date(from:expiry) ?? ISO8601DateFormatter().date(from:expiry),
              expires>now(),expires.timeIntervalSince(now())<=60 else { throw NativeVoiceWireFailure.denied }
        return .init(id:id,value:challenge,expires:expires)
    }

    func register(_ principal: NativeVoiceEnrollmentPrincipal, challenge: Challenge, spki: Data, signature: Data,
                  token: Data, attestation: Attestation) async throws -> NativeProductionVoiceDeliveryLease? {
        let codec=NativeVoiceWireCodec.self
        guard challenge.expires>now(),(16...128).contains(token.count),spki.count==91,(8...72).contains(signature.count),
              let key=Data(base64Encoded:attestation.keyID),key.count==32,key.base64EncodedString()==attestation.keyID,
              !attestation.object.isEmpty,attestation.object.count<=64_000 else { throw NativeVoiceWireFailure.denied }
        let result=try await post(principal,"register",[
            "challengeId":codec.uuid(challenge.id),"challenge":challenge.value,"publicKeySpki":codec.b64url(spki),
            "signature":codec.b64url(signature),"token":codec.hex(token),"attestation":[
                "kind":attestation.initial ? "attestation":"assertion","keyId":attestation.keyID,"object":codec.b64url(attestation.object)
            ]
        ])
        let receiptKeys=Set(result.keys)
        guard (receiptKeys==["registered","installationId"] || receiptKeys==["registered","installationId","deliveryLease"]),
              result["registered"] as? Bool==true,
              result["installationId"] as? String==codec.uuid(principal.scope.installation) else { throw NativeVoiceWireFailure.denied }
        if receiptKeys.count==2 {return nil}
        guard let row=result["deliveryLease"] as? [String:Any],Set(row.keys)==["expiresAt","renewalCredential","revocationReceipt"],
              let raw=row["expiresAt"] as? String,let expiry=codec.exactDate(raw),expiry>now(),
              expiry.timeIntervalSince(now())<=86_400,
              let renewal=row["renewalCredential"] as? String,codec.canonical32(renewal),
              let receipt=row["revocationReceipt"] as? String,codec.canonical32(receipt),renewal != receipt else {
            throw NativeVoiceWireFailure.denied
        }
        return .init(receipt:.init(installation:principal.scope.installation,expiresAt:expiry,secret:receipt),renewalCredential:renewal)
    }

    func renewLease(_ current:NativeProductionVoiceLeaseRecord,deviceKey:NativeVoiceInstallationKey,
                    apple:NativeProductionAppleProof,attestKey:ProductionVoiceKey) async throws -> NativeProductionVoiceDeliveryLease {
        let codec=NativeVoiceWireCodec.self,scope=current.scope
        guard scope.expiresAt>now(),scope.installation==deviceKey.installationId,attestKey.serverAttested,
              codec.canonical32(current.lease.renewalCredential) else {throw NativeVoiceWireFailure.denied}
        let nonce=try codec.nonce(),secret=current.lease.renewalCredential,install=codec.uuid(scope.installation)
        let transcript=Data(["oyi-production-voice-delivery-lease-renew-v1",secret,install,codec.uuid(scope.actor),
            codec.uuid(scope.session),codec.uuid(scope.estate),codec.uuid(scope.home),"consumer",nonce].joined(separator:"\n").utf8)
        guard let signature=deviceKey.sign(transcript),(8...72).contains(signature.count) else {throw NativeVoiceWireFailure.denied}
        let proof=try await apple.prove(key:attestKey.id,hash:codec.attestHash(transcript:transcript,spki:deviceKey.publicKeySPKI),initial:false)
        guard !proof.isEmpty,proof.count<=16_000 else {throw NativeVoiceWireFailure.denied}
        let url=endpoint.appendingPathComponent("auth/voice/production/installations").appendingPathComponent(install).appendingPathComponent("lease/renew")
        var request=URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:10)
        request.httpMethod="POST";request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.setValue("OyiVoiceLease "+secret,forHTTPHeaderField:"Authorization")
        request.httpBody=try JSONSerialization.data(withJSONObject:["nonce":nonce,"signature":codec.b64url(signature),
            "attestation":["kind":"assertion","keyId":attestKey.id,"object":codec.b64url(proof)]])
        let result=try await read(request)
        guard Set(result.keys)==["expiresAt","renewalCredential"],let raw=result["expiresAt"] as? String,
              let expiry=codec.exactDate(raw),expiry>now(),expiry<=scope.expiresAt,expiry.timeIntervalSince(now())<=86_400,
              let new=result["renewalCredential"] as? String,codec.canonical32(new),new != secret,new != current.lease.receipt.secret
        else {throw NativeVoiceWireFailure.denied}
        return .init(receipt:.init(installation:scope.installation,expiresAt:expiry,secret:current.lease.receipt.secret),
                     renewalCredential:new)
    }

    func revokeOfflineReceipt(_ value: NativeProductionVoiceRevocationReceipt) async -> Bool {
        guard NativeVoiceWireCodec.canonical32(value.secret),value.expiresAt>now() else {return false}
        let url=endpoint.appendingPathComponent("auth/voice/production/installations")
            .appendingPathComponent(NativeVoiceWireCodec.uuid(value.installation)).appendingPathComponent("lease/revoke")
        var request=URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:10)
        request.httpMethod="POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.httpBody=try? JSONSerialization.data(withJSONObject:["receipt":value.secret])
        guard let row=try? await read(request),Set(row.keys)==["revoked"],row["revoked"] as? Bool==true else {return false}
        return true
    }

    func revoke(_ principal: NativeVoiceEnrollmentPrincipal) async {
        _ = try? await post(principal,"revoke",[:])
    }

    private func post(_ principal: NativeVoiceEnrollmentPrincipal,_ op: String,_ body: [String:Any]) async throws -> [String:Any] {
        let codec=NativeVoiceWireCodec.self
        guard principal.scope.expiresAt>now(),principal.credentialExpiry>now(),
              codec.canonical32(principal.credential),principal.deviceKey.installationId==principal.scope.installation,
              ["challenge","register","revoke"].contains(op) else {throw NativeVoiceWireFailure.denied}
        let nonce=try codec.nonce()
        let transcript=Data(["oyi-production-voice-enrollment-request-v1",principal.credential,
            codec.uuid(principal.scope.installation),op,nonce].joined(separator:"\n").utf8)
        guard let signature=principal.deviceKey.sign(transcript),(8...72).contains(signature.count) else { throw NativeVoiceWireFailure.denied }
        let url=endpoint.appendingPathComponent("auth/voice/production/installations").appendingPathComponent(NativeVoiceWireCodec.uuid(principal.scope.installation)).appendingPathComponent(op)
        var request=URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:10)
        request.httpMethod="POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.setValue("OyiVoice "+principal.credential,forHTTPHeaderField:"Authorization")
        request.setValue(nonce,forHTTPHeaderField:"X-Oyi-Voice-Nonce")
        request.setValue(codec.b64url(signature),forHTTPHeaderField:"X-Oyi-Voice-Signature")
        request.httpBody=try JSONSerialization.data(withJSONObject:body)
        return try await read(request)
    }

    private func read(_ request: URLRequest) async throws -> [String:Any] {
        let (bytes,response): (Data,URLResponse)
        if let transmit { (bytes,response)=try await transmit(request) }
        else { (bytes,response)=try await session.data(for:request) }
        guard let http=response as? HTTPURLResponse,http.url==request.url,http.statusCode==200,bytes.count<=4096,
              let result=try JSONSerialization.jsonObject(with:bytes) as? [String:Any] else { throw NativeVoiceWireFailure.denied }
        return result
    }
}

@MainActor protocol NativeProductionAttestKeyStore {
    func load(installation: UUID) throws -> ProductionVoiceKey?
    func save(_ record: ProductionVoiceKey, installation: UUID) throws
}

/// Only the Apple key ID and authenticated registration marker are persisted.
/// Credentials, push tokens, attestation documents and challenge data never are.
@MainActor final class NativeProductionAttestKeychain: NativeProductionAttestKeyStore {
    private struct Record: Codable { let id: String; let confirmed: Bool }
    private func key(_ install: UUID) -> [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,
         kSecAttrService as String:"com.ochiga.oyios.native-voice.production.attest",
         kSecAttrAccount as String:NativeVoiceWireCodec.uuid(install),kSecAttrSynchronizable as String:false]
    }
    func load(installation: UUID) throws -> ProductionVoiceKey? {
        var query=key(installation); query[kSecReturnData as String]=true; query[kSecMatchLimit as String]=kSecMatchLimitOne
        var result: CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&result)
        if status==errSecItemNotFound { return nil }
        guard status==errSecSuccess,let data=result as? Data else { throw NativeVoiceWireFailure.state }
        let row=try JSONDecoder().decode(Record.self,from:data)
        return .init(id:row.id,serverAttested:row.confirmed)
    }
    func save(_ record: ProductionVoiceKey, installation: UUID) throws {
        let data=try JSONEncoder().encode(Record(id:record.id,confirmed:record.serverAttested))
        let lookup=key(installation), update=[kSecValueData as String:data]
        var attrs=lookup.merging(update){_,v in v}; attrs[kSecAttrAccessible as String]=kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status=SecItemAdd(attrs as CFDictionary,nil)
        guard status==errSecSuccess || (status==errSecDuplicateItem && SecItemUpdate(lookup as CFDictionary,update as CFDictionary)==errSecSuccess)
        else { throw NativeVoiceWireFailure.state }
    }
}

@MainActor protocol NativeProductionAppleProof {
    var supported: Bool { get }
    func generate() async throws -> String
    func prove(key: String, hash: Data, initial: Bool) async throws -> Data
}

#if os(iOS)
@available(iOS 15.0, *)
@MainActor final class NativeProductionAppAttest: NativeProductionAppleProof {
    private let service=DCAppAttestService.shared
    var supported: Bool { service.isSupported }
    func generate() async throws -> String { try await service.generateKey() }
    func prove(key: String,hash: Data,initial: Bool) async throws -> Data {
        if initial { return try await service.attestKey(key,clientDataHash:hash) }
        return try await service.generateAssertion(key,clientDataHash:hash)
    }
}

#endif

/// No shared pilot Keychain/credentials, no WebView bridge, no active push
/// receiver factory. A future boot integration can supply token callbacks only
/// from a reviewed CallKit-owning PushKit delegate and a native sign-in principal.
@available(iOS 15.0, *)
@MainActor final class NativeProductionVoiceEnrollmentWire {
    static var compiledForApprovedRelease: Bool {
        #if OYI_PRODUCTION_VOICE_ENROLLMENT && !DEBUG
        true
        #else
        false
        #endif
    }
    private let edge: NativeProductionVoiceHTTP
    private let apple: NativeProductionAppleProof
    private let keyStore: NativeProductionAttestKeyStore
    private let stopLocal: () -> Void
    private let allowed: () -> Bool
    private let recoverLogout: ((NativeProductionVoiceRevocationReceipt) -> Void)?
    private var revocationReceipt: NativeProductionVoiceRevocationReceipt?
    private let takeLease: ((ProductionVoiceSession,NativeProductionVoiceDeliveryLease)->Bool)?
    private var principal: NativeVoiceEnrollmentPrincipal?
    private var deviceKey: NativeVoiceInstallationKey?
    private var epoch=UUID()
    private var token: Data?
    private var task: Task<Void,Never>?
    private var confirmed=false
    private var leaseTask: Task<Void,Never>?
    var registered: Bool { confirmed && allowed() && (principal?.scope.expiresAt ?? .distantPast)>Date() }

    init(edge: NativeProductionVoiceHTTP, apple: NativeProductionAppleProof,
         keyStore: NativeProductionAttestKeyStore, allowed: @escaping () -> Bool,
         stopLocal: @escaping () -> Void,
         recoverLogout: ((NativeProductionVoiceRevocationReceipt) -> Void)? = nil,
         takeLease: ((ProductionVoiceSession,NativeProductionVoiceDeliveryLease)->Bool)? = nil) {
        self.edge=edge;self.apple=apple;self.keyStore=keyStore;self.allowed=allowed;self.stopLocal=stopLocal;self.recoverLogout=recoverLogout;self.takeLease=takeLease
    }
    func signedIn(_ verified: NativeVoiceEnrollmentPrincipal) {
        let deviceKey=verified.deviceKey
        if allowed(),principal?.scope == verified.scope,verified.scope.expiresAt>Date() { return }
        signedOut()
        guard allowed(),apple.supported,verified.scope.expiresAt>Date(),verified.credentialExpiry>Date(),verified.scope.installation==deviceKey.installationId else { return }
        principal=verified;self.deviceKey=deviceKey
        let duration=verified.scope.expiresAt.timeIntervalSinceNow
        guard duration>0,duration<=86_400*31 else {signedOut();return}
        leaseTask=Task { [weak self] in
            try? await Task.sleep(nanoseconds:UInt64(duration*1e9))
            guard !Task.isCancelled,self?.principal?.scope==verified.scope else { return }
            self?.signedOut()
        }
    }
    func receivePushKitToken(_ value: Data?) {
        guard allowed(),let value,(16...128).contains(value.count),principal != nil else { signedOut();return }
        guard value != token else { return }
        let previous=task
        epoch=UUID();confirmed=false;stopLocal()
        token=value
        run(after:previous)
    }
    func signedOut() {
        let previous=principal, receipt=revocationReceipt;principal=nil;deviceKey=nil;token=nil;revocationReceipt=nil
        leaseTask?.cancel();leaseTask=nil
        invalidateLocal()
        if let receipt {recoverLogout?(receipt)}
        if let previous { Task { await edge.revoke(previous) } }
    }
    private func invalidateLocal() {
        epoch=UUID();task?.cancel();task=nil;confirmed=false;stopLocal()
    }
    private func run(after previous: Task<Void,Never>?) {
        guard let principal,let deviceKey,let token else { return }
        let id=epoch,scope=principal.scope,spki=deviceKey.publicKeySPKI
        task=Task { [weak self] in
            guard let self else { return }
            await previous?.value
            @MainActor func current() -> Bool { self.allowed() && self.epoch==id && self.principal?.scope==scope && scope.expiresAt>Date() && !Task.isCancelled }
            defer { if self.epoch==id { self.task=nil } }
            guard current() else { return }
            do {
                let challenge=try await self.edge.challenge(principal)
                guard current(),challenge.expires>Date() else { return }
                let key: ProductionVoiceKey
                if let stored=try self.keyStore.load(installation:scope.installation) { key=stored }
                else {
                    let newKey=try await self.apple.generate()
                    guard current() else { return }
                    key = .init(id:newKey,serverAttested:false)
                    try self.keyStore.save(key,installation:scope.installation)
                }
                let transcript=NativeVoiceWireCodec.transcript(scope,challenge.id,challenge.value,NativeVoiceWireCodec.hex(token))
                guard let signature=deviceKey.sign(transcript) else { return }
                let object=try await self.apple.prove(key:key.id,hash:NativeVoiceWireCodec.attestHash(transcript:transcript,spki:spki),initial:!key.serverAttested)
                guard current(),challenge.expires>Date() else { return }
                let lease=try await self.edge.register(principal,challenge:challenge,spki:spki,signature:signature,token:token,
                    attestation:.init(keyID:key.id,object:object,initial:!key.serverAttested))
                // A same-session PushKit rotation waits for this response; a
                // valid initial receipt can anchor its next Apple assertion.
                if self.principal?.scope==scope && !key.serverAttested {
                    try self.keyStore.save(.init(id:key.id,serverAttested:true),installation:scope.installation)
                }
                guard current() else {
                    // An exact lease might have arrived just after local logout.
                    if self.principal?.scope != scope,let receipt=lease?.receipt { self.recoverLogout?(receipt) }
                    return
                }
                if let lease {
                    guard self.recoverLogout != nil else {await self.edge.revoke(principal);return}
                    if let selfTakeLease=self.takeLease {
                        guard selfTakeLease(scope,lease) else {self.recoverLogout?(lease.receipt);await self.edge.revoke(principal);return}
                    } else {
                        // Standalone registration fixtures can keep only a receipt.
                        self.revocationReceipt=lease.receipt
                    }
                } else if self.takeLease != nil {
                    // Production host requires the bounded lease contract.
                    await self.edge.revoke(principal);return
                }
                self.confirmed=true // enrollment receipt only, not call availability
            } catch { /* No fallback, logging or unverified registration. */ }
        }
    }
}
