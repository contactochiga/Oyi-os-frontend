import AVFoundation
import CallKit
import PushKit

struct VerifiedNativeInvite {
    let id: UUID
    let expiresAt: Date
    let handoff: String
}

// Implement in native code only. Never send PushKit credentials to the WebView.
protocol NativeVoiceTransport: AnyObject {
    func rotateVoIPToken(_ token: Data?)
    func permitsInvite(_ invite: VerifiedNativeInvite) -> Bool
    func prepareAnswer(invite: VerifiedNativeInvite, completion: @escaping (Bool) -> Void)
    func end(id: UUID)
    func activateAudio(_ session: AVAudioSession)
    func deactivateAudio()
    func reset()
}

final class NativeVoiceBridge: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
    // Deliberately unconfigured until native media, signed invites, and APNs
    // authorization are implemented and reviewed together.
    static func configuredTransport() -> NativeVoiceTransport? { nil }

    private let transport: NativeVoiceTransport
    private let provider: CXProvider
    private var registry: PKPushRegistry?
    private var active: UUID?
    private var pendingInvite: VerifiedNativeInvite?
    private var pendingAnswer: CXAnswerCallAction?
    private var unansweredDeadline: DispatchWorkItem?

    init(transport: NativeVoiceTransport) {
        self.transport = transport
        let configuration: CXProviderConfiguration
        if #available(iOS 14.0, *) { configuration = CXProviderConfiguration() }
        else { configuration = CXProviderConfiguration(localizedName: "Oyi") }
        configuration.includesCallsInRecents = true
        configuration.supportsVideo = false
        configuration.maximumCallGroups = 1
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportedHandleTypes = [.generic]
        self.provider = CXProvider(configuration: configuration)
        super.init()
        (transport as? NativeClaimedVoiceTransport)?.remoteEnd = { [weak self] id, remoteHangup in
            self?.remoteEnded(id: id, reason: remoteHangup ? .remoteEnded : .failed)
        }
        provider.setDelegate(self, queue: .main)
        let registry = PKPushRegistry(queue: .main)
        self.registry = registry
        registry.delegate = self
        registry.desiredPushTypes = [.voIP]
    }

    func stop() {
        registry?.desiredPushTypes = []
        registry?.delegate = nil
        registry = nil
        transport.rotateVoIPToken(nil)
        provider.invalidate()
        providerDidReset(provider)
    }

    func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        if type == .voIP { transport.rotateVoIPToken(pushCredentials.token) }
    }

    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        if type == .voIP { transport.rotateVoIPToken(nil) }
    }

    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
                      for type: PKPushType, completion: @escaping () -> Void) {
        guard type == .voIP else { completion(); return }
        let dictionary = payload.dictionaryPayload
        let rawID = dictionary["callId"] as? String
        let id = rawID.flatMap(UUID.init(uuidString:))
        let handoff = dictionary["handoff"] as? String
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let rawExpiry = dictionary["expiresAt"] as? String
        let expiry = rawExpiry.flatMap { formatter.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) }
        var invite: VerifiedNativeInvite?
        if dictionary["v"] as? Int == 1, let id, rawID == id.uuidString.lowercased(),
           let expiry, rawExpiry?.hasSuffix("Z") == true, expiry.timeIntervalSinceNow > 0,
           expiry.timeIntervalSinceNow <= 60, let handoff, handoff.utf8.count == 43,
           handoff.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil {
            let candidate = VerifiedNativeInvite(id: id, expiresAt: expiry, handoff: handoff)
            if transport.permitsInvite(candidate) { invite = candidate }
        }
        let verified = invite != nil && active == nil
        let duplicate = id != nil && id == active
        let reportID = (verified || duplicate ? id : nil) ?? UUID()
        if verified { active = reportID; pendingInvite = invite }
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: "Oyi voice call")
        // Legacy PushKit requires reporting delivered VoIP pushes immediately.
        // Unverified/busy deliveries expose no caller data and are ended at once.
        provider.reportNewIncomingCall(with: reportID, update: update) { [weak self] error in
            defer { completion() }
            guard let self else { return }
            if verified, self.active == reportID {
                if error != nil {
                    self.finish(id: reportID)
                } else if let pending = self.pendingInvite, pending.id == reportID {
                    self.scheduleUnanswered(pending)
                }
            } else if error == nil && !verified && !duplicate {
                self.provider.reportCall(with: reportID, endedAt: Date(), reason: .failed)
            }
        }
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        guard active == action.callUUID, pendingAnswer == nil, let invite = pendingInvite, invite.expiresAt > Date() else { action.fail(); return }
        clearUnansweredDeadline()
        pendingAnswer = action
        let id = action.callUUID
        pendingInvite = nil
        transport.prepareAnswer(invite: invite) { [weak self] ready in
            DispatchQueue.main.async {
                guard let self, self.pendingAnswer === action, self.active == id else { return }
                self.pendingAnswer = nil
                if ready { action.fulfill() }
                else {
                    action.fail()
                    self.finish(id: id)
                    self.provider.reportCall(with: id, endedAt: Date(), reason: .failed)
                }
            }
        }
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        guard active == action.callUUID,
              (transport as? NativeClaimedVoiceTransport)?.setMuted(action.isMuted) == true else { action.fail(); return }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        guard active == action.callUUID else { action.fail(); return }
        finish(id: action.callUUID)
        action.fulfill()
    }

    func remoteEnded(id: UUID, reason: CXCallEndedReason) {
        guard active == id else { return }
        finish(id: id)
        provider.reportCall(with: id, endedAt: Date(), reason: reason)
    }

    func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
        if let answer = action as? CXAnswerCallAction, pendingAnswer === answer {
            finish(id: answer.callUUID)
            provider.reportCall(with: answer.callUUID, endedAt: Date(), reason: .failed)
        }
    }

    private func scheduleUnanswered(_ invite: VerifiedNativeInvite) {
        clearUnansweredDeadline()
        let expiration = DispatchWorkItem { [weak self] in
            guard let self, self.active == invite.id, self.pendingInvite?.id == invite.id else { return }
            self.finish(id: invite.id)
            self.provider.reportCall(with: invite.id, endedAt: Date(), reason: .unanswered)
        }
        unansweredDeadline = expiration
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, invite.expiresAt.timeIntervalSinceNow), execute: expiration)
    }

    private func clearUnansweredDeadline() {
        unansweredDeadline?.cancel()
        unansweredDeadline = nil
    }

    private func finish(id: UUID) {
        clearUnansweredDeadline()
        active = nil
        pendingInvite = nil
        pendingAnswer?.fail()
        pendingAnswer = nil
        transport.end(id: id)
    }

    func providerDidReset(_ provider: CXProvider) {
        clearUnansweredDeadline()
        active = nil
        pendingInvite = nil
        pendingAnswer?.fail()
        pendingAnswer = nil
        transport.reset()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        if active != nil { transport.activateAudio(audioSession) }
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        transport.deactivateAudio()
    }
}

