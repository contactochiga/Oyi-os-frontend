import AVFoundation
import Capacitor
import CallKit
import UIKit

@objc(OyiBridgeViewController)
class OyiBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(OyiWatchSyncPlugin())
        bridge?.registerPluginInstance(OyiCallAudioPlugin())
    }
}

@objc(OyiCallAudioPlugin)
final class OyiCallAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "OyiCallAudioPlugin"
    let jsName = "OyiCallAudio"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSpeaker", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise)
    ]
    private var ownsOverride = false
    private var callID: UUID?
    private var receiverChange: (mode: AVAudioSession.Mode, scopedOptions: AVAudioSession.CategoryOptions)?
    private let systemCalls = CXCallObserver()
    private var routeObserver: NSObjectProtocol?
    private var audioSession: AVAudioSession { AVAudioSession.sharedInstance() }

    override func load() {
        routeObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            self.notifyListeners("routeChanged", data: self.route())
        }
    }

    deinit {
        if let routeObserver { NotificationCenter.default.removeObserver(routeObserver) }
        if ownsOverride { try? audioSession.overrideOutputAudioPort(.none) }
    }

    private func route() -> [String: Bool] {
        ["speaker": audioSession.currentRoute.outputs.contains { $0.portType == .builtInSpeaker }]
    }

    @objc func getRoute(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let raw = call.getString("callId"), let id = UUID(uuidString: raw),
                  self.callID == nil || self.callID == id else {
                call.reject("Call audio route is not available.", "call_route_unavailable")
                return
            }
            self.callID = id
            call.resolve(self.route())
        }
    }

    @objc func setSpeaker(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let raw = call.getString("callId"), let id = UUID(uuidString: raw), self.callID == id,
                  UIApplication.shared.applicationState == .active,
                  !self.systemCalls.calls.contains(where: { !$0.hasEnded }),
                  self.audioSession.category == .playAndRecord else {
                call.reject("Call audio route is not available yet.", "call_route_unavailable")
                return
            }
            let enabled = call.getBool("enabled") ?? false
            do {
                // .none follows category routing; it does not mean receiver.
                // Remove only the built-in speaker default while this web call owns
                // routing. Leave Bluetooth/wired routes to the system.
                let session = self.audioSession
                if !enabled, session.categoryOptions.contains(.defaultToSpeaker) {
                    let mode = session.mode
                    let scopedOptions = session.categoryOptions.subtracting(.defaultToSpeaker)
                    try session.setCategory(.playAndRecord, mode: mode, options: scopedOptions)
                    self.receiverChange = (mode, scopedOptions)
                }
                try session.overrideOutputAudioPort(enabled ? .speaker : .none)
                self.ownsOverride = enabled
                // Route change notifications can arrive after the API returns.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    guard self.callID == id else { call.reject("Call ended.", "call_route_unavailable"); return }
                    call.resolve(self.route())
                }
            } catch {
                call.reject("Could not change the call audio route.", "call_route_failed")
            }
        }
    }

    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let raw = call.getString("callId"), let id = UUID(uuidString: raw),
                  self.callID == id else { call.resolve(); return }
            self.callID = nil
            let session = self.audioSession
            if session.category == .playAndRecord, !self.systemCalls.calls.contains(where: { !$0.hasEnded }) {
                if self.ownsOverride { try? session.overrideOutputAudioPort(.none) }
                if let changed = self.receiverChange, changed.mode == session.mode,
                   changed.scopedOptions == session.categoryOptions {
                    try? session.setCategory(.playAndRecord, mode: changed.mode,
                        options: changed.scopedOptions.union(.defaultToSpeaker))
                }
            }
            self.ownsOverride = false
            self.receiverChange = nil
            call.resolve()
        }
    }
}
