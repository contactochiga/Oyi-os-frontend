#if DEBUG && OYI_PRIVATE_NATIVE_VOICE_SANDBOX
import UIKit

/// Private Apple-native screen, not a Capacitor plugin or JS bridge.
/// The caller must be a Debug-only, explicitly approved sandbox host.
final class NativeVoiceEnrollmentScreen: UIViewController, UITextFieldDelegate {
    struct Configuration {
        // Only a verified native Consumer session for the exact sandbox is
        // allowed to construct this. Never feed it a WebView JWT.
        let canEnroll: () -> Bool
        let submit: (SecureEnclaveVoiceInstallation, String, @escaping (NativeVoiceEnrollmentPhase) -> Void, @escaping (Bool) -> Void) -> Void
        let revoke: (@escaping (Bool) -> Void) -> Void
    }

    private let configuration: Configuration?
    private var installation: SecureEnclaveVoiceInstallation?
    private let summary = UILabel()
    private let status = UILabel()
    private let voucher = UITextField()
    private lazy var pairButton = button("Generate or show installation", action: #selector(loadPin))
    private lazy var copyButton = button("Copy public pairing details", action: #selector(copyPin))
    private lazy var enrollButton = button("Enroll in private sandbox", action: #selector(submit))
    private lazy var revokeButton = button("Revoke sandbox enrollment", action: #selector(revoke))
    private var pending = false
    private var phase: NativeVoiceEnrollmentPhase = .session
    private lazy var keyboardEnroll = UIBarButtonItem(title: "Enroll", style: .done, target: self, action: #selector(submit))

    init(configuration: Configuration?) {
        self.configuration = configuration
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Private voice setup"
        view.backgroundColor = .systemBackground
        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(close))
        let description = UILabel()
        description.text = "Pair this iPhone with the private Oyi voice sandbox. Share only these public pairing details with the approved operator: installation ID, public key fingerprint and public key."
        description.numberOfLines = 0
        description.font = .preferredFont(forTextStyle: .body)
        summary.numberOfLines = 0
        summary.lineBreakMode = .byCharWrapping
        summary.font = .preferredFont(forTextStyle: .footnote)
        summary.accessibilityIdentifier = "privateVoicePairingDetails"
        status.numberOfLines = 0
        status.textColor = .secondaryLabel
        status.font = .preferredFont(forTextStyle: .footnote)
        voucher.placeholder = "One-time setup voucher"
        voucher.isSecureTextEntry = true
        voucher.textContentType = .oneTimeCode
        voucher.autocapitalizationType = .none
        voucher.autocorrectionType = .no
        voucher.spellCheckingType = .no
        voucher.smartQuotesType = .no
        voucher.smartDashesType = .no
        voucher.smartInsertDeleteType = .no
        voucher.borderStyle = .roundedRect
        voucher.accessibilityIdentifier = "privateVoiceVoucher"
        voucher.delegate = self
        voucher.returnKeyType = .done
        let keyboardControls = UIToolbar(frame: CGRect(x: 0, y: 0, width: view.bounds.width, height: 44))
        keyboardControls.items = [
            UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(dismissKeyboard)),
            UIBarButtonItem(barButtonSystemItem: .flexibleSpace, target: nil, action: nil),
            keyboardEnroll
        ]
        voucher.inputAccessoryView = keyboardControls

        let scroll = UIScrollView()
        let stack = UIStackView(arrangedSubviews: [pairButton, voucher, enrollButton, status, revokeButton, description, summary, copyButton])
        stack.axis = .vertical
        stack.spacing = 14
        view.addSubview(scroll)
        scroll.addSubview(stack)
        scroll.translatesAutoresizingMaskIntoConstraints = false
        stack.translatesAutoresizingMaskIntoConstraints = false
        if #available(iOS 15.0, *) {
            scroll.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor).isActive = true
        } else {
            scroll.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor).isActive = true
        }
        NSLayoutConstraint.activate([
            scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            stack.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor, constant: -20),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 24),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -20),
            stack.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -40)
        ])
        status.text = configuration == nil ? "Pairing details only. The approved native session and sandbox are not configured." : "Generate the public pairing details first."
        refreshControls()
    }

    override func viewWillDisappear(_ animated: Bool) {
        voucher.text = nil
        super.viewWillDisappear(animated)
    }

    private func button(_ title: String, action: Selector) -> UIButton {
        let control = UIButton(type: .system)
        control.setTitle(title, for: .normal)
        control.addTarget(self, action: action, for: .touchUpInside)
        control.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        return control
    }

    private func refreshControls() {
        let available = configuration?.canEnroll() == true
        pairButton.isEnabled = !pending
        copyButton.isEnabled = installation != nil && !pending
        voucher.isHidden = !available
        enrollButton.isHidden = !available
        revokeButton.isHidden = configuration == nil
        voucher.isEnabled = installation != nil && !pending
        enrollButton.isEnabled = installation != nil && !pending
        keyboardEnroll.isEnabled = available && installation != nil && !pending
        revokeButton.isEnabled = !pending
    }

    @objc private func loadPin() {
        guard !pending else { return }
        do {
            let install = try SecureEnclaveVoiceInstallation.loadOrCreate(allowCreate: true)
            installation = install
            summary.text = publicPairingDetails(install)
            status.text = configuration?.canEnroll() == true
                ? "Have the approved operator verify this pin before entering the one-time voucher."
                : "Pin created. Enrollment is unavailable until the approved sandbox and native sign-in are connected."
        } catch {
            installation = nil
            summary.text = nil
            status.text = "A Secure Enclave pairing key is unavailable on this device. No substitute key was created."
        }
        refreshControls()
    }

    private func publicPairingDetails(_ install: SecureEnclaveVoiceInstallation) -> String {
        let publicDER = install.publicKeySPKI.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        return "Installation ID: " + install.installationId.uuidString.lowercased() +
            "\nPublic SPKI SHA-256: " + install.publicKeyFingerprint +
            "\nPublic SPKI DER (base64url): " + publicDER
    }

    @objc private func copyPin() {
        guard let installation else { return }
        // Explicit only, local to this device, short-lived clipboard entry.
        UIPasteboard.general.setItems([["public.utf8-plain-text": publicPairingDetails(installation)]],
                                      options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
    }

    @objc private func submit() {
        guard !pending, let installation, let configuration, configuration.canEnroll(),
              let value = voucher.text?.trimmingCharacters(in: .whitespacesAndNewlines),
              value.utf8.count == 43, value.last.map({ "AEIMQUYcgkosw048".contains($0) }) == true,
              value.utf8.allSatisfy({
                  (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95
              }) else {
            voucher.resignFirstResponder()
            status.text = "The voucher format didn’t match. Check your entry and tap Enroll again."
            UIAccessibility.post(notification: .announcement, argument: status.text)
            return
        }
        voucher.text = nil
        voucher.resignFirstResponder()
        pending = true
        phase = .session
        status.text = phase.rawValue
        refreshControls()
        configuration.submit(installation, value, { [weak self] phase in
            guard let self, self.pending else { return }
            self.phase = phase
            self.status.text = phase.rawValue
        }) { [weak self] verified in
            DispatchQueue.main.async {
                guard let self else { return }
                self.pending = false
                self.status.text = verified ? "This device is enrolled in the private voice sandbox."
                    : self.phaseFailureMessage()
                UIAccessibility.post(notification: .announcement, argument: self.status.text)
                self.refreshControls()
            }
        }
    }

    private func phaseFailureMessage() -> String {
        switch phase {
        case .session: return "Couldn’t verify the fresh Oyi sign-in. No enrollment confirmed."
        case .exchange: return "The pairing or voucher could not be verified. Ask the operator to check readiness."
        case .push: return "The iPhone’s private VoIP token did not register in time."
        case .register: return "Oyi did not confirm the device registration."
        }
    }

    @objc private func revoke() {
        guard !pending, let configuration else { return }
        voucher.text = nil
        pending = true
        refreshControls()
        configuration.revoke { [weak self] confirmed in
            DispatchQueue.main.async {
                guard let self else { return }
                self.pending = false
                self.status.text = confirmed ? "The private enrollment was revoked." :
                    "Local enrollment was stopped; remote revocation is not confirmed."
                self.refreshControls()
            }
        }
    }

    @objc private func dismissKeyboard() { voucher.resignFirstResponder() }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        return true
    }

    @objc private func close() {
        voucher.text = nil
        dismiss(animated: true)
    }
}
#endif
