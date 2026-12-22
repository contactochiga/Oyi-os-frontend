"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BatteryCharging, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Film, Home, Lock, Moon, Pencil, Plane, Plus, ShieldCheck, Sparkles, SunMedium, Trash2, X, Zap } from "lucide-react";

import CompactModuleSections from "@/app/components/CompactModuleSections";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import OyiConversationWorkspace from "@/app/components/OyiConversationWorkspace";
import useAuth from "@/hooks/useAuth";
import { isSuggestionCurrent, isSuggestionInScope } from "@/lib/automationSuggestionReview";
import useActiveContext from "@/hooks/useActiveContext";
import { normalizeRuntimeContract } from "@/lib/deviceRuntimeContract";
import { deviceService } from "@/services/deviceService";
import API from "@/services/api";
import { sceneService, type AutomationCapabilities, type ConsumerAutomation, type ConsumerScene, type SceneAction, type SceneRunResult, type SceneValidationIssue } from "@/services/sceneService";

type Tab = "scenes" | "automations";
type AnyDevice = Record<string, any>;
type SceneTemplate = { name: string; icon: any; description: string; power: "on" | "off"; trigger?: string };
type ActionOption = { code: string; label: string; valueType: "boolean" | "number" | "string" };
type ActionSupport = { supported: boolean; disabledReason?: string; options: ActionOption[] };
type ActionSelection = { device_id: string; command_code: string; value: boolean; label: string; device_name?: string; device_room?: string };
type DeviceSceneModel = { device: AnyDevice; id: string; room: string; support: ActionSupport };
type AutomationSchedule = { type: "schedule"; schedule_type: "daily" | "weekdays" | "once"; local_time?: string; weekdays?: number[]; local_datetime?: string; timezone: string };
type ScenePresentation =
  | { mode: "list" }
  | { mode: "editor"; tab: Tab; scene?: ConsumerScene | ConsumerAutomation | null; template?: SceneTemplate | null; initialDeviceId?: string; reviewExpiresAt?: number; error?: string; validationIssue?: SceneValidationIssue | null }
  | { mode: "saving"; tab: Tab; sceneId?: string; scene?: ConsumerScene | ConsumerAutomation | null; template?: SceneTemplate | null }
  | { mode: "running"; sceneId: string }
  | { mode: "testing"; automationId: string }
  | { mode: "history"; automation: ConsumerAutomation; runs: SceneRunResult[] }
  | { mode: "result"; sceneId: string; result: SceneRunResult; canRunAgain?: ConsumerScene; resultKind?: "scene" | "automation_test" };

const SCENE_TEMPLATES: SceneTemplate[] = [
  { name: "Good Morning", icon: SunMedium, description: "Wake the home gently with selected lights and devices.", power: "on" },
  { name: "Good Night", icon: Moon, description: "Quiet selected devices before sleep.", power: "off" },
  { name: "Leaving Home", icon: Lock, description: "Turn selected devices off as you step out.", power: "off" },
  { name: "Welcome Home", icon: Home, description: "Bring selected devices back on when you return.", power: "on" },
  { name: "Movie Time", icon: Film, description: "Prepare selected lights or media devices for a calm evening.", power: "on" },
  { name: "Relax", icon: Sparkles, description: "Set selected devices into a softer home mood.", power: "on" },
  { name: "Away Mode", icon: ShieldCheck, description: "Reduce selected devices while the home is empty.", power: "off" },
  { name: "Energy Saver", icon: BatteryCharging, description: "Switch selected non-essential devices off.", power: "off" },
  { name: "Vacation Mode", icon: Plane, description: "Prepare selected devices for an extended absence.", power: "off" },
  { name: "Security Lockdown", icon: ShieldCheck, description: "Group supported safety devices into one manual scene.", power: "on" },
];

function text(...values: any[]) {
  for (const value of values) {
    const next = String(value ?? "").trim();
    if (next) return next;
  }
  return "";
}

function titleCase(value: string, fallback = "Device") {
  const normalized = value.replace(/[_-]+/g, " ").trim();
  if (!normalized) return fallback;
  return normalized.split(/\s+/).map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1)).join(" ");
}

function deviceId(device: AnyDevice) {
  return text(device?.deviceId, device?.device_id, device?.id);
}

function deviceName(device: AnyDevice) {
  return text(device?.name, device?.device_name, device?.display_name, device?.label, device?.alias, device?.metadata?.name, device?.metadata?.display_name, "Device");
}

function roomName(device: AnyDevice) {
  const contract = normalizeRuntimeContract(device, device);
  return text(contract.presentation?.assignment?.roomName, contract.canonical_presentation?.assignment?.roomName, device?.room_name, device?.room?.name, device?.metadata?.room_name, "Unassigned");
}

function deviceFamily(device: AnyDevice) {
  const contract = normalizeRuntimeContract(device, device);
  const haystack = [
    contract.device_family,
    contract.control_profile,
    contract.device_type,
    device?.category,
    device?.type,
    device?.metadata?.raw?.category,
    device?.metadata?.product_name,
    deviceName(device),
  ].map((item) => String(item || "").toLowerCase()).join(" ");
  if (/\b(jtmspro|lock|doorlock|smart_access)\b/.test(haystack)) return "lock";
  if (/\b(tv|television|infrared|ir remote|ir_remote)\b/.test(haystack)) return "ir";
  if (/\b(curtain)\b/.test(haystack)) return "curtain";
  if (/\b(climate|air_conditioner|ac)\b/.test(haystack)) return "climate";
  if (/\b(switch|plug|socket|light)\b/.test(haystack)) return "switch";
  const codes = new Set([...(contract.capability_codes || []), ...(contract.supported_controls || [])].map((item) => String(item).toLowerCase()));
  if (Array.from(codes).some((code) => /^switch(_\d+)?$/.test(code) || ["power", "on"].includes(code))) return "switch";
  return "unknown";
}

function sceneActionOptions(device: AnyDevice): ActionSupport {
  const contract = normalizeRuntimeContract(device, device);
  const family = deviceFamily(device);
  if (family === "lock") return { supported: false, options: [], disabledReason: "Lock actions are unavailable in scenes for safety." };
  if (family === "ir") return { supported: false, options: [], disabledReason: "TV and IR remote actions are not enabled for scenes in this phase." };

  const codes = new Set([...(contract.capability_codes || []), ...(contract.supported_controls || [])].map((item) => String(item).toLowerCase()));
  if (family === "switch") {
    const channels = (Array.isArray(contract.channel_definitions) ? contract.channel_definitions : [])
      .filter((channel) => channel?.controllable !== false && channel?.code)
      .map((channel, index) => ({
        code: String(channel.code),
        label: text(channel.name, `Channel ${Number(channel.index || index + 1)}`),
        valueType: "boolean" as const,
      }));
    if (channels.length) return { supported: true, options: channels };
    const switchCodes = Array.from(codes)
      .filter((code) => /^switch_\d+$/.test(code))
      .sort((a, b) => Number(a.split("_")[1] || 0) - Number(b.split("_")[1] || 0))
      .map((code) => ({ code, label: titleCase(code, "Switch"), valueType: "boolean" as const }));
    if (switchCodes.length) return { supported: true, options: switchCodes };
    if (["switch", "power", "on"].some((code) => codes.has(code))) return { supported: true, options: [{ code: codes.has("switch") ? "switch" : codes.has("power") ? "power" : "on", label: "Power", valueType: "boolean" }] };
  }

  if (family === "curtain") {
    const options = ["open", "close", "position"].filter((code) => codes.has(code)).map((code) => ({ code, label: titleCase(code), valueType: code === "position" ? "number" as const : "boolean" as const }));
    if (options.length) return { supported: true, options };
  }

  if (family === "climate") {
    const options = ["temperature", "temp_set", "mode"].filter((code) => codes.has(code)).map((code) => ({ code, label: titleCase(code), valueType: code === "mode" ? "string" as const : "number" as const }));
    if (options.length) return { supported: true, options };
  }

  return { supported: false, options: [], disabledReason: "Scene actions are not available for this device yet." };
}

function commandEntries(command: Record<string, any> | undefined) {
  return Object.entries(command || {}).filter(([key]) => !["source", "metadata", "meta", "idempotency_key", "command_key"].includes(String(key).toLowerCase()));
}

function selectionKey(deviceIdValue: string, commandCode: string) {
  return `${deviceIdValue}:${commandCode}`;
}

function describeAction(action: SceneAction) {
  if(action.action_type==="registered_action")return action.action_id==="notification.notify"?"Notify me: "+String(action.command?.title||"Personal notification"):"Unsupported action";
  const [code, value] = commandEntries(action.command)[0] || ["switch", true];
  return action.action_label || action.label || `${titleCase(String(code), "Power")} -> ${value ? "On" : "Off"}`;
}

function sceneActionLabel(deviceLabel: string, channelLabel: string, value: boolean) {
  return `${deviceLabel} · ${channelLabel} → ${value ? "On" : "Off"}`;
}

function normalizeAutomationSchedule(value: any): AutomationSchedule {
  if (value?.type === "schedule" && value?.schedule_type === "weekdays") return { type: "schedule", schedule_type: "weekdays", local_time: String(value.local_time || "07:30"), weekdays: Array.isArray(value.weekdays) ? value.weekdays : [1, 2, 3, 4, 5], timezone: String(value.timezone || "Africa/Lagos") };
  if (value?.type === "schedule" && value?.schedule_type === "once") return { type: "schedule", schedule_type: "once", local_datetime: String(value.local_datetime || new Date(Date.now() + 86400000).toISOString().slice(0, 16)), timezone: String(value.timezone || "Africa/Lagos") };
  return { type: "schedule", schedule_type: "daily", local_time: String(value?.local_time || "07:30"), timezone: String(value?.timezone || "Africa/Lagos") };
}

