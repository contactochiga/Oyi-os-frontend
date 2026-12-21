#if DEBUG && OYI_PRIVATE_NATIVE_VOICE_SANDBOX
import Foundation
import WebKit
import os.log

/// No entry point constructs this in a public or ordinary debug build.
/// The approved host is build/operator configuration, not WebView input.
final class NativeVoiceSplitEdge: NativeVoiceEnrollmentEdge {
    let origin: URL
    private let network: URLSession

    init?(origin: URL, approvedHost: String, network: URLSession? = nil) {
        guard let parts = URLComponents(url: origin, resolvingAgainstBaseURL: false),
              parts.scheme == "https", parts.host == approvedHost, !approvedHost.isEmpty,
              parts.port == nil, parts.path.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else { return nil }
        self.origin = origin
        if let network { self.network = network }
        else {
            let config = URLSessionConfiguration.ephemeral
            config.httpCookieStorage = nil
            config.httpShouldSetCookies = false
            config.urlCredentialStorage = nil
            config.urlCache = nil
            config.timeoutIntervalForRequest = 6
            config.timeoutIntervalForResource = 8
            self.network = URLSession(configuration: config, delegate: PrivateVoiceRejectRedirect(), delegateQueue: nil)
        }
    }

    func exchange(installationId: UUID, bootstrap: String, permit: String, signature: String,
                  done: @escaping (NativeVoiceEnrollmentGeneration?) -> Void) {
        send("exchange", installationId: installationId, body: ["bootstrap": bootstrap, "permit": permit, "signature": signature]) { response in
            guard let token = response?["nativeToken"] as? String,
                  let assertion = response?["nativeActorAssertion"] as? String,
                  let expiry = Self.expiry(response?["expiresAt"]) else { done(nil); return }
            done(.init(nativeToken: token, nativeActorAssertion: assertion, expiresAt: expiry))
        }
    }

    func challenge(installationId: UUID, generation: NativeVoiceEnrollmentGeneration,
                   done: @escaping (NativeVoiceEnrollmentChallenge?) -> Void) {
        send("challenge", installationId: installationId, generation: generation) { response in
            guard let text = response?["challengeId"] as? String, let id = UUID(uuidString: text),
                  text == id.uuidString.lowercased(), let value = response?["challenge"] as? String,
                  value.utf8.count == 43, let challenge = Data(base64Encoded: value.replacingOccurrences(of: "-", with: "+")
                    .replacingOccurrences(of: "_", with: "/") + "="), challenge.count == 32,
                  let expiry = Self.expiry(response?["expiresAt"]) else { done(nil); return }
            done(.init(challengeId: id, challenge: challenge, expiresAt: expiry))
        }
    }

    func register(installationId: UUID, generation: NativeVoiceEnrollmentGeneration,
                  registration: NativeVoiceEnrollmentRegistration, done: @escaping (Date?) -> Void) {
        send("register", installationId: installationId, generation: generation, body: [
            "challengeId": registration.challengeId.uuidString.lowercased(), "publicKeySpki": registration.publicKeySPKI,
            "signature": registration.signature, "token": registration.token
        ]) { response in
            done(response?["ok"] as? Bool == true ? Self.expiry(response?["expiresAt"]) : nil)
        }
    }

    func revoke(installationId: UUID, generation: NativeVoiceEnrollmentGeneration) {
        revoke(installationId: installationId, generation: generation, done: { _ in })
    }

    func revoke(installationId: UUID, generation: NativeVoiceEnrollmentGeneration, done: @escaping (Bool) -> Void) {
        send("revoke", installationId: installationId, generation: generation) { response in
            done(response?["ok"] as? Bool == true)
        }
    }

    private func send(_ path: String, installationId: UUID, generation: NativeVoiceEnrollmentGeneration? = nil,
                      body fields: [String: String] = [:], done: @escaping ([String: Any]?) -> Void) {
        let endpoint = origin.appendingPathComponent("voice/native/" + path)
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.httpShouldHandleCookies = false
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let install = installationId.uuidString.lowercased()
        request.setValue(install, forHTTPHeaderField: "X-Oyi-Native-Installation")
        if let generation {
            guard generation.expiresAt > Date() else { done(nil); return }
            request.setValue("Bearer " + generation.nativeActorAssertion, forHTTPHeaderField: "Authorization")
            request.setValue(generation.nativeToken, forHTTPHeaderField: "X-Oyi-Native-Pilot")
        }
        var body = fields
        body["installationId"] = install
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        guard request.httpBody != nil else { done(nil); return }
        network.dataTask(with: request) { data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            let logger = OSLog(subsystem: "com.ochiga.oyios.voice", category: "PrivateEnrollment")
            // Endpoint class and HTTP status only, never bodies/identifiers/errors.
            os_log("phase=%{public}@ status=%{public}d", log: logger, type: .default, path, Int32(status))
            guard error == nil, let http = response as? HTTPURLResponse,
                  http.url == endpoint, http.statusCode == 200,
                  let data, data.count <= 8192,
                  let result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { done(nil); return }
            done(result)
        }.resume()
    }

    static func expiry(_ value: Any?) -> Date? {
        guard let text = value as? String, text.hasSuffix("Z") else { return nil }
        let date = ISO8601DateFormatter()
        date.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return date.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }
}

private final class PrivateVoiceRejectRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// The native caller sends only a public installation ID and fixed sandbox
/// origin into the trusted bundled WebView. The result is narrowed to a permit
/// and expiry; it cannot export the app token or submit the native voucher.
@available(iOS 14.0, *)
final class NativeVoiceBundledPermitSource: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?
    private let origin: URL
    private let invalidate: () -> Void

    init(webView: WKWebView, privateEdge: NativeVoiceSplitEdge, invalidate: @escaping () -> Void) {
        self.webView = webView
        self.origin = privateEdge.origin
        self.invalidate = invalidate
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "oyiPrivateVoiceInvalidate", message.frameInfo.isMainFrame,
              Self.isBundledOrigin(scheme: message.frameInfo.securityOrigin.protocol,
                                   host: message.frameInfo.securityOrigin.host,
                                   port: message.frameInfo.securityOrigin.port),
              message.body is NSNull else { return }
        invalidate()
    }

    func request(installation: UUID, done: @escaping (NativeVoiceForegroundPermit?) -> Void) {
        guard let webView, Self.isBundled(webView.url) else { done(nil); return }
        webView.callAsyncJavaScript(
            "return await window.__oyiPrivateVoicePermit?.(installationId, nativeOrigin) || null",
            arguments: ["installationId": installation.uuidString.lowercased(), "nativeOrigin": origin.absoluteString],
            in: nil, in: .page
        ) { [weak webView] result in
            guard Self.isBundled(webView?.url), case .success(let value) = result,
                  let row = value as? [String: Any], Set(row.keys) == ["permit", "expiresAt"],
                  let permit = row["permit"] as? String, let expiry = NativeVoiceSplitEdge.expiry(row["expiresAt"]) else {
                done(nil); return
            }
            done(.init(permit: permit, expiresAt: expiry))
        }
    }

    private static func isBundled(_ url: URL?) -> Bool {
        guard let url else { return false }
        return isBundledOrigin(scheme: url.scheme, host: url.host, port: url.port ?? 0) &&
            url.user == nil && url.password == nil
    }

    private static func isBundledOrigin(scheme: String?, host: String?, port: Int) -> Bool {
        guard host == "localhost" else { return false }
        return (scheme == "capacitor" && port == 0) || (scheme == "https" && [0, 443].contains(port))
    }
}
#endif
