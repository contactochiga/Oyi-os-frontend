#if os(iOS)
import Foundation
import WebKit

/// Trusted native host composes this only after its exact authorized context
/// and real CallKit-owning PushKit intake are ready. No current production
/// app delegate or web bootstrap creates it.
@available(iOS 15.0, *)
@MainActor final class NativeProductionVoiceBundledBridge: NSObject, WKScriptMessageHandler {
    private static let ready="oyiProductionVoiceReady"
    private static let invalidate="oyiProductionVoiceInvalidate"
    private let view: WKWebView
    private let edge: NativeProductionVoiceHTTP
    private let accept: (NativeVoiceEnrollmentPrincipal) -> Void
    private let stopEnrollment: () -> Void
    private let allowed: () -> Bool
    private let receiverReady: () -> Bool
    private let needsEnrollment: (NativeProductionVoiceHTTP.ExpectedScope)->Bool
    private let installation: () throws -> NativeVoiceInstallationKey
    private var context: NativeProductionVoiceHTTP.ExpectedScope?
    private var previousContext: NativeProductionVoiceHTTP.ExpectedScope?
    private var request: Task<Void,Never>?
    private var prepared: (NativeVoiceInstallationKey,NativeProductionVoiceHTTP.ExpectedScope)?
    private var epoch=UUID()
    private var finished=false
    private var readyWhileWaiting=false

    private init(view: WKWebView,edge: NativeProductionVoiceHTTP,allowed: @escaping () -> Bool,
                 receiverReady: @escaping () -> Bool,
                 needsEnrollment: @escaping (NativeProductionVoiceHTTP.ExpectedScope)->Bool,
                 installation: @escaping () throws -> NativeVoiceInstallationKey,
                 accept: @escaping (NativeVoiceEnrollmentPrincipal) -> Void,stop: @escaping () -> Void) {
        self.view=view; self.edge=edge; self.allowed=allowed; self.receiverReady=receiverReady; self.needsEnrollment=needsEnrollment; self.accept=accept; self.stopEnrollment=stop; self.installation=installation
        super.init()
        let content=view.configuration.userContentController
        content.add(self,name:Self.ready);content.add(self,name:Self.invalidate)
        if bundled {
            view.evaluateJavaScript("window.dispatchEvent(new Event('oyi:production-voice-host-ready'))",completionHandler:nil)
        }
    }

    static func create(view: WKWebView,edge: NativeProductionVoiceHTTP,allowed: @escaping () -> Bool,
                       receiverReady: @escaping () -> Bool,
                 needsEnrollment: @escaping (NativeProductionVoiceHTTP.ExpectedScope)->Bool,
                       accept: @escaping (NativeVoiceEnrollmentPrincipal) -> Void,stop: @escaping () -> Void) -> NativeProductionVoiceBundledBridge? {
        guard NativeProductionVoiceEnrollmentWire.compiledForApprovedRelease,allowed() else {return nil}
        return .init(view:view,edge:edge,allowed:allowed,receiverReady:receiverReady,needsEnrollment:needsEnrollment,installation:{ try SecureEnclaveVoiceInstallation.loadOrCreate(allowCreate:true,purpose:.production) },accept:accept,stop:stop)
    }

    /// Call only when the real PushKit receiver has a token and is able to
    /// handle incoming CallKit, never from a browser event or ordinary APNs.
    func resumeIfReceiverReady() {
        guard allowed(),receiverReady(),bundled,let context,needsEnrollment(context),request==nil,!finished else {return}
        if prepared==nil,let key=try? installation(),key.publicKeySPKI.count==91 {
            prepared=(key,context)
        }
        attemptIfReady()
    }