const EVENT_LABELS: Record<string,string> = {"maintenance.created":"Maintenance request created","maintenance.completed":"Maintenance completed"};
function scheduleSummary(trigger: any) {
  if(trigger?.type==="event")return EVENT_LABELS[trigger.event_type]||"Unsupported event trigger";
  const schedule = normalizeAutomationSchedule(trigger);
  if (schedule.schedule_type === "daily") return `Daily at ${schedule.local_time}`;
  if (schedule.schedule_type === "weekdays") return `Selected days at ${schedule.local_time}`;
  return `Once at ${String(schedule.local_datetime || "").replace("T", " ")}`;
}

function statusCopy(status: string) {
  if (status === "completed" || status === "succeeded") return "Completed";
  if (status === "skipped") return "Skipped";
  if (status === "partially_succeeded") return "Partially completed";
  if (status === "partially_completed") return "Partially completed";
  if (status === "pending_confirmation") return "Pending confirmation";
  if (status === "accepted") return "Sent";
  if (status === "denied") return "Denied";
  if (status === "timed_out") return "Timed out";
  if (status === "failed") return "Failed";
  return titleCase(status, "Unknown");
}

function syntheticRunResult(scene: ConsumerScene, status: string, message: string): SceneRunResult {
  return {
    ok: false,
    scene_run_id: `client:${Date.now()}`,
    scene_id: scene.id,
    scene_name: scene.name,
    status,
    requested_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    counts: { total: scene.actions?.length || 1, completed: 0, failed: scene.actions?.length || 1 },
    actions: [{
      device_id: null,
      device_name: "Scene",
      action_label: message,
      status: "failed",
      command_execution_id: null,
    }],
  };
}

function normalizeRunResult(scene: ConsumerScene, payload: any, fallbackStatus = "failed", fallbackMessage = "The scene could not be completed."): SceneRunResult {
  if (payload?.scene_run_id) {
    return {
      ok: payload.ok,
      scene_run_id: String(payload.scene_run_id),
      scene_id: String(payload.scene_id || scene.id),
      scene_name: String(payload.scene_name || scene.name),
      status: String(payload.status || fallbackStatus),
      requested_at: String(payload.requested_at || new Date().toISOString()),
      completed_at: payload.completed_at || new Date().toISOString(),
      counts: payload.counts || { total: Array.isArray(payload.actions) ? payload.actions.length : 1, completed: 0, failed: 1 },
      actions: Array.isArray(payload.actions) ? payload.actions : syntheticRunResult(scene, fallbackStatus, fallbackMessage).actions,
    };
  }
  return syntheticRunResult(scene, fallbackStatus, fallbackMessage);
}

function useSceneSurfaceLifecycle(active: boolean, onBack: () => void) {
  const backArmed = useRef(false);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const previousOverflow = document.body.style.overflow;
    const previousPointerEvents = document.body.style.pointerEvents;
    if (active) {
      document.body.style.overflow = "hidden";
      document.body.style.pointerEvents = "";
    }
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.pointerEvents = previousPointerEvents;
    };
  }, [active]);

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    if (!backArmed.current) {
      window.history.pushState({ oyiSceneSurface: true }, "", window.location.href);
      backArmed.current = true;
    }
    const handlePop = () => {
      backArmed.current = false;
      onBack();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onBack();
    };
    window.addEventListener("popstate", handlePop);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("popstate", handlePop);
      window.removeEventListener("keydown", handleKey);
      backArmed.current = false;
    };
  }, [active, onBack]);
}

