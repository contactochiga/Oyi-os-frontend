import Foundation
import UIKit
import CallKit
import WebKit

/// Opt-in composition only. No application boot, public feature switch, Apple
/// signing/upload, test device or real call is wired in this patch.
@available(iOS 15.0, *)
@MainActor final class NativeProductionVoiceCanaryHost {
    private var incoming:NativeVoiceBridge?
    private var web:NativeProductionVoiceBundledBridge?
    private var registration:NativeProductionVoiceEnrollmentWire?
    private var wire:NativeProductionVoiceWSSEdge?
    private var owner:NativeProductionVoiceLeaseOwner?
    private var recovery:NativeProductionVoiceRevocationRecovery?
    private var token:Data?
    private var onlineTask:Task<Void,Never>?
    #if OYI_PRODUCTION_RELEASE_CANARY && OYI_PRODUCTION_VOICE_ENROLLMENT && OYI_PRODUCTION_NATIVE_VOICE_RECEIVE && !DEBUG && !OYI_PRIVATE_NATIVE_VOICE_SANDBOX && !OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
    private weak var webView:WKWebView?
    private var activeTransport:NativeClaimedVoiceTransport?
    private var screen:NativeActiveVoiceScreen?
    private let callController=CXCallController()
    #endif
    private let gate:()->Bool
    private let http:NativeProductionVoiceHTTP

    private init(gate:@escaping ()->Bool,http:NativeProductionVoiceHTTP) {self.gate=gate;self.http=http}

    static func configure(approvedCanaryBuildEnrollment:@escaping ()->Bool,
                          privatePilotRunning:Bool) -> NativeProductionVoiceCanaryHost? {
        #if OYI_PRODUCTION_RELEASE_CANARY && OYI_PRODUCTION_VOICE_ENROLLMENT && OYI_PRODUCTION_NATIVE_VOICE_RECEIVE && !DEBUG && !OYI_PRIVATE_NATIVE_VOICE_SANDBOX && !OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
        guard !privatePilotRunning,approvedCanaryBuildEnrollment(),
              let base=URL(string:"https://oyi-os.onrender.com"),
              let endpoint=URL(string:"wss://oyi-os.onrender.com/voice/production/socket"),
              let http=NativeProductionVoiceHTTP(endpoint:base,allowedHost:"oyi-os.onrender.com") else {return nil}
        let host=NativeProductionVoiceCanaryHost(gate:approvedCanaryBuildEnrollment,http:http)
        let apple=NativeProductionAppAttest(),store=NativeProductionAttestKeychain()
        let recovery=NativeProductionVoiceRevocationRecovery(store:NativeProductionVoiceRecoveryKeychain()){receipt in
            await http.revokeOfflineReceipt(receipt)
        }
        host.recovery=recovery
        let productionKey={try? SecureEnclaveVoiceInstallation.loadOrCreate(purpose:.production)}
        let owner=NativeProductionVoiceLeaseOwner(store:NativeProductionVoiceLeaseKeychain(),keyStore:store,apple:apple,
            edge:http,key:productionKey,allowed:approvedCanaryBuildEnrollment,recovery:recovery,stopCalls:{[weak host] in
            host?.incoming?.invalidateProductionSession()
            host?.wire?.closeProductionSeat()
        })
        host.owner=owner
        owner.restoreFromProtectedStorage()
        let registration=NativeProductionVoiceEnrollmentWire(edge:http,apple:apple,keyStore:store,
            allowed:approvedCanaryBuildEnrollment,stopLocal:{},recoverLogout:{receipt in recovery.keep(receipt)},
            takeLease:{scope,lease in owner.accept(scope,lease)})
        host.registration=registration
        guard let wire=NativeProductionVoiceWSSEdge(endpoint:endpoint,allowedHost:"oyi-os.onrender.com",
            gate:approvedCanaryBuildEnrollment,authority:{owner.authority},deviceKey:productionKey,
            updateToken:{[weak host] value in host?.pushKitDidChange(value)}) else {return nil}
        host.wire=wire
        host.incoming=NativeProductionVoiceIncomingFactory.start(edge:wire,allowed:true,privatePilotRunning:false,
            authority:{owner.authority},attachTransport:{[weak host] transport in
                host?.activeTransport=transport
                transport.presentationChanged={[weak host] in host?.refreshCallPresentation()}
            })
        guard host.incoming != nil else {return nil}
        return host
        #else
        return nil
        #endif
    }

