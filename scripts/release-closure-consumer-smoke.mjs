#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function assert(pass, label) {
  console.log(`${pass ? "PASS" : "FAIL"} ${label}`);
  if (!pass) process.exitCode = 1;
}

const nextConfig = read("next.config.js");
const authService = read("src/services/authService.ts");
const login = read("src/app/auth/login/LoginClient.tsx");
const resetPage = read("src/app/auth/reset/ResetPasswordClient.tsx");
const roomsClient = read("src/app/rooms/RoomsClient.tsx");
const roomClient = read("src/app/room/RoomClient.tsx");
const devicesClient = read("src/app/devices/DevicesClient.tsx");
const devicePresentation = read("src/lib/devicePresentation.ts");
const deviceService = read("src/services/deviceService.ts");
const messagesService = read("src/services/messagesService.ts");
const messagesPage = read("src/app/messages/page.tsx");
const presenceBridge = read("src/app/components/PresenceBridge.tsx");
const presenceService = read("src/services/presenceService.ts");
const contextBridge = read("src/app/components/ContextIsolationBridge.tsx");
const communityService = read("src/services/communityService.ts");
const communityPage = read("src/app/community/page.tsx");
const servicesService = read("src/services/servicesService.ts");
const servicesPage = read("src/app/wallet/WalletServiceWorkflows.tsx");
const maintenancePage = read("src/app/maintenance/page.tsx");
const notificationsService = read("src/services/notificationsService.ts");
const oyiService = read("src/services/oyiService.ts");
const notificationsBridge = read("src/app/components/NotificationsBridge.tsx");
const bottomNav = read("src/app/components/BottomNav.tsx");
const geoFenceBridge = read("src/app/components/GeoFenceBridge.tsx");
const proximityService = read("src/services/proximityService.ts");
const doorPanel = read("src/app/components/remotes/DoorPanel.tsx");
const walletPanel = read("src/app/components/remotes/WalletPanel.tsx");
const toggleGangBody = devicesClient.match(/async function toggleGang[\s\S]*?\n  async function toggleMasterPower/)?.[0] || "";

assert(!/ignoreDuringBuilds\s*:\s*true/.test(nextConfig), "Next build does not ignore ESLint failures");
assert(!/ignoreBuildErrors\s*:\s*true/.test(nextConfig), "Next build does not ignore TypeScript failures");

assert(/requestPasswordReset/.test(authService) && /\/auth\/password\/forgot/.test(authService), "auth service supports password reset request");
assert(/verifyPasswordReset/.test(authService) && /\/auth\/password\/verify-reset/.test(authService), "auth service supports reset token verification");
assert(/completePasswordReset/.test(authService) && /\/auth\/password\/reset/.test(authService), "auth service supports password reset completion");
assert(/href="\/auth\/reset"/.test(login), "login page links to resident password recovery");
assert(/If that email belongs to an Oyi account/.test(resetPage), "password reset avoids account enumeration copy");
assert(/resetToken/.test(resetPage) && /Back to sign in/.test(resetPage), "password reset supports token callback and return to login");

