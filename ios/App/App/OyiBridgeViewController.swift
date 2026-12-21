import AVFoundation
import Capacitor
import CallKit
import UIKit
import os.log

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
    private let routeLog = OSLog(subsystem: "com.ochiga.oyios.audio", category: "ForegroundVoiceRoute")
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

    private func routeDiagnostic(_ stage: String, speaker: Bool, status: Int = 0) {
        let route = audioSession.currentRoute.outputs
        let output = route.contains { $0.portType == .builtInSpeaker } ? "speaker" :
            route.contains { $0.portType == .builtInReceiver } ? "receiver" : route.isEmpty ? "none" : "external"
        let snapshot = "stage=\(stage) target=\(speaker ? "speaker" : "automatic") status=\(status)" +
            " category=\(audioSession.category.rawValue) mode=\(audioSession.mode.rawValue)" +
            " output=\(output) defaultSpeaker=\(audioSession.categoryOptions.contains(.defaultToSpeaker))" +
            " foreground=\(UIApplication.shared.applicationState == .active)"
        // No route name/UID, call identity, network details, NSError text, or audio.
        os_log("%{public}@", log: routeLog, type: .default, snapshot)
    }

    @objc func setSpeaker(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let enabled = call.getBool("enabled") ?? false
            func reject(_ stage: String) {
                self.routeDiagnostic(stage, speaker: enabled)
                call.reject("Call audio route is not available yet.", "route_" + stage)
            }
            guard let raw = call.getString("callId"), let id = UUID(uuidString: raw),
                  self.callID == id else { reject("scope"); return }
            guard UIApplication.shared.applicationState == .active else { reject("background"); return }
            guard !self.systemCalls.calls.contains(where: { !$0.hasEnded }) else { reject("system_call"); return }
            guard self.audioSession.category == .playAndRecord else { reject("category"); return }
            self.routeDiagnostic("attempt", speaker: enabled)
            var stage = "category_write"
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
                stage = "override"
                try session.overrideOutputAudioPort(enabled ? .speaker : .none)
                self.ownsOverride = enabled
                // Route change notifications can arrive after the API returns.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    guard self.callID == id else { call.reject("Call ended.", "call_route_unavailable"); return }
                    self.routeDiagnostic("result", speaker: enabled)
                    call.resolve(self.route())
                }
            } catch {
                // AVAudioSession returns OSStatus under a fixed domain; expose
                // only the numeric code, never NSError descriptions/userInfo.
                let ns = error as NSError
                let status = ns.domain == NSOSStatusErrorDomain ? ns.code : 0
                self.routeDiagnostic(stage, speaker: enabled, status: status)
                call.reject("Could not change the call audio route.", "route_" + stage)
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