// MARK: - Unmounted outgoing caller seat

/// A real native backend adapter must return a scoped reservation before this
/// can be invoked. No browser call or untrusted identifier can start this seat.
/// CallKit provider integration is deliberately not mounted in this draft.
struct NativeOutgoingReservation {
    let callId: UUID
    let expiresAt: Date
}

final class NativeOutgoingLifecycle {
    enum State: Equatable { case reserved, starting, connecting, connected }
    private(set) var state: State?
    private(set) var reservation: NativeOutgoingReservation?
    private let now: () -> Date
    init(now: @escaping () -> Date = Date.init) { self.now = now }

    func reserve(_ value: NativeOutgoingReservation) -> Bool {
        guard reservation == nil, value.expiresAt > now(),
              value.expiresAt.timeIntervalSince(now()) <= 30 else { return false }
        reservation = value
        state = .reserved
        return true
    }

    func begin(_ id: UUID) -> Bool {
        guard let reservation, reservation.callId == id, reservation.expiresAt > now(),
              state == .reserved else { return false }
        state = .starting
        return true
    }

    func started(_ id: UUID) -> Bool {
        guard reservation?.callId == id, state == .starting else { return false }
        state = .connecting
        return true
    }

    func mediaReady(_ id: UUID) -> Bool {
        guard reservation?.callId == id, state == .connecting else { return false }
        state = .connected
        return true
    }