export default function ScenesPage() {
  const {user}=useAuth() as any;
  const router = useRouter();
  const activeContext = useActiveContext();
  const estateId = activeContext.estate_id || "";
  const homeId = activeContext.home_id || "";
  const contextReady = activeContext.ready;
  const pathname = usePathname();
  const tab: Tab = pathname === "/automation" ? "automations" : "scenes";
  const [scenes, setScenes] = useState<ConsumerScene[]>([]);
  const [automations, setAutomations] = useState<ConsumerAutomation[]>([]);
  const [devices, setDevices] = useState<AnyDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [presentation, setPresentation] = useState<ScenePresentation>({ mode: "list" });
  const [deletingItem, setDeletingItem] = useState<ConsumerScene | ConsumerAutomation | null>(null);
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [capabilities,setCapabilities]=useState<AutomationCapabilities|null>(null);
  const [automationView,setAutomationView]=useState<"overview"|"rules"|"history"|"approvals">("overview");

  async function refresh() {
    setCapabilities(null);
    if (!contextReady || !estateId || !homeId) {
      setScenes([]);
      setAutomations([]);
      setDevices([]);
      setLoading(activeContext.loading || activeContext.switching);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [nextScenes, nextAutomations, nextDevices] = await Promise.all([
        sceneService.listScenes(),
        sceneService.listAutomations(),
        deviceService.getRuntimeDevices(homeId),
      ]);
      setScenes(nextScenes);
      setAutomations(nextAutomations);
      setDevices(nextDevices);
      if(tab==="automations"){const cap=await sceneService.automationCapabilities();if(cap.scope?.home_id!==homeId||cap.scope?.estate_id!==estateId) throw new Error("Automation capability context mismatch");setCapabilities(cap);}
    } catch (err: any) {
      setError(tab==="automations" && err?.response?.status===404 ? "Automation capabilities are not available on the connected server yet. Saved rules cannot be safely managed until the server is updated." : "Unable to load this workspace. Refresh to try again.");
    } finally {
      setLoading(false);
    }
  }

  async function refreshRuntimeDevicesForSceneSave() {
    const nextDevices = await deviceService.getRuntimeDevices(homeId, { force: true });
    setDevices(nextDevices);
    return nextDevices;
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const requestedTab = params.get("tab");
    if (requestedTab === "automations" && pathname !== "/automation") { router.replace("/automation"); return; }
    if (params.get("create") === "scene") {
      if (pathname === "/automation") { router.replace("/scenes?"+params.toString().replace(/tab=automations&?/,"")); return; }
      setPresentation({ mode: "editor", tab: "scenes", scene: null, template: null, initialDeviceId: params.get("deviceId") || "" });
    }
  }, []);

  useEffect(() => { void refresh(); }, [contextReady, activeContext.contextKey]);

  useEffect(() => {
    if (tab !== "automations" || !contextReady || activeContext.switching || !homeId || !estateId) return;
    let alive = true;
    const onVerified = (event: Event) => {
      const detail = (event as CustomEvent<{home_id: string; estate_id: string}>).detail;
      if (detail?.home_id !== homeId || detail?.estate_id !== estateId) return;
      // A verified rule mutation only invalidates the rule list. Do not wait
      // for unrelated device inventory or capability requests.
      void sceneService.listAutomations().then(rows => { if (alive) setAutomations(rows); }).catch(() => { if (alive) setError("Automation list could not be refreshed. Use Refresh page."); });
    };
    window.addEventListener("oyi:automation-verified", onVerified);
    return () => { alive = false; window.removeEventListener("oyi:automation-verified", onVerified); };
    // Refresh captures the current authorized workspace scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, contextReady, activeContext.contextKey, activeContext.switching, homeId, estateId]);

  useEffect(()=>{
    if(tab!=="automations"||!contextReady||loading||!capabilities||!user?.id||activeContext.switching||capabilities.scope.home_id!==homeId||capabilities.scope.estate_id!==estateId)return;
    if(new URLSearchParams(window.location.search).get("review")!=="1")return;
    let draft:any=null;
    try{const stored=sessionStorage.getItem("oyi:automation-review");sessionStorage.removeItem("oyi:automation-review");draft=stored?JSON.parse(stored):null;}catch{}
    window.history.replaceState(window.history.state,"","/automation");
    const proposal=draft?.proposal;
    const action=proposal?.actions?.[0],entries=Object.entries(action?.command||{});
    if(!draft||!isSuggestionInScope(draft,user.id,homeId,estateId)||typeof draft.expires_at!=="number"||!isSuggestionCurrent(draft.expires_at)||proposal?.surface!=="consumer"||proposal.enabled!==false||typeof proposal.name!=="string"||!proposal.name.trim()||proposal.name.length>80||proposal.trigger?.type!=="schedule"||!capabilities.triggers.find(t=>t.type==="schedule")?.schedule_types?.includes(proposal.trigger.schedule_type)||!Array.isArray(proposal.actions)||proposal.actions.length!==1||!action?.device_id||!devices.some(d=>deviceId(d)===action.device_id)||entries.length!==1||typeof entries[0][1]!=="boolean"||! /^(switch|switch_[1-9][0-9]*|power)$/.test(entries[0][0])){setError("This suggestion has expired or is no longer available in this home. Request a fresh suggestion.");return;}
    setPresentation({mode:"editor",tab:"automations",scene:{id:"",name:proposal.name,trigger:proposal.trigger,condition:proposal.condition||{},actions:proposal.actions,enabled:false},template:null,reviewExpiresAt:draft.expires_at});
  },[tab,contextReady,loading,capabilities,user?.id,homeId,estateId,activeContext.switching,devices]);

  const returnToList = useCallback(() => {
    if (typeof window !== "undefined" && window.history.state?.oyiSceneSurface) {
      window.history.back();
    }
    setPresentation({ mode: "list" });
    setDeletingItem(null);
  }, []);

  async function runScene(scene: ConsumerScene) {
    if (presentation.mode === "running" && presentation.sceneId === scene.id) return;
    setPresentation({ mode: "running", sceneId: scene.id });
    setError("");
    try {
      const result = await sceneService.runScene(scene.id);
      await refresh();
      setPresentation({ mode: "result", sceneId: scene.id, result, canRunAgain: scene });
    } catch (err: any) {
      const payload = err?.response?.data;
      const message = payload?.error || err?.message || "Scene could not complete.";
      const result = normalizeRunResult(scene, payload, payload?.scene_run_id ? String(payload.status || "failed") : "failed", message);
      setPresentation({ mode: "result", sceneId: scene.id, result, canRunAgain: scene });
    }
  }

  async function toggleAutomation(automation: ConsumerAutomation) {
    if(!automation.enabled&&automation.trigger?.type==="event"&&!((capabilities?.triggers.find(t=>t.type==="event") as {event_types?:string[]}|undefined)?.event_types||[]).includes(automation.trigger.event_type)){setError("This event trigger is unavailable on the connected server.");return;}
    if(!automation.enabled && (!capabilities || !window.confirm("Activate this rule? It will execute real device actions automatically."))) return;
    setError("");
    try {
      await sceneService.updateAutomation(automation.id, { enabled: !automation.enabled });
      await refresh();
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Automation could not update.");
    }
  }

  async function testAutomation(automation: ConsumerAutomation) {
    if (presentation.mode === "testing" && presentation.automationId === automation.id) return;
    if(!capabilities || !window.confirm("Test this rule now? This executes real device actions, not a simulation.")) return;
    setPresentation({ mode: "testing", automationId: automation.id });
    setError("");
    try {
      const result = await sceneService.testAutomation(automation.id);
      await refresh();
      setPresentation({ mode: "result", sceneId: automation.id, result: { ...result, scene_name: automation.name }, resultKind: "automation_test" });
    } catch (err: any) {
      const payload = err?.response?.data;
      const message = payload?.error || err?.message || "Automation test could not complete.";
      setPresentation({ mode: "result", sceneId: automation.id, result: normalizeRunResult({ ...automation, description: null } as any, payload, "failed", message), resultKind: "automation_test" });
    }
  }

  async function openAutomationHistory(automation: ConsumerAutomation) {
    setError("");
    try {
      const runs = await sceneService.listAutomationRuns(automation.id);
      setPresentation({ mode: "history", automation, runs });
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Automation history could not load.");
    }
  }

  async function deleteItem(item: ConsumerScene | ConsumerAutomation) {
    setError("");
    try {
      if (tab === "scenes") await sceneService.deleteScene(item.id);
      else await sceneService.deleteAutomation(item.id);
      await refresh();
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Could not delete item.");
    } finally {
      returnToList();
    }
  }

  useEffect(() => {
    if (presentation.mode !== "editor" || presentation.reviewExpiresAt === undefined) return;
    const expiresAt = presentation.reviewExpiresAt;
    const expire = () => { setError("This suggestion has expired. Ask Oyi to generate a new one."); setPresentation({ mode: "list" }); };
    if (expiresAt <= Date.now()) { expire(); return; }
    const timer = window.setTimeout(expire, Math.min(expiresAt - Date.now(), 2147483647));
    return () => window.clearTimeout(timer);
  }, [presentation]);

  const surfaceActive = presentation.mode !== "list" || Boolean(deletingItem);
  useSceneSurfaceLifecycle(surfaceActive, returnToList);

  const items = tab === "scenes" ? scenes : automations;
  const configuredSceneNames = useMemo(() => new Set(scenes.map((scene) => scene.name.trim().toLowerCase())), [scenes]);
  const sceneBlueprints = useMemo(() => SCENE_TEMPLATES.filter((template) => !configuredSceneNames.has(template.name.toLowerCase())), [configuredSceneNames]);

  const automationSectionButtons = (compact = false) => ([["overview","Overview"],["rules","My automations"],["approvals","Approvals"],["history","Execution history"]] as const).map(([key,label])=>(
    <button key={key} type="button" aria-current={automationView===key?"page":undefined}
      onClick={()=>setAutomationView(key)} className={compact?"oyi-mobile-module-tab":"oyi-security-section-link"}>{label}</button>
  ));
  return (
    <PhysicalWorkspaceChrome view={tab === "scenes" ? "Scenes" : "Automation"} switchDisabled={surfaceActive || loading} sidebar={tab === "automations" ? <nav aria-label="Automation sections">{automationSectionButtons()}</nav> : null}>
      <div className="oyi-security-shell">
        <ConsumerShell title={tab === "scenes" ? "Scenes" : "Automation"} hideStrip onRefresh={refresh} refreshDisabled={loading || surfaceActive || !contextReady}>
          {presentation.mode==="result"?<SceneResultSurface result={presentation.result} onClose={returnToList} onRunAgain={presentation.canRunAgain?()=>void runScene(presentation.canRunAgain!):undefined} kind={presentation.resultKind}/>:presentation.mode==="history"?<AutomationHistorySurface automation={presentation.automation} runs={presentation.runs} onClose={returnToList}/>:presentation.mode === "editor" || presentation.mode === "saving" ? (
          <SceneEditor
            mode={presentation}
            devices={devices}
            capabilities={capabilities}
            onCancel={returnToList}
            refreshDevices={refreshRuntimeDevicesForSceneSave}
            onSave={async (input) => {
              const current = presentation;
              if (current.mode !== "editor" || !contextReady || activeContext.switching) return;
              if (current.reviewExpiresAt !== undefined && !isSuggestionCurrent(current.reviewExpiresAt)) {
                setError("This suggestion has expired. Ask Oyi to generate a new one."); returnToList(); return;
              }
              const editing = current.scene;
              setPresentation({ mode: "saving", tab: input.tab, sceneId: editing?.id, scene:editing, template:current.mode==="editor"?current.template:null });
              try {
                if (input.tab === "scenes") {
                  if (editing?.id) await sceneService.updateScene(editing.id, { name: input.name, description: input.description, actions: input.actions });
                  else await sceneService.createScene({ name: input.name, description: input.description, actions: input.actions });
                } else {
                  if (editing?.id) await sceneService.updateAutomation(editing.id, { name: input.name, trigger: input.trigger, ...(input.condition===undefined?{}:{condition:input.condition}), actions: input.actions });
                  else await sceneService.createAutomation({ name: input.name, trigger: input.trigger, condition: input.condition || {}, actions: input.actions, enabled: false });
                }
                await refresh();
                returnToList();
              } catch (err: any) {
                const payload = err?.response?.data || {};
                setPresentation({
                  mode: "editor",
                  tab: input.tab,
                  scene: editing,
                  template: current.template ?? null,
                  reviewExpiresAt: current.reviewExpiresAt,
                  error: payload?.message || payload?.error || err?.message || "Could not save scene.",
                  validationIssue: payload?.canonical_device_id || payload?.command_key || Number.isInteger(payload?.action_index) ? payload : null,
                });
              }
            }}
          />
          ) : (          <div className="oyi-living-page mx-auto w-full max-w-[1100px] space-y-4 pb-24">
            {tab === "automations" ? <CompactModuleSections label="Automation sections" current={automationView}>{automationSectionButtons(true)}</CompactModuleSections> : <div className="md:hidden flex gap-3 text-xs"><a href="/spaces">Spaces</a><a href="/devices">Devices</a><a href="/automation">Automation</a></div>}
            <header><h1 className="text-[25px] font-semibold tracking-tight">{tab === "scenes" ? "Scenes" : "Automation"}</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">{tab === "scenes" ? "Create experiences across your home." : "Manage scheduled and event-driven routines for your home."}</p></header>
            {tab === "automations" && automationView === "overview" ? <section className="grid grid-cols-3 gap-3">{[["Active",automations.filter(a=>a.enabled).length],["Paused",automations.filter(a=>!a.enabled).length],["Saved",automations.length]].map(([label,count])=><div key={label} className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-3"><p className="text-xs text-[color:var(--ois-ink-550)]">{label}</p><p className="mt-1 text-xl">{loading||error?"—":count}</p></div>)}</section>:null}
            {error ? <p role="alert" className="rounded-xl border border-amber-300/20 p-3 text-xs text-[color:var(--ois-semantic-warning)]">{error}</p> : null}
            {tab === "automations" && automationView === "history" ? <section className="rounded-2xl border border-[var(--ois-line-100)] p-4"><h2 className="text-sm font-semibold">Execution history</h2><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Select an automation to inspect its recorded runs.</p>{!loading&&!error&&!automations.length?<p className="mt-3 text-xs text-[color:var(--ois-ink-500)]">No saved automations to inspect.</p>:null}{!error&&automations.map(a=><button key={a.id} type="button" onClick={()=>void openAutomationHistory(a)} className="mt-2 block w-full rounded-xl bg-[var(--ois-wash-50)] p-3 text-left text-sm">{a.name} · {a.last_run_status||"No recorded run"}</button>)}</section>:null}
            {tab==="automations"&&automationView==="approvals"?<ApprovalInbox key={activeContext.contextKey} homeId={homeId} estateId={estateId} ready={contextReady&&!activeContext.switching} onReview={threadId=>router.push("/ai?module=home&threadId="+encodeURIComponent(threadId))}/>:null}
            {tab==="scenes" || automationView==="overview" || automationView==="rules" ? <button type="button" disabled={!contextReady || !homeId || loading || (tab==="automations" && !capabilities)} onClick={() => setPresentation({ mode: "editor", tab, scene: null, template: null })} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-3 text-sm font-semibold text-black shadow-[0_16px_40px_rgba(255,255,255,0.1)] active:scale-[0.99] md:w-auto">
              <Plus className="h-4 w-4" /> Create {tab === "scenes" ? "scene" : "automation"}
            </button>:null}
            {tab==="automations"&&automationView==="overview"&&!error&&!loading?<section className="rounded-xl border border-[var(--ois-line-100)] p-4"><h2 className="text-sm font-semibold">Your routines</h2><p className="mt-1 text-xs text-[color:var(--ois-ink-500)]">Review saved rules and their triggers.</p><button className="mt-3 text-sm text-[color:var(--ois-semantic-info)]" onClick={()=>setAutomationView("rules")}>View my automations</button></section>:null}
            {tab==="scenes" || automationView==="rules" ? <section className="mt-5">
              <div className="flex items-center justify-between">
                <h2 className="text-[17px] font-semibold tracking-[-0.04em]">{tab === "scenes" ? "Your scenes" : "Automations"}</h2>
                <span className="text-[11px] text-[color:var(--ois-ink-340)]">{error||loading?"—":items.length} saved</span>
              </div>
              
              {error ? <Empty title="Workspace unavailable" body="Refresh when the connection is available." /> : loading ? <Empty title="Loading..." body="Syncing your living environment." /> : items.length ? (
                <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((item) => {
                    const running = presentation.mode === "running" && presentation.sceneId === item.id;
                    const testing = presentation.mode === "testing" && presentation.automationId === item.id;
                    const automation = item as ConsumerAutomation;
                    return (
                      <div key={item.id} className="rounded-[24px] border border-[var(--ois-line-75)] bg-[var(--ois-wash-35)] p-4 shadow-[0_16px_48px_rgba(0,0,0,0.24)] backdrop-blur-xl">
                        <div className="flex items-center gap-3">
                          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[18px] border border-sky-300/14 bg-sky-400/10 text-[color:var(--ois-semantic-info)]">{tab === "scenes" ? <Moon className="h-5 w-5" /> : <Clock3 className="h-5 w-5" />}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold tracking-[-0.025em]">{item.name}</span>
                            <span className="mt-1 block text-xs text-[color:var(--ois-ink-420)]">{tab === "automations" ? scheduleSummary(automation.trigger) : `${item.actions?.length || 0} controlled action${item.actions?.length === 1 ? "" : "s"}`}</span>
                          </span>
                          <span className="text-[11px] text-[color:var(--ois-semantic-info)]">{running || testing ? "Running..." : tab === "scenes" ? "Ready" : automation.enabled ? "Enabled" : "Paused"}</span>
                        </div>
                        {tab === "automations" ? (
                          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-[color:var(--ois-ink-400)]">
                            <span>{automation.trigger?.type==="event"?"Event-driven":`Timezone: ${automation.timezone||automation.trigger?.timezone||"Unknown"}`}</span>
                            <span>Next: {!automation.enabled?"Paused":automation.trigger?.type==="event"?"Waiting for event":automation.next_run_at?new Date(automation.next_run_at).toLocaleString():"Not scheduled"}</span>
                            <span>Last: {automation.last_run_status || "No runs yet"}</span>
                          </div>
                        ) : null}
                        {item.actions?.length ? <div className="mt-3 flex flex-wrap gap-1.5">{item.actions.slice(0, 3).map((action, index) => <span key={`${item.id}:${index}`} className="rounded-full border border-[var(--ois-line-60)] bg-[var(--ois-wash-25)] px-2 py-1 text-[10px] text-[color:var(--ois-ink-420)]">{describeAction(action)}</span>)}</div> : null}
                        <div className="mt-3 flex gap-2">
                          {tab === "scenes" ? (
                            <button type="button" onClick={() => void runScene(item as ConsumerScene)} disabled={presentation.mode === "running"} className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-45">{running ? "Running..." : "Run"}</button>
                          ) : (
                            <>
                              <button type="button" onClick={() => void toggleAutomation(automation)} className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-black">{automation.enabled ? "Pause" : "Resume"}</button>
                              <button type="button" onClick={() => void testAutomation(automation)} disabled={presentation.mode === "testing"} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-680)] disabled:opacity-45">{testing ? "Testing..." : "Test"}</button>
                              <button type="button" onClick={() => void openAutomationHistory(automation)} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-680)]">History</button>
                            </>
                          )}
                          <button type="button" onClick={() => setPresentation({ mode: "editor", tab, scene: item as any, template: null })} className="inline-flex items-center gap-1 rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-680)]"><Pencil className="h-3.5 w-3.5" /> Edit</button>
                          <button type="button" onClick={() => setDeletingItem(item as any)} className="ml-auto inline-flex items-center gap-1 rounded-full border border-red-300/15 bg-red-500/[0.06] px-3 py-2 text-xs text-[color:var(--ois-semantic-danger)]"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : <Empty title={tab === "scenes" ? "No scenes yet." : "No automations yet."} body={tab === "scenes" ? "Create a scene to control multiple devices at once." : "Create an automation when you want your home to respond automatically."} />}
              {tab === "scenes" ? (
                <div className="mt-5 rounded-[22px] border border-[var(--ois-line-60)] bg-[var(--ois-wash-25)]">
                  <button type="button" onClick={() => setIdeasOpen((value) => !value)} className="flex w-full items-center justify-between px-4 py-3 text-left" aria-expanded={ideasOpen}>
                    <span>
                      <span className="block text-sm font-semibold tracking-[-0.02em]">Scene ideas</span>
                      <span className="mt-0.5 block text-[11px] text-[color:var(--ois-ink-380)]">{sceneBlueprints.length ? "Optional templates to configure later" : "All templates are already configured"}</span>
                    </span>
                    {ideasOpen ? <ChevronDown className="h-4 w-4 text-[color:var(--ois-ink-400)]" /> : <ChevronRight className="h-4 w-4 text-[color:var(--ois-ink-400)]" />}
                  </button>
                  {ideasOpen ? (
                    <div className="border-t border-[var(--ois-line-45)] p-3">
                      {sceneBlueprints.length ? (
                        <div className="grid gap-2">
                          {sceneBlueprints.map((template) => {
                            const Icon = template.icon;
                            return (
                              <button key={template.name} type="button" onClick={() => setPresentation({ mode: "editor", tab: "scenes", scene: null, template })} className="flex items-center gap-3 rounded-[16px] border border-[var(--ois-line-55)] bg-[var(--ois-wash-25)] p-3 text-left transition active:scale-[0.99]">
                                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-400/10 text-[color:var(--ois-semantic-info)]"><Icon className="h-4 w-4" /></span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[13px] font-semibold text-[color:var(--ois-foreground)]">{template.name}</span>
                                  <span className="mt-0.5 line-clamp-1 text-[11px] text-[color:var(--ois-ink-420)]">{template.description}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : <div className="text-xs text-[color:var(--ois-ink-420)]">No unused scene ideas remain.</div>}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>:null}
          </div>)}
        </ConsumerShell>
        {deletingItem ? (
          <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/55 px-4 pb-[calc(16px+var(--sab))] backdrop-blur-md">
            <button className="absolute inset-0" onClick={returnToList} aria-label="Cancel delete" />
            <section className="relative w-full max-w-[390px] rounded-[26px] border border-red-300/14 bg-[var(--ois-module-dialog)]/96 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.58)]">
              <div className="text-[10px] uppercase tracking-[0.2em] text-[color:var(--ois-semantic-danger)]">Remove {tab === "scenes" ? "scene" : "automation"}</div>
              <h2 className="mt-1 text-lg font-semibold tracking-[-0.04em]">Delete &quot;{deletingItem.name}&quot;?</h2>
              <p className="mt-2 text-sm leading-5 text-[color:var(--ois-ink-480)]">This removes it from this home. No device command will run.</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" onClick={returnToList} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-4 py-2.5 text-sm text-[color:var(--ois-ink-680)]">Cancel</button>
                <button type="button" onClick={() => void deleteItem(deletingItem)} className="rounded-full bg-red-200 px-4 py-2.5 text-sm font-semibold text-red-950">Delete</button>
              </div>
            </section>
          </div>
        ) : null}
        {contextReady && homeId && (!surfaceActive || ["editor","saving","result","history"].includes(presentation.mode)) ? <OyiConversationWorkspace key={activeContext.contextKey+":"+tab} embedded embeddedModule={tab === "scenes" ? "scenes" : "automations"}/> : null}
      </div>
    </PhysicalWorkspaceChrome>
  );
}

type PendingApproval={workflow_id:string;thread_id:string;action_id:string;domain:string;operation:string;target_label?:string|null;status:string;expires_at:string};
const APPROVAL_OPERATION_LABELS:Record<string,string>={"automation.create":"Save automation","automation.edit":"Edit automation","automation.resume":"Activate automation","automation.pause":"Pause automation","automation.test":"Test automation","automation.delete":"Delete automation","scene.create":"Create scene","scene.edit":"Edit scene","scene.delete":"Delete scene","scene.run":"Run scene","scene.execute":"Run scene"};
function ApprovalInbox({homeId,estateId,ready,onReview}:{homeId:string;estateId:string;ready:boolean;onReview:(id:string)=>void}){
  const [rows,setRows]=useState<PendingApproval[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [truncated,setTruncated]=useState(false);
  const [reload,setReload]=useState(0);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(id);},[]);
  useEffect(()=>{
    let alive=true;
    setRows([]);setError("");setTruncated(false);setLoading(true);
    if(!ready||!homeId||!estateId)return()=>{alive=false;};
    void API.get("/oyi/approvals").then(({data})=>{
      if(!alive)return;
      if(data?.ok!==true||data.scope?.home_id!==homeId||data.scope?.estate_id!==estateId||!Array.isArray(data.approvals))throw new Error("Approval scope unavailable");
      setRows(data.approvals.filter((r:PendingApproval)=>r.status==="awaiting_approval"&&typeof r.workflow_id==="string"&&typeof r.thread_id==="string"&&typeof r.action_id==="string"&&Number.isFinite(Date.parse(r.expires_at))));
      setTruncated(data.truncated===true);
    }).catch(()=>{if(alive)setError("Approvals could not be retrieved for this home.");}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[ready,homeId,estateId,reload]);
  const visible=rows.filter(r=>Date.parse(r.expires_at)>now);
  return <section className="space-y-3 rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-25)] p-4" aria-label="Pending approvals">
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Pending approvals</h2><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Review actions in their original conversation before deciding.</p></div><button type="button" disabled={!ready||loading} onClick={()=>setReload(n=>n+1)} className="text-xs text-[color:var(--ois-semantic-info)] disabled:opacity-40">Refresh</button></div>
    {!ready||loading?<p role="status" className="text-xs text-[color:var(--ois-ink-500)]">Checking pending requests...</p>:error?<p role="alert" className="text-xs text-[color:var(--ois-semantic-warning)]">{error}</p>:!visible.length?<Empty title="You're up to date" body="No unexpired pending approvals in this home."/>:<div className="space-y-2">{visible.map(r=><article key={r.workflow_id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--ois-line-100)] p-3"><ShieldCheck className="h-5 w-5 shrink-0 text-[color:var(--ois-semantic-info)]"/><div className="min-w-0 flex-1"><h3 className="text-sm font-medium">{APPROVAL_OPERATION_LABELS[r.operation]||"Review requested action"}</h3><p className="mt-1 break-words text-xs text-[color:var(--ois-ink-550)]">{r.target_label||"Pending request"}</p><p className="mt-1 text-[11px] text-[color:var(--ois-ink-400)]">Expires {new Date(r.expires_at).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</p></div><button type="button" onClick={()=>{if(ready&&Date.parse(r.expires_at)>Date.now())onReview(r.thread_id);}} className="rounded-full border border-[var(--ois-line-150)] bg-[var(--ois-wash-50)] px-3 py-2 text-xs">Review</button></article>)}</div>}
    {truncated&&!error?<p className="text-xs text-[color:var(--ois-ink-500)]">Showing the latest 50 pending requests.</p>:null}
  </section>;
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="mt-3 rounded-[22px] border border-[var(--ois-line-60)] bg-[var(--ois-wash-25)] p-5 text-center">
      <Sparkles className="mx-auto h-5 w-5 text-[color:var(--ois-semantic-info)]" />
      <div className="mt-2 text-sm font-semibold">{title}</div>
      <div className="mt-1 text-xs leading-5 text-[color:var(--ois-ink-420)]">{body}</div>
    </div>
  );
}

function SceneEditor({ mode, devices, capabilities, onCancel, onSave, refreshDevices }: { mode: Extract<ScenePresentation, { mode: "editor" | "saving" }>; devices: AnyDevice[]; capabilities: AutomationCapabilities|null; onCancel: () => void; onSave: (input: { tab: Tab; name: string; description: string; trigger: Record<string, any>; condition?: Record<string,any>; actions: SceneAction[] }) => Promise<void>; refreshDevices: () => Promise<AnyDevice[]> }) {
  const initial = mode.scene || null;
  const template = mode.template || null;
  const initialDeviceId = mode.mode === "editor" ? mode.initialDeviceId : "";
  const validationIssue = mode.mode === "editor" ? mode.validationIssue : null;
  const tab = mode.tab;
  const saving = mode.mode === "saving";
  const [checkingCapabilities, setCheckingCapabilities] = useState(false);
  const [deviceLoadError,setDeviceLoadError]=useState("");
  const [deviceQuery,setDeviceQuery]=useState("");
  async function reloadDevices(){setCheckingCapabilities(true);setDeviceLoadError("");try{setEditorDevices(await refreshDevices());}catch{setDeviceLoadError("Device information could not be retrieved. Try refreshing again.");}finally{setCheckingCapabilities(false);}}
  const [editorDevices, setEditorDevices] = useState<AnyDevice[]>(devices);
  const [name, setName] = useState(initial?.name || template?.name || "");
  const [description, setDescription] = useState((initial as ConsumerScene | null)?.description || template?.description || "");
  const [trigger, setTrigger] = useState<AutomationSchedule>(() => normalizeAutomationSchedule((initial as ConsumerAutomation | null)?.trigger || null));
  const initialTrigger=(initial as ConsumerAutomation|null)?.trigger;
  const [triggerKind,setTriggerKind]=useState<"schedule"|"event">(initialTrigger?.type==="event"?"event":"schedule");
  const [eventType,setEventType]=useState<string>(initialTrigger?.type==="event"?String(initialTrigger.event_type||""):"");
  const eventTypes=((capabilities?.triggers.find(t=>t.type==="event") as {event_types?:string[]}|undefined)?.event_types||[]).filter(t=>Object.prototype.hasOwnProperty.call(EVENT_LABELS,t));
  const originalNotification=initial?.actions?.find(a=>a.action_type==="registered_action");
  const [actionKind,setActionKind]=useState<"device"|"notification">(originalNotification?"notification":"device");
  const [notificationTitle,setNotificationTitle]=useState(String(originalNotification?.command?.title||""));
  const [notificationMessage,setNotificationMessage]=useState(String(originalNotification?.command?.message||""));
  const notificationSupported=tab==="automations"&&capabilities?.actions.some(a=>a.type==="registered_action"&&a.action_id==="notification.notify"&&a.target==="self")===true;
  const notificationReady=notificationSupported&&!!notificationTitle.trim()&&!!notificationMessage.trim()&&notificationTitle.trim().length<=100&&notificationMessage.trim().length<=500&&initial?.enabled!==true;
  const originalCondition=(initial as ConsumerAutomation|null)?.condition;
  const [condition,setCondition]=useState<Record<string,any>|undefined>(undefined);
  const effectiveCondition=condition??originalCondition??{};
  const conditionSupported=capabilities?.conditions.some(c=>c.type==="time_window")===true;
  const scheduleTypes=capabilities?.triggers.find(t=>t.type==="schedule")?.schedule_types||[];
  const validWindow=effectiveCondition.type!=="time_window" || (/^([01]\\d|2[0-3]):[0-5]\\d$/.test(effectiveCondition.start||"") && /^([01]\\d|2[0-3]):[0-5]\\d$/.test(effectiveCondition.end||"") && effectiveCondition.start!==effectiveCondition.end);
  const conditionValid=Object.keys(effectiveCondition).length===0 || (conditionSupported && effectiveCondition.type==="time_window" && validWindow);
  const ruleReady=tab==="scenes" || (!!capabilities && (triggerKind==="event"?eventTypes.includes(eventType):scheduleTypes.includes(trigger.schedule_type)) && conditionValid && (actionKind==="notification"?notificationReady:capabilities.actions.some(a=>a.type==="device_command")));
  const [expandedDeviceId, setExpandedDeviceId] = useState<string>("");
  const [actionSelections, setActionSelections] = useState<Record<string, ActionSelection>>(() => {
    const next: Record<string, ActionSelection> = {};
    const initialActions = Array.isArray(initial?.actions) ? initial!.actions : [];
    for (const action of initialActions) {
      const id = String(action.device_id || "");
      const [code, value] = commandEntries(action.command)[0] || [];
      if (!id || !code || typeof value !== "boolean") continue;
      const device = devices.find((item) => deviceId(item) === id);
      const support = device ? sceneActionOptions(device) : null;
      const option = support?.options.find((item) => item.code.toLowerCase() === String(code).toLowerCase());
      const deviceLabel = text(action.device_name, device ? deviceName(device) : "", "Device");
      const channelLabel = option?.label || titleCase(String(code), "Power");
      const existingLabel = text(action.action_label, action.label);
      next[selectionKey(id, String(code))] = {
        device_id: id,
        command_code: String(code),
        value,
        label: existingLabel && existingLabel.includes(deviceLabel) ? existingLabel : sceneActionLabel(deviceLabel, channelLabel, value),
        device_name: deviceLabel,
        device_room: device ? roomName(device) : "",
      };
    }
    if (!Object.keys(next).length && initialDeviceId) {
      const device = devices.find((item) => deviceId(item) === initialDeviceId);
      const option = device ? sceneActionOptions(device).options[0] : null;
      if (device && option?.valueType === "boolean") {
        const id = deviceId(device);
        next[selectionKey(id, option.code)] = {
          device_id: id,
          command_code: option.code,
          value: (template?.power || "on") === "on",
          label: sceneActionLabel(deviceName(device), option.label, (template?.power || "on") === "on"),
          device_name: deviceName(device),
          device_room: roomName(device),
        };
      }
    }
    return next;
  });
  useEffect(() => {
    setEditorDevices(devices);
  }, [devices]);

  const initialSignature = useMemo(() => JSON.stringify({ name: initial?.name || template?.name || "", description: (initial as ConsumerScene | null)?.description || template?.description || "", trigger: (initial as ConsumerAutomation|null)?.trigger?.type==="event"?(initial as ConsumerAutomation|null)?.trigger:normalizeAutomationSchedule((initial as ConsumerAutomation | null)?.trigger || null), actions: initial?.actions || [] }), [initial, template]);
  const actions = useMemo(() => Object.values(actionSelections).map((selection) => ({
    device_id: selection.device_id,
    command: { [selection.command_code]: selection.value },
    label: selection.label,
    action_label: selection.label,
    device_name: selection.device_name || null,
    command_code: selection.command_code,
  })), [actionSelections]);
  const effectiveTrigger=triggerKind==="event"?{type:"event",event_type:eventType}:trigger;
  const effectiveActions:SceneAction[]=actionKind==="notification"?[{device_id:"",action_type:"registered_action",action_id:"notification.notify",command:{target:"self",title:notificationTitle.trim(),message:notificationMessage.trim()},label:"Personal notification"}]:actions;
  const currentSignature = JSON.stringify({ name, description, trigger:effectiveTrigger, actions:effectiveActions });
  const dirty = condition!==undefined || currentSignature !== initialSignature;
  const deviceModels = useMemo<DeviceSceneModel[]>(() => editorDevices.map((device) => ({
    device,
    id: deviceId(device),
    room: roomName(device),
    support: sceneActionOptions(device),
  })).filter((item) => item.id), [editorDevices]);
  const groupedDevices = useMemo(() => {
    const groups = new Map<string, DeviceSceneModel[]>();
    for (const item of deviceModels.filter((entry) => entry.support.supported && entry.support.options.some(o=>o.valueType==="boolean") && (!deviceQuery.trim() || `${deviceName(entry.device)} ${entry.room}`.toLowerCase().includes(deviceQuery.trim().toLowerCase())))) {
      groups.set(item.room, [...(groups.get(item.room) || []), item]);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [deviceModels,deviceQuery]);
  const unavailableDevices = useMemo(() => deviceModels.filter((entry) => !entry.support.supported || !entry.support.options.some(o=>o.valueType==="boolean")), [deviceModels]);
  const [unavailableOpen, setUnavailableOpen] = useState(false);
  const modelById = useMemo(() => new Map(deviceModels.map((item) => [item.id, item])), [deviceModels]);
  const invalidSelectionsFor = useCallback((selections: Record<string, ActionSelection>, models: Map<string, DeviceSceneModel>, issue?: SceneValidationIssue | null) => {
    const invalid = new Map<string, string>();
    for (const selection of Object.values(selections)) {
      const model = models.get(selection.device_id);
      const option = model?.support.options.find((item) => item.code.toLowerCase() === selection.command_code.toLowerCase());
      if (!model) {
        invalid.set(selectionKey(selection.device_id, selection.command_code), "This device is no longer available in this home.");
      } else if (!model.support.supported) {
        invalid.set(selectionKey(selection.device_id, selection.command_code), model.support.disabledReason || "Scene actions are not available for this device yet.");
      } else if (!option) {
        invalid.set(selectionKey(selection.device_id, selection.command_code), "This channel is no longer exposed by the device.");
      } else if (option.valueType !== "boolean") {
        invalid.set(selectionKey(selection.device_id, selection.command_code), "This action needs reconfiguration.");
      }
    }
    if (issue?.canonical_device_id && issue?.command_key) {
      const issueKey = selectionKey(String(issue.canonical_device_id), String(issue.command_key));
      if (selections[issueKey]) {
        invalid.set(issueKey, issue.message || issue.error || "This selected action is no longer available.");
      }
    }
    return invalid;
  }, []);
  const invalidSelections = useMemo(() => invalidSelectionsFor(actionSelections, modelById, validationIssue), [actionSelections, invalidSelectionsFor, modelById, validationIssue]);
  const invalidSaveReason = Array.from(invalidSelections.values())[0] || "";
  const canSave = Boolean(name.trim() && effectiveActions.length && !saving && !checkingCapabilities && (actionKind==="notification"||invalidSelections.size === 0) && ruleReady);
  const saveReason = !name.trim() ? (tab==="scenes"?"Add a scene name.":"Add an automation name.") : !effectiveActions.length ? "Select at least one device action." : actionKind==="notification"&&!notificationReady?"Enter notification content and ensure this rule is paused and supported.":(actionKind==="device"?invalidSaveReason:"") || (!ruleReady?"Review the trigger and conditions.":"");

  const selectedActionCount = actions.length;
  const selectedByDevice = useMemo(() => {
    const groups = new Map<string, ActionSelection[]>();
    for (const selection of Object.values(actionSelections)) {
      groups.set(selection.device_id, [...(groups.get(selection.device_id) || []), selection]);
    }
    return groups;
  }, [actionSelections]);

  function removeSelection(device_id: string, command_code: string) {
    setActionSelections((current) => {
      const next = { ...current };
      delete next[selectionKey(device_id, command_code)];
      return next;
    });
  }

  const actionChips = useMemo(() => actions.map((action, index) => {
    const [code] = commandEntries(action.command)[0] || [];
    const key = selectionKey(action.device_id, String(code || ""));
    return { action, code: String(code || ""), index, invalidReason: invalidSelections.get(key) || "" };
  }), [actions, invalidSelections]);

  function focusSelection(device_id: string, command_code: string) {
    setExpandedDeviceId(device_id);
    window.setTimeout(() => {
      document.getElementById(`scene-device-${device_id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      document.getElementById(`scene-channel-${device_id}-${command_code}`)?.focus({ preventScroll: true });
    }, 80);
  }

  function requestClose() {
    if (saving || checkingCapabilities) return;
    if (dirty && !window.confirm(`Discard changes to this ${tab==="scenes"?"scene":"automation"}?`)) return;
    onCancel();
  }

  function selectChannel(device: AnyDevice, option: ActionOption, value: boolean | null) {
    const id = deviceId(device);
    const key = selectionKey(id, option.code);
    setActionSelections((current) => {
      const next = { ...current };
      if (value === null) delete next[key];
      else next[key] = {
        device_id: id,
        command_code: option.code,
        value,
        label: sceneActionLabel(deviceName(device), option.label, value),
        device_name: deviceName(device),
        device_room: roomName(device),
      };
      return next;
    });
  }

  async function submitSave() {
    if (!name.trim() || !effectiveActions.length || saving || checkingCapabilities || !ruleReady) return;
    setCheckingCapabilities(true);
    try {
      if(actionKind==="notification") {await onSave({tab,name:name.trim(),description:description.trim(),trigger:effectiveTrigger,condition,actions:effectiveActions});return;}
      const latestDevices = await refreshDevices();
      setEditorDevices(latestDevices);
      const latestModels = new Map(latestDevices.map((device) => ({
        device,
        id: deviceId(device),
        room: roomName(device),
        support: sceneActionOptions(device),
      })).filter((item) => item.id).map((item) => [item.id, item]));
      const latestInvalid = invalidSelectionsFor(actionSelections, latestModels, null);
      if (latestInvalid.size) return;
      await onSave({ tab, name: name.trim(), description: description.trim(), trigger:effectiveTrigger, condition, actions });
    } catch {setDeviceLoadError("Could not verify current device capabilities. Your draft has been retained.");} finally {
      setCheckingCapabilities(false);
    }
  }

  return (
    <div className="oyi-scene-editor mx-auto w-full max-w-[1100px] space-y-4 pb-24" role="region" aria-labelledby="scene-editor-title" aria-describedby="scene-editor-description">
      <header className="border-b border-[var(--ois-line-100)] pb-4">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={requestClose} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-720)]">Back</button>
          <div className="min-w-0 flex-1">
            <h2 id="scene-editor-title" className="text-[25px] font-semibold tracking-tight">{initial ? "Edit" : "Create"} {tab === "scenes" ? "scene" : "automation"}</h2>
            <p id="scene-editor-description" className="mt-0.5 text-[11px] text-[color:var(--ois-ink-380)]">{selectedActionCount} selected action{selectedActionCount === 1 ? "" : "s"}</p>
          </div>
          <button type="button" onClick={requestClose} className="grid h-9 w-9 place-items-center rounded-full bg-[var(--ois-wash-60)]" aria-label="Close editor"><X className="h-4 w-4" /></button>
        </div>
      </header>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0 space-y-3">
          {mode.mode === "editor" && mode.error ? <p className="mb-3 rounded-[18px] border border-red-300/14 bg-red-500/[0.06] p-3 text-xs text-[color:var(--ois-semantic-danger)]">{mode.error}</p> : null}
          <section className="rounded-[20px] border border-[var(--ois-line-55)] bg-[var(--ois-wash-26)] p-3">
            <label className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--ois-ink-360)]" htmlFor="scene-name">{tab==="scenes"?"Scene name":"Automation name"}</label>
            <input id="scene-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={tab==="scenes"?"Scene name":"Automation name"} className="mt-1.5 h-10 w-full rounded-[14px] border border-[var(--ois-line-80)] bg-[var(--ois-wash-35)] px-3 text-sm outline-none" />
            {tab === "scenes" ? <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional description" rows={2} className="mt-2 w-full resize-none rounded-[14px] border border-[var(--ois-line-80)] bg-[var(--ois-wash-35)] px-3 py-2 text-sm outline-none" /> : null}
            {tab === "automations" ? (
              <div className="mt-2 space-y-2">
                {(eventTypes.length>0||triggerKind==="event")?<><label className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--ois-ink-360)]" htmlFor="automation-trigger-kind">Trigger</label><select id="automation-trigger-kind" value={triggerKind} onChange={e=>setTriggerKind(e.target.value==="event"?"event":"schedule")} className="h-10 w-full rounded-[14px] border border-[var(--ois-line-100)] bg-[var(--ois-scene-panel)] px-3 text-sm"><option value="schedule">Schedule</option><option value="event" disabled={!eventTypes.length}>When an event occurs</option></select></>:null}
                {triggerKind==="event"?<><label className="text-xs text-[color:var(--ois-ink-550)]" htmlFor="automation-event-type">Event</label><select id="automation-event-type" value={eventType} onChange={e=>setEventType(e.target.value)} className="h-10 w-full rounded-[14px] border border-[var(--ois-line-100)] bg-[var(--ois-scene-panel)] px-3 text-sm"><option value="">Choose an event</option>{eventType&&!eventTypes.includes(eventType)?<option value={eventType} disabled>{EVENT_LABELS[eventType]||eventType} (unavailable)</option>:null}{eventTypes.map(t=><option key={t} value={t}>{EVENT_LABELS[t]}</option>)}</select><p className="text-xs text-[color:var(--ois-ink-500)]">Runs only for a supported event in this home. Save paused before activation.</p>{!eventTypes.includes(eventType)?<p className="text-xs text-[color:var(--ois-semantic-warning)]">Select an available event before saving.</p>:null}</>:<>
                <label className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--ois-ink-360)]" htmlFor="automation-schedule-type">Schedule</label>
                <select id="automation-schedule-type" value={trigger.schedule_type} onChange={(event) => setTrigger((current) => {
                  const schedule_type = event.target.value as AutomationSchedule["schedule_type"];
                  if (schedule_type === "once") return { type: "schedule", schedule_type, local_datetime: current.local_datetime || new Date(Date.now() + 86400000).toISOString().slice(0, 16), timezone: current.timezone || "Africa/Lagos" };
                  if (schedule_type === "weekdays") return { type: "schedule", schedule_type, local_time: current.local_time || "07:30", weekdays: current.weekdays || [1, 2, 3, 4, 5], timezone: current.timezone || "Africa/Lagos" };
                  return { type: "schedule", schedule_type: "daily", local_time: current.local_time || "07:30", timezone: current.timezone || "Africa/Lagos" };
                })} className="h-10 w-full rounded-[14px] border border-[var(--ois-line-80)] bg-[var(--ois-scene-panel)] px-3 text-sm">
                  <option value="daily" disabled={!scheduleTypes.includes("daily")}>Daily</option>
                  <option value="weekdays" disabled={!scheduleTypes.includes("weekdays")}>Selected days</option>
                  <option value="once" disabled={!scheduleTypes.includes("once")}>One time</option>
                </select>
                {trigger.schedule_type === "once" ? (
                  <input type="datetime-local" value={trigger.local_datetime || ""} onChange={(event) => setTrigger((current) => ({ ...current, local_datetime: event.target.value }))} className="h-10 w-full rounded-[14px] border border-[var(--ois-line-80)] bg-[var(--ois-wash-35)] px-3 text-sm outline-none" />
                ) : (
                  <input type="time" value={trigger.local_time || "07:30"} onChange={(event) => setTrigger((current) => ({ ...current, local_time: event.target.value }))} className="h-10 w-full rounded-[14px] border border-[var(--ois-line-80)] bg-[var(--ois-wash-35)] px-3 text-sm outline-none" />
                )}
                {trigger.schedule_type === "weekdays" ? (
                  <div className="grid grid-cols-7 gap-1">
                    {["S", "M", "T", "W", "T", "F", "S"].map((label, index) => {
                      const selected = (trigger.weekdays || []).includes(index);
                      return <button key={`${label}-${index}`} type="button" onClick={() => setTrigger((current) => {
                        const days = new Set(current.weekdays || []);
                        if (days.has(index)) days.delete(index); else days.add(index);
                        return { ...current, weekdays: Array.from(days).sort() };
                      })} className={`rounded-full px-2 py-2 text-[11px] ${selected ? "bg-white text-black" : "bg-[var(--ois-wash-40)] text-[color:var(--ois-ink-480)]"}`}>{label}</button>;
                    })}
                  </div>
                ) : null}
                <div className="rounded-[14px] border border-[var(--ois-line-60)] bg-[var(--ois-wash-25)] px-3 py-2 text-xs text-[color:var(--ois-ink-460)]">Timezone: {trigger.timezone}</div></>}
                {conditionSupported?<div className="space-y-2 rounded-xl border border-[var(--ois-line-100)] p-3"><label className="flex gap-2 text-sm"><input type="checkbox" checked={effectiveCondition.type==="time_window"} onChange={e=>setCondition(e.target.checked?{type:"time_window",start:"06:00",end:"22:00",timezone:trigger.timezone}:{})}/>Only run within a time window</label>{effectiveCondition.type==="time_window"?<div className="grid grid-cols-2 gap-2">{(["start","end"] as const).map(key=><label key={key} className="text-xs">{key}<input type="time" value={effectiveCondition[key]||""} onChange={e=>setCondition({...effectiveCondition,[key]:e.target.value,timezone:trigger.timezone})} className="block w-full bg-[var(--ois-scene-panel)] p-2"/></label>)}</div>:null}{!conditionValid?<p className="text-xs text-[color:var(--ois-semantic-warning)]">Unsupported or invalid condition. Existing conditions are preserved; review before saving.</p>:null}</div>:null}
              </div>
            ) : null}
          </section>
          {tab==="automations"&&(notificationSupported||originalNotification)?<section className="space-y-2 rounded-xl border border-[var(--ois-line-100)] p-3"><label htmlFor="automation-action-kind" className="text-xs text-[color:var(--ois-ink-550)]">Action</label><select id="automation-action-kind" value={actionKind} disabled={!!originalNotification} onChange={e=>setActionKind(e.target.value==="notification"?"notification":"device")} className="w-full rounded-lg border border-[var(--ois-line-100)] bg-[var(--ois-scene-panel)] px-3 py-2 text-sm"><option value="device">Control devices</option><option value="notification" disabled={!notificationSupported}>Notify me</option></select>{actionKind==="notification"?<><p className="text-xs text-[color:var(--ois-ink-550)]">Only you receive this notification, subject to your notification preferences.</p><label className="block text-xs">Title<input value={notificationTitle} maxLength={100} onChange={e=>setNotificationTitle(e.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-3 py-2 text-sm"/></label><label className="block text-xs">Message<textarea value={notificationMessage} maxLength={500} onChange={e=>setNotificationMessage(e.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-3 py-2 text-sm"/></label>{!notificationSupported?<p className="text-xs text-[color:var(--ois-semantic-warning)]">Personal notification rules are unavailable on this server.</p>:null}{initial?.enabled?<p className="text-xs text-[color:var(--ois-semantic-warning)]">Pause the rule before editing.</p>:null}</>:null}</section>:null}
          {actionKind==="device"?(actions.length ? (
            <section className="mt-3">
              <div className="mb-2 text-[11px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-340)]">Selected actions</div>
              <div className="flex flex-wrap gap-1.5">
                {actionChips.map(({ action, code, index, invalidReason }) => (
                  <span key={`${action.device_id}:${code}:${index}`} className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-1.5 py-1 text-[11px] ${invalidReason ? "border-amber-200/25 bg-amber-400/10 text-[color:var(--ois-semantic-warning)]" : "border-sky-300/16 bg-sky-400/8 text-[color:var(--ois-semantic-info)]"}`}>
                    <button type="button" onClick={() => focusSelection(action.device_id, code)} className="min-w-0 truncate px-1" aria-label={`${invalidReason ? "Review" : "Edit"} ${describeAction(action)}`}>{describeAction(action)}</button>
                    <button type="button" onClick={() => removeSelection(action.device_id, code)} className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[var(--ois-wash-100)]" aria-label={`Remove ${describeAction(action)}`}><X className="h-3 w-3" /></button>
                  </span>
                ))}
              </div>
              {invalidSaveReason ? <p className="mt-2 text-xs leading-5 text-[color:var(--ois-semantic-warning)]">{invalidSaveReason}</p> : null}
            </section>
          ) : <p className="mt-3 text-xs text-[color:var(--ois-ink-420)]">Select a device and choose what it should do.</p>):null}
          </div>
          {actionKind==="device"?<section className="min-w-0 space-y-4 rounded-xl border border-[var(--ois-line-100)] p-4"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Device actions</h3><button type="button" disabled={checkingCapabilities||saving} onClick={()=>void reloadDevices()} className="text-xs text-[color:var(--ois-semantic-info)] disabled:opacity-40">Refresh devices</button></div><p className="text-xs text-[color:var(--ois-ink-550)]">Choose a device and configure its available actions.</p>{deviceLoadError?<p role="alert" className="text-xs text-[color:var(--ois-semantic-warning)]">{deviceLoadError}</p>:null}<input aria-label="Search devices or rooms" placeholder="Search devices or rooms" value={deviceQuery} onChange={e=>setDeviceQuery(e.target.value)} className="w-full rounded-lg border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-3 py-2 text-sm"/>{!deviceModels.length?<Empty title="No device information available" body="Refresh devices to load the current home. If none appear, check Spaces & Devices."/>:!groupedDevices.length?<Empty title={deviceQuery?"No matching supported devices":"No supported device actions"} body={deviceQuery?"Try a different search.":"Review the unavailable devices below."}/>:null}<div className="space-y-4">
            {groupedDevices.map(([room, roomDevices]) => (
              <section key={room}>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--ois-ink-340)]">{room}</h3>
                <div className="space-y-2">
                  {roomDevices.map(({ device, id, support }) => {
                    const expanded = expandedDeviceId === id;
                    const selectedForDevice = selectedByDevice.get(id) || [];
                    return (
                      <div id={`scene-device-${id}`} key={id} className={`rounded-[18px] border bg-[var(--ois-wash-28)] ${selectedForDevice.some((item) => invalidSelections.has(selectionKey(id, item.command_code))) ? "border-amber-200/25" : "border-[var(--ois-line-65)]"}`}>
                        <button type="button" onClick={() => setExpandedDeviceId(expanded ? "" : id)} className="flex w-full items-center gap-3 px-3 py-3 text-left" aria-expanded={expanded}>
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-sky-300/18 bg-sky-400/10 text-[color:var(--ois-semantic-info)]"><Zap className="h-4 w-4" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{deviceName(device)}</span>
                            <span className="mt-0.5 block truncate text-[11px] text-[color:var(--ois-ink-380)]">{selectedForDevice.length ? selectedForDevice.map((item) => item.label).join(", ") : room}</span>
                          </span>
                          {expanded ? <ChevronDown className="h-4 w-4 text-[color:var(--ois-ink-400)]" /> : <ChevronRight className="h-4 w-4 text-[color:var(--ois-ink-400)]" />}
                        </button>
                        {expanded ? (
                          <div className="border-t border-[var(--ois-line-45)] px-3 py-3">
                            <div className="space-y-2">
                              {support.options.map((option) => {
                                const selected = actionSelections[selectionKey(id, option.code)];
                                return (
                                  <div key={option.code} className="rounded-[14px] bg-black/10 p-2">
                                    <div className="mb-2 truncate text-xs font-medium text-[color:var(--ois-ink-720)]">{option.label}</div>
                                    {option.valueType === "boolean" ? (
                                      <div id={`scene-channel-${id}-${option.code}`} tabIndex={-1} className="grid min-w-0 grid-cols-3 rounded-full border border-[var(--ois-line-70)] bg-[var(--ois-wash-25)] p-0.5 outline-none focus:ring-2 focus:ring-sky-200/30" role="group" aria-label={`${deviceName(device)} ${option.label}`}>
                                        <button type="button" onClick={() => selectChannel(device, option, null)} className={`min-w-0 rounded-full px-1.5 py-1.5 text-[10px] font-medium ${!selected ? "bg-white text-black" : "text-[color:var(--ois-ink-450)]"}`}>Not included</button>
                                        <button type="button" onClick={() => selectChannel(device, option, true)} className={`min-w-0 rounded-full px-1.5 py-1.5 text-[10px] font-medium ${selected?.value === true ? "bg-emerald-300 text-emerald-950" : "text-[color:var(--ois-ink-450)]"}`}>On</button>
                                        <button type="button" onClick={() => selectChannel(device, option, false)} className={`min-w-0 rounded-full px-1.5 py-1.5 text-[10px] font-medium ${selected?.value === false ? "bg-red-200 text-red-950" : "text-[color:var(--ois-ink-450)]"}`}>Off</button>
                                      </div>
                                    ) : <span className="text-[11px] text-[color:var(--ois-semantic-warning)]">Value editing later</span>}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
            {unavailableDevices.length ? (
              <section className="rounded-[18px] border border-[var(--ois-line-55)] bg-[var(--ois-wash-22)]">
                <button type="button" onClick={() => setUnavailableOpen((value) => !value)} className="flex w-full items-center justify-between px-3 py-3 text-left" aria-expanded={unavailableOpen}>
                  <span>
                    <span className="block text-sm font-semibold text-[color:var(--ois-ink-720)]">Unavailable in {tab === "automations" ? "automations" : "scenes"} ({unavailableDevices.length})</span>
                    <span className="mt-0.5 block text-[11px] text-[color:var(--ois-ink-380)]">Locks, TV and unsupported devices stay disabled.</span>
                  </span>
                  {unavailableOpen ? <ChevronDown className="h-4 w-4 text-[color:var(--ois-ink-400)]" /> : <ChevronRight className="h-4 w-4 text-[color:var(--ois-ink-400)]" />}
                </button>
                {unavailableOpen ? (
                  <div className="border-t border-[var(--ois-line-45)] p-2">
                    {unavailableDevices.map(({ device, id, room, support }) => (
                      <div key={id} className="flex items-center gap-3 rounded-[14px] px-2 py-2">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[var(--ois-line-60)] bg-[var(--ois-wash-25)] text-[color:var(--ois-ink-300)]"><Zap className="h-3.5 w-3.5" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-[color:var(--ois-ink-720)]">{deviceName(device)}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-[color:var(--ois-ink-360)]">{room}</span>
                        </span>
                        <span className="max-w-[150px] text-right text-[11px] leading-4 text-[color:var(--ois-ink-360)]">{support.disabledReason || "Scene actions are not available for this device yet."}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}
          </div></section>:null}
        </div>
      <footer className="border-t border-[var(--ois-line-100)] pt-4">
        <div className="flex flex-col items-start gap-2">
          {tab==="automations"?<p className="text-xs text-[color:var(--ois-ink-550)]">New rules are saved paused. Manual tests execute the configured action.</p>:null}
          <button type="button" disabled={!canSave} onClick={() => void submitSave()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black disabled:opacity-40"><Zap className="h-4 w-4" /> {saving ? "Saving..." : checkingCapabilities ? "Checking actions..." : initial?"Save changes":tab==="scenes"?"Save scene":"Save automation"}</button>
          {!canSave && saveReason ? <p className="mt-2 text-center text-[11px] text-[color:var(--ois-ink-420)]">{saveReason}</p> : null}
        </div>
      </footer>
    </div>
  );
}

function SceneResultSurface({ result, onClose, onRunAgain, kind }: { result: SceneRunResult; onClose: () => void; onRunAgain?: () => void; kind?: "scene" | "automation_test" }) {
  const successful = result.actions.filter(action => ["completed","executed","verified"].includes(action.status)).length;
  const pending = result.actions.filter(action => ["accepted","pending_confirmation","unobservable","unknown"].includes(action.status)).length;
  const failed = result.actions.filter(action => ["failed","denied","timed_out"].includes(action.status)).length;
  const other=result.actions.length-successful-pending-failed;
  const headline = result.status === "skipped" ? (result.error_message || "Execution was skipped.")
    : result.status === "failed" ? (result.error_message || "Execution could not be completed.")
    : pending > 0 ? `${successful} verified, ${pending} not yet verified, ${failed} failed.`
    : ["completed","succeeded","partially_completed","partially_succeeded"].includes(result.status) ? `${successful} completed action(s), ${failed} failed, ${other} skipped or unknown.`
    : "Execution outcome is not yet verified.";
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4 pb-24 text-[color:var(--ois-foreground)]" role="region" aria-labelledby="scene-result-title" aria-describedby="scene-result-description">
      <header className="border-b border-[var(--ois-line-100)] pb-4">
        <div className="mx-auto flex max-w-[900px] items-center justify-between gap-3">
          <button type="button" onClick={onClose} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-720)]">Back</button>
          <div className="min-w-0 flex-1 text-center">
            <h2 id="scene-result-title" className="truncate text-[16px] font-semibold tracking-[-0.03em]">{kind === "automation_test" ? "Automation test" : "Scene result"}</h2>
            <p id="scene-result-description" className="mt-0.5 text-[11px] text-[color:var(--ois-ink-380)]">{statusCopy(result.status)}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-[var(--ois-wash-60)]" aria-label="Close scene result"><X className="h-4 w-4" /></button>
        </div>
      </header>
      <div className="py-2">
        <div className="mx-auto max-w-[900px]">
          <section className="rounded-[26px] border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] p-4">
            <div className="text-[10px] uppercase tracking-[0.2em] text-[color:var(--ois-semantic-info)]">Recorded outcome</div>
            <h3 className="mt-1 text-xl font-semibold tracking-[-0.04em]">{result.scene_name}</h3>
            <p className="mt-2 text-sm leading-5 text-[color:var(--ois-ink-580)]">{headline}</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Metric label="Completed" value={successful} tone="emerald" />
              <Metric label="Unverified" value={pending} tone="amber" />
              <Metric label="Failed" value={failed} tone="red" />
            </div>
            {other>0?<p className="mt-2 text-xs text-[color:var(--ois-ink-550)]">{other} skipped or other outcomes</p>:null}
          </section>
          <div className="mt-3 space-y-2">
            {(result.actions || []).map((action, index) => (
              <div key={`${action.device_id || index}:${index}`} className="flex items-center gap-3 rounded-[16px] border border-[var(--ois-line-60)] bg-[var(--ois-wash-30)] p-3">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${["completed","executed","verified"].includes(action.status) ? "bg-emerald-400/12 text-[color:var(--ois-semantic-success)]" : ["accepted","pending_confirmation","skipped","unobservable","unknown"].includes(action.status) ? "bg-amber-400/10 text-[color:var(--ois-semantic-warning)]" : "bg-red-500/10 text-[color:var(--ois-semantic-danger)]"}`}>
                  {["completed","executed","verified"].includes(action.status) ? <Check className="h-3.5 w-3.5" /> : ["accepted","pending_confirmation","skipped","unobservable","unknown"].includes(action.status) ? <Clock3 className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{action.device_name || (action.device_id?"Device":"Registered action")}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-[color:var(--ois-ink-400)]">{action.action_label || "Scene action"}</span>
                </span>
                <span className="shrink-0 text-[11px] text-[color:var(--ois-ink-480)]">{statusCopy(action.status)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <footer className="border-t border-[var(--ois-line-100)] pt-4">
        <div className="mx-auto grid max-w-[900px] grid-cols-2 gap-2">
          {onRunAgain ? <button type="button" onClick={onRunAgain} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-4 py-3 text-sm text-[color:var(--ois-ink-720)]">Run again</button> : <span />}
          <button type="button" onClick={onClose} className="rounded-full bg-white px-4 py-3 text-sm font-semibold text-black">Done</button>
        </div>
      </footer>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: "emerald" | "amber" | "red" }) {
  const colors = tone === "emerald" ? "text-[color:var(--ois-semantic-success)] bg-emerald-400/10" : tone === "amber" ? "text-[color:var(--ois-semantic-warning)] bg-amber-400/10" : "text-[color:var(--ois-semantic-danger)] bg-red-500/10";
  return <div className={`rounded-[16px] p-3 text-center ${colors}`}><div className="text-lg font-semibold">{value}</div><div className="text-[10px] uppercase tracking-[0.14em] opacity-70">{label}</div></div>;
}

function AutomationHistorySurface({ automation, runs, onClose }: { automation: ConsumerAutomation; runs: SceneRunResult[]; onClose: () => void }) {
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4 pb-24 text-[color:var(--ois-foreground)]" role="region" aria-labelledby="automation-history-title">
      <header className="border-b border-[var(--ois-line-100)] pb-4">
        <div className="mx-auto flex max-w-[900px] items-center justify-between gap-3">
          <button type="button" onClick={onClose} className="rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-720)]">Back</button>
          <div className="min-w-0 flex-1 text-center">
            <h2 id="automation-history-title" className="truncate text-[16px] font-semibold tracking-[-0.03em]">Automation history</h2>
            <p className="mt-0.5 text-[11px] text-[color:var(--ois-ink-380)]">{automation.name}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-[var(--ois-wash-60)]" aria-label="Close automation history"><X className="h-4 w-4" /></button>
        </div>
      </header>
      <div className="py-2">
        <div className="mx-auto max-w-[900px] space-y-3">
          {runs.length ? runs.map((run) => (
            <section key={run.scene_run_id} className="rounded-[20px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-35)] p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold">{statusCopy(run.status)}</span>
                <span className="text-[11px] text-[color:var(--ois-ink-380)]">{run.requested_at ? new Date(run.requested_at).toLocaleString() : "Unknown time"}</span>
              </div>
              {run.error_message ? <p className="mt-2 text-xs text-[color:var(--ois-semantic-warning)]">{run.error_message}</p> : null}<div className="mt-2 text-xs text-[color:var(--ois-ink-420)]">{(run.actions||[]).filter(a=>["completed","executed","verified"].includes(a.status)).length} completed · {(run.actions||[]).filter(a=>["failed","denied","timed_out"].includes(a.status)).length} failed</div>
              <div className="mt-2 space-y-1.5">
                {(run.actions || []).map((action, index) => (
                  <div key={`${run.scene_run_id}:${index}`} className="flex justify-between gap-2 rounded-[12px] bg-[var(--ois-wash-25)] px-2 py-1.5 text-[11px]">
                    <span className="truncate">{action.device_name || (action.device_id?"Device":"Registered action")} · {action.action_label || "Automation action"}</span>
                    <span className="shrink-0 text-[color:var(--ois-ink-420)]">{statusCopy(action.status)}</span>
                  </div>
                ))}
              </div>
            </section>
          )) : <Empty title="No automation runs yet." body="Test this automation or wait for its configured trigger." />}
        </div>
      </div>
      <footer className="border-t border-[var(--ois-line-100)] pt-4">
        <div className="mx-auto max-w-[900px]"><button type="button" onClick={onClose} className="w-full rounded-full bg-white px-4 py-3 text-sm font-semibold text-black">Done</button></div>
      </footer>
    </div>
  );
}
