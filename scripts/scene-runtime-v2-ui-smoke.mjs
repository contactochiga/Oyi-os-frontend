#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const scenePage = fs.readFileSync(path.join(root, "src/app/scenes/page.tsx"), "utf8");
const sceneService = fs.readFileSync(path.join(root, "src/services/sceneService.ts"), "utf8");

const shell = fs.readFileSync(path.join(root, "src/app/components/ConsumerShell.tsx"), "utf8");
for(const needle of ["fixed inset-0 flex flex-col overflow-hidden","ref={scrollRef}","overflow-y-auto","var(--sat)","var(--sab)","var(--kb)",'WebkitOverflowScrolling: "touch"',"ResizeObserver"]) if(!shell.includes(needle)) throw new Error("Missing shared shell scrolling/safe-area invariant: "+needle);

const requiredPage = [
  ["Runtime V2 normalization", "normalizeRuntimeContract"],
  ["capability-driven options", "sceneActionOptions"],
  ["channel definitions", "channel_definitions"],
  ["explicit presentation state", "ScenePresentation"],
  ["list presentation mode", 'mode: "list"'],
  ["editor presentation mode", 'mode: "editor"'],
  ["saving presentation mode", 'mode: "saving"'],
  ["running presentation mode", 'mode: "running"'],
  ["result presentation mode", 'mode: "result"'],
  ["surface lifecycle cleanup", "useSceneSurfaceLifecycle"],
  ["per-action selection state", "actionSelections"],
  ["multi-channel action key", "selectionKey"],
  ["room grouping", "groupedDevices"],
  ["collapsed device expansion", "expandedDeviceId"],
  ["compact Not included control", "Not included"],
  ["lock safety wording", "Lock actions are unavailable in scenes for safety."],
  ["IR exclusion wording", "TV and IR remote actions are not enabled for scenes in this phase."],
  ["per-action result surface", "SceneResultSurface"],
  ["result Done action", "Done"],
  ["automation paused wording", "New rules are saved paused."],
  ["collapsed unavailable devices", "Unavailable in {tab === \"automations\" ? \"automations\" : \"scenes\"}"],
  ["secondary scene ideas", "Scene ideas"],
  ["disabled save name reason", "Add a scene name."],
  ["disabled save action reason", "Select at least one device action."],
  ["device name in selected action labels", "sceneActionLabel"],
  ["selected action stale validation", "invalidSelections"],
  ["backend validation issue highlighting", "validationIssue"],
  ["chip focuses selected device", "focusSelection"],
  ["duplicate device-channel key", "selectionKey(device_id, command_code)"],
  ["pre-save capability refresh", "refreshDevices"],
  ["forced runtime refresh before save", "getRuntimeDevices(homeId, { force: true })"],
  ["capability checking save state", "Checking actions..."],
];

const requiredService = [
  ["scene run result type", "SceneRunResult"],
  ["scene run endpoint", "/run"],
  ["scene run history endpoint", "/runs"],
  ["action labels", "action_label"],
  ["sanitized create payload log", "scene_create_request_payload"],
  ["structured create rejection log", "scene_create_rejected_response"],
  ["validation exposed channel keys", "exposed_channel_keys"],
  ["validation runtime freshness", "runtime_freshness"],
];

const missing = [
  ...requiredPage.filter(([, needle]) => !scenePage.includes(needle)).map(([label, needle]) => `page ${label}: ${needle}`),
  ...requiredService.filter(([, needle]) => !sceneService.includes(needle)).map(([label, needle]) => `service ${label}: ${needle}`),
];

if (missing.length) {
  console.error("Scene Runtime V2 UI smoke failed. Missing invariants:");
  for (const item of missing) console.error(`- ${item}`);
  process.exit(1);
}

if (scenePage.includes("h-[calc(100dvh-var(--sat))]") || scenePage.includes("fixed inset-x-0 bottom-0")) {
  console.error("Scene Runtime V2 UI smoke failed: mobile scene surfaces still use calculated scroll height or fixed bottom footer.");
  process.exit(1);
}

const editorIndex = scenePage.indexOf("function SceneEditor");
const resultIndex = scenePage.indexOf("function SceneResultSurface");
for (const [label,start,end] of [
  ["result",resultIndex,scenePage.indexOf("function Metric")],
  ["history",scenePage.indexOf("function AutomationHistorySurface"),scenePage.length],
]) {
  const source=start>=0&&end>start?scenePage.slice(start,end):"";
  for(const needle of ['role="region"','<header','<footer','pb-24','onClose','Done']) if(!source.includes(needle)) throw new Error("Missing inline "+label+" invariant: "+needle);
  if(/fixed inset-0|aria-modal|h-\[100dvh\]|overflow-y-auto/.test(source)) throw new Error(label+" must use shared workspace scrolling, not a nested overlay");
}
if(!scenePage.includes('["editor","saving","result","history"].includes(presentation.mode)')||!scenePage.includes('<OyiConversationWorkspace')) throw new Error("Oyi composer must remain mounted for inline result and history");
if(!scenePage.includes('presentation.mode==="result"?<SceneResultSurface')||!scenePage.includes('presentation.mode==="history"?<AutomationHistorySurface')) throw new Error("Result and history must be rendered inside ConsumerShell");

const editor = scenePage.slice(editorIndex,resultIndex);
for(const needle of ["oyi-scene-editor","Device actions","Refresh devices","Search devices or rooms","Automation name","No device information available","Save automation"]) if(!editor.includes(needle)) throw new Error("Missing inline editor invariant: "+needle);
if(editor.includes("fixed inset-0") || editor.includes("aria-modal")) throw new Error("Editor must remain inside workspace");
const itemsIndex = scenePage.indexOf("items.map");
const ideasIndex = scenePage.indexOf("Scene ideas");
if (itemsIndex < 0 || ideasIndex < 0 || ideasIndex < itemsIndex) {
  console.error("Scene Runtime V2 UI smoke failed: scene ideas/templates must render after the user's existing scenes.");
  process.exit(1);
}

if (/createOpen|setCreateOpen|runResult|setRunResult|selectedIds|setSelectedIds|const \[power/.test(scenePage)) {
  console.error("Scene Runtime V2 UI smoke failed: old global selected-devices/power model is still present.");
  process.exit(1);
}

if (scenePage.includes("SceneResultSurface") && scenePage.includes("SceneEditor") && !scenePage.includes('presentation.mode === "result"') && !scenePage.includes('presentation.mode === "editor"')) {
  console.error("Scene Runtime V2 UI smoke failed: editor/result surfaces are not presentation-gated.");
  process.exit(1);
}

if ((scenePage + sceneService).includes("/services/transactions")) {
  console.error("Scene Runtime V2 UI smoke failed: scene UI references the deprecated generic transactions route.");
  process.exit(1);
}

console.log("Scene Runtime V2 UI smoke passed.");
