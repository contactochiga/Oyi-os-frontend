"use client";

import { useEffect, useRef, useState } from "react";
import DeviceOnboarding from "./DeviceOnboarding";
import AccountConversation from "@/app/components/AccountConversation";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import SettingsSidebar from "../SettingsSidebar";
import ConsumerShell from "@/app/components/ConsumerShell";
import useActiveContext from "@/hooks/useActiveContext";
import { deviceService } from "@/services/deviceService";

type Device = Awaited<ReturnType<typeof deviceService.getRuntimeDevicesWithPreferences>>[number];

function favoriteOf(d: Device) {
  const row = d as Device & { favorite?: boolean; is_favorite?: boolean; pinned?: boolean };
  return [row.favorite, row.is_favorite, row.pinned, row.metadata?.favorite, row.metadata?.is_favorite, row.metadata?.pinned].find(v => typeof v === "boolean") ?? false;
}

function roomOf(d: Device) {
  const row = d as Device & { room_name?: string; room?: { name?: string } };
  return String(row.canonical_presentation?.assignment?.roomName || row.room_name || row.room?.name || row.metadata?.room_name || "");
}

export default function DeviceSettingsPage() {
  const context = useActiveContext();
  const [onboardingBusy,setOnboardingBusy]=useState(false);
  return <PhysicalWorkspaceChrome view="Settings" switchDisabled={onboardingBusy} sidebar={<SettingsSidebar active="devices"/>}><div className="oyi-security-shell"><ConsumerShell title="Settings" subtitle="Device configuration" backHref="/settings" hideStrip>
    {context.ready && !context.switching && context.estate_id && context.home_id
      ? <HomeDeviceSettings key={context.contextKey} estateId={context.estate_id} homeId={context.home_id} onBusy={setOnboardingBusy} />
      : <p className="p-4 text-sm text-[color:var(--ois-ink-550)]">Select a home to manage its devices.</p>}
  </ConsumerShell><AccountConversation workspace="Settings · Devices & Spaces"/></div></PhysicalWorkspaceChrome>;
}

function HomeDeviceSettings({ estateId, homeId, onBusy }: { estateId: string; homeId: string; onBusy:(busy:boolean)=>void }) {
  const [adding,setAdding]=useState(false);
  useEffect(()=>{setAdding(new URLSearchParams(window.location.search).get("add")==="device");},[]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<Device | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [room, setRoom] = useState("");
  const mounted = useRef(false);
  const saving = useRef(false);
  const requested = useRef(false);

  async function load() {
    const rows = await deviceService.getRuntimeDevicesWithPreferences(estateId, homeId, { force: true });
    if (mounted.current) { const scoped=rows.filter(d => String(d.home_id || "") === String(homeId)); setDevices(scoped); if(!requested.current){requested.current=true;const id=new URLSearchParams(window.location.search).get("deviceId");const match=id?scoped.find(d=>String(d.id||d.device_id)===id):undefined;if(match){setSelected(match);setFavorite(favoriteOf(match));setRoom(roomOf(match));}else if(id)setMessage("Selected device is not available in this home.");} }
  }

  useEffect(() => {
    mounted.current = true;
    void load().catch(() => { if (mounted.current) setMessage("Devices could not be loaded."); }).finally(() => { if (mounted.current) setLoading(false); });
    return () => { mounted.current = false; };
  }, [estateId, homeId]);

  async function save() {
    if (!selected || saving.current || String(selected.home_id) !== String(homeId)) return;
    const id = selected.id || selected.device_id;
    if (!id || !devices.some(d => (d.id || d.device_id) === id)) return;
    saving.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (favorite !== favoriteOf(selected)) await deviceService.setFavorite(id, favorite);
      if (!mounted.current) return;
      if (room.trim() && room.trim() !== roomOf(selected)) await deviceService.assignDevices({ deviceIds: [id], room: room.trim() });
      if (!mounted.current) return;
      await load();
      if (mounted.current) { setSelected(null); setMessage("Device settings saved."); }
    } catch {
      if (mounted.current) {
        setMessage("Could not confirm all changes. Reloaded settings may include partially saved changes.");
        setSelected(null);
        try { await load(); } catch { if (mounted.current) setDevices([]); }
      }
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <div className="space-y-3 pb-6">
    <button type="button" disabled={busy} onClick={()=>setAdding(v=>!v)} className="rounded-full border border-sky-300/25 px-4 py-2 text-sm text-[color:var(--ois-semantic-info)]">{adding?"Close device onboarding":"Add devices"}</button>
    {adding?<DeviceOnboarding estateId={estateId} homeId={homeId} onBusy={onBusy} onDone={()=>{setMessage("Assignment submitted. Refreshing devices.");void load().catch(()=>setMessage("Refresh failed."));}}/>:null}
    <p className="text-xs text-[color:var(--ois-ink-550)]">Manage devices assigned to the selected home. Live controls, timers and schedules remain in Devices.</p>
    {message ? <p role="status" className="rounded-xl bg-[var(--ois-wash-50)] p-3 text-sm">{message}</p> : null}
    {loading ? <p className="p-3 text-sm text-[color:var(--ois-ink-550)]">Loading devices…</p> : null}
    {!loading && !devices.length ? <p className="p-3 text-sm text-[color:var(--ois-ink-550)]">No verified devices in this home.</p> : null}
    {devices.map(d => <button key={d.id || d.device_id} type="button" disabled={busy} onClick={() => { setSelected(d); setFavorite(favoriteOf(d)); setRoom(roomOf(d)); setMessage(""); }} className="flex w-full items-center justify-between rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] p-3 text-left">
      <span><span className="block text-sm font-semibold">{d.name || "Device"}</span><span className="text-xs text-[color:var(--ois-ink-500)]">{roomOf(d) || "Unassigned"}{favoriteOf(d) ? " · Favorite" : ""}</span></span><span className="text-xs text-[color:var(--ois-semantic-info)]">Edit</span>
    </button>)}
    {selected ? <section className="space-y-3 rounded-2xl border border-sky-300/20 bg-[var(--ois-module-card)] p-4">
      <h2 className="font-semibold">{selected.name || "Device"}</h2>
      <label className="flex justify-between text-sm">Favorite <input type="checkbox" checked={favorite} disabled={busy} onChange={e => setFavorite(e.target.checked)} /></label>
      <label className="block text-sm">Room<input className="mt-1 w-full rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] p-3" value={room} disabled={busy} onChange={e => setRoom(e.target.value)} /></label>
      <p className="text-xs text-[color:var(--ois-ink-500)]">Leave the room unchanged to retain its assignment.</p>
      <div className="flex gap-2"><button type="button" disabled={busy} onClick={() => setSelected(null)} className="flex-1 rounded-full bg-[var(--ois-wash-100)] p-3 text-sm">Cancel</button><button type="button" disabled={busy || (!room.trim() && Boolean(roomOf(selected)))} onClick={() => void save()} className="flex-1 rounded-full bg-white p-3 text-sm font-semibold text-black disabled:opacity-40">{busy ? "Saving…" : "Save"}</button></div>
    </section> : null}
  </div>;
}
