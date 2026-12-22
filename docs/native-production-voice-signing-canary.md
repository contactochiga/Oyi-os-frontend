# Opt-in Consumer voice signing canary

Choose the shared `ProductionVoiceCanary` scheme and configuration
explicitly. This is a release archive configuration, not a public Store
release. Existing App/Watch Debug, private sandbox and normal Release settings,
entitlement files and default scheme remain unchanged. The canary iOS target
requires iOS 15 or later; ordinary builds keep their existing deployment target.
This configuration does not activate enrollment or incoming runtime flags
unless an operator explicitly supplies the corresponding compile flags later.
No such flags, Apple capability changes or profile credentials are made here.

## Required Apple signing input (not provisioned by this change)

- Use the existing explicit Consumer App ID `com.ochiga.oyios`, owned by the
  matching Apple Developer Team (the project currently specifies `WK3GZ22BSG`).
  Its exact Team ID + Bundle ID must agree with the server App Attest policy.
  The App ID needs **Push Notifications** and **App Attest** enabled. The
  app's VoIP background mode is already declared. Its signed app and embedded
  App Store Connect distribution profile must both authorize **production**
  APNs and **production** App Attest. There is no debug/Ad Hoc fallback.
- Use a separate matching App Store Connect distribution profile for the
  embedded existing companion App ID `com.ochiga.oyios.watch`; do not add
  the Consumer voice/App Attest entitlement to the companion.
- An authorized operator must already have the matching Apple Distribution
  identity locally. Names of both installed profiles are supplied explicitly
  as `OYI_PRODUCTION_CANARY_APP_PROFILE` and
  `OYI_PRODUCTION_CANARY_WATCH_PROFILE`; do not pass signing credentials in
  source or to logging. Do not use automatic provisioning or Xcode's
  `-allowProvisioningUpdates` for this test.
- APNs additionally needs authorized production VoIP sender/topic
  `com.ochiga.oyios.voip` on the server; the build entitlement alone does not
  configure APNs delivery or validate receipt category/version. The existing
  server scope flags and exact install acceptance gates remain off.

References: [Apple APS entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/aps-environment)
and [Apple App Attest entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.devicecheck.appattest-environment).
Apple distribution to TestFlight or the App Store uses production App Attest;
that fact does not override this local gate's explicit entitlement/profile
requirement. TestFlight distribution needs separate approval.

## Future authorized offline sequence

Use a local isolated checkout with pinned CocoaPods and packages already
available, and run `pod install` for the new configuration. Confirm that
Xcode resolves the canary entitlement path before signing. Operator-supplied
profile names, explicit team and exact approved build number are required.
Select the canary scheme and archive locally without uploading. Run:

```sh
python3 scripts/verify-production-voice-canary.py --team "$OYI_TEAM" "$LOCAL_ARCHIVE"
python3 scripts/write-production-voice-canary-export-options.py --team "$OYI_TEAM" \
  --app-profile "$OYI_PRODUCTION_CANARY_APP_PROFILE" \
  --watch-profile "$OYI_PRODUCTION_CANARY_WATCH_PROFILE" "$LOCAL_EXPORT_OPTIONS"
xcodebuild -exportArchive -archivePath "$LOCAL_ARCHIVE" \
  -exportOptionsPlist "$LOCAL_EXPORT_OPTIONS" -exportPath "$LOCAL_EXPORT_DIR"
python3 scripts/verify-production-voice-canary.py --team "$OYI_TEAM" "$LOCAL_IPA"
```

Run all steps with fail-on-error. The export options specify local export only;
both the archive and final IPA must pass the exact signatures and embedded
profile gates. Stop on missing profile, entitlement mismatch, wrong bundle/team,
expired profile, or any development/debug signing. Do not switch the scheme to
ordinary Release to evade it. No archive/sign/export/upload was performed by
this change.

## Opt-in native lifecycle build

Build the bundled static web app from this exact candidate with
`OYI_PRODUCTION_VOICE_CANARY_BUILD=1` and the approved
`NEXT_PUBLIC_APP_BUILD_NUMBER` via `scripts/build-production-voice-canary-web.sh`.
The script pins the existing HTTPS API, includes only the production permit
client, disables web/browser calling, and verifies that the private pilot
permit did not enter the generated bundle. Canaries still need explicit live
backend settings to do anything outside local setup.

The AppDelegate mounts only under the isolated scheme's
`OYI_PRODUCTION_RELEASE_CANARY` plus these **explicit** App Swift flags:

`OYI_PRODUCTION_CANARY_SWIFT_FLAGS="OYI_PRODUCTION_VOICE_ENROLLMENT OYI_PRODUCTION_NATIVE_VOICE_RECEIVE"`

The mount is excluded if Debug or either private pilot Swift flag is present.
It starts native PushKit early to handle a valid protected cold lease, uses the
exact production WSS path, and binds the ordinary auth/context hook only to the
existing bundled Capacitor web view. No enrollment codes. Registration alone
never answers, binds a seat, activates a microphone or proves receipt. The
one-socket preview cannot consume a ticket; same-UUID bind and acceptance wait
for the actual CallKit answer action.

Still require one separately approved production-signed physical canary:
normal password sign-in, exact household and installation admission, Apple App
Attest and production PushKit token, lock-screen ring, verified name and one
Recents entry, two-way speech after user answers, speaker/earpiece and mute/end,
then offline/online logout. Test the approved incoming direction only. No
production app sign, install, export, upload or live call was done here.
