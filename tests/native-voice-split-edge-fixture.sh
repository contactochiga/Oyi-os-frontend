#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
printf 'import Foundation\nimport os.log\n' > "$tmp/main.swift"
sed -n '/^struct NativeVoiceEnrollmentGeneration/,/^\/\/\/ Private flight/{ /^\/\/\/ Private flight/d; p; }' "$root/ios/App/App/NativeVoiceEnrollment.swift" >> "$tmp/main.swift"
sed -n '/^final class NativeVoiceSplitEdge/,/^\/\/\/ The native caller/{ /^\/\/\/ The native caller/d; p; }' "$root/ios/App/App/NativeVoiceSplitEnrollment.swift" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'
let installation = UUID()
let install = installation.uuidString.lowercased()
let expiry = Date().addingTimeInterval(30)
let until = ISO8601DateFormatter().string(from: expiry)
let id = UUID()
final class FixtureURL: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let req = request
        let url = req.url!
        assert(url.scheme == "https" && url.host == "fixture.invalid")
        assert(req.value(forHTTPHeaderField: "X-Oyi-Native-Installation") == install)
        assert(req.httpMethod == "POST")
        var data = req.httpBody ?? Data()
        if let stream = req.httpBodyStream {
            stream.open()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let read = stream.read(&buffer, maxLength: buffer.count)
                if read <= 0 { break }
                data.append(contentsOf: buffer.prefix(read))
            }
            stream.close()
        }
        let body = (try! JSONSerialization.jsonObject(with: data)) as! [String: String]
        assert(body["installationId"] == install)
        if url.path == "/voice/native/exchange" {
            assert(req.value(forHTTPHeaderField: "Authorization") == nil &&
                   req.value(forHTTPHeaderField: "X-Oyi-Native-Pilot") == nil)
            assert(body == ["installationId": install, "bootstrap": "fixture-private-voucher",
                            "permit": "fixture-short-permit", "signature": "fixture-p256-proof"])
        } else {
            assert(req.value(forHTTPHeaderField: "Authorization") == "Bearer dedicated-only")
            assert(req.value(forHTTPHeaderField: "X-Oyi-Native-Pilot") == "pilot-only")
            assert(body["bootstrap"] == nil && body["permit"] == nil)
        }
        let response: [String: Any]
        switch url.path {
        case "/voice/native/exchange":
            response = ["nativeToken": "pilot-only", "nativeActorAssertion": "dedicated-only", "expiresAt": until]
        case "/voice/native/challenge":
            response = ["challengeId": id.uuidString.lowercased(), "challenge": String(repeating: "A", count: 43), "expiresAt": until]
        case "/voice/native/register":
            assert(body["publicKeySpki"] == "fixture-pin" && body["challengeId"] == id.uuidString.lowercased())
            response = ["ok": true, "expiresAt": until]
        case "/voice/native/revoke":
            assert(body.count == 1)
            response = ["ok": true]
        default: fatalError("unexpected path: " + url.path)
        }
        let http = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type":"application/json"])!
        client?.urlProtocol(self, didReceive: http, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: response))
        client?.urlProtocolDidFinishLoading(self)
    }
}
let settings = URLSessionConfiguration.ephemeral
settings.protocolClasses = [FixtureURL.self]
let fixture = URLSession(configuration: settings)
assert(NativeVoiceSplitEdge(origin: URL(string: "https://oyi-os.onrender.com")!, approvedHost: "fixture.invalid", network: fixture) == nil)
assert(NativeVoiceSplitEdge(origin: URL(string: "http://fixture.invalid")!, approvedHost: "fixture.invalid", network: fixture) == nil)
let edge = NativeVoiceSplitEdge(origin: URL(string: "https://fixture.invalid")!, approvedHost: "fixture.invalid", network: fixture)!
edge.exchange(installationId: installation, bootstrap: "fixture-private-voucher", permit: "fixture-short-permit",
              signature: "fixture-p256-proof") { value in
    let grant = value!
    edge.challenge(installationId: installation, generation: grant) { challenge in
        assert(challenge?.challenge == Data(repeating: 0, count: 32))
        edge.register(installationId: installation, generation: grant, registration: .init(
            challengeId: challenge!.challengeId, publicKeySPKI: "fixture-pin", signature: "fixture-token-proof", token: "fixture-token"
        )) { expiry in
            assert(expiry != nil)
            edge.revoke(installationId: installation, generation: grant) { ok in
                assert(ok)
                print("Native split HTTPS wire synthetic fixture passed (no network)")
                exit(0)
            }
        }
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 10) { exit(2) }
dispatchMain()
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/fixture"
"$tmp/fixture"