assert(/useActiveContext/.test(roomsClient) && !/user\.home_id/.test(roomsClient), "RoomsClient uses canonical active context instead of legacy user.home_id");
assert(/getRuntimeDevices\(homeId\)/.test(roomsClient), "RoomsClient hydrates devices from Runtime V2 batch endpoint");
assert(/canPowerControl/.test(roomsClient) && /This device does not expose a simple power control/.test(roomsClient), "RoomsClient validates control availability before generic switch commands");
assert(/activeContextKeyRef/.test(roomClient) && /getRuntimeDevices\(homeId\)/.test(roomClient), "RoomClient guards context switches and hydrates Runtime V2 summaries");
assert(/resolveGangCode/.test(roomClient) && /GangRingSwitch/.test(roomClient), "RoomClient keeps multi-gang controls tied to canonical channel codes");
assert(/switchCommandCodes/.test(devicesClient) && /channel_definitions/.test(devicesClient), "DevicesClient derives switch commands from runtime channel definitions");
assert(/type SwitchChannelCommandState/.test(devicesClient) && /confirmed_state/.test(devicesClient) && /desired_state/.test(devicesClient) && /command_execution_id/.test(devicesClient), "DevicesClient tracks switch interaction state per channel");
assert(/nextSwitchTapSequence/.test(devicesClient) && /commandKey = `\$\{activeContext\.contextKey/.test(devicesClient) && /clientTapTimestamp = Date\.now\(\)/.test(devicesClient), "switch commands send stable command identity, monotonic tap sequence and client timestamp");
assert(/deviceService\.commandDevice\(sid, \{ \[code\]: next \}, \{[\s\S]*commandKey,[\s\S]*tapSequence,[\s\S]*clientTapTimestamp/.test(devicesClient), "single-gang switch taps include command identity metadata");
assert(toggleGangBody && !/setBusyId\(sid\)/.test(toggleGangBody), "per-gang switch taps do not use panel-wide busy state");
assert(/settleSwitchCommandsFromPatch/.test(devicesClient) && /device\.status\.updated/.test(devicesClient), "switch commands settle from canonical socket/runtime state updates");
assert(/desiredValues=\{desiredValues\}/.test(devicesClient) && /pendingKeys=\{pendingKeys\}/.test(devicesClient), "switch renderer passes per-channel desired and pending state to the ring UI");
assert(/residentItems/.test(devicesClient) && /isTransportHub/.test(devicesClient), "DevicesClient hides configured IR transport hubs from resident presentation lists");
assert(/tvRemoteButtonMap/.test(devicesClient) && /provider_key:\s*definition\?\.providerKey/.test(devicesClient) && /key_id:\s*definition\?\.keyId/.test(devicesClient), "TV controls use the bound remote key catalogue instead of guessed provider keys");
assert(/type: "tv_remote"/.test(devicesClient) && /command_key:\s*key/.test(devicesClient) && !/\[keyCode\]: key/.test(devicesClient), "TV controls send canonical command identity with exact provider-key evidence");
assert(/irTapSequenceRef/.test(devicesClient) && /tapSequence/.test(deviceService) && !/irSubmissionQueuesRef/.test(devicesClient), "TV remote taps submit independently with explicit tap sequence metadata");
assert(!/recentRemotePressRef/.test(devicesClient), "TV remote taps are not collapsed by identical-command duplicate suppression");
assert(/commandTransport\?: "ir" \| "standard"/.test(deviceService) && /const isIrCommand = options\.commandTransport === "ir"/.test(deviceService), "custom tap headers are explicitly limited to IR commands");
assert(!/"X-Command-Key"/.test(deviceService) && /command_key: options\.commandKey/.test(deviceService), "switch command identity stays in the JSON body instead of a non-CORS custom header");
assert(/commandTransport: "ir"/.test(devicesClient), "TV remote calls opt into the verified IR tap headers");
assert(/IR dispatch/.test(devicesClient) && /remoteStatus === "sending"/.test(devicesClient) && /remoteStatus === "acknowledged"/.test(devicesClient) && /remoteStatus === "rejected"/.test(devicesClient), "TV remote uses a compact dispatch status indicator instead of the power button as global feedback");
assert(/type: "ac_remote", power: nextPower/.test(devicesClient) && /fan_speed: speed/.test(devicesClient), "AC controls send canonical air-conditioner commands");
assert(/\["tv", "television", "projector", "set_top_box", "speaker"\]\.includes\(family\)/.test(devicesClient) && /\["climate", "air_conditioner", "thermostat"\]\.includes\(family\)/.test(devicesClient), "DevicesClient renders canonical television and air-conditioner profiles");
assert(/controlProfile === "television"/.test(devicePresentation) && /controlProfile === "air_conditioner"/.test(devicePresentation), "device presentation recognizes canonical IR child profiles");
assert(/runtimeDevicesCache/.test(deviceService) && /RUNTIME_DEVICES_DEDUPE_MS/.test(deviceService), "device runtime requests are deduplicated by active home");
assert(/deviceStateInFlight/.test(deviceService) && /inferredView = options\.view \|\| \(includeValues\.includes\("intelligence"\) \? "panel" : undefined\)/.test(deviceService), "panel intelligence state reads are inferred as view=panel and deduplicated");
assert(/deviceViewReleaseInFlight/.test(deviceService), "device panel view releases are deduplicated to prevent release storms");
assert(!/sheetOpen \? 15_000 : 45_000/.test(devicesClient) && !/runtime_dashboard_stale/.test(devicesClient), "Devices page does not run sheet-driven runtime polling");
assert(/getDeviceState\(deviceId, \{ view: "panel" \}/.test(read("src/hooks/useDeviceLiveState.ts")) && /getDeviceState\(sid, \{ include: \["intelligence"\], view: "panel" \}/.test(devicesClient) && /getDeviceState\(sid, \{ view: "control" \}\)/.test(devicesClient), "opened device panels acquire one runtime view lease and fast control-state view");

assert(/startPresenceHeartbeat/.test(presenceBridge) && !/messagesService\.pingPresence/.test(presenceBridge), "PresenceBridge delegates to the shared presence manager");
assert(/let activeCount = 0/.test(presenceService) && /inFlight/.test(presenceService) && /MIN_PING_GAP_MS/.test(presenceService), "presence manager enforces one heartbeat and in-flight ping guard");
assert(/useQueryClient/.test(contextBridge) && /queryClient\.removeQueries/.test(contextBridge), "context isolation clears React Query scoped data on home changes");
assert(/resetRuntimeIntelligence/.test(contextBridge) && /clearEvents/.test(contextBridge), "context isolation resets runtime intelligence and event stores");

assert(/throw normalizeDeviceListError/.test(deviceService), "device discovery failures are not returned as empty device lists");
assert(/return \{ error: pickError\(err,\s*"Failed to load messages"\), status: Number\(err\?\.response\?\.status \|\| 0\) \} as any/.test(messagesService), "message inbox failures return scoped HTTP status rather than an empty list");
assert(/inboxInFlight/.test(messagesService), "message inbox requests are deduplicated by active context scope");
assert(/activeContextKeyRef/.test(messagesPage) && /setActiveThread\(null\)/.test(messagesPage), "messages clear stale context on active-home changes");
assert(/throwCommunityError/.test(communityService), "community feed failures throw typed errors instead of empty lists");
assert(/loadRequestRef/.test(communityPage) && /setComments\(\{\}\)/.test(communityPage), "community feed clears stale posts and comments on active-home changes");
assert(/Failed to load service activity/.test(servicesService), "service payment history failures are surfaced");
assert(/setRegistry\(null\)/.test(servicesPage) && /activeContext\.contextKey/.test(servicesPage), "services clear stale registry and account state on active-home changes");
assert(/ServiceApiFailure/.test(servicesService) && /diagnostics/.test(servicesService), "service API failures preserve typed diagnostics");
assert(/\/services\/electricity\/quote/.test(servicesService) && /\/services\/electricity\/purchase/.test(servicesService), "electricity API uses canonical quote and purchase endpoints");
assert(!/\/services\/transactions/.test(servicesService), "Consumer services client does not expose the obsolete generic electricity transaction route");
assert(/listMyNotifications\(scope/.test(notificationsService) && /home_id: scope\?\.home_id/.test(notificationsService), "notifications service sends active-home scope to the backend");
assert(/notificationListInFlight/.test(notificationsService), "notification list requests are deduplicated by active context scope");
assert(/threadListInFlight/.test(oyiService), "Oyi thread list requests are deduplicated by surface and active context scope");
assert(/listMyNotifications\(\{\s*estate_id: activeContext\.estate_id,\s*home_id: activeContext\.home_id/.test(notificationsBridge), "notifications bridge loads notifications for the active home");
assert(/Service account workflows are temporarily unavailable\. Try again\./.test(servicesPage), "services page distinguishes backend failure from unconfigured services");
const electricityHandler = servicesPage.slice(servicesPage.indexOf("async function handleCardAction")).match(/if \(item\.key === "electricity"\) \{[\s\S]*?return;\n    \}/)?.[0] || "";
assert(/setPurchaseOpen\(true\)/.test(electricityHandler) && !/initiateTransaction|\/services\/transactions/.test(electricityHandler), "electricity card action cannot use legacy service transaction endpoint");
const walletPage = read("src/app/wallet/page.tsx");
assert(/<PhysicalWorkspaceChrome view="Wallet"/.test(walletPage) && /<ConsumerShell title="Wallet" hideStrip/.test(walletPage) && !/stickyHeader|<ConsumerShell/.test(servicesPage), "service workflows use the single canonical Wallet shell");
assert(/serviceSummary/.test(servicesPage) && !/label: "Ready"/.test(servicesPage) && !/label: "Pending"/.test(servicesPage), "services page uses a lightweight inline service summary");
assert(!/View details|View Service|View purchases/.test(servicesPage), "service cards do not expose duplicate resident details actions");
assert(/aria-expanded=\{expanded\}/.test(servicesPage) && /type="button"/.test(servicesPage) && /px-3 py-2/.test(servicesPage), "service cards provide semantic touch-sized expandable controls");
assert(/role="dialog"/.test(servicesPage) && /aria-modal="true"/.test(servicesPage) && /amountInputRef/.test(servicesPage) && /Quick amounts/.test(servicesPage), "electricity purchase opens as an accessible visible amount flow");
assert(/document\.body\.style\.overflow = "hidden"/.test(servicesPage), "electricity purchase dialog locks background scroll");
assert(/requestSeqRef/.test(servicesPage) && /requestSeq !== requestSeqRef\.current/.test(servicesPage), "services page rejects late responses after active-home changes");
assert(/function residentState/.test(servicesPage) && /return \{ label: "Connected"/.test(servicesPage), "services page shows configured identifiers separately from provider readiness");
assert(!/Configured by Facility; provider integration pending/.test(servicesPage), "services page no longer exposes provider-readiness copy on resident cards");
assert(/sectionCards\.filter\(\(item\) => isProvisioned\(item\)\)/.test(servicesPage), "services readiness count is based on provisioned home services in the selected section");
assert(/looksLikeInternalId/.test(servicesPage) && !/Account \{maskIdentifier/.test(servicesPage), "service cards avoid UUID fragments as resident account labels");
assert(!/(?:document|window)\.addEventListener\(["'](?:scroll|resize)["']/.test(bottomNav) && !/visualViewport|scrollToPage|NAV_GROUPS/.test(bottomNav), "fixed mobile navigation does not react to viewport or scroll noise");
assert(["Home","Devices","Access","Community","Wallet","Maintenance"].every(label=>bottomNav.includes('label:"'+label+'"')) && /aria-label="More modules"/.test(bottomNav), "mobile navigation exposes the six canonical modules and More");
assert(/visibleModules\(user,CONSUMER_MODULES\)/.test(bottomNav) && /s\.scopeKey===scope\?s\.unreadCount:0/.test(bottomNav), "mobile navigation respects permissions and household notification scope");
assert(!/markNotificationsRead\(|markBucketViewed\(|markViewedLocal\(/.test(bottomNav), "navigation does not implicitly acknowledge notifications");
assert(/proximityDiagnostic/.test(geoFenceBridge) && /proximity_monitor_started/.test(geoFenceBridge) && /proximity_event_suppressed/.test(geoFenceBridge), "proximity bridge exposes scoped diagnostic lifecycle events");
assert(/getSettings\(scope/.test(proximityService), "proximity settings requests include active context scope");
assert(/useActiveContext/.test(doorPanel) && !/localStorage\.getItem\("ochiga_estate"\)/.test(doorPanel), "door panel uses active context instead of legacy local storage");
assert(/lastUpdated/.test(doorPanel) && /smartAccessRefreshKeyRef/.test(doorPanel) && /deviceService\.getSmartAccess\(deviceId\)/.test(doorPanel), "door panel refreshes read-only Smart Access details when runtime state updates");
assert(/confirmingUnlock/.test(doorPanel) && /Unlock this door\?/.test(doorPanel), "door unlock requires contextual resident confirmation");
assert(/useActiveContext/.test(walletPanel) && /walletService\.getWallet\(scope\)/.test(walletPanel) && !/estateOpsService/.test(walletPanel), "wallet panel reads the active-home wallet");
assert(/maintenanceService\.listMyTickets\(\{ estate_id: activeContext\.estate_id, homeId: activeContext\.home_id/.test(maintenancePage), "maintenance list is scoped to active home");
assert(/requestRef/.test(maintenancePage) && /setSelectedTicket\(null\)/.test(maintenancePage), "maintenance clears stale tickets on active-home changes");
