"use client";
import MobileAccountComposer from "@/app/components/MobileAccountComposer";
import { formatTemperature, formatTemperatureLabel } from "@/lib/temperaturePresentation";
import { useTemperatureUnit } from "@/hooks/useTemperatureUnit";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Armchair,
  BedDouble,
  ChevronRight,
  Expand,
  Fan,
  Grid2X2,
  Home,
  Layers3,
  Leaf,
  Lightbulb,
  LoaderCircle,
  Monitor,
  Moon,
  RefreshCw,
  ShieldCheck,
  Thermometer,
  Utensils,
  Waves,
  X,
} from "lucide-react";

import LayoutWrapper from "@/app/components/LayoutWrapper";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import MessagesInboxButton from "@/app/components/MessagesInboxButton";
import BottomNav from "@/app/components/BottomNav";
import useActiveContext from "@/hooks/useActiveContext";
import { roomsService, RoomDTO } from "@/services/roomsService";
import { deviceService, type DeviceRuntimeSummary } from "@/services/deviceService";
import { sceneService, type ConsumerScene } from "@/services/sceneService";
import { getDeviceFamily, getDeviceIcon } from "@/lib/devicePresentation";

type AnyDevice = Record<string, any>;
type TwinRoom = {
  id: string;
  name: string;
  room: RoomDTO;
  x: number;
  y: number;
  w: number;
  h: number;
  Icon: any;
};