    func finish(_ id: UUID) -> Bool {
        guard reservation?.callId == id else { return false }
        reservation = nil
        state = nil
        return true
    }
}

/// Works with the same CXProvider that will own the actual native caller audio
/// session. The future authorized coordinator is the only conformer/invoker.
protocol NativeOutgoingSeatBackend: AnyObject {
    func startReservedCall(_ id: UUID, completion: @escaping (Bool) -> Void)
    func cancelReservedOrActiveCall(_ id: UUID)
}

final class NativeOutgoingCallKitFacade {
    private let provider: CXProvider
    private let controller: CXCallController
    private let backend: NativeOutgoingSeatBackend
    private let state = NativeOutgoingLifecycle()
    private var startAction: CXStartCallAction?
    private var timeout: DispatchWorkItem?

    init(provider: CXProvider, controller: CXCallController = CXCallController(), backend: NativeOutgoingSeatBackend) {
        self.provider = provider
        self.controller = controller
        self.backend = backend
    }

    /// Called only with an authenticated server reservation for this actual dial.
    func request(_ value: NativeOutgoingReservation) -> Bool {
        dispatchPrecondition(condition: .onQueue(.main))
        guard state.reserve(value) else { return false }
        let id = value.callId
        let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: "Oyi voice call"))
        action.isVideo = false
        let deadline = DispatchWorkItem { [weak self] in self?.abort(id, report: true) }
        timeout = deadline
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, value.expiresAt.timeIntervalSinceNow), execute: deadline)
        controller.request(CXTransaction(action: action)) { [weak self] error in
            if error != nil { DispatchQueue.main.async { self?.abort(id, report: false) } }
        }
        return true
    }

    /// Route the same CXProvider's actual start callback here; never synthesize.
    func perform(_ action: CXStartCallAction) {
        dispatchPrecondition(condition: .onQueue(.main))
        let id = action.callUUID
        guard state.begin(id) else { action.fail(); return }
        startAction = action
        backend.startReservedCall(id) { [weak self, weak action] accepted in
            DispatchQueue.main.async {
                guard let self, let action, self.startAction === action, self.state.reservation?.callId == id else { return }
                guard accepted, self.state.started(id) else {
                    self.abort(id, report: true)
                    return
                }
                self.startAction = nil
                self.timeout?.cancel()
                let mediaDeadline = DispatchWorkItem { [weak self] in self?.abort(id, report: true) }
                self.timeout = mediaDeadline
                DispatchQueue.main.asyncAfter(deadline: .now() + 25, execute: mediaDeadline)
                self.provider.reportOutgoingCall(with: id, startedConnectingAt: Date())
                action.fulfill()
            }
        }
    }

    /// Actual native ICE/DTLS, CallKit audio activation, and ready media only.
    /// Server consent and WebView events cannot call this in the unmounted draft.
    func actualMediaReady(_ id: UUID) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard state.mediaReady(id) else { return }
        timeout?.cancel()
        timeout = nil
        provider.reportOutgoingCall(with: id, connectedAt: Date())
    }

    func perform(_ action: CXEndCallAction) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard state.reservation?.callId == action.callUUID else { action.fail(); return }
        abort(action.callUUID, report: false)
        action.fulfill()
    }

    func providerReset() {
        dispatchPrecondition(condition: .onQueue(.main))
        if let id = state.reservation?.callId { abort(id, report: false) }
    }

    private func abort(_ id: UUID, report: Bool) {
        guard let previous = state.state, state.finish(id) else { return }
        timeout?.cancel()
        timeout = nil
        startAction?.fail()
        startAction = nil
        backend.cancelReservedOrActiveCall(id)
        if report, previous != .reserved {
            provider.reportCall(with: id, endedAt: Date(), reason: .failed)
        }
    }
}
