#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
device=""
cleanup() {
    if [[ -n "$device" ]]; then
        xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
        xcrun simctl delete "$device" >/dev/null 2>&1 || true
    fi
    rm -rf "$tmp"
}
trap cleanup EXIT
mkdir "$tmp/Fixture.app"
cat > "$tmp/Fixture.app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.oyi.fixture.nativevoice</string>
<key>CFBundleExecutable</key><string>Fixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSRequiresIPhoneOS</key><true/>
<key>UILaunchScreen</key><dict/>
</dict></plist>
PLIST
cat > "$tmp/main.swift" <<'SWIFT'
import UIKit

// UI-only checks, not hardware. A fixture stub provides both the unavailable
// path and deterministic public pin bytes for display/copy verification.
final class SecureEnclaveVoiceInstallation {
    enum Unavailable: Error { case noEnclave }
    static var shouldSucceed = false
    let installationId = UUID(uuidString: "11111111-2222-3333-4444-555555555555")!
    let publicKeyFingerprint = String(repeating: "a", count: 64)
    let publicKeySPKI = Data([0xfb, 0xff, 0x00, 0xf0])
    static func loadOrCreate(allowCreate: Bool) throws -> SecureEnclaveVoiceInstallation {
        guard shouldSucceed else { throw Unavailable.noEnclave }
        return .init()
    }
}

enum NativeVoiceEnrollmentPhase: String {
    case session, exchange, push, register
}
func visit(_ view: UIView) -> [UIView] { [view] + view.subviews.flatMap(visit) }
func verify() -> Bool {
    let unconfigured = NativeVoiceEnrollmentScreen(configuration: nil)
    unconfigured.loadViewIfNeeded()
    let initial = visit(unconfigured.view)
    let unavailableVoucher = initial.compactMap { $0 as? UITextField }.first
    guard unavailableVoucher?.isHidden == true,
          let pair = initial.compactMap({ $0 as? UIButton }).first(where: { $0.titleLabel?.text == "Generate or show installation" }) else { return false }
    pair.sendActions(for: .touchUpInside)
    let failure = initial.compactMap { $0 as? UILabel }.contains { $0.text?.contains("No substitute key") == true }
    SecureEnclaveVoiceInstallation.shouldSucceed = true
    pair.sendActions(for: .touchUpInside)
    let labels = initial.compactMap { $0 as? UILabel }
    let expected = "Installation ID: 11111111-2222-3333-4444-555555555555\nPublic SPKI SHA-256: " +
        String(repeating: "a", count: 64) + "\nPublic SPKI DER (base64url): -_8A8A"
    let shown = labels.contains { $0.text == expected }
    let copy = initial.compactMap { $0 as? UIButton }.first { $0.titleLabel?.text == "Copy public pairing details" }
    copy?.sendActions(for: .touchUpInside)
    let copied = UIPasteboard.general.string == expected
    let ready = NativeVoiceEnrollmentScreen(configuration: .init(canEnroll: { true },
        submit: { _, _, _, _ in preconditionFailure("Fixture must not submit") }, revoke: { _ in }))
    ready.loadViewIfNeeded()
    let permittedUI = visit(ready.view)
    let voucher = permittedUI.compactMap { $0 as? UITextField }.first
    let form = permittedUI.compactMap { $0 as? UIStackView }.first { $0.arrangedSubviews.contains { $0 is UITextField } }
    let formOrder = form?.arrangedSubviews.prefix(4).map { view -> String in
        if view is UITextField { return "voucher" }
        if let button = view as? UIButton { return button.titleLabel?.text ?? "" }
        return view is UILabel ? "status" : ""
    }
    let keyboardBar = voucher?.inputAccessoryView as? UIToolbar
    let keyboardSafe = keyboardBar?.bounds.height == 44 && keyboardBar?.items?.last?.title == "Enroll" &&
        voucher?.delegate != nil && voucher?.returnKeyType == .done
    return failure && shown && copied && keyboardSafe &&
        formOrder == ["Generate or show installation", "voucher", "Enroll in private sandbox", "status"] &&
        voucher?.isSecureTextEntry == true && voucher?.isHidden == false && voucher?.isEnabled == false
}

final class FixtureDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let passed = verify()
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("result.txt")
        try? (passed ? "PASS" : "FAIL").write(to: file, atomically: true, encoding: .utf8)
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(FixtureDelegate.self))
SWIFT
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
xcrun swiftc -D DEBUG -D OYI_PRIVATE_NATIVE_VOICE_SANDBOX -sdk "$sdk" \
    -target "$(uname -m)-apple-ios15.0-simulator" -o "$tmp/Fixture.app/Fixture" \
    "$tmp/main.swift" "$root/ios/App/App/NativeVoiceEnrollmentScreen.swift"
codesign --force --sign - "$tmp/Fixture.app"
device="$(xcrun simctl create "Oyi private native UI fixture" "iPhone 16e")"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl install "$device" "$tmp/Fixture.app"
xcrun simctl launch "$device" com.oyi.fixture.nativevoice
data="$(xcrun simctl get_app_container "$device" com.oyi.fixture.nativevoice data)"
for i in {1..20}; do
    if [[ -f "$data/tmp/result.txt" ]]; then
        [[ "$(cat "$data/tmp/result.txt")" == PASS ]]
        echo "Native enrollment UI offline simulator fixture passed"
        exit 0
    fi
    sleep 1
done
echo "Native enrollment UI fixture did not return" >&2
exit 1
