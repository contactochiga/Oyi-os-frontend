#if DEBUG && OYI_PRIVATE_NATIVE_VOICE_SANDBOX && OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
import UIKit
import WebKit

/// Built only for an explicitly signed private acceptance candidate. Exact
/// host matches the already existing backend. Deploy/route/provider enablement
/// and narrow server authorization still belong to the operator.
@available(iOS 14.0, *)
final class NativeVoiceApprovedCoordinator {
    private static let host = "oyi-os.onrender.com"
    private static let https = URL(string: "https://oyi-os.onrender.com")!
    private static let websocket = URL(string: "wss://oyi-os.onrender.com/voice/native/socket")!
    private let edge: NativeVoiceSplitEdge
    private var bridge: NativeVoiceBridge?
    private var transport: NativeClaimedVoiceTransport?
    private var enrollment: NativeVoiceEnrollment?
    private var recovery: NativeVoiceColdRecovery?
    private var key: SecureEnclaveVoiceInstallation?
    private var permitSource: NativeVoiceBundledPermitSource?
    private weak var webView: WKWebView?
    private var epoch: UUID?
    private var flightExpiry: DispatchWorkItem?
    private var stopping = false
    private var usingColdGrant = false

    init?() {
        guard let edge = NativeVoiceSplitEdge(origin: Self.https, approvedHost: Self.host) else { return nil }
        self.edge = edge
    }

    /// Called during process launch. No fresh key is created on this path.
    /// Absence of an exact, unexpired previously acknowledged lease is a no-op.
    func recoverIfPreviouslyEnrolled() {
        guard let key = try? SecureEnclaveVoiceInstallation.loadOrCreate() else { return }
        let recovery = makeRecovery(key)
        guard let grant = recovery.socketGrant(key: key) else { return }
        self.key = key
        self.recovery = recovery
        usingColdGrant = true
        startBridge()
        deadline(at: grant.expiry)
    }

    func attachBundledWebView(_ webView: WKWebView) {
        guard self.webView !== webView else { return }
        self.webView?.configuration.userContentController.removeScriptMessageHandler(forName: "oyiPrivateVoiceInvalidate")
        self.webView = webView
        let source = NativeVoiceBundledPermitSource(webView: webView, privateEdge: edge) { [weak self] in
            self?.invalidate()
        }
        permitSource = source
        webView.configuration.userContentController.add(source, name: "oyiPrivateVoiceInvalidate")
    }

    var screenConfiguration: NativeVoiceEnrollmentScreen.Configuration {
        .init(canEnroll: { [weak self] in self?.permitSource != nil && self?.bridge == nil },
              submit: { [weak self] key, voucher, progress, done in
                  guard let self else { done(false); return }
                  self.enroll(key: key, voucher: voucher, progress: progress, done: done)
              },
              revoke: { [weak self] done in
                  guard let self else { done(false); return }
                  self.invalidate(done: done)
              })
    }

    private func enroll(key: SecureEnclaveVoiceInstallation, voucher: String, progress: @escaping (NativeVoiceEnrollmentPhase) -> Void, done: @escaping (Bool) -> Void) {
        guard permitSource != nil, bridge == nil, enrollment == nil else { done(false); return }
        self.key = key
        let recovery = makeRecovery(key)
        self.recovery = recovery
        usingColdGrant = false
        epoch = UUID()
        let enrollment = NativeVoiceEnrollment(key: key, edge: edge, contextEpoch: { [weak self] in self?.epoch },
            coordinatorReady: { [weak self] in self?.permitSource != nil },
            requestPermit: { [weak self] id, reply in
                guard let source = self?.permitSource else { reply(nil); return }
                source.request(installation: id, done: reply)
            }, endLocalSeat: { [weak self] in self?.stopBridge() }, recovery: recovery)
        self.enrollment = enrollment
        enrollment.exchange(bootstrap: voucher, onExchangeVerified: { [weak self] in self?.startBridge() }, progress: progress) { [weak self] ok in
            guard let self else { done(false); return }
            if ok, let grant = self.enrollment?.currentGrant() { self.deadline(at: grant.expiry) }
            else if !ok {
                self.stopBridge()
                self.enrollment = nil
                self.epoch = nil
            }
            done(ok)
        }
    }

    private func startBridge() {
        guard bridge == nil, let router = NativeVoiceWireRouter(endpoint: Self.websocket, allowedHost: Self.host,
            currentGrant: { [weak self] in
                guard let self else { return nil }
                if let grant = self.enrollment?.currentGrant() { return grant }
                if self.usingColdGrant, let key = self.key { return self.recovery?.socketGrant(key: key) }
                return nil
            }, registerToken: { [weak self] token in
                guard let self, !self.stopping else { return }
                if self.usingColdGrant {
                    // A previously acknowledged registration remains authoritative.
                    // A system invalidation revokes it; a fresh pairing must enroll
                    // again if APNs later rotates its token.
                    if token == nil { self.invalidate() }
                    return
                }
                self.enrollment?.updateToken(token)
            }) else { return }
        let transport = NativeClaimedVoiceTransport(router: router)
        self.transport = transport
        bridge = NativeVoiceBridge(transport: transport)
    }

    private func invalidate(done: ((Bool) -> Void)? = nil) {
        let prior = recovery?.recoverForRevalidation()
        epoch = nil
        usingColdGrant = false
        flightExpiry?.cancel()
        flightExpiry = nil
        if prior == nil { enrollment?.invalidate() }
        else { enrollment?.invalidate(requestRemote: false) }
        enrollment = nil
        try? recovery?.revokeLocal()
        stopBridge()
        guard let prior else { done?(false); return }
        edge.revoke(installationId: prior.installationId, generation: .init(nativeToken: prior.token,
            nativeActorAssertion: prior.nativeActorAssertion, expiresAt: prior.expiresAt)) { verified in
            DispatchQueue.main.async { done?(verified) }
        }
    }

    private func stopBridge() {
        guard !stopping else { return }
        stopping = true
        let closing = bridge
        bridge = nil
        transport = nil
        closing?.stop()
        stopping = false
    }

    private func makeRecovery(_ key: SecureEnclaveVoiceInstallation) -> NativeVoiceColdRecovery {
        .init(storage: NativeVoiceColdKeychain(), installationId: key.installationId, keyFingerprint: key.publicKeyFingerprint)
    }

    private func deadline(at expiry: Date) {
        flightExpiry?.cancel()
        let request = DispatchWorkItem { [weak self] in self?.invalidate() }
        flightExpiry = request
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, expiry.timeIntervalSinceNow), execute: request)
    }
}
#endif
