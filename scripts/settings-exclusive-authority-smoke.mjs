import assert from "node:assert/strict";
import fs from "node:fs";
const read=p=>fs.readFileSync(p,"utf8");
const settings=read("src/app/settings/page.tsx"), notifications=read("src/app/notifications/page.tsx"), security=read("src/app/security/page.tsx");
assert.ok(settings.includes("<NotificationPreferences"));
assert.ok(settings.includes("<HomeMembersWorkspace"));
assert.ok(!settings.includes('router.push("/notifications?view=preferences")'));
assert.ok(!settings.includes('router.push("/security?section=members")'));
assert.ok(!notifications.includes("<NotificationPreferences"));
assert.ok(!security.includes("<HomeMembersWorkspace"));
assert.ok(notifications.includes('router.replace("/settings?section=notifications")'));
assert.ok(security.includes('router.replace("/settings?section=household")'));
console.log("Exclusive Settings authority source contracts passed");

for (const route of ["devices","proximity","connected-systems","support"]) { const page=read("src/app/settings/"+route+"/page.tsx"); assert.ok(page.includes('view="Settings"'),route); assert.ok(page.includes("<SettingsSidebar"),route); }

const device=read("src/app/devices/DevicesClient.tsx");assert.ok(!device.includes("onSettings={async"));assert.ok(device.includes('router.push("/settings/devices"'));assert.ok(!device.includes('label: "Rename device"'));

assert.ok(!device.includes("deviceService.setFavorite("));
assert.ok(!read("src/app/scenes/page.tsx").includes('href="/devices/integrations"'));
const intelligence=read("src/app/components/OyiConversationWorkspace.tsx");assert.ok(!intelligence.includes('{label:"Account security",href:'));assert.ok(!intelligence.includes('{label:"Connected systems",href:'));

assert.ok(!device.includes("deviceService.assignDevices("));assert.ok(read("src/app/settings/devices/DeviceOnboarding.tsx").includes("deviceService.assignDevices("));

assert.ok(intelligence.includes("settings_workspace: settingsCategory ?"));assert.ok(read("src/app/components/AccountConversation.tsx").includes("settingsCategory="));

// Device drawer must obey the same account-scoped, fail-closed voice authority as Home.
const deviceVoiceSource=read("src/app/devices/DevicesClient.tsx");
for(const required of ['s.owner === String(user?.id || "")','s.status === "ready"','s.preferences?.voice_enabled === true','if (!voiceAllowed) {','voiceAvailable={voiceAllowed && voiceAvailable}','onStartLiveVoice={voiceAllowed && voiceAvailable ?','onStartVoice={voiceAllowed && voiceAvailable ?','user?.id, voiceAllowed]','session.dispose()']) if(!deviceVoiceSource.includes(required)) throw new Error("Device voice authority missing: "+required);
