import CoreFoundation
import Foundation

/// Opaque APNs v1 only. Unknown fields, PII, stale, duplicate or invalid tickets
/// never expose names or claim an audio seat.
enum NativeProductionVoicePushEnvelope {
    static func decode(_ raw: [AnyHashable:Any], now: Date) -> VerifiedNativeInvite? {
        guard Set(raw.keys)==Set<AnyHashable>(["aps","v","callId","expiresAt","handoff"]),
              let aps=raw["aps"] as? [String:Any],aps.isEmpty,
              let version=raw["v"] as? NSNumber,CFGetTypeID(version) != CFBooleanGetTypeID(),version.doubleValue==1,
              let call=NativeVoiceWireCodec.strictUUID(raw["callId"]),let date=raw["expiresAt"] as? String,
              let expiry=NativeVoiceWireCodec.exactDate(date),expiry>now,expiry.timeIntervalSince(now)<=30,
              let opaque=raw["handoff"] as? String,NativeVoiceWireCodec.canonical32(opaque) else {return nil}
        return .init(id:call,expiresAt:expiry,handoff:opaque)
    }
}

/// A real future native backend adapter must supply this after an authenticated
/// exact install + generation + handoff proof. A local lease cannot mint it.
struct NativeProductionVoiceSeatAdmission {
    let authority: NativeProductionVoiceReceiveAuthority
    let channel: NativeVoiceSeatChannel
}

@MainActor protocol NativeProductionVoiceIncomingEdge: AnyObject {
    /// This promise is false until the real production redeem service is
    /// implemented/configured, authenticated and able to negotiate media.
    var verifiedReady: Bool { get }
    func previewCaller(_ invite: VerifiedNativeInvite, authority: NativeProductionVoiceReceiveAuthority) async -> NativeVoiceCallerIdentity?
    func redeem(_ invite: VerifiedNativeInvite, authority: NativeProductionVoiceReceiveAuthority) async -> NativeProductionVoiceSeatAdmission?
    func updateVoipToken(_ token: Data?)
    func abandon(_ id: UUID)
}

extension NativeProductionVoiceIncomingEdge {
    func abandon(_ id: UUID) {}
}

/// Separate production router; never instantiates NativeVoiceWireRouter, uses
/// a sandbox voucher, invents a WSS URL or registers a token by itself.
final class NativeProductionVoiceIncomingRouter: NativeVoiceSeatRouter {
    private let authority: @MainActor () -> NativeProductionVoiceReceiveAuthority?
    private let edge: NativeProductionVoiceIncomingEdge
    private let now: () -> Date
    private var used: [UUID:Date]=[:]
    private var previewed: [UUID:Date]=[:]

    init(edge: NativeProductionVoiceIncomingEdge,now: @escaping () -> Date = Date.init,
         authority: @escaping @MainActor () -> NativeProductionVoiceReceiveAuthority?) {
        self.edge=edge;self.authority=authority;self.now=now
    }

    private var current: NativeProductionVoiceReceiveAuthority? {
        MainActor.assumeIsolated {
            guard edge.verifiedReady,let value=authority(),value.scope.expiresAt>now(),value.leaseExpiresAt>now(),
                  value.leaseExpiresAt<=value.scope.expiresAt else {return nil}
            return value
        }
    }
    var permitsInvites: Bool {current != nil}
    func cancelPreview(_ id: UUID) { MainActor.assumeIsolated {edge.abandon(id)} }
    func updateInstallationToken(_ value: Data?) {
        MainActor.assumeIsolated {edge.updateVoipToken(value)}
    }
    func previewCaller(_ invite: VerifiedNativeInvite,completion: @escaping (NativeVoiceCallerIdentity?) -> Void) {
        guard let exact=current,invite.expiresAt>now(),invite.expiresAt<=exact.leaseExpiresAt,
              NativeVoiceWireCodec.canonical32(invite.handoff) else {completion(nil);return}
        previewed=previewed.filter{$0.value>now()}
        guard previewed[invite.id]==nil,previewed.count<16 else {completion(nil);return}
        previewed[invite.id]=invite.expiresAt
        Task { @MainActor [weak self] in
            guard let self,self.current?.retains(exact)==true else {completion(nil);return}
            let name=await self.edge.previewCaller(invite,authority:exact)
            guard self.current?.retains(exact)==true,invite.expiresAt>self.now() else {completion(nil);return}
            completion(name)
        }
    }
    func claim(_ invite: VerifiedNativeInvite,completion: @escaping (NativeVoiceSeatChannel?) -> Void) {
        guard let exact=current,invite.expiresAt>now(),invite.expiresAt<=exact.leaseExpiresAt,
              NativeVoiceWireCodec.canonical32(invite.handoff) else {completion(nil);return}
        used=used.filter{$0.value>now()}
        guard used[invite.id]==nil,used.count<16 else {completion(nil);return}
        used[invite.id]=invite.expiresAt
        Task { @MainActor [weak self] in
            guard let self,self.current?.retains(exact)==true else {completion(nil);return}
            let claim=await self.edge.redeem(invite,authority:exact)
            guard let claim else {completion(nil);return}
            guard self.current?.retains(exact)==true,invite.expiresAt>self.now(),claim.authority==exact,
                  claim.channel.scope.callId==invite.id,claim.channel.scope.homeId==exact.scope.home else {
                claim.channel.close(informPeer:false)
                completion(nil);return
            }
            completion(claim.channel)
        }
    }
}

/// No app delegate or current host invokes this factory. A production-only
/// binary requires a reviewed edge plus explicit release policy before PushKit
/// is even created. One provider must be owned exclusively by its chosen lane.
@MainActor enum NativeProductionVoiceIncomingFactory {
    static func start(edge: NativeProductionVoiceIncomingEdge?,allowed: Bool,privatePilotRunning: Bool,
                      authority: @escaping @MainActor () -> NativeProductionVoiceReceiveAuthority?,
                      attachTransport: ((NativeClaimedVoiceTransport)->Void)? = nil) -> NativeVoiceBridge? {
        #if OYI_PRODUCTION_NATIVE_VOICE_RECEIVE && !DEBUG
        guard allowed,!privatePilotRunning,let edge,edge.verifiedReady else {return nil}
        let router=NativeProductionVoiceIncomingRouter(edge:edge,authority:authority)
        let transport=NativeClaimedVoiceTransport(router:router)
        attachTransport?(transport)
        return .init(transport:transport,productionInviteDecoder:{ raw in
            NativeProductionVoicePushEnvelope.decode(raw,now:Date())
        })
        #else
        return nil
        #endif
    }
}
