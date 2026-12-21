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
        (transport as? NativeClaimedVoiceTransport)?.callerIdentityChanged = { [weak self] id, identity in
            guard let self, self.active == id else { return }
            let update = CXCallUpdate()
            update.remoteHandle = CXHandle(type: .generic, value: identity.displayName)
            update.localizedCallerName = identity.displayName
            self.provider.reportCall(with: id, updated: update)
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