const TWIN_SLOTS = [
  { x: 8, y: 8, w: 38, h: 24 }, // Kitchen
  { x: 54, y: 8, w: 38, h: 24 }, // Master
  { x: 32, y: 37, w: 36, h: 24 }, // Living
  { x: 8, y: 66, w: 26, h: 24 }, // Office
  { x: 66, y: 66, w: 26, h: 24 }, // Bedroom 2
  { x: 37, y: 66, w: 26, h: 24 }, // Outdoor
  { x: 72, y: 37, w: 20, h: 24 },
  { x: 8, y: 37, w: 20, h: 24 },
];

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}
function pickId(d: AnyDevice) {
  return d.id || d.device_id || d.devId || d.uuid || d.external_id || d.externalId || null;
}
function pickName(d: AnyDevice) {
  return d.name || d.local_name || d.localName || d.alias || "Unnamed Device";
}
function isOnline(d: AnyDevice, runtime?: Partial<DeviceRuntimeSummary> | null): boolean | null {
  const normalized = runtime?.normalized_state || d?.normalized_state || {};
  if (typeof normalized?.online === "boolean") return normalized.online;
  if (runtime?.primary_state && /offline|unavailable/i.test(String(runtime.primary_state))) return false;
  if (runtime?.health_status && /offline|unavailable/i.test(String(runtime.health_status))) return false;
  if (typeof d.online === "boolean") return d.online;
  if (typeof d.isOnline === "boolean") return d.isOnline;
  if (typeof d.connected === "boolean") return d.connected;
  return null;
}
function cleanBool(v: any): boolean | null {
  if (typeof v === "boolean") return v;
  if (v === 1 || v === 0) return !!v;
  if (String(v).toLowerCase() === "on") return true;
  if (String(v).toLowerCase() === "off") return false;
  return null;
}
function mergedDevice(device: AnyDevice, runtime?: Partial<DeviceRuntimeSummary> | null) {
  return runtime ? { ...device, ...runtime } : device;
}
function deviceFamily(device: AnyDevice, runtime?: Partial<DeviceRuntimeSummary> | null) {
  return getDeviceFamily(mergedDevice(device, runtime));
}
function iconForDevice(device: AnyDevice, runtime?: Partial<DeviceRuntimeSummary> | null) {
  return getDeviceIcon(mergedDevice(device, runtime));
}
function roomIcon(name: string, index: number) {
  const text = name.toLowerCase();
  if (/living|lounge|sitting/.test(text)) return Armchair;
  if (/kitchen|dining/.test(text)) return Utensils;
  if (/master|bed/.test(text)) return BedDouble;
  if (/office|study|work/.test(text)) return Monitor;
  if (/outdoor|balcony|garden|yard|patio/.test(text)) return Leaf;
  return [Utensils, BedDouble, Armchair, Monitor, BedDouble, Leaf, Home][index % 7];
}
function shortRoomName(name: string) {
  return name.replace(/ room$/i, "").replace(/bedroom/i, "Bedroom").trim() || "Space";
}
function switchCodes(device: AnyDevice, runtime: Partial<DeviceRuntimeSummary> | null | undefined, state: any) {
  const channels = Array.isArray(runtime?.channel_definitions) ? runtime.channel_definitions : Array.isArray(device?.channel_definitions) ? device.channel_definitions : [];
  const channelCodes = channels.filter((channel: any) => channel?.controllable !== false && channel?.code).map((channel: any) => String(channel.code));
  if (channelCodes.length) return channelCodes;
  const codes = [
    ...(Array.isArray(runtime?.capability_codes) ? runtime.capability_codes : []),
    ...(Array.isArray(runtime?.supported_controls) ? runtime.supported_controls : []),
    ...(Array.isArray(device?.capability_codes) ? device.capability_codes : []),
    ...(Array.isArray(device?.supported_controls) ? device.supported_controls : []),
    ...Object.keys(state || {}),
  ].map((code) => String(code));
  return Array.from(new Set(codes.filter((code) => code === "switch" || code === "power" || /^switch_\d+$/i.test(code))));
}
function canPowerControl(device: AnyDevice, runtime: Partial<DeviceRuntimeSummary> | null | undefined, state: any) {
  const family = deviceFamily(device, runtime);
  if (family === "curtain") return true;
  if (!["switch", "plug", "light"].includes(family)) return false;
  return switchCodes(device, runtime, state).length > 0;
}
function normalizeCommand(device: AnyDevice, runtime: Partial<DeviceRuntimeSummary> | null | undefined, next: boolean, state: any) {
  if (deviceFamily(device, runtime) === "curtain") return { open: next };
  const codes = switchCodes(device, runtime, state);
  if (!codes.length) return null;
  if (codes.length === 1) return { [codes[0]]: next };
  return Object.fromEntries(codes.map((code) => [code, next]));
}
function readOnState(device: AnyDevice, state: any) {
  const channels = Array.isArray(device?.channel_definitions) ? device.channel_definitions : [];
  const channelValues = channels.map((channel: any) => cleanBool(channel?.state)).filter((value: boolean | null) => value !== null);
  if (channelValues.includes(true)) return true;
  if (channelValues.length) return false;
  return cleanBool(state?.switch) ?? cleanBool(state?.power) ?? cleanBool(state?.on) ?? cleanBool(state?.switch_1) ?? cleanBool(device?.switch) ?? cleanBool(device?.power) ?? cleanBool(device?.on);
}
function deviceSubtitle(device: AnyDevice, state: any, runtime: Partial<DeviceRuntimeSummary> | null | undefined, unit: ReturnType<typeof useTemperatureUnit>) {
  if (runtime?.primary_state) return formatTemperatureLabel(String(runtime.primary_state).replace(/_/g, " "),unit);
  if (["climate", "thermostat", "fan", "purifier", "heater"].includes(deviceFamily(device, runtime))) {
    const temp = state?.temp_current ?? state?.temperature ?? device?.temperature;
    return temp != null ? formatTemperature(temp,unit) : "Climate";
  }
  if (deviceFamily(device, runtime) === "curtain") return readOnState(device, state) ? "Open" : "Closed";
  return isOnline(device, runtime) === false ? "Offline" : "Ready";
}
function when(value?: string | null) {
  if (!value) return "Not synced";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not synced";
  const mins = Math.floor((Date.now() - date.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function RoomsClient() {
  const unit=useTemperatureUnit();
	  const router = useRouter();
	  const activeContext = useActiveContext();
	  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
	  const activeContextKeyRef = useRef(activeContext.contextKey);
	  const estateId = activeContext.estate_id;
	  const homeId = activeContext.home_id;
	  const contextReady = activeContext.ready;

  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [selectedId, setSelectedId] = useState("all");
  const consumedRoomLink=useRef("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [stateMap, setStateMap] = useState<Record<string, any>>({});
  const [runtimeMap, setRuntimeMap] = useState<Record<string, DeviceRuntimeSummary>>({});
  const [onMap, setOnMap] = useState<Record<string, boolean | null>>({});
  const [configuredScenes, setConfiguredScenes] = useState<ConsumerScene[]>([]);

	  async function loadRooms() {
	    if (!contextReady || !homeId) return;
	    const loadContextKey = activeContext.contextKey;
	    setLoading(true);
	    setErr(null);
	    try {
	      const list = await roomsService.getRooms(homeId);
	      if (loadContextKey !== activeContextKeyRef.current) return;
	      const next = Array.isArray(list) ? list : [];
      setRooms(next);
      const requested=new URLSearchParams(window.location.search).get("roomId");
      const linkKey=loadContextKey+":"+String(requested||"");
      if(requested&&consumedRoomLink.current!==linkKey){
        consumedRoomLink.current=linkKey;
        const match=next.find(room=>String(room.id)===requested);
        setSelectedId(match?String(match.id):"all");
        if(!match)setErr("The requested space is not available in this home.");
      }else setSelectedId((current) => (current !== "all" && !next.some((room) => String(room.id) === current) ? "all" : current));
    } catch (e: any) {
      setErr(e?.response?.data?.error || e?.message || "Failed to load spaces");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!homeId) return;
    void loadRooms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey]);

	  useEffect(() => {
	    activeContextKeyRef.current = activeContext.contextKey;
	    setRooms([]);
	    setStateMap({});
    setRuntimeMap({});
    setOnMap({});
    setSelectedId("all");
  }, [activeContext.contextKey]);

  useEffect(() => {
    let cancelled = false;
    sceneService.listScenes()
      .then((items) => { if (!cancelled) setConfiguredScenes(items); })
      .catch(() => { if (!cancelled) setConfiguredScenes([]); });
    return () => { cancelled = true; };
  }, [estateId, homeId, activeContext.contextKey]);

  const allDevices = useMemo(() => rooms.flatMap((room) => (Array.isArray(room.devices) ? room.devices.map((device) => ({ ...device, __roomId: room.id, __roomName: room.name })) : [])), [rooms]);
  const selectedRoom = useMemo(() => rooms.find((room) => String(room.id) === selectedId) || null, [rooms, selectedId]);
  const selectedDevices = useMemo(() => {
    if (selectedRoom) return Array.isArray(selectedRoom.devices) ? selectedRoom.devices.map((device) => ({ ...device, __roomId: selectedRoom.id, __roomName: selectedRoom.name })) : [];
    return allDevices;
  }, [allDevices, selectedRoom]);

  const twinRooms = useMemo<TwinRoom[]>(() => rooms.map((room, index) => ({ id: String(room.id), name: room.name || `Space ${index + 1}`, room, Icon: roomIcon(room.name || "", index), ...TWIN_SLOTS[index % TWIN_SLOTS.length] })), [rooms]);

	  const summary = useMemo(() => {
	    const devices = selectedDevices;
	    const online = devices.filter((d) => {
	      const id = pickId(d);
	      return isOnline(d, id ? runtimeMap[String(id)] : null) === true;
	    }).length;
	    const knownOffline = devices.filter((d) => {
	      const id = pickId(d);
	      return isOnline(d, id ? runtimeMap[String(id)] : null) === false;
	    }).length;
	    let active = 0;
	    let lastSync: string | null = null;
	    for (const device of devices) {
	      const id = pickId(device);
	      const sid = id ? String(id) : "";
	      const st = stateMap[sid] || {};
	      const runtime = runtimeMap[sid] || null;
	      if (readOnState(mergedDevice(device, runtime), st) === true || onMap[sid] === true) active += 1;
	      const candidate = runtime?.lastSeen || st?.lastSeen || st?.last_seen || device?.last_seen || device?.updated_at;
      if (candidate && (!lastSync || new Date(candidate).getTime() > new Date(lastSync).getTime())) lastSync = candidate;
    }
    const temp = selectedRoom?.ai_profile?.temperature ?? selectedRoom?.ai_profile?.temp ?? null;
    const occupancy = "Unavailable";
    const ambience = "Unavailable";
    return { total: devices.length, online, knownOffline, active, temp, occupancy, ambience, lastSync };
	  }, [onMap, rooms.length, runtimeMap, selectedDevices, selectedRoom, stateMap]);

  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      if (!contextReady || !homeId) return;
      const targets = selectedDevices;
      const updates: Record<string, any> = {};
      const runtimes: Record<string, DeviceRuntimeSummary> = {};
      const nextOn: Record<string, boolean | null> = {};
      let runtimeDevices: DeviceRuntimeSummary[] = [];
      try {
        runtimeDevices = await deviceService.getRuntimeDevices(homeId);
      } catch (e: any) {
        if (!cancelled) setErr(e?.message || "Unable to load live device state for this home.");
        return;
      }
      const runtimeById = new Map(runtimeDevices.map((runtime) => [String(runtime.device_id), runtime]));
      targets.forEach((device) => {
        const id = pickId(device);
        if (!id) return;
        const sid = String(id);
        const runtime = runtimeById.get(String(device.id || device.device_id || sid));
        if (!runtime) return;
        runtimes[sid] = runtime;
        updates[sid] = runtime.state || {};
        nextOn[sid] = readOnState(device, updates[sid]);
      });
      if (cancelled) return;
      if (Object.keys(runtimes).length) setRuntimeMap((prev) => ({ ...prev, ...runtimes }));
      if (Object.keys(updates).length) setStateMap((prev) => ({ ...prev, ...updates }));
      if (Object.keys(nextOn).length) setOnMap((prev) => ({ ...prev, ...nextOn }));
    }
    void hydrate();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey, homeId, selectedId, selectedDevices.length]);

  function focusSpace(id: string) {
    setSelectedId(id);
    requestAnimationFrame(() => chipRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }));
  }

  async function createRoom() {
    if (!estateId) return setErr("No estate context found for this user.");
    if (!homeId) return setErr("No home context found for this user.");
    const name = newSpaceName.trim();
    if (!name) {
      setCreateOpen(true);
      return setErr("Enter a space name.");
    }
    setLoading(true);
    setErr(null);
    try {
      await roomsService.createRoom({ estate_id: estateId, home_id: homeId, name, type: null, ai_profile: null });
      setNewSpaceName("");
      setCreateOpen(false);
      await loadRooms();
    } catch (e: any) {
      setErr(e?.response?.data?.error || e?.message || "Failed to create space");
    } finally {
      setLoading(false);
    }
  }

  async function toggleDevice(device: AnyDevice, next: boolean) {
    const id = pickId(device);
    if (!id) return;
    const sid = String(id);
    const runtime = runtimeMap[sid] || null;
    const currentState = stateMap[sid] || {};
    if (isOnline(device, runtime) === false) return;
    const command = normalizeCommand(device, runtime, next, currentState);
    if (!command) {
      setErr("This device does not expose a simple power control.");
      return;
    }
    setBusyId(sid);
    setErr(null);
    setOnMap((prev) => ({ ...prev, [sid]: next }));
    setStateMap((prev) => ({ ...prev, [sid]: { ...(prev[sid] || {}), ...command } }));
    try {
      await deviceService.commandDevice(sid, command);
      const res = await deviceService.getDeviceState(sid);
	      setStateMap((prev) => ({ ...prev, [sid]: res?.state || prev[sid] || {} }));
	      if (res) setRuntimeMap((prev) => ({ ...prev, [sid]: { ...(prev[sid] || {}), ...(res as any), device_id: sid } }));
	      setOnMap((prev) => ({ ...prev, [sid]: readOnState(device, res?.state || {}) ?? next }));
    } catch (e: any) {
      setErr(e?.response?.data?.error || e?.message || "Command failed");
      setOnMap((prev) => ({ ...prev, [sid]: !next }));
    } finally {
      setBusyId(null);
    }
  }

  const favoriteControls = selectedDevices.filter((device) => {
    const id = pickId(device);
    const sid = id ? String(id) : "";
    return canPowerControl(device, runtimeMap[sid], stateMap[sid] || {});
  }).slice(0, 6);
  const scenes = useMemo(() => {
    const allow = new Set(selectedDevices.map((device) => String(pickId(device) || "")).filter(Boolean));
    return configuredScenes.filter((scene) => !selectedRoom || !scene.actions?.length || scene.actions.some((action) => allow.has(String(action.device_id))));
  }, [configuredScenes, selectedDevices, selectedRoom]);

  const chips = [{ id: "all", label: "All Spaces", Icon: Grid2X2 }, ...rooms.map((room, index) => ({ id: String(room.id), label: shortRoomName(room.name || `Space ${index + 1}`), Icon: roomIcon(room.name || "", index) }))];
  const selectedLabel = selectedRoom?.name || "All Spaces";

  return (
    <LayoutWrapper>
      <PhysicalWorkspaceChrome view="Spaces" switchDisabled={Boolean(busyId || detailsOpen || createOpen)} sidebar={<div className="oyi-physical-room-list"><h3>Rooms</h3>{chips.map(({id,label,Icon}) => <button type="button" key={id} aria-pressed={selectedId === id} onClick={() => focusSpace(id)}><Icon size={15}/>{label}</button>)}</div>}>
      <main className="oyi-physical-main fixed inset-0 overflow-hidden bg-[var(--ois-module-canvas)] text-[color:var(--ois-foreground)] md:left-[108px]">
        <div className="oyi-ambient-bg" />
        <div className="oyi-physical-legacy-header fixed inset-x-0 z-[80] px-4 md:left-[108px]" style={{ top: "calc(8px + var(--sat))" }}>
          <div className="mx-auto flex w-full max-w-[860px] items-center justify-between gap-3 lg:max-w-[1180px] xl:max-w-[1400px]">
            <div className="flex min-w-0 items-center gap-2.5">
              <h1 className="truncate text-[24px] font-semibold leading-none tracking-[-0.055em] text-[color:var(--ois-foreground)]">Spaces</h1>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="grid h-10 w-10 place-items-center rounded-full border border-[var(--ois-line-100)] bg-[var(--ois-wash-28)] shadow-[0_8px_26px_rgba(0,0,0,0.28)] backdrop-blur-2xl"><MessagesInboxButton /></div>
              <button type="button" onClick={() => router.push("/ai?module=rooms")} className="hidden h-10 w-10 place-items-center rounded-full border border-sky-300/25 bg-sky-400/10 text-[color:var(--ois-semantic-info)] shadow-[0_0_22px_rgba(56,189,248,0.16)] sm:grid" aria-label="Open Oyi AI">
                <Waves className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
        <div className="oyi-spaces-scroll oyi-physical-scroll relative z-10 h-full overflow-y-auto px-4 pb-[calc(118px+var(--sab))]" style={{ paddingTop: "calc(68px + var(--sat))" }}>
          <div className="mx-auto w-full max-w-[860px] space-y-3.5 lg:max-w-[1180px] xl:max-w-[1400px]">
            <div className="oyi-spaces-chips flex gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {chips.map(({ id, label, Icon }) => {
                const active = selectedId === id;
                return (
                  <button key={id} ref={(node) => { chipRefs.current[id] = node; }} type="button" onClick={() => focusSpace(id)} className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-all duration-300", active ? "border-blue-400/70 bg-blue-500/12 text-[color:var(--ois-semantic-info)] shadow-[0_0_16px_rgba(0,122,255,0.18)]" : "border-[var(--ois-line-75)] bg-[var(--ois-wash-25)] text-[color:var(--ois-ink-620)]")}>
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="oyi-spaces-heading"><div><h1>{selectedLabel}</h1><p>{summary.total} assigned devices · {summary.online} confirmed online</p></div><button type="button" disabled={loading || !homeId} onClick={() => setCreateOpen(true)}>+ Add space</button></div>
            {err ? <div className="rounded-[16px] border border-red-300/15 bg-red-500/10 px-3.5 py-2.5 text-[12px] text-[color:var(--ois-semantic-danger)]">{err}</div> : null}
            {!homeId ? <div className="rounded-[18px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-30)] p-4 text-[12px] text-[color:var(--ois-ink-580)]">No home selected yet. Join or choose a home to view spaces.</div> : null}

            <section className="oyi-spaces-map relative overflow-hidden rounded-[32px] border border-[var(--ois-line-75)] bg-[var(--ois-space-canvas)]/90 p-3 shadow-[0_24px_86px_rgba(0,0,0,0.50)] backdrop-blur-xl">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_58%_43%,rgba(0,122,255,0.24),transparent_39%),radial-gradient(circle_at_22%_24%,rgba(14,165,233,0.12),transparent_30%),linear-gradient(135deg,rgba(255,255,255,0.055),transparent)]" />
              <div className="absolute inset-3 rounded-[26px] border border-[var(--ois-line-45)] bg-[var(--ois-space-raised)]/58" />
              <div className="absolute inset-3 opacity-[0.14] [background-image:linear-gradient(rgba(59,130,246,.45)_1px,transparent_1px),linear-gradient(90deg,rgba(59,130,246,.45)_1px,transparent_1px)] [background-size:30px_30px]" />

              <div className="oyi-spaces-map-layout relative z-10 grid gap-3 md:min-h-[536px] md:grid-cols-[minmax(162px,30%)_minmax(0,1fr)_42px] lg:grid-cols-[minmax(200px,280px)_minmax(0,1fr)_42px]">
                <RoomSummaryPanel selectedLabel={selectedLabel} selectedRoom={selectedRoom} summary={summary} onDetails={() => setDetailsOpen(true)} />

                <div className="oyi-spaces-diagram relative h-[390px] min-w-0 overflow-hidden rounded-[26px] border border-[var(--ois-line-35)] bg-black/10 md:h-auto">
                {loading ? <div className="absolute inset-0 z-20 grid place-items-center bg-black/20 text-[12px] text-[color:var(--ois-ink-580)]"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Syncing spaces...</div> : null}
                {twinRooms.length ? (
                  <div className="absolute inset-3 transition-transform duration-500 ease-out">
                    <div className="pointer-events-none absolute left-[36%] top-[38%] h-[22%] w-[28%] rounded-[20px] border border-sky-300/10 bg-sky-400/[0.025]" />
                    <div className="pointer-events-none absolute left-[24%] top-[30%] h-[1px] w-[52%] bg-sky-300/15" />
                    <div className="pointer-events-none absolute left-[24%] top-[63%] h-[1px] w-[52%] bg-sky-300/15" />
                    <div className="pointer-events-none absolute left-[49%] top-[25%] h-[52%] w-[1px] bg-sky-300/15" />
                    <div className="pointer-events-none absolute left-[50%] top-[58%] h-[17%] w-[1px] bg-sky-300/16" />

                    {twinRooms.map((space) => {
                      const active = selectedId === "all" || selectedId === space.id;
                      const RoomIcon = space.Icon;
                      return (
                        <button key={space.id} type="button" onClick={() => focusSpace(String(space.id))} aria-pressed={active} className={cn("absolute rounded-[16px] border text-left transition-all duration-500 ease-out", active ? "z-10 scale-[1.035] border-sky-300/85 bg-sky-400/[0.13] shadow-[0_0_38px_rgba(0,122,255,0.58),inset_0_0_32px_rgba(0,122,255,0.22)]" : "scale-[0.985] border-slate-400/18 bg-[var(--ois-wash-30)] opacity-56 hover:scale-[1.01] hover:opacity-90")} style={{ left: `${space.x}%`, top: `${space.y}%`, width: `${space.w}%`, height: `${space.h}%` }}>
                          <div className="relative flex h-full flex-col items-center justify-center gap-1.5 px-1 text-center">
                            {active ? <span className="pointer-events-none absolute inset-1 rounded-[14px] border border-sky-200/30 animate-pulse" /> : null}
                            {active && selectedId !== "all" ? <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-emerald-300/12 px-2 py-0.5 text-[9px] font-semibold text-[color:var(--ois-semantic-success)]">{summary.occupancy}</span> : null}
                            <span className={cn("grid h-10 w-10 place-items-center rounded-full border transition-all duration-500", active ? "border-sky-300/30 bg-sky-400/18 text-[color:var(--ois-semantic-info)] shadow-[0_0_24px_rgba(56,189,248,0.32)]" : "border-[var(--ois-line-100)] bg-[var(--ois-wash-40)] text-[color:var(--ois-ink-420)]")}><RoomIcon className="h-4 w-4" /></span>
                            <span className="max-w-full truncate text-[11px] font-semibold text-[color:var(--ois-ink-880)]">{shortRoomName(space.name)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="absolute inset-0 grid place-items-center p-6 text-center">
                    <div>
                      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-sky-300/15 bg-sky-400/10 text-[color:var(--ois-semantic-info)]"><Home className="h-5 w-5" /></div>
                      <div className="mt-3 text-sm font-semibold text-[color:var(--ois-foreground)]">No spaces mapped yet.</div>
                      <div className="mt-1 text-xs text-[color:var(--ois-ink-450)]">Add your first room to build the living environment map.</div>
                      <button type="button" onClick={() => setCreateOpen(true)} disabled={loading || !homeId} className="mt-4 rounded-full bg-white px-4 py-2 text-[12px] font-semibold text-black disabled:opacity-50">Add Space</button>
                    </div>
                  </div>
                )}
                </div>

                <div className="oyi-spaces-map-tools relative z-20 flex flex-row gap-2 md:flex-col">
                  <TwinControl label="2D" active Icon={Grid2X2} />
                  <TwinControl label="Layers" Icon={Layers3} />
                  <TwinControl label="Expand" Icon={Expand} />
                </div>
              </div>
            </section>
            <p className="oyi-spaces-map-caption">Room diagram · schematic arrangement, not a measured floor plan.</p>

            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-[17px] font-semibold tracking-[-0.04em] text-[color:var(--ois-foreground)]">Room controls</h2>
                <button type="button" onClick={loadRooms} disabled={loading || !homeId} className="text-[11px] font-medium text-[color:var(--ois-semantic-info)]">Refresh</button>
              </div>
              {favoriteControls.length ? (
                <div className="flex snap-x gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
	                  {favoriteControls.map((device) => {
	                    const id = pickId(device);
	                    const sid = id ? String(id) : "";
	                    const runtime = runtimeMap[sid] || null;
	                    const state = stateMap[sid] || {};
	                    const on = onMap[sid] ?? readOnState(mergedDevice(device, runtime), state);
	                    const Icon = iconForDevice(device, runtime);
	                    const online = isOnline(device, runtime);
	                    return (
	                      <button key={sid || pickName(device)} type="button" disabled={!sid || online === false || busyId === sid} onClick={() => void toggleDevice(device, !(on === true))} className="min-h-[78px] w-[142px] shrink-0 snap-start rounded-[18px] border border-[var(--ois-line-65)] bg-[var(--ois-wash-30)] p-2.5 text-left transition hover:bg-[var(--ois-wash-52)] disabled:opacity-45">
                        <div className="flex h-full flex-col justify-between">
                          <div>
                            <span className="grid h-7 w-7 place-items-center rounded-full border border-sky-300/12 bg-sky-400/10 text-[color:var(--ois-semantic-info)]"><Icon className="h-3.5 w-3.5" /></span>
                            <div className="mt-2 line-clamp-1 text-[12px] font-semibold leading-4 text-[color:var(--ois-foreground)]">{pickName(device)}</div>
                            <div className="mt-0.5 text-[10px] text-[color:var(--ois-ink-420)]">{device.__roomName || selectedLabel}</div>
                          </div>
                          <div className="mt-2 flex items-end justify-between gap-2">
	                            <div className={cn("text-[10px] font-semibold", on === true ? "text-[color:var(--ois-semantic-success)]" : "text-[color:var(--ois-ink-520)]")}>{on === true ? "ON" : deviceSubtitle(device, state, runtime, unit)}</div>
                            <span className={cn("h-4 w-8 rounded-full p-0.5 transition", on === true ? "bg-blue-500" : "bg-[var(--ois-wash-180)]")}><span className={cn("block h-3 w-3 rounded-full bg-white transition", on === true && "translate-x-4")} /></span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : <EmptyPanel title="No favorite controls yet." body="Assigned room controls will appear here when devices are mapped." />}
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-[17px] font-semibold tracking-[-0.04em] text-[color:var(--ois-foreground)]">Active Scenes</h2>
                <button type="button" onClick={() => router.push("/scenes")} className="text-[11px] font-medium text-[color:var(--ois-semantic-info)]">Manage</button>
              </div>
              {scenes.length ? (
                <div className="flex snap-x gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {scenes.slice(0, 6).map((scene, index) => {
                    const Icon = [Moon, Lightbulb, Home, ShieldCheck, Leaf][index % 5];
                    return (
                      <button key={scene.id} type="button" onClick={() => router.push("/scenes")} className="w-[112px] shrink-0 snap-start rounded-[18px] border border-sky-300/24 bg-sky-400/[0.04] p-3 text-center shadow-[0_0_16px_rgba(0,122,255,0.12)]">
                        <span className="mx-auto grid h-8 w-8 place-items-center rounded-full border border-sky-300/12 bg-sky-400/10 text-[color:var(--ois-semantic-info)]"><Icon className="h-3.5 w-3.5" /></span>
                        <div className="mt-2 truncate text-[12px] font-semibold text-[color:var(--ois-foreground)]">{scene.name}</div>
                        <div className="mt-1 text-[10px] text-[color:var(--ois-semantic-success)]">Configured</div>
                      </button>
                    );
                  })}
                </div>
              ) : <EmptyPanel title="No active scenes yet." body="Scenes will appear after they are configured from your real device setup." />}
            </section>
          </div>
        </div>
        <div className="oyi-physical-legacy-nav"><BottomNav /></div>
        {detailsOpen ? <RoomDetailsSheet roomName={selectedLabel} summary={summary} onClose={() => setDetailsOpen(false)} /> : null}
        {createOpen ? (
          <CreateSpaceSheet
            value={newSpaceName}
            loading={loading}
            onChange={setNewSpaceName}
            onClose={() => { setCreateOpen(false); setErr(null); }}
            onCreate={createRoom}
          />
        ) : null}
      </main>
      <MobileAccountComposer workspace="Spaces"/>
      </PhysicalWorkspaceChrome>
    </LayoutWrapper>
  );
}

function CreateSpaceSheet({ value, loading, onChange, onClose, onCreate }: { value: string; loading?: boolean; onChange: (value: string) => void; onClose: () => void; onCreate: () => void }) {
  return (
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/50 px-4 pb-[calc(18px+var(--sab))] backdrop-blur-md sm:items-center sm:pb-4">
      <button type="button" className="absolute inset-0" aria-label="Close create space" onClick={onClose} />
      <form
        className="relative w-full max-w-[380px] rounded-[30px] border border-[var(--ois-line-90)] bg-[var(--ois-module-dialog)]/94 p-4 shadow-[0_28px_90px_rgba(0,0,0,0.62)] backdrop-blur-2xl"
        onSubmit={(event) => { event.preventDefault(); onCreate(); }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.22em] text-[color:var(--ois-semantic-info)]">Living environment</div>
            <h2 className="mt-1 text-[18px] font-semibold tracking-[-0.04em] text-[color:var(--ois-foreground)]">Add a space</h2>
            <p className="mt-1 text-xs text-[color:var(--ois-ink-450)]">Name the room exactly as residents should see it.</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-[var(--ois-wash-60)] text-[color:var(--ois-ink-500)] transition hover:bg-[var(--ois-wash-100)]" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoFocus
          placeholder="Living Room"
          className="mt-4 w-full rounded-[18px] border border-[var(--ois-line-80)] bg-[var(--ois-wash-50)] px-4 py-3 text-sm text-[color:var(--ois-foreground)] outline-none placeholder:text-[color:var(--ois-ink-300)] focus:border-sky-300/30"
        />
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-[16px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-45)] px-4 py-3 text-sm text-[color:var(--ois-ink-680)]">Cancel</button>
          <button type="submit" disabled={loading || !value.trim()} className="flex-1 rounded-[16px] bg-white px-4 py-3 text-sm font-semibold text-black disabled:opacity-45">{loading ? "Creating..." : "Create"}</button>
        </div>
      </form>
    </div>
  );
}

function TwinControl({ label, Icon, active }: { label: string; Icon: any; active?: boolean }) {
  return <button type="button" aria-label={label} disabled={!active} aria-disabled={!active} className={cn("grid h-10 w-10 place-items-center rounded-[15px] border text-[11px] transition", active ? "border-sky-300/55 bg-sky-400/14 text-[color:var(--ois-semantic-info)] shadow-[0_0_18px_rgba(56,189,248,0.20)]" : "border-[var(--ois-line-70)] bg-[var(--ois-wash-50)] text-[color:var(--ois-ink-480)] backdrop-blur-xl")}><Icon className="h-4 w-4" /></button>;
}

function RoomSummaryPanel({ selectedLabel, selectedRoom, summary, onDetails }: { selectedLabel: string; selectedRoom: RoomDTO | null; summary: any; onDetails: () => void }) {
  const unit=useTemperatureUnit();
  return (
    <div className="relative z-20 rounded-[22px] border border-[var(--ois-line-55)] bg-[var(--ois-space-dialog)]/82 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.035),0_18px_50px_rgba(0,0,0,0.30)] backdrop-blur-xl">
      <h2 className="line-clamp-2 text-[21px] font-semibold leading-6 tracking-[-0.05em] text-[color:var(--ois-foreground)]">{selectedLabel}</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 md:mt-4 md:block md:space-y-3.5">
        <MiniMetric Icon={Waves} label="Occupancy" value={summary.occupancy} tone="text-[color:var(--ois-semantic-success)]" />
        <MiniMetric Icon={Thermometer} label="Environment" value={summary.temp != null ? formatTemperature(summary.temp,unit) : "Unavailable"} tone="text-cyan-300" />
        <MiniMetric Icon={Leaf} label="Ambience" value={summary.ambience} tone="text-[color:var(--ois-semantic-warning)]" />
        <MiniMetric Icon={Layers3} label="Active Scene" value={selectedRoom?.ai_profile?.active_scene || "Not configured"} tone="text-violet-300" />
      </div>
      <button type="button" onClick={onDetails} className="mt-3 inline-flex h-9 items-center gap-2 rounded-full md:mt-4 bg-sky-400/12 px-3.5 text-[12px] font-semibold text-[color:var(--ois-semantic-info)] transition hover:bg-sky-400/18">View Details <ChevronRight className="h-3.5 w-3.5" /></button>
    </div>
  );
}

function MiniMetric({ Icon, label, value, tone }: { Icon: any; label: string; value: string; tone: string }) {
  return <div className="flex items-start gap-2.5"><Icon className={cn("mt-0.5 h-4 w-4", tone)} /><div><div className="text-[10px] text-[color:var(--ois-ink-380)]">{label}</div><div className="mt-0.5 text-[13px] font-semibold text-[color:var(--ois-ink-860)]">{value}</div></div></div>;
}
function EmptyPanel({ title, body }: { title: string; body: string }) {
  return <div className="rounded-[18px] border border-[var(--ois-line-65)] bg-[var(--ois-wash-30)] px-4 py-4 text-center"><div className="text-[13px] font-semibold text-[color:var(--ois-ink-820)]">{title}</div><div className="mt-1 text-[11px] leading-5 text-[color:var(--ois-ink-420)]">{body}</div></div>;
}
function RoomDetailsSheet({ roomName, summary, onClose }: { roomName: string; summary: any; onClose: () => void }) {
  const unit=useTemperatureUnit();
  const items = [
    { label: "Occupancy", value: summary.occupancy, detail: summary.total ? `${summary.total} assigned devices` : "No mapped devices", Icon: Waves, tone: "text-[color:var(--ois-semantic-success)]" },
    { label: "Environment", value: summary.temp != null ? formatTemperature(summary.temp,unit) : "Unavailable", detail: "Source not configured", Icon: Thermometer, tone: "text-cyan-300" },
    { label: "Air Quality", value: "Unavailable", detail: "Sensor not configured", Icon: Fan, tone: "text-[color:var(--ois-semantic-success)]" },
    { label: "Energy Usage", value: "Unavailable", detail: "Meter not configured", Icon: Lightbulb, tone: "text-[color:var(--ois-semantic-warning)]" },
    { label: "Devices Online", value: `${summary.online}/${summary.total}`, detail: summary.knownOffline ? `${summary.knownOffline} offline` : "Known devices responsive", Icon: Layers3, tone: "text-[color:var(--ois-semantic-info)]" },
    { label: "Active Scene", value: "Not configured", detail: "No scene binding", Icon: Moon, tone: "text-violet-300" },
    { label: "Security State", value: "Unavailable", detail: "Security source not configured", Icon: ShieldCheck, tone: "text-[color:var(--ois-semantic-success)]" },
    { label: "Last Sync", value: when(summary.lastSync), detail: summary.lastSync ? "Device state source" : "No sync timestamp", Icon: RefreshCw, tone: "text-[color:var(--ois-semantic-info)]" },
  ];
  return (
    <div className="fixed inset-x-0 bottom-0 z-[110] px-4 pb-[calc(10px+var(--sab))]">
      <div className="mx-auto max-w-[820px] rounded-[28px] border border-[var(--ois-line-75)] bg-[var(--ois-space-dialog)]/96 p-4 shadow-[0_-24px_80px_rgba(0,0,0,0.55)] backdrop-blur-2xl">
        <div className="mx-auto mb-4 h-1 w-12 rounded-full bg-[var(--ois-wash-350)]" />
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[20px] font-semibold tracking-[-0.045em] text-[color:var(--ois-foreground)]">{roomName} Details</h2>
          <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-[var(--ois-wash-60)] text-[color:var(--ois-ink-660)]"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {items.map(({ label, value, detail, Icon, tone }) => (
            <div key={label} className="rounded-[18px] border border-[var(--ois-line-55)] bg-[var(--ois-wash-26)] p-3">
              <Icon className={cn("h-4 w-4", tone)} />
              <div className="mt-2 text-[11px] text-[color:var(--ois-ink-420)]">{label}</div>
              <div className="mt-1 text-[13px] font-semibold text-[color:var(--ois-ink-880)]">{value}</div>
              <div className="mt-1 text-[10px] leading-4 text-[color:var(--ois-ink-340)]">{detail}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
