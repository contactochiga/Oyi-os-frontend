"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import useActiveContext from "@/hooks/useActiveContext";
import useAuth from "@/hooks/useAuth";
import { visibleModules, CONSUMER_MODULES } from "@/lib/moduleRegistry";
import { hasPermission } from "@/lib/oyiFoundation";
import { deviceService } from "@/services/deviceService";
import cameraService, { type CameraItem } from "@/services/cameraService";
import { visitorService, type VisitorAccess } from "@/services/visitorService";
import { isSecurityDevice } from "@/lib/securityState";
import { Camera, ChevronRight, KeyRound, ShieldCheck, UserPlus, Users, LayoutDashboard, History, RefreshCw, ShieldAlert } from "lucide-react";

type Snapshot = { scope: string; devices: any[] | null; cameras: CameraItem[] | null; visitors: VisitorAccess[] | null };
export default function SecurityPage() {
  const active = useActiveContext();
  const { user } = useAuth();
  const modules = visibleModules(user, CONSUMER_MODULES);
  const allowed = (key: string) => modules.some(m => m.key === key);
  const canDevices = allowed("devices"), canVisitors = allowed("visitors"), canCameras = hasPermission(user, "cameras.view");
  const scope = JSON.stringify([user?.id, active.estate_id, active.home_id, active.contextKey]);
  const ready = Boolean(user?.id && active.ready && active.estate_id && active.home_id && !active.switching);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [refresh, setRefresh] = useState(0);
  const sequence = useRef(0);
  useEffect(() => {
    const ticket = ++sequence.current;
    setSnapshot(null);
    if (!ready) return;
    const homeId = active.home_id!;
    const estateId = active.estate_id!;
    void Promise.allSettled([
      canDevices ? deviceService.getRuntimeDevices(homeId, {force:true}) : Promise.resolve(null),
      canCameras ? cameraService.listByHome(homeId) : Promise.resolve(null),
      canVisitors ? visitorService.listMine({strict:true}) : Promise.resolve(null)
    ] as const).then(([d,c,v]) => {
      if (sequence.current !== ticket) return;
      setSnapshot({scope, devices:d.status === "fulfilled" && Array.isArray(d.value) ? d.value.filter(x => !x.home_id || String(x.home_id) === String(homeId)) : null,
        cameras:c.status === "fulfilled" && Array.isArray(c.value) ? c.value : null,
        visitors:v.status === "fulfilled" && Array.isArray(v.value) ? v.value.filter(x => x.home_id === homeId && x.estate_id === estateId) : null});
    });
    return () => { sequence.current++; };
  }, [scope,ready,refresh,canDevices,canCameras,canVisitors,active.home_id,active.estate_id]);
  const data = ready && snapshot?.scope === scope ? snapshot : null;
  const loading = ready && !data;
  const devices = data?.devices?.filter(isSecurityDevice) ?? null;
  const access = devices?.filter(d => /lock|door|gate|access/i.test([d.name,d.type,d.category,d.device_type].join(" "))) ?? null;
  const visitors = data?.visitors?.filter(v => ["active","approved","entered"].includes(String(v.status).toLowerCase()) && (!v.expires_at || Date.parse(v.expires_at) > Date.now())) ?? null;
  const cameraOffline = data?.cameras?.filter(c => c.runtimeState === "offline" || c.runtimeState === "degraded") ?? [];
  const deviceOffline = devices?.filter(d => d.online === false || d.state?.online === false) ?? [];
  const unavailable = Boolean(data && ((canDevices && data.devices === null) || (canVisitors && data.visitors === null) || (canCameras && data.cameras === null)));
  const attention = cameraOffline.length + deviceOffline.length;
  const status = !ready ? "Select an authorized home" : loading ? "Checking security information…" : attention ? "Attention needed" : unavailable ? "Some security information is unavailable" : "Security overview";
  const links = [
    {label:"Overview",href:"/security",Icon:LayoutDashboard,show:true},
    {label:"Access points",href:"/devices?category=security",Icon:KeyRound,show:canDevices},
    {label:"Cameras",href:"/cameras",Icon:Camera,show:canCameras},
    {label:"Visitors",href:"/visitors",Icon:UserPlus,show:canVisitors},
    {label:"Home members",href:"/profile",Icon:Users,show:allowed("home")},
    {label:"Activity",href:"/activity",Icon:History,show:allowed("activity")}
  ].filter(x=>x.show);
  const cards = [
    {label:"Access points",value:access?.length,href:"/devices?category=security",Icon:KeyRound,show:canDevices},
    {label:"Cameras",value:data?.cameras?.length,href:"/cameras",Icon:Camera,show:canCameras},
    {label:"Active visitor passes",value:visitors?.length,href:"/visitors",Icon:UserPlus,show:canVisitors},
    {label:"Home members",value:undefined,href:"/profile",Icon:Users,show:allowed("home")}
  ].filter(x=>x.show);
  return <PhysicalWorkspaceChrome view="Security" sidebar={<nav aria-label="Security sections">{links.map(({label,href,Icon})=><Link key={label} href={href} aria-current={label==="Overview"?"page":undefined} className="flex items-center gap-2"><Icon size={16}/>{label}</Link>)}</nav>}>
    <div className="oyi-security-shell">
      <ConsumerShell title="Access & Security" backHref="/home" wide>
        <div className="space-y-4 pb-8">
          <div className="hidden items-center justify-between lg:flex"><div><h1 className="text-[25px] font-semibold tracking-tight">Security overview</h1><p className="mt-1 text-xs text-white/55">Access, cameras and people in your selected home.</p></div><button type="button" disabled={!ready || loading} onClick={()=>setRefresh(v=>v+1)} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs disabled:opacity-40"><RefreshCw size={14}/>Refresh</button></div>
          <section aria-live="polite" className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
            <div className="flex items-center gap-2">{attention || unavailable ? <ShieldAlert size={19} className="text-amber-200"/> : <ShieldCheck size={19} className="text-sky-200"/>}<h2 className="text-sm font-medium">{status}</h2></div>
            <p className="mt-2 text-xs text-white/55">{attention ? "Review unavailable security devices and cameras." : "Availability is not proof that your property is secure. Review individual access states."}</p>
            {unavailable ? <p className="mt-2 text-xs text-amber-200">One or more sources could not be loaded.</p> : null}
          </section>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{cards.map(({label,value,href,Icon})=><Link href={href} key={label} className="flex min-h-[110px] flex-col gap-3 rounded-xl border border-white/10 bg-[#142231] p-4 hover:bg-[#1a2c40]"><Icon size={19} className="text-sky-200"/><div className="text-xl font-semibold">{value ?? (label==="Home members"?"Manage":"—")}</div><span className="text-xs text-white/60">{label}</span></Link>)}</div>
          <section className="rounded-xl border border-white/10 p-4"><h2 className="text-sm font-medium">Attention</h2>{attention ? <div className="mt-3 space-y-2">{deviceOffline.map((d,i)=><Link key={String(d.device_id||i)} href="/devices?category=security" className="flex justify-between rounded-lg bg-white/[0.035] p-3 text-sm"><span>{d.name || "Security device"}</span><span className="text-amber-200">Offline</span></Link>)}{cameraOffline.map(c=><Link key={c.id} href={"/cameras?cameraId="+encodeURIComponent(c.id)} className="flex justify-between rounded-lg bg-white/[0.035] p-3 text-sm"><span>{c.name}</span><span className="text-amber-200">Unavailable</span></Link>)}</div> : <p className="mt-2 text-xs text-white/55">{loading || !data || unavailable ? "Attention status is incomplete." : "No offline or degraded devices reported by the loaded sources."}</p>}</section>
          <section className="rounded-xl border border-white/10 p-4"><h2 className="text-sm font-medium">Manage access</h2><div className="mt-3 divide-y divide-white/5">{links.filter(l=>l.label!=="Overview").map(({label,href,Icon})=><Link key={label} href={href} className="flex items-center gap-3 py-3 text-sm text-white/80"><Icon size={17} className="text-sky-200"/><span className="flex-1">{label}</span><ChevronRight size={15}/></Link>)}</div></section>
          <Link href="/ai?module=security" className="flex items-center justify-between rounded-xl border border-white/10 bg-[#142231] p-4 text-sm"><span>Ask Oyi about security</span><ChevronRight size={16}/></Link>
        </div>
      </ConsumerShell>
    </div>
  </PhysicalWorkspaceChrome>;
}
