import assert from "node:assert/strict";
import fs from "node:fs";
const css=fs.readFileSync("src/app/styles/ois-tokens.css","utf8");
const dark=css.split(':root[data-oyi-appearance="light"]')[0];
const light=css.split(':root[data-oyi-appearance="light"]')[1];
assert.ok(light);
for(const [name,hex] of [["module-card","142231"],["module-panel","142335"],["module-canvas","02060b"],["module-dialog","050a12"],["space-canvas","030914"],["space-raised","020812"],["space-dialog","050b14"],["module-card-raised","1a2c40"],["maintenance-canvas","0b1422"],["maintenance-panel","111e2d"],["settings-control","101b2b"],["settings-dialog","08080c"],["scene-panel","07101c"]]){
 assert.ok(dark.includes("--ois-"+name+": #"+hex+";"),name+" dark baseline");
 assert.ok(light.includes("--ois-"+name+":"),name+" light token");
}
for(const p of ["src/app/devices/DevicesClient.tsx","src/app/rooms/RoomsClient.tsx","src/app/security/page.tsx","src/app/community/page.tsx","src/app/maintenance/page.tsx","src/app/settings/page.tsx","src/app/scenes/page.tsx"]){
 const file=fs.readFileSync(p,"utf8");
 for(const [,name] of file.matchAll(/bg-\[var\(--ois-([a-z-]+)\)\]/g))assert.ok(css.includes("--ois-"+name+":"),p+" "+name);
}
console.log("Shared appearance palette and preserved dark baseline contracts passed");

for (const p of ["src/app/settings/page.tsx","src/app/settings/NotificationPreferences.tsx","src/app/settings/devices/page.tsx","src/app/settings/devices/DeviceOnboarding.tsx","src/app/settings/proximity/page.tsx","src/app/settings/connected-systems/page.tsx","src/app/settings/support/page.tsx","src/app/components/OyiConversationWorkspace.tsx","src/app/components/ConsumerShell.tsx","src/app/components/BottomNav.tsx"]) {
 const source=fs.readFileSync(p,"utf8");
 for(const [,name] of source.matchAll(/var\(--ois-((?:ink|wash|line)-\d+)\)/g)){
  assert.ok(dark.includes("--ois-"+name+":"),p+" dark "+name);
  assert.ok(light.includes("--ois-"+name+":"),p+" light "+name);
 }
}

for (const p of ["src/app/devices/DevicesClient.tsx","src/app/rooms/RoomsClient.tsx","src/app/security/page.tsx","src/app/community/page.tsx","src/app/wallet/page.tsx","src/app/wallet/WalletServiceWorkflows.tsx","src/app/maintenance/page.tsx","src/app/scenes/page.tsx","src/app/messages/page.tsx","src/app/notifications/page.tsx","src/app/components/HomeMembersWorkspace.tsx","src/app/components/VisitorsWorkspace.tsx"]) {
 const source=fs.readFileSync(p,"utf8");
 for(const [,name] of source.matchAll(/var\(--ois-((?:ink|wash|line)-\d+)\)/g)){
  assert.ok(dark.includes("--ois-"+name+":"),p+" dark "+name);
  assert.ok(light.includes("--ois-"+name+":"),p+" light "+name);
 }
}

assert.ok(dark.includes("--ois-foreground: #ffffff;"));
assert.ok(light.includes("--ois-foreground: #172b42;"));
const settings=fs.readFileSync("src/app/settings/page.tsx","utf8");
for(const label of ["Measurement units","Temperature unit"]){ const select=settings.slice(settings.indexOf('aria-label="'+label+'"'),settings.indexOf("</select>",settings.indexOf('aria-label="'+label+'"')));assert.ok(select.includes("var(--ois-foreground)")); }

const globalCss=fs.readFileSync("src/app/globals.css","utf8");
for(const selector of [".oyi-ambient-bg",".oyi-device-row",".oyi-reference .oyi-shell",".oyi-physical-main"])assert.ok(globalCss.includes(':root[data-oyi-appearance="light"] '+selector)||globalCss.includes(selector));

assert.ok(fs.readFileSync("src/app/devices/DevicesClient.tsx","utf8").includes("oyi-workspace-atmosphere"));
assert.ok(globalCss.includes('.oyi-workspace-atmosphere { background:none; }'));

const orbPalette=globalCss.split('/* Oyi\'s illuminated identity')[1];
assert.ok(orbPalette.includes('--oyi-bg: #04070d;'));
assert.ok(orbPalette.includes('--oyi-accent: #2f8bff;'));
assert.ok(orbPalette.includes('--oyi-accent-strong: #5fa8ff;'));
assert.ok(orbPalette.includes('--oyi-text: #f5f8fc;'));

