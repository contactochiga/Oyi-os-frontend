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
struct VerifiedNativeInvite { let id: UUID; let expiresAt: Date; let handoff: String }
struct NativeVoiceCallerIdentity { let displayName: String }
struct FixtureChannelScope { let callId:UUID; let homeId:UUID }
protocol NativeVoiceSeatChannel: AnyObject {
    var scope: FixtureChannelScope { get }
    func close(informPeer:Bool)
}
protocol NativeVoiceSeatRouter {
    var permitsInvites:Bool { get }
    func updateInstallationToken(_ value:Data?)
    func previewCaller(_ invite:VerifiedNativeInvite,completion:@escaping (NativeVoiceCallerIdentity?)->Void)
    func claim(_ invite:VerifiedNativeInvite,completion:@escaping (NativeVoiceSeatChannel?)->Void)
}
final class NativeVoiceBridge {}
final class NativeClaimedVoiceTransport {}
final class Channel: NativeVoiceSeatChannel {
    let scope:FixtureChannelScope
    var ended=false
    init(callId:UUID,homeId:UUID) {scope = .init(callId:callId,homeId:homeId)}
    func close(informPeer:Bool){precondition(!informPeer);ended=true}
}
@MainActor final class Edge: NativeProductionVoiceIncomingEdge {
    var verifiedReady=true
    var claims=0
    var previews=0
    var reply:NativeProductionVoiceSeatAdmission?
    var suspend: (() async -> Void)?
    func previewCaller(_ invite:VerifiedNativeInvite,authority:NativeProductionVoiceReceiveAuthority) async -> NativeVoiceCallerIdentity? {
        previews+=1;return .init(displayName:"Fixture")
    }
    func redeem(_ invite:VerifiedNativeInvite,authority:NativeProductionVoiceReceiveAuthority) async -> NativeProductionVoiceSeatAdmission? {
        claims+=1;await suspend?();return reply
    }
    func updateVoipToken(_ token:Data?){}
}
@main struct Fixture {
    @MainActor static func main() async throws {
        let now=Date(),id=UUID(),home=UUID()
        let secret=NativeVoiceWireCodec.b64url(Data(repeating:8,count:32))
        let formatter=ISO8601DateFormatter()
        formatter.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        var envelope:[AnyHashable:Any]=["aps":[String:Any](),"v":1,"callId":id.uuidString.lowercased(),
          "expiresAt":formatter.string(from:now.addingTimeInterval(20)),"handoff":secret]
        let invite=NativeProductionVoicePushEnvelope.decode(envelope,now:now)!
        precondition(invite.id==id && invite.handoff==secret)
        for (key,value) in [("name","private") as (String,Any),("v",true),("expiresAt",formatter.string(from:now.addingTimeInterval(-1))),
          ("aps",["alert":"hidden"]),("handoff","invalid")] {
            var bad=envelope;bad[key]=value
            precondition(NativeProductionVoicePushEnvelope.decode(bad,now:now)==nil,key)
        }
        envelope["callId"]=id.uuidString.uppercased()
        precondition(NativeProductionVoicePushEnvelope.decode(envelope,now:now)==nil)
        let scope=ProductionVoiceSession(actor:UUID(),session:UUID(),installation:UUID(),estate:UUID(),home:home,
                                          surface:.consumer,expiresAt:now.addingTimeInterval(3_600))
        var authority:NativeProductionVoiceReceiveAuthority? = .init(scope:scope,leaseExpiresAt:now.addingTimeInterval(90))
        let edge=Edge(), router=NativeProductionVoiceIncomingRouter(edge:edge,now:{now},authority:{authority})
        precondition(NativeProductionVoiceIncomingFactory.start(edge:edge,allowed:true,privatePilotRunning:false,authority:{authority})==nil)
        edge.verifiedReady=false
        precondition(!router.permitsInvites)
        edge.verifiedReady=true
        precondition(router.permitsInvites)
        func claim(_ invite:VerifiedNativeInvite) async -> NativeVoiceSeatChannel? {
            await withCheckedContinuation {c in router.claim(invite){c.resume(returning:$0)}}
        }
        let valid=Channel(callId:id,homeId:home)
        edge.reply = .init(authority:authority!,channel:valid)
        let name=await withCheckedContinuation {c in router.previewCaller(invite){c.resume(returning:$0)}}
        precondition(name?.displayName=="Fixture" && edge.claims==0 && edge.previews==1)
        let first=await claim(invite),duplicate=await claim(invite)
        precondition(first===valid && duplicate==nil && edge.claims==1)
        let second=VerifiedNativeInvite(id:UUID(),expiresAt:invite.expiresAt,handoff:secret)
        let wrong=Channel(callId:second.id,homeId:UUID())
        edge.reply = .init(authority:authority!,channel:wrong)
        let bad=await claim(second)
        precondition(bad==nil && wrong.ended)
        let third=VerifiedNativeInvite(id:UUID(),expiresAt:invite.expiresAt,handoff:secret)
        let revoked=Channel(callId:third.id,homeId:home)
        edge.reply = .init(authority:authority!,channel:revoked)
        edge.suspend={authority=nil}
        let late=await claim(third)
        precondition(late==nil && revoked.ended && !router.permitsInvites)
        print("Production native intake mock: strict opaque push, preview distinct from claim, duplicate/wrong-home/revoked seat denied, default off.")
    }
}
SWIFT
swiftc -parse-as-library "$root/ios/App/App/NativeProductionVoiceRegistration.swift" "$root/ios/App/App/NativeProductionVoiceEnrollmentWire.swift" "$root/ios/App/App/NativeProductionVoiceRevocation.swift" "$root/ios/App/App/NativeProductionVoiceLease.swift" "$root/ios/App/App/NativeProductionVoiceIncoming.swift" "$tmp/Fixture.swift" -o "$tmp/fixture"
"$tmp/fixture"
