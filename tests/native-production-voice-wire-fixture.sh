#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/Fixture.swift" <<'SWIFT'
import Foundation

protocol NativeVoiceInstallationKey {
    var installationId: UUID { get }
    var publicKeySPKI: Data { get }
    func sign(_ message: Data) -> Data?
}
struct Device: NativeVoiceInstallationKey {
    let installationId: UUID
    let publicKeySPKI = Data(repeating:3,count:91)
    func sign(_ message: Data) -> Data? { Data(repeating:8,count:70) }
}
@MainActor final class Apple: NativeProductionAppleProof {
    var supported=true
    var jobs:[Bool]=[]
    let key=Data(repeating:1,count:32).base64EncodedString()
    func generate() async throws -> String { key }
    func prove(key: String,hash: Data,initial: Bool) async throws -> Data {
        precondition(key == self.key && hash.count == 32)
        jobs.append(initial)
        return Data(repeating:2,count:24)
    }
}
@MainActor final class Store: NativeProductionAttestKeyStore {
    var row: ProductionVoiceKey?
    func load(installation: UUID) throws -> ProductionVoiceKey? { row }
    func save(_ record: ProductionVoiceKey, installation: UUID) throws { row=record }
}
@MainActor final class LeaseStore: NativeProductionVoiceLeaseStore {
    var value: NativeProductionVoiceLeaseRecord?
    func read() throws -> NativeProductionVoiceLeaseRecord? {value}
    func replace(_ value:NativeProductionVoiceLeaseRecord?) throws {self.value=value}
}
@MainActor final class RecoveryStore: NativeProductionVoiceRecoveryStore {
    var saved: [NativeProductionVoiceRevocationReceipt]=[]
    func read() throws -> [NativeProductionVoiceRevocationReceipt] {saved}
    func save(_ records:[NativeProductionVoiceRevocationReceipt]) throws {saved=records}
}
func id(_ suffix: Int) -> UUID {
    UUID(uuidString:"71234567-0000-4000-8000-"+String(format:"%012d",suffix))!
}
@main struct Fixture {
    @MainActor static func main() async throws {
        let install=id(1)
        let scope=ProductionVoiceSession(actor:id(2),session:id(3),installation:install,estate:id(4),home:id(5),surface:.consumer,expiresAt:Date().addingTimeInterval(3600))
        let fixtureSecret=NativeVoiceWireCodec.b64url(Data(repeating:7,count:32))
        let device=Device(installationId:install)
        let challenge=NativeVoiceWireCodec.b64url(Data(repeating:4,count:32))
        let transcript=NativeVoiceWireCodec.transcript(scope,id(6),challenge,String(repeating:"0b",count:32))
        precondition(NativeVoiceWireCodec.digest(transcript)=="80949648d4c96a3b0bc892410517013c3ec57fa4f6995ada482497ff35a1c499")
        precondition(NativeVoiceWireCodec.hex(NativeVoiceWireCodec.attestHash(transcript:transcript,spki:Data(repeating:3,count:91)))=="74977d8f71f78fa3cf356296f51396cca0ac4f31911b19582f186ab3ea6873b0")
        let formatter=ISO8601DateFormatter()
        formatter.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        var exactCalls:[String]=[]
        var malformedReceipt=false
        var enrolledTokens:[String]=[]
        var nonces=Set<String>()
        var rejectScope=false
        var recoveryPosts=0
        var renewPosts=0
        let oldRenewal=NativeVoiceWireCodec.b64url(Data(repeating:21,count:32))
        let nextRenewal=NativeVoiceWireCodec.b64url(Data(repeating:22,count:32))
        let controller=NativeProductionVoiceHTTP(endpoint:URL(string:"https://voice.fixture.test")!,allowedHost:"voice.fixture.test",transmit:{ request in
            let url = request.url!, op=url.lastPathComponent
            precondition(request.httpMethod=="POST" && request.value(forHTTPHeaderField:"Origin")==nil)
            let body=try JSONSerialization.jsonObject(with:request.httpBody!) as! [String:Any]
            if url.path.hasSuffix("/lease/renew") {
                renewPosts+=1
                precondition(url.path=="/auth/voice/production/installations/\(NativeVoiceWireCodec.uuid(install))/lease/renew")
                precondition(request.value(forHTTPHeaderField:"Authorization")=="OyiVoiceLease "+oldRenewal)
                precondition(Set(body.keys)==["nonce","signature","attestation"] &&
                    NativeVoiceWireCodec.canonical32(body["nonce"] as! String))
                let proof=body["attestation"] as! [String:String]
                precondition(proof["kind"]=="assertion" && proof["object"] != nil)
                let row=["expiresAt":formatter.string(from:Date().addingTimeInterval(240)),"renewalCredential":nextRenewal]
                return (try JSONSerialization.data(withJSONObject:row),HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:nil)!)
            }
            if url.path.hasSuffix("/lease/revoke") {
                recoveryPosts+=1
                precondition(url.path=="/auth/voice/production/installations/\(NativeVoiceWireCodec.uuid(install))/lease/revoke")
                precondition(request.value(forHTTPHeaderField:"Authorization")==nil && Set(body.keys)==["receipt"])
                return (Data("{\"revoked\":true}".utf8),HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:nil)!)
            }
            if op=="consume" {
                precondition(url.path=="/auth/voice/production/permit/consume")
                precondition(request.value(forHTTPHeaderField:"Authorization")==nil)
                precondition(Set(body.keys)==["permitId","permit","installationId","nonce","signature"])
                precondition(body["permit"] as? String==fixtureSecret)
                precondition(body["installationId"] as? String==NativeVoiceWireCodec.uuid(install))
                let row:[String:Any]=[
                    "credential":fixtureSecret,"expiresAt":formatter.string(from:Date().addingTimeInterval(120)),
                    "scope":["actorId":NativeVoiceWireCodec.uuid(scope.actor),"estateId":NativeVoiceWireCodec.uuid(scope.estate),
                      "homeId":NativeVoiceWireCodec.uuid(rejectScope ? id(404):scope.home),
                      "installationId":NativeVoiceWireCodec.uuid(install),"sessionId":NativeVoiceWireCodec.uuid(scope.session),
                      "surface":"consumer","expires":Int64(scope.expiresAt.timeIntervalSince1970*1000)]
                ]
                return (try JSONSerialization.data(withJSONObject:row),HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:nil)!)
            }
            precondition(url.path == "/auth/voice/production/installations/\(NativeVoiceWireCodec.uuid(install))/\(op)")
            precondition(request.value(forHTTPHeaderField:"Authorization")=="OyiVoice "+fixtureSecret)
            let nonce=request.value(forHTTPHeaderField:"X-Oyi-Voice-Nonce")!
            precondition(NativeVoiceWireCodec.canonical32(nonce) && nonces.insert(nonce).inserted)
            precondition(request.value(forHTTPHeaderField:"X-Oyi-Voice-Signature")==NativeVoiceWireCodec.b64url(Data(repeating:8,count:70)))
            exactCalls.append(op)
            let result:[String:Any]
            switch op {
            case "challenge":
                precondition(body.isEmpty)
                result=["challengeId":NativeVoiceWireCodec.uuid(id(6)),"challenge":challenge,
                        "expiresAt":formatter.string(from:Date().addingTimeInterval(55))]
            case "register":
                precondition(Set(body.keys)==["challengeId","challenge","publicKeySpki","signature","token","attestation"])
                let token=body["token"] as! String
                enrolledTokens.append(token)
                let proof=body["attestation"] as! [String:String]
                precondition(proof["kind"]==(enrolledTokens.count==1 ? "attestation":"assertion"))
                precondition(proof["keyId"]==Data(repeating:1,count:32).base64EncodedString())
                result=["registered":true,"installationId":NativeVoiceWireCodec.uuid(malformedReceipt ? id(404):install)]
            default:
                precondition(op=="revoke" && body.isEmpty)
                result=["revoked":true]
            }
            return (try JSONSerialization.data(withJSONObject:result),HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:nil)!)
        })!
        let permit=NativeProductionVoiceHTTP.Permit(id:id(8),secret:fixtureSecret,expiresAt: Date().addingTimeInterval(55))
        let expect=NativeProductionVoiceHTTP.ExpectedScope(actor:scope.actor,estate:scope.estate,home:scope.home)
        let principal=try await controller.consume(permit,nonce:challenge,key:device,expected:expect)
        rejectScope=true
        do { _=try await controller.consume(permit,nonce:challenge,key:device,expected:expect);preconditionFailure("wrong home") }
        catch NativeVoiceWireFailure.denied { }
        rejectScope=false
        let wrong=NativeVoiceEnrollmentPrincipal(scope:principal.scope,credential:fixtureSecret,credentialExpiry:principal.credentialExpiry,deviceKey:Device(installationId:id(99)))
        let apple=Apple(), store=Store()
        var eligible=false
        let wrapper=NativeProductionVoiceEnrollmentWire(edge:controller,apple:apple,keyStore:store,allowed:{eligible},stopLocal:{})
        precondition(!NativeProductionVoiceEnrollmentWire.compiledForApprovedRelease)
        wrapper.signedIn(principal)
        wrapper.receivePushKitToken(Data(repeating:11,count:32))
        await Task.yield()
        precondition(exactCalls.isEmpty)
        eligible=true
        wrapper.signedIn(wrong)
        wrapper.receivePushKitToken(Data(repeating:11,count:32))
        await Task.yield()
        precondition(exactCalls.isEmpty)
        wrapper.signedIn(principal)
        wrapper.receivePushKitToken(Data(repeating:11,count:32))
        for _ in 0..<30 { await Task.yield() }
        precondition(wrapper.registered && apple.jobs==[true] && store.row?.serverAttested==true)
        wrapper.receivePushKitToken(Data(repeating:12,count:32))
        for _ in 0..<30 { await Task.yield() }
        precondition(wrapper.registered && apple.jobs==[true,false] && enrolledTokens==[String(repeating:"0b",count:32),String(repeating:"0c",count:32)])
        malformedReceipt=true
        wrapper.receivePushKitToken(Data(repeating:13,count:32))
        for _ in 0..<30 { await Task.yield() }
        precondition(!wrapper.registered)
        wrapper.signedOut()
        for _ in 0..<30 { await Task.yield() }
        precondition(!wrapper.registered && exactCalls == ["challenge","register","challenge","register","challenge","register","revoke"])
        let storeRecovery=RecoveryStore()
        var online=false
        let recovery=NativeProductionVoiceRevocationRecovery(store:storeRecovery) { receipt in
            guard online else {return false}
            return await controller.revokeOfflineReceipt(receipt)
        }
        let revokeSecret=NativeVoiceWireCodec.b64url(Data(repeating:10,count:32))
        let old=NativeProductionVoiceRevocationReceipt(installation:install,expiresAt:Date().addingTimeInterval(10),secret:revokeSecret)
        recovery.keep(old)
        recovery.keep(old)
        await recovery.drainWhenOnline()
        precondition(storeRecovery.saved==[old] && recoveryPosts==0)
        let snapshot=String(data:try JSONEncoder().encode(storeRecovery.saved),encoding:.utf8)!
        precondition(!snapshot.contains(principal.credential) && !snapshot.contains(NativeVoiceWireCodec.uuid(principal.scope.actor)))
        online=true
        await recovery.drainWhenOnline()
        precondition(storeRecovery.saved.isEmpty && recoveryPosts==1)
        let leaseStore=LeaseStore(),owner=NativeProductionVoiceLeaseOwner(store:leaseStore,keyStore:store,apple:apple,
            edge:controller,key:{device},allowed:{true},recovery:recovery,stopCalls:{})
        let lease=NativeProductionVoiceDeliveryLease(receipt:.init(installation:install,expiresAt:Date().addingTimeInterval(210),secret:revokeSecret),
                                                    renewalCredential:oldRenewal)
        precondition(owner.accept(principal.scope,lease))
        precondition(owner.authority != nil)
        await owner.renewIfNeeded()
        precondition(renewPosts==1 && leaseStore.value?.lease.renewalCredential==nextRenewal)
        precondition(owner.authority?.leaseExpiresAt==leaseStore.value?.lease.receipt.expiresAt)
        owner.signOut()
        precondition(leaseStore.value==nil && owner.authority==nil && storeRecovery.saved.count==1)
        precondition(storeRecovery.saved[0].secret==revokeSecret)
        await recovery.drainWhenOnline()
        precondition(storeRecovery.saved.isEmpty && recoveryPosts==2)
        print("Production native wire fixture: default OFF, exact installation, scoped HTTP/proof, registration, assertion rotation, wrong receipt, logout.")
    }
}
SWIFT
swiftc -parse-as-library "$root/ios/App/App/NativeProductionVoiceRegistration.swift" "$root/ios/App/App/NativeProductionVoiceEnrollmentWire.swift" "$root/ios/App/App/NativeProductionVoiceRevocation.swift" "$root/ios/App/App/NativeProductionVoiceLease.swift" "$tmp/Fixture.swift" -o "$tmp/fixture"
"$tmp/fixture"