const devicePaletteSource=fs.readFileSync("src/lib/devicePresentation.ts","utf8");
const lightPalette=[["unavailable","#52677d","#edf1f5","#b9c6d4"],["stale","#795016","#fff4d8","#d9bb79"],["critical","#a12738","#fce8ec","#dca1ad"],["climate","#175b93","#e2effb","#9fc2e1"],["security","#17633d","#e2f3e9","#9acbb1"],["entertainment","#6543a0","#eee8fb","#c6b2e4"],["curtain","#743d91","#f3e8f7","#d5b4e1"],["sensor","#146374","#e0f3f6","#9acbd2"],["heater","#93451c","#fff0e4","#e2b494"],["power","#795016","#fff4dc","#dfc28a"]];
function luminance(hex){const a=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722;}
for(const [role,fg,bg] of lightPalette){assert.ok(devicePaletteSource.includes("oyi-device-icon-"+role));assert.ok(globalCss.includes('.oyi-device-icon-'+role+' {'));const a=luminance(fg),b=luminance(bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,role+" icon contrast");}

const sharedMore=fs.readFileSync("src/app/components/ConsumerMoreMenu.tsx","utf8");
assert.ok(sharedMore.includes("createPortal"));assert.ok(sharedMore.includes('Icon:Zap'));assert.ok(sharedMore.includes('Icon:Watch'));
assert.ok(fs.readFileSync("src/app/components/ConsumerDesktopRail.tsx","utf8").includes("<ConsumerMoreMenu"));
const workspace=fs.readFileSync("src/app/components/OyiConversationWorkspace.tsx","utf8");
const mobileNavigation=fs.readFileSync("src/app/components/ConsumerMobileNavigation.tsx","utf8");
assert.ok(workspace.includes("<ConsumerDesktopRail") && workspace.includes("<MobileDrawer"),"Home uses the shared desktop rail and mobile drawer");
assert.ok(mobileNavigation.includes('aria-controls="oyi-mobile-more-modules"') && mobileNavigation.includes('id="oyi-mobile-more-modules" hidden={!more}') && mobileNavigation.includes("rest.map(link)"),"Mobile More exposes the remaining modules inside the shared drawer");
assert.ok(workspace.includes("<MobileHeaderActions") && mobileNavigation.includes("<UnreadBadge"),"The shared mobile header preserves notification badges");

const unreadBadge=fs.readFileSync("src/app/components/UnreadBadge.tsx","utf8");
assert.ok(unreadBadge.includes('count>99?"99+":count'));assert.ok(unreadBadge.includes('count<=0'));
assert.ok(globalCss.includes('background:#2464ad; color:#ffffff;'));
for(const p of ["MessagesInboxButton","ConsumerDesktopRail","OyiConversationWorkspace"])assert.ok(fs.readFileSync("src/app/components/"+p+".tsx","utf8").includes("<UnreadBadge"));

const identity=globalCss.split("/* Approved Oyi identity:")[1];
assert.ok(identity.includes(".oyi-orb-halo { display:none; }"));
assert.ok(identity.includes('.oyi-live-voice-hub[data-phase="listening"]'));
assert.ok(identity.includes('.oyi-live-voice-hub[data-phase="speaking"]'));
assert.ok(identity.includes("prefers-reduced-motion:reduce"));
assert.ok(identity.includes("color:#f5f8fc"));

assert.ok(identity.includes("#092b5b 100%"),"navy resting orb");
assert.ok(identity.includes("rgba(115,184,255,.20)"),"subtle dimensional highlight");
assert.ok(!identity.includes("#159cff 0%"),"retire overly bright palette");

const participation=fs.readFileSync("src/app/components/community/CommunityParticipation.tsx","utf8");
assert.ok(!participation.includes("bg-[#142231]"));
assert.ok(!/text-white\/\d+/.test(participation));
assert.ok(participation.includes("var(--ois-module-card)"));

// Final settings/automation/watch surface regression.
for(const path of ["src/app/components/HomeMembersWorkspace.tsx","src/app/settings/devices/page.tsx","src/app/settings/connected-systems/page.tsx","src/app/scenes/page.tsx","src/app/settings/page.tsx","src/app/watch/page.tsx","src/app/settings/devices/DeviceOnboarding.tsx"]) {
 const source=fs.readFileSync(path,"utf8");
 assert.ok(!source.includes("bg-[#142231]")&&!source.includes("bg-[#050a12]"),path+" uses shared surface palette");
}
assert.ok(fs.readFileSync("src/app/watch/page.tsx","utf8").includes('<OyiOrb size="identity" state="idle" />'));
assert.ok(fs.readFileSync("src/app/settings/page.tsx","utf8").includes('<OyiOrb size="identity" state="idle" />'));
