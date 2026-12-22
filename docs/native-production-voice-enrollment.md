# Native production enrollment staging, default OFF

The release target compiles a dormant native driver for the reviewed
backend 7985c127 contract. Normal Release and web cannot start it. Only the isolated, explicitly flagged
ProductionVoiceCanary can mount the exact ordinary-login/PushKit path. Local
development pilot source is not included in this review.
The production Secure Enclave and App Attest keys have device-only,
non-synchronizing production Keychain locations. There is no active production
voice transport or user-facing readiness bit.

The driver requires a trusted exact native-issued principal and installation
key; it signs the token-bound transcript and obtains the mandatory Apple
attestation or assertion. PushKit tokens must originate only from the real
VoIP delegate, once an actual native incoming transport exists. Logout
invalidates local state and attempts server-side revoke of that exact
generation. Deployment must include server-side logout/permission fencing,
including offline local logout. Rotation serializes token replacement and
uses the existing Apple key when an initial valid enrollment was confirmed.

Existing ordinary Consumer sign-in uses WKWebView and does not own a trusted
native enrollment credential. Do not opt that path into a login JWT with voice
authority, extract the browser's bearer, or use a browser event as proof.
A reviewed bridge can exchange a short one-use permit bound to the exact
interactive session and native challenge/installation for a separate
install-only native credential, with mandatory production App Attest still
required. The bridge code below remains dormant and unmounted. It also
does not handle Apple proof reconciliation after an ambiguous first
attestation response, authorize a production push, or prove device acceptance.

## Gated permit-only daytime login bridge

1. Native creates a random 32-byte one-use nonce and reads its production
   Enclave UUID and canonical SPKI. The allowlisted main-frame bridge can
   pass only `{v:1,installationId,nonce,publicKeySpki}` to the signed-in web
   app. The native side remembers those exact values in memory for this
   attempt; it never signs a nonce or public key suggested by the WebView.
2. `POST /auth/voice/production/permit` uses the *existing* ordinary
   web bearer and exact hints above. The server independently derives the
   actor/current interactive session/estate/home/surface and verifies rollout
   and assignment, then stores an opaque permit digest (one outstanding per
   session/install, at most 60 seconds). Response: `{permitId,permit,expiresAt}`;
   only those opaque one-use values may return through the bridge.
3. Native HTTPS `POST /auth/voice/production/permit/consume` carries
   `{permitId,permit,installationId,nonce,signature}`. Sign the UTF-8 LF-joined
   `oyi-production-voice-permit-consume-v1`, permitId, permit, installationId,
   nonce, canonical SPKI SHA-256 hex (no final LF) using the same on-device
   Enclave key. Server atomically consumes that exact one permit, including a
   bad signature attempt, after exact digest/scope checks and credential-epoch
   revalidation. Only native receives `{credential,scope,expiresAt}`; it must
   match its pending installation. The credential is short-lived, signed with
   separate audience and access to enrollment only, bound to the same Enclave
   proof-of-possession key. Subsequent enrollment
   requests use `Authorization: OyiVoice <credential>`, a fresh canonical 32-byte
   `X-Oyi-Voice-Nonce`, and the `X-Oyi-Voice-Signature` DER proof over LF-joined
   `oyi-production-voice-enrollment-request-v1`, credential, installation UUID,
   action (`challenge`, `register`, or `revoke`), nonce. Server atomically spends
   each request nonce; no generic API, incoming-call, voucher or media authority.
4. Native enrollment validates/attests the exact install/token binding using
   Apple's production proof, not the permit alone. Ordinary sign-out removes
   the associated server generation; native teardown is immediate and local
   rejected requests are never promoted to call-ready. Account/estate/home
   switch or nonce/permit expiry clears the local attempt.

The bundled WK auth observer is wired only behind an explicit web build flag
and sends native readiness after the callback is installed. The native SDK
bridge independently checks exact bundled origin and main frame before use;
ready-first and native-first ordering converge without exposing any credential.
No normal launch mount, production PushKit receiver, or fresh-login
scope-minting adapter is shipped. Existing ordinary login does not yet mint the
server voice generation for a first-time signed-in scope; that must be added
without guessing a home, or server-authorized late binding must be supported.
Apply server bridge-mode ordinary-JWT denial atomically with any future client
enablement. Device tests are still required.

### Late-bound ordinary session and logout (private acceptance staging)

Backend 518eb2a7 adds the durable ordinary interactive generation; existing
password login remains unchanged in the client. Only after the authenticated
app has resolved the selected scope does the WK observer add the exact
`X-Oyi-Estate-Id` and `X-Oyi-Home-Id` permit headers. The backend alone binds
that generation to membership/canary and trusted actor. The native host pairs
its own stable Enclave key, compares the authoritative consume result against
the expected actor/home/estate and starts only when its real PushKit receiver
is ready. These hooks are gated and the production incoming receiver is not
mounted here. A home switch drains the old local lane; it does not silently
rebind a session to another home.

On explicit logout the app stops native immediately. Only when the compiled
bridge is on and actually present and the device is online, the ordinary app
uses its current in-memory bearer for the normal POST `/auth/logout` with an
empty object. A two-second bound preserves local logout on failure; a late
response never clears a replacement login. Offline logout never retains
authentication. The candidate lease response can supply a separate opaque
revoke-only receipt scoped to the old installation and its ≤24 hour delivery
lease. The isolated Keychain recovery queue stores only that receipt and its
installation/expiry, can retry asynchronously when online via native HTTPS,
and has no general bearer, signing proof, enrollment or renewal secret.
The host must wire the ready receiver, bounded lease acceptance and online
recovery before enabling production; registration alone is not call-ready.

### Incoming CallKit intake staging

The exact typed production wake contains only an empty aps object, version,
call UUID, near-term expiry and canonical opaque handoff. Production uses a
separate compile gate, requires explicit release permission, excludes the
private pilot provider, and has no default signaling dependency. Only a real
configured transport can start PushKit. Local enrollment and a lease are
necessary checks but never authority to create an audio seat.

The future injected adapter must authenticate the exact installation,
generation, active lease and server-issued ringing ticket; redeem it at most
once using fresh P-256 proof against the already ringing server UUID. Binding
must return the same installation/scope, call and home before forwarding any
server media. Preview is separate and must not redeem that handoff. The client
does not implement or guess a production WSS endpoint in this patch. The
existing CallKit bridge still reports promptly as Apple requires, then may
update that same UUID with an authenticated display name. Ineligible/stale
legacy VoIP callbacks get only a generic report immediately ended, with no
network claim, verified display, audio or prolonged UI. Production device
behavior and the server's prevention of stale/duplicate sends need real
acceptance before startup.