    func userContentController(_ controller: WKUserContentController,didReceive message: WKScriptMessage) {
        guard message.webView===view,message.frameInfo.isMainFrame,
              Self.matches(message.frameInfo.securityOrigin.protocol,message.frameInfo.securityOrigin.host,
                           message.frameInfo.securityOrigin.port) else {return}
        if message.name==Self.invalidate {
            if message.body is NSNull {invalidate()}
            else if message.body as? String=="logout" {invalidate();previousContext=nil}
            return
        }
        guard message.name==Self.ready,let row=message.body as? [String:Any],
              Set(row.keys)==["actorId","estateId","homeId"],
              let actor=NativeVoiceWireCodec.strictUUID(row["actorId"]),
              let estate=NativeVoiceWireCodec.strictUUID(row["estateId"]),
              let home=NativeVoiceWireCodec.strictUUID(row["homeId"]) else {return}
        let next=NativeProductionVoiceHTTP.ExpectedScope(actor:actor,estate:estate,home:home)
        // This browser message nominates context only; consume independently
        // compares all three against authoritative server-signed enrollment data.
        guard previousContext==nil || previousContext==next else {invalidate();return}
        context=next
        guard needsEnrollment(next) else {return}
        if request != nil {readyWhileWaiting=true} else {resumeIfReceiverReady()}
    }

    private static func matches(_ scheme: String,_ host: String,_ port: Int) -> Bool {
        scheme=="capacitor" && host=="localhost" && port==0
    }
    private var bundled: Bool {
        guard let url=view.url,let scheme=url.scheme,let host=url.host,
              url.user==nil,url.password==nil else {return false}
        return Self.matches(scheme,host,url.port ?? 0)
    }
    private func attemptIfReady() {
        guard allowed(),receiverReady(),bundled,!finished,request==nil,let (key,expected)=prepared else {return}
        let id=epoch
        request=Task { [weak self] in
            guard let self else {return}
            defer {
                if self.epoch==id {
                    self.request=nil
                    if self.readyWhileWaiting {
                        self.readyWhileWaiting=false
                        self.attemptIfReady()
                    }
                }
            }
            do {
                let codec=NativeVoiceWireCodec.self,nonce=try codec.nonce()
                let hints=["v":1,"installationId":codec.uuid(key.installationId),"nonce":nonce,
                           "publicKeySpki":codec.b64url(key.publicKeySPKI)] as [String:Any]
                let raw=try await self.view.callAsyncJavaScript("""
                    if (typeof window.__oyiProductionVoicePermit !== "function") return null;
                    return await window.__oyiProductionVoicePermit(hints);
                    """,arguments:["hints":hints],in:nil,contentWorld:.page)
                guard self.epoch==id,self.bundled,self.allowed(),self.receiverReady(),!Task.isCancelled,
                      let row=raw as? [String:Any],Set(row.keys)==["permitId","permit","expiresAt"],
                      let permitId=codec.strictUUID(row["permitId"]),let secret=row["permit"] as? String,codec.canonical32(secret),
                      let expiryRaw=row["expiresAt"] as? String,let expiry=codec.exactDate(expiryRaw),
                      expiry>Date(),expiry.timeIntervalSinceNow<=60 else {return}
                // Only the opaque one-use handle crosses from the WebView.
                // Signing, credential exchange and receipt remain native.
                self.finished=true
                self.previousContext=expected
                let principal=try await self.edge.consume(.init(id:permitId,secret:secret,expiresAt:expiry),nonce:nonce,key:key,expected:expected)
                guard self.epoch==id,self.bundled,self.allowed(),self.receiverReady(),!Task.isCancelled else {
                    await self.edge.revoke(principal);return
                }
                self.accept(principal)
            } catch { /* No log, browser bearer access, or fallback authorization. */ }
        }
    }

    func invalidate() {
        epoch=UUID();request?.cancel();request=nil;prepared=nil;context=nil;finished=false;readyWhileWaiting=false
        stopEnrollment()
    }
    func detach() {
        invalidate()
        previousContext=nil
        let content=view.configuration.userContentController
        content.removeScriptMessageHandler(forName:Self.ready)
        content.removeScriptMessageHandler(forName:Self.invalidate)
    }
}
#endif
