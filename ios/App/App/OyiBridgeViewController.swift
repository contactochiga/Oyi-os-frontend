import AVFoundation
import Capacitor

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
        DispatchQueue.main.async { call.resolve(self.route()) }
    }

    @objc func setSpeaker(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.audioSession.category == .playAndRecord else {
                call.reject("Call audio route is not available yet.", "call_route_unavailable")
                return
            }
            let enabled = call.getBool("enabled") ?? false
            do {
                try self.audioSession.overrideOutputAudioPort(enabled ? .speaker : .none)
                self.ownsOverride = enabled
                call.resolve(self.route())
            } catch {
                call.reject("Could not change the call audio route.", "call_route_failed")
            }
        }
    }

    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.ownsOverride {
                do {
                    try self.audioSession.overrideOutputAudioPort(.none)
                    self.ownsOverride = false
                } catch {
                    if self.audioSession.category != .playAndRecord { self.ownsOverride = false }
                }
            }
            call.resolve()
        }
    }
}
