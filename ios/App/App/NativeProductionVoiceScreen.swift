#if OYI_PRODUCTION_RELEASE_CANARY && OYI_PRODUCTION_VOICE_ENROLLMENT && OYI_PRODUCTION_NATIVE_VOICE_RECEIVE && !DEBUG && !OYI_PRIVATE_NATIVE_VOICE_SANDBOX && !OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
import UIKit
import AVFoundation

/// A native-only ongoing call surface. Its controls route to the already
/// authenticated CallKit seat; it cannot dial or negotiate a second call.
@available(iOS 14.0, *)
final class NativeActiveVoiceScreen: UIViewController {
    private var state: NativeActiveVoicePresentation
    private let muteAction: (Bool, @escaping (Bool) -> Void) -> Void
    private let speakerAction: (Bool) -> Bool
    private let endAction: (@escaping (Bool) -> Void) -> Void
    private let status = UILabel()
    private let caller = UILabel()
    private let evidence = UILabel()
    private let speakerButton = UIButton(type: .system)
    private let muteButton = UIButton(type: .system)
    private let endButton = UIButton(type: .system)
    private var timer: Timer?
    private var routeObserver: NSObjectProtocol?
    private var alertText: String?

    init(state: NativeActiveVoicePresentation, mute: @escaping (Bool, @escaping (Bool) -> Void) -> Void, speaker: @escaping (Bool) -> Bool, end: @escaping (@escaping (Bool) -> Void) -> Void) {
        self.state = state; self.muteAction = mute; self.speakerAction = speaker; self.endAction = end
        super.init(nibName:nil,bundle:nil)
    }
    required init?(coder: NSCoder) { nil }
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let badge = UIImageView(image: UIImage(systemName: "person.crop.circle.fill"))
        badge.tintColor = .systemBlue; badge.contentMode = .scaleAspectFit
        badge.heightAnchor.constraint(equalToConstant: 104).isActive = true
        caller.font = .preferredFont(forTextStyle: .title1); caller.textAlignment = .center; caller.numberOfLines = 2
        status.font = .monospacedDigitSystemFont(ofSize: 17, weight: .regular); status.textAlignment = .center; status.textColor = .secondaryLabel; status.numberOfLines = 2
        setup(speakerButton, icon: "speaker.wave.2", title: "Speaker", red: false, selector: #selector(speakerTapped))
        setup(muteButton, icon: "mic.slash", title: "Mute", red: false, selector: #selector(muteTapped))
        setup(endButton, icon: "phone.down.fill", title: "End call", red: true, selector: #selector(endTapped))
        evidence.font = .preferredFont(forTextStyle:.caption2); evidence.textAlignment = .center; evidence.textColor = .secondaryLabel; evidence.numberOfLines = 0
        let controls = UIStackView(arrangedSubviews:[control(speakerButton,"Speaker"),control(muteButton,"Mute"),control(endButton,"End")]); controls.axis = .horizontal; controls.distribution = .fillEqually; controls.spacing = 20
        let content = UIStackView(arrangedSubviews:[badge,caller,status,controls,evidence]); content.axis = .vertical; content.spacing = 26; content.alignment = .fill
        view.addSubview(content); content.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([content.leadingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.leadingAnchor,constant:30),content.trailingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.trailingAnchor,constant:-30),content.centerYAnchor.constraint(equalTo:view.safeAreaLayoutGuide.centerYAnchor)])
        timer = Timer.scheduledTimer(withTimeInterval:1,repeats:true) { [weak self] _ in self?.render() }
        routeObserver = NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object:nil, queue:.main) { [weak self] _ in self?.render() }
        render()
    }
    deinit { timer?.invalidate(); if let routeObserver { NotificationCenter.default.removeObserver(routeObserver) } }
    func update(_ state: NativeActiveVoicePresentation) { self.state = state; if isViewLoaded { render() } }
    private func setup(_ button:UIButton, icon:String,title:String,red:Bool,selector:Selector) {
        button.setImage(UIImage(systemName:icon),for:.normal); button.tintColor = red ? .white : .label
        button.backgroundColor = red ? .systemRed : .secondarySystemBackground
        button.layer.cornerRadius = 34; button.accessibilityLabel = title
        button.widthAnchor.constraint(equalToConstant:68).isActive = true; button.heightAnchor.constraint(equalToConstant:68).isActive = true
        button.addTarget(self,action:selector,for:.touchUpInside)
    }
    private func control(_ button:UIButton,_ title:String) -> UIStackView {
        let label = UILabel();label.text = title;label.font = .preferredFont(forTextStyle:.caption1);label.textAlignment = .center
        let stack = UIStackView(arrangedSubviews:[button,label]);stack.axis = .vertical;stack.alignment = .center;stack.spacing = 8;return stack
    }
    private func render() {
        caller.text = state.callerName
        evidence.text = state.audioEvidence
        let seconds = max(0,Int(Date().timeIntervalSince(state.connectedAt ?? Date())))
        status.text = alertText ?? (state.connected ? String(format:"%02d:%02d",seconds/60,seconds%60) : state.connectedAt == nil ? "Connecting…" : "Reconnecting…")
        let speaker = AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .builtInSpeaker }
        speakerButton.backgroundColor = speaker ? .systemBlue : .secondarySystemBackground;speakerButton.tintColor = speaker ? .white : .label
        muteButton.backgroundColor = state.muted ? .systemBlue : .secondarySystemBackground;muteButton.tintColor = state.muted ? .white : .label
        speakerButton.accessibilityValue = speaker ? "On" : "Off";muteButton.accessibilityValue = state.muted ? "On" : "Off"
        speakerButton.isEnabled = state.connected;muteButton.isEnabled = state.connected
    }
    @objc private func speakerTapped() {
        let speaker = AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .builtInSpeaker }
        alertText = speakerAction(!speaker) ? nil : "Audio route unavailable";render()
    }
    @objc private func muteTapped() {
        muteAction(!state.muted) { [weak self] ok in self?.alertText = ok ? nil : "Mute unavailable";self?.render() }
    }
    @objc private func endTapped() {
        endButton.isEnabled = false
        endAction { [weak self] ok in if !ok { self?.endButton.isEnabled = true;self?.alertText = "Could not end call";self?.render() } }
    }
}
#endif
