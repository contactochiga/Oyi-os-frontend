# Oyi native iOS voice foundation (dormant)

Uses [Apple's PushKit + CallKit guidance](https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit). The native transport factory always returns nil in this change: no VoIP registration, token upload, lock-screen answer, or external push is enabled. Existing signing and ordinary push are unchanged.

Proposed payload: `{v:1,callId,expiresAt,handoff}`; generic system caller label only, no resident or credential material beyond the short-lived one-time handoff. Native registration must revoke prior credentials on rotation/sign-out. Answer requires authenticated redemption bound to device, account and call, plus native relay media readiness; audio activates only on CallKit activation. A WebView is not a cold-start media path. Before enabling, wire the native transport, verify APNs VoIP topic/environment and signed provisioning, review rejected/duplicate pushes and logout, and certify physical incoming/answer/audio/end in foreground, background, locked and cold states. No live APNs validation performed here.

## Draft native device proof

The isolated App Attest wrapper supports key generation, attestation and operation-specific assertions. Draft client-data format is SHA-256 of UTF-8 `oyi.native-voice.v1:`, the operation (`bind`, `refresh`, `revoke`, or `answer`), one NUL delimiter, and the raw 32-byte server challenge. It never falls back to an ordinary bearer or a software mock. Server verifier, authenticated challenge/session binding, persistent native key lifecycle, and the App Attest entitlement are not enabled here. Before activation, align the byte contract and verify signed Apple attestation, app/environment identity, replay counter, and single-use challenge bound to the authenticated actor, installation and operation.

## Native relay media draft

The incoming native answering seat uses [stasel/WebRTC 154.0.0](https://github.com/stasel/WebRTC/tree/154.0.0), a third-party binary distribution of upstream Chromium WebRTC, not Apple/Google-signed dependency provenance. The release binary SHA-256 matches the pinned package manifest (`a2bcdda93578c82452ceb6e49d54a2746e1bcb4caf7c2fa601ffac8028b58c16`). The included WebRTC BSD notice is a bundled resource. Dependency provenance and redistribution notices still require release review. The adapter accepts an authorized offer and temporary TURN configuration, queues early ICE, acknowledges answer before sending its own candidates, controls mute and speaker natively, and waits for both CallKit audio activation and RTC peer connection before reporting connection. It doesn't certify audibility. No native transport instantiates it: same-seat authenticated answer/signaling, audio handoff and physical testing remain rollout gates.

### Dormant cold-start voice wire

The native-only seat router is designed for the sandbox `wss://<trusted-host>/voice/native/socket` wire. It refuses redirects, waits for the one-use server challenge, signs the pinned-installation bind transcript, and accepts only the exact call ID. Accept, answer/ICE, media state and hangup are sent with the server-bound thread ID; inbound events must match call, thread and home. There is no reconnect or fall-through to the WebView. The native router does not trust the push alone or pass its handoff to web code.

The bridge completes CallKit answer only after the seat accept is acknowledged and relay-only WebRTC has been prepared. CallKit audio activation and actual peer connection state are both required before the client reports connected. Rejecting or losing the claimed seat tears down the audio. The original ring deadline is replaced only by an authenticated accepted-state deadline within the pinned-installation grant.

Run `bash tests/native-voice-seat-fixture.sh` on macOS to exercise the coordinator with a synthetic seat, including wrong-scope events, independent acceptance vs media, mute, teardown and wrong-call denial. This fixture stubs media and does not test APNs, networking or hardware.

The factory remains intentionally unconfigured. Production still needs a mounted authenticated WSS server, native credential and pinned-key provisioning, authenticated PushKit token registration/revocation, APNs sender authorization, and one isolated locked-iPhone acceptance test with audible two-way audio, mute and hangup. The dependency and Apple signing configuration are unchanged by the wire draft.

### Dormant private installation enrollment

`SecureEnclaveVoiceInstallation` can generate an installation UUID and non-exportable Secure Enclave signing key only after a future explicit native enrollment action. The encrypted wrapped-key record is device-only Keychain data available after first unlock; an inaccessible or corrupted record never silently rotates the pin. The server operator must independently pin the installation UUID and SHA-256 fingerprint over the DER SPKI. This is a manual proof setup, not Apple App Attest.

`NativeVoiceEnrollment` only grants access once the exact native Consumer session, private coordinator, one-use operator voucher and PushKit-token proof have all been verified by the injected edge. It serializes token rotations, invalidates local permission immediately on sign-out/revocation, and accepts no auto-renewal. It does not implement HTTP, secure enrollment UI, or a native session source. The cold-recovery draft separately demonstrates guarded persistence for the short native-only credential pair. No voucher, Consumer bearer or PushKit token is stored. Restart before first unlock also cannot use the device-only key.

Run `bash tests/native-voice-enrollment-fixture.sh` to verify the exact private enrollment signature transcript, wrong-state denial, coalesced token rotation, native session replacement, and cleanup of late replies without a network call. This does not exercise actual Secure Enclave hardware.

References: [Apple CryptoKit Secure Enclave signing](https://developer.apple.com/documentation/cryptokit/secureenclave/p256/signing/privatekey), [Apple’s Keychain storage example](https://developer.apple.com/documentation/cryptokit/storing-cryptokit-keys-in-the-keychain), and [Apple Keychain accessibility constants](https://developer.apple.com/documentation/security/item-attribute-keys-and-values).

### Cold recovery boundary (not configured)

The recovery storage draft accepts the paired short native pilot token and signed native actor assertion from the dedicated private enrollment response, after token registration is acknowledged. It is bound locally to the known installation ID and Secure Enclave public-key pin and rejected at or after expiry, on local clock rollback before issue time, after revocation, or while Keychain is inaccessible. Neither credential is the standard session bearer, and the currently live server accepts neither. It cannot claim a call or identify a caller.

The frozen sandbox design uses an authenticated foreground exchange to mint a narrow, short-lived, revocable native voice assertion tied to the original session and device. The assertion is used instead of the Consumer bearer for challenge, registration and socket admission. No such exchange or cold boot has been enabled. It must be revalidated server-side on every admission along with the fresh signed installation challenge; the existing ordinary bearer must not be copied to this store. An authenticated logout must revoke the native generation at the server before closing the original session, even if local deletion fails. Actual app-eviction, restart before first unlock, deliberate user force-quit, and locked-screen CallKit/audio are distinct cases and not covered by this draft.

`bash tests/native-voice-cold-recovery-fixture.sh` verifies local fresh-instance read, wrong pin or installation, future/long/expired tickets, inaccessible storage, and failed-deletion memory fence with synthetic storage. It does not use Keychain hardware or connect to the backend.

### Private UIKit pairing screen

To compile the developer-only screen into an isolated Debug build, add `OYI_PRIVATE_NATIVE_VOICE_SANDBOX` to the existing Swift active compilation conditions, then use the developer launch argument `-OyiNativeVoiceEnrollment`. Neither a URL nor Capacitor JavaScript can open this route. The currently wired screen is pairing-only. It creates a Secure Enclave key only after an explicit tap and displays/copies only the public installation UUID, SPKI SHA-256 fingerprint and unpadded base64url SPKI DER. The copy expires after two minutes and stays on the same device.

An injected future approved native sandbox configuration can display a secure voucher field. The current screen deliberately hides that field: existing Consumer session authority is held by the WebView, and the enrollment flow must never send a voucher or native generation through the WebView or extract its bearer. A reviewed native-only authentication or backend-signed one-use exchange permission is required. No provider connection, PushKit registration or real enrollment occurs from this screen today.

Run `bash tests/native-voice-enrollment-ui-fixture.sh` for the isolated offline UIKit simulator smoke. It uses only an ephemeral simulator and app bundle, not Oyi user data. It exercises the pairing-only/secure field gating and refuses a substitute hardware key, but does not test actual Enclave creation or live enrollment.

### Split signed-in permit (unconfigured private candidate)

The gated signed-in Consumer WebView may request one `/voice/native/permit` after the server verifies its current exact resident and recent password session. Only the installation UUID goes in and only `{permit,expiresAt}` comes back to native; the generic bearer never leaves the WebView. Native then signs the exact UTF-8 newline-separated exchange transcript with the device key and submits permit + separately entered voucher directly to the approved sandbox over HTTPS. No generic bearer is sent to that exchange. Subsequent challenge/register/revoke requests use only the dedicated assertion and pilot token. The WebView's explicit sign-out signal can only remove local authority.

The browser requires the private build flag, iOS Capacitor, the bundled `https://localhost` origin and the exact separately configured HTTPS sandbox origin. A release/global production URL is not wired. The Swift endpoint and WebKit permit source are still uninstantiated: the authorized private host, pinned installation, one-use voucher, logout and approved activation coordinator must be connected after isolated verification. No successful enrollment or iPhone calling is implied.

`bash tests/native-voice-split-edge-fixture.sh` exercises the actual native HTTPS request/response code via a synthetic URL protocol (no network). The enrollment fixture verifies the exact signed exchange transcript and detects stale session/permit handling. The normal enrollment UI fixture does not exercise live auth.

### Approved private acceptance candidate (Build 85)

The opt-in candidate uses **both** Swift conditions `OYI_PRIVATE_NATIVE_VOICE_SANDBOX` and `OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE` with `DEBUG`. The bundled web export needs `NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX=true`, `NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX_ORIGIN=https://oyi-os.onrender.com` and the usual native API origin at that same HTTPS host. No signing credential, pilot voucher or grant is built in. Ordinary signed builds do not assemble the coordinator.

Verification sequence for the authorized test device and exact resident/Facility pair, only after server provisioning:
1. From the opted-in Xcode build, launch with `-OyiNativeVoiceEnrollment`, generate/display the Secure Enclave public pairing UUID, SPKI SHA-256 fingerprint and canonical unpadded base64url SPKI DER, and copy only those public values for the operator to pin.
2. The test resident signs in with a fresh password login in Oyi. Reopen with the same developer launch argument if the pairing screen was dismissed. The server requires a recent password-backed session and the approved exact signing pin. Do not copy the app session bearer.
3. Enter the separately provisioned one-time voucher in the iPhone's native secure field. The verified split exchange enables native registration, but the screen reports enrolled only after the server acknowledges the PushKit token against the installation pin. If unavailable, no fallback to web credentials or ordinary APNs is attempted.
4. On the authorized Facility chat, exercise a single call while the iPhone is backgrounded/locked after its first unlock. Verify actual ring, answer, audible speech both ways, mute and hangup; observe the corresponding call record. End/revoke the private flight immediately after checking it. Deliberate force-quit and before-first-unlock are not claimed.

The opted-in build attempts cold restore without the screen launch argument only if a previous short registration was acknowledged, its device-only record still matches the Secure Enclave key/pin, and the lease is unexpired. Cold media still requires the exact scoped authenticated WSS call-seat grant. A cold PushKit invalidation revokes the lease; APNs token rotation after cold restart requires re-enrollment for this acceptance build. The exact same Render service is used for native HTTPS and WSS, but enabling its isolated allowlist, APNs sandbox and same-call dialer is an external operator action. Preparing this package does not take those actions.

The approved operator must decode the public SPKI DER, verify its SHA-256 exactly matches the displayed fingerprint, and pin it alongside the installation UUID. The pairing clipboard contains only these three public fields, never the voucher, private key, bearer, assertion or PushKit token.

### Phone Recents acceptance (private native pilot only)

The iOS bridge explicitly includes native calls in Recents. An admitted
incoming call that reaches its invite deadline without an answer reports
`unanswered` under the original call ID; answer, hangup, reset, and scope
revocation cancel that deadline. The push still carries no participant name
or private phone number. This does not backfill call history or change
who can place or receive calls.

Run `bash tests/native-voice-recents-fixture.sh` for new, duplicate, answered,
and reset-before-expiry cases against the actual bridge with simulated iOS
interfaces. This is not a device test.

Before widening the pilot, verify on each enrolled role an outgoing call,
an answered incoming call, and a missed call. Each should have one system
record with the correct direction and one record on the same authorized Oyi
thread. Verify duplicate/busy/revoked invites never look like a legitimate
new call. For display names, use only identity from an authenticated,
call-bound source; do not include private numbers or trust arbitrary push
text. The currently allowed cold-start route is Facility to the enrolled
Consumer, not the reverse. The responding app and the originating app
need separate native lifecycle paths; web calling remains in-app only.

### Outgoing system Phone Recents acceptance gate

Build 90 bundles the standard foreground Messages caller and recipient, but that path uses the WKWebView socket and WebRTC, with no `CXStartCallAction`. Enabling `includesCallsInRecents` on the private native provider covers only calls actually handled by that provider, not foreground calls placed or accepted solely in Messages. The current native signaling/relay implementation handles the answering seat only. Adding a standalone CallKit transaction alongside the existing web dial would create unverified or duplicate call records and race for iOS audio activation. Keep outgoing system integration disabled until the caller seat can replace (not accompany) the web dial.

Implementation requirements for the guarded caller seat:
1. One explicit handset tap and one scoped native backend reservation. The server authorizes the actual current actor, counterpart, estate, home and canonical thread. Reservation generates one call UUID but does not ring; only a one-use, authorized start can ring that UUID. No JS-only UUID, status or promise result may manufacture Phone history.
2. Submit one `CXStartCallAction` using the server UUID. In its provider callback validate the same still-live reservation, perform the one-use start, report `startedConnectingAt` once, and fulfill the action only if the native operation started. Fail and tear down on rejection, duplicate, timeout or revocation. Do not also call standard web start or retry automatically.
3. Native caller media must create the audio-only WebRTC offer and apply the callee answer under the same seat and short-lived relay policy. CallKit session activation gates microphone and audio. Only report `connectedAt` after actual media can communicate both ways; signaling accept alone means connecting. Preserve one end action, normal terminal reason, and server-authored history using that call UUID.
4. Verify on approved physical devices: each direction audibly works, each real call appears exactly once in Phone → Recents and the authorized Messages thread, and cancellation before a reservation, stale scope, duplicate tap, failed signaling, denied mic/right and revoked session do not create fabricated completed entries. Test locked incoming separately. A Facility browser cannot write a Facility operator's iPhone Recents; that requires a signed native Facility app with its own equivalent CallKit lifecycle and entitlements.

Apple references: [CXStartCallAction](https://developer.apple.com/documentation/callkit/cxstartcallaction), [Report outgoing call connected](https://developer.apple.com/documentation/callkit/cxprovider/reportoutgoingcall(with:connectedat:)), [includesCallsInRecents](https://developer.apple.com/documentation/callkit/cxproviderconfiguration/includescallsinrecents).
