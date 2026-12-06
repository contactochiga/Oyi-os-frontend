import assert from "node:assert/strict";
import fs from "node:fs";
const read = p => fs.readFileSync(p, "utf8");
const root = "src/app/";
const settings = read(root + "settings/page.tsx");
for (const [from, to] of Object.entries({"profile":"/settings","account":"/settings","profile/proximity":"/settings/proximity","devices/integrations":"/settings/connected-systems","support":"/settings/support"})) {
  assert.ok(read(root+from+"/page.tsx").includes('redirect("'+to+'")'), from);
}
for (const route of ["devices","proximity","connected-systems","support"]) {
  assert.ok(settings.includes('router.push("/settings/'+route+'")'), route);
  assert.ok(read(root+"settings/"+route+"/page.tsx").includes('backHref="/settings"'), route);
}
assert.ok(read(root+"components/BottomNav.tsx").includes('label: "Settings", href: "/settings"'));
assert.ok(!settings.includes("walletService.getWallet"));
assert.ok(settings.includes("notificationPreferencesService.update"));
const devices=read(root+"settings/devices/page.tsx");
assert.ok(devices.includes('String(d.home_id || "") === String(homeId)'));
assert.ok(devices.includes("deviceService.setFavorite"));
assert.ok(devices.includes("deviceService.assignDevices"));
console.log("Settings route and configuration source contracts passed.");
