# Consumer OS current release baseline

Updated: 2026-12-11. This is an audit baseline, not release certification.

Source baseline: Consumer 6524d0d; Backend b0032b4; Facility acb1a37.

## Navigation and authority

| Resident surface | Current route / location |
| --- | --- |
| Home | /ai; /home redirects |
| Devices / Spaces / Scenes | /devices, /spaces, /scenes |
| Access | /security, with visitor and camera views |
| Community | /community; shared post cards with conversational Home |
| Wallet | /wallet; service and utility workflows |
| Maintenance | /maintenance |
| More | Automation /automation and Watch /watch; mobile also exposes messages, notifications, settings |
| Communication | /messages, /notifications; desktop global actions |
| Settings | /settings, including connected systems, proximity, support; legacy profile/account redirect |

Visibility is not authorization. Backend active home/estate and participant permission checks remain authoritative. Conversational reads are not execution, provider acceptance is not physical confirmation, and approval does not imply completion.

## Automated gates

- Existing validate:release includes the full release-closure source smoke through package.json; it is not just a documentation check.
- Consumer CI additionally runs targeted settings, security, automation expiry, appearance, activity and conversation tests.
- Add explicit shared interaction contract, command truth, and voice adapter checks. These are source/fixture checks, not live provider acceptance.
- Older tests that target the retired monolithic /ai page require migration to OyiConversationWorkspace before promotion into mandatory CI.

## Operational acceptance (not yet evidenced by this audit)

| Gate | Evidence required |
| --- | --- |
| Auth and home isolation | Two authorized homes, rejected unauthorized scope, session relaunch |
| Communication | Resident/Facility round trip, revoked contact read denied, confirmation and no duplicate delivery |
| Utility | Facility meter setup, real authorized quote/payment/fulfillment and token verification; no live purchase without approval |
| Device | Real provider event, pending/confirmed/failed states and reconnect |
| Cameras | Real edge stream and authorized access |
| Maintenance and community | Cross-surface synchronized updates, real media, scope isolation |
| UI | Bright/dark themes, keyboard, safe area, mobile and desktop |
| Native | Signed archive, physical iPhone push, voice, relaunch; Watch separately |

Record commit, environment, actor role, date, expected and actual behavior, redacted evidence, and pass/fail for each. Do not attach tokens or private message bodies. No readiness percentage or public release GO until evidence is reviewed. Historical June documents remain for provenance only.