    func attachBundledWebView(_ view:WKWebView) {
        #if OYI_PRODUCTION_RELEASE_CANARY && OYI_PRODUCTION_VOICE_ENROLLMENT && OYI_PRODUCTION_NATIVE_VOICE_RECEIVE && !DEBUG && !OYI_PRIVATE_NATIVE_VOICE_SANDBOX && !OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
        webView=view
        #endif
        guard web==nil,gate(),incoming != nil else {return}
        web=NativeProductionVoiceBundledBridge.create(view:view,edge:http,allowed:gate,
            receiverReady:{[weak self] in self?.token != nil && self?.incoming != nil},
            needsEnrollment:{[weak self] expected in
                guard let self else {return false}
                if let current=self.owner?.authority?.scope {
                    if current.actor==expected.actor && current.estate==expected.estate && current.home==expected.home {return false}
                    // Never silently rebind another home on current ordinary login.
                    self.stopSession();return false
                }
                return true
            },
            accept:{[weak self] principal in
                guard let self,self.gate(),let token=self.token else {return}
                self.registration?.signedIn(principal)
                self.registration?.receivePushKitToken(token)
            },
            stop:{[weak self] in self?.stopSession()})
        web?.resumeIfReceiverReady()
    }

    func refreshCallPresentation() {
        #if OYI_PRODUCTION_RELEASE_CANARY && OYI_PRODUCTION_VOICE_ENROLLMENT && OYI_PRODUCTION_NATIVE_VOICE_RECEIVE && !DEBUG && !OYI_PRIVATE_NATIVE_VOICE_SANDBOX && !OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
        guard let active=activeTransport?.presentation else {
            if let screen {self.screen=nil;screen.dismiss(animated:true)}
            return
        }
        if let screen {screen.update(active);return}
        guard UIApplication.shared.applicationState == .active,let window=webView?.window,
              var presenter=window.rootViewController else {return}
        while let next=presenter.presentedViewController {presenter=next}
        let id=active.scope.callId
        let view=NativeActiveVoiceScreen(state:active,mute:{[weak self] muted,done in
            guard let self,self.activeTransport?.presentation?.scope.callId==id else {done(false);return}
            self.callController.request(CXTransaction(action:CXSetMutedCallAction(call:id,muted:muted))){
                error in DispatchQueue.main.async {done(error==nil)}
            }
        },speaker:{[weak self] enabled in
            guard let self,self.activeTransport?.presentation?.scope.callId==id else {return false}
            return self.activeTransport?.setSpeaker(enabled)==true
        },end:{[weak self] done in
            guard let self,self.activeTransport?.presentation?.scope.callId==id else {done(false);return}
            self.callController.request(CXTransaction(action:CXEndCallAction(call:id))){
                error in DispatchQueue.main.async {done(error==nil)}
            }
        })
        view.modalPresentationStyle = .fullScreen
        view.isModalInPresentation=true
        screen=view;presenter.present(view,animated:true)
        #endif
    }

    private func pushKitDidChange(_ value:Data?) {
        guard value != token else {return}
        guard let value,(16...128).contains(value.count) else {
            token=nil;stopSession();return
        }
        let changed=token != nil
        token=value
        if changed {registration?.receivePushKitToken(value)}
        web?.resumeIfReceiverReady()
    }

    /// Future host owner calls on safe network/foreground restoration only.
    /// Do not start a timer/broadcast or retain a generic login bearer here.
    func becameAvailableOnline() {
        guard gate(),onlineTask==nil else {return}
        onlineTask=Task{[weak self] in
            guard let self else {return}
            defer{self.onlineTask=nil}
            await self.recovery?.drainWhenOnline()
            await self.owner?.renewIfNeeded()
        }
    }

    private func stopSession() {
        registration?.signedOut();owner?.signOut()
    }
    func stop() {
        onlineTask?.cancel()
        web?.detach();web=nil
        stopSession();incoming?.stop();incoming=nil;token=nil
    }
}
