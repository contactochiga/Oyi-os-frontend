"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import CameraWorkspace from "@/app/components/CameraWorkspace";
import { useRouter } from "next/navigation";
import VisitorsWorkspace from "@/app/components/VisitorsWorkspace";
import DoorPanel from "@/app/components/remotes/DoorPanel";
import OyiConversationWorkspace from "@/app/components/OyiConversationWorkspace";
import CompactModuleSections from "@/app/components/CompactModuleSections";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import useActiveContext from "@/hooks/useActiveContext";
import useAuth from "@/hooks/useAuth";
import { visibleModules, CONSUMER_MODULES } from "@/lib/moduleRegistry";
import { hasPermission } from "@/lib/oyiFoundation";
import { deviceService, type SmartAccessResponse } from "@/services/deviceService";
import cameraService, { type CameraItem } from "@/services/cameraService";
import { visitorService, type VisitorAccess } from "@/services/visitorService";
import { homeAccessService } from "@/services/homeAccessService";
import { getActivityFeed, type ActivityEvent } from "@/services/activityService";
import { isSecurityDevice } from "@/lib/securityState";
import { Camera, ChevronRight, KeyRound, ShieldCheck, UserPlus, Users, LayoutDashboard, History, RefreshCw, ShieldAlert } from "lucide-react";

type Snapshot = { scope: string; devices: any[] | null; cameras: CameraItem[] | null; visitors: VisitorAccess[] | null; events: ActivityEvent[] | null; memberCount: number | null };
export default function SecurityPage() {
  const router = useRouter();
  const active = useActiveContext();
  const { user } = useAuth();
  const modules = visibleModules(user, CONSUMER_MODULES);
  const allowed = (key: string) => modules.some(m => m.key === key);
  const canActivity = allowed("activity"), canMembers = allowed("home");
  const canDevices = allowed("devices"), canVisitors = allowed("visitors"), canCameras = hasPermission(user, "cameras.view");
  const scope = JSON.stringify([user?.id, active.estate_id, active.home_id, active.contextKey]);
  const ready = Boolean(user?.id && active.ready && active.estate_id && active.home_id && !active.switching);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [section, setSection] = useState<"overview" | "access" | "visitors" | "members" | "cameras" | "activity">("overview");
  useEffect(()=>{
    if(!ready)return;
    const requested=new URLSearchParams(window.location.search).get("section");
    if(requested==="members"){router.replace("/settings?section=household");return;}
    if(requested==="cameras"&&canCameras||requested==="visitors"&&canVisitors||requested==="access"&&canDevices||requested==="activity"&&canActivity)setSection(requested);
  },[ready,scope,canCameras,canVisitors,canMembers,canDevices,canActivity]);
  const [selection,setSelection] = useState<{scope:string;id:string}|null>(null);
  const [visitorSelection,setVisitorSelection]=useState<{scope:string;id:string}|null>(null);
  const selectedVisitorId=ready && canVisitors && section==="visitors" && visitorSelection?.scope===scope ? visitorSelection.id : null;
  const [cameraSelection,setCameraSelection]=useState<{scope:string;id:string}|null>(null);
  const selectedCameraId=ready&&canCameras&&section==="cameras"&&cameraSelection?.scope===scope?cameraSelection.id:null;
  const onCameraSelected=useCallback((id:string|null)=>setCameraSelection(previous=>id?(previous?.scope===scope&&previous.id===id?previous:{scope,id}):null),[scope]);
  const sequence = useRef(0);
  const [accessProfiles,setAccessProfiles]=useState<{scope:string;items:Record<string,SmartAccessResponse["profile"]> }|null>(null);
  useEffect(() => {
    const ticket = ++sequence.current;
    setSnapshot(null);
    if (!ready) return;
    const homeId = active.home_id!;
    const estateId = active.estate_id!;
    void Promise.allSettled([
      canDevices ? deviceService.getRuntimeDevices(active.home_id, {force:true}) : Promise.resolve(null),
      canCameras ? cameraService.listByHome(homeId) : Promise.resolve(null),
      canVisitors ? visitorService.listMine({strict:true}) : Promise.resolve(null),
      canActivity ? getActivityFeed() : Promise.resolve(null),
      canMembers ? homeAccessService.listHomeUsers(homeId, {strict:true}) : Promise.resolve(null)
    ] as const).then(([d,c,v,e,m]) => {
      if (sequence.current !== ticket) return;
      setSnapshot({scope, memberCount:m.status==="fulfilled"&&Array.isArray(m.value)?m.value.filter(x=>x.home_id===homeId).length:null, devices:d.status === "fulfilled" && Array.isArray(d.value) ? d.value.filter(x => !x.home_id || String(x.home_id) === String(homeId)) : null,
        cameras:c.status === "fulfilled" && Array.isArray(c.value) ? c.value : null,
        visitors:v.status === "fulfilled" && Array.isArray(v.value) ? v.value.filter(x => x.home_id === homeId && x.estate_id === estateId) : null,
        events:e.status === "fulfilled" && e.value && "items" in e.value && Array.isArray(e.value.items) ? e.value.items.filter(x=>x.home_id===homeId && x.estate_id===estateId && (!x.user_id || x.user_id===user?.id) && ["security","visitor"].includes(x.category) && Number.isFinite(Date.parse(x.occurred_at))).sort((a,b)=>Date.parse(b.occurred_at)-Date.parse(a.occurred_at)) : null});
    });
    return () => { sequence.current++; };
  }, [scope,ready,refresh,canDevices,canCameras,canVisitors,canActivity,canMembers,active.home_id,active.estate_id,user?.id]);
  const data = ready && snapshot?.scope === scope ? snapshot : null;
  const loading = ready && !data;
  const devices = data?.devices?.filter(isSecurityDevice) ?? null;
  const access = devices?.filter(d => /lock|door|gate|access/i.test([d.name,d.type,d.category,d.device_type].join(" "))) ?? null;
  useEffect(()=>{let cancelled=false;setAccessProfiles(null);if(!ready||!canDevices||!data?.devices)return;const candidates=data.devices.filter(isSecurityDevice).filter(d=>/lock|door|gate|access/i.test([d.name,d.type,d.category,d.device_type].join(" "))).filter(d=>d.device_id||d.deviceId);void Promise.allSettled(candidates.map(async d=>{const id=String(d.device_id||d.deviceId);const result=await deviceService.getSmartAccess(id);return {id,profile:result.ok!==false && result.device?.home_id===active.home_id && result.device?.estate_id===active.estate_id && [d.device_id,d.deviceId,d.id].includes(result.device.id)?result.profile:undefined};})).then(rows=>{if(cancelled)return;const items:Record<string,SmartAccessResponse["profile"]>={};for(const row of rows)if(row.status==="fulfilled"&&row.value.profile)items[row.value.id]=row.value.profile;setAccessProfiles({scope,items});});return()=>{cancelled=true;};},[scope,ready,canDevices,data,active.home_id,active.estate_id]);
  const profileFor=(d:any)=>ready&&accessProfiles?.scope===scope?accessProfiles.items[String(d.device_id||d.deviceId)]:undefined;
  const lockLabel=(d:any)=>{const p=profileFor(d);const state=p?.truth?.lock_state||p?.state?.lockState||d.canonical_state?.lockState;const fresh=p?.truth?.lock_state_freshness||p?.state?.lock_state_freshness;return state==="locked"?(fresh==="fresh"?"Locked":"Locked · last reported"):state==="unlocked"?(fresh==="fresh"?"Unlocked":"Unlocked · last reported"):"Unverified";};
  const connectivityLabel=(d:any)=>{const p=profileFor(d);const provider=p?.truth?.provider_connection_state||p?.state?.provider_connection_state;const reach=p?.truth?.device_reachability||p?.state?.device_reachability;if(provider==="disconnected"||provider==="reconnect_required")return "Provider unavailable";if(reach==="online"||reach==="offline")return reach==="online"?"Online":"Offline";if(provider==="connected")return "Device unverified";return typeof d.online==="boolean"?(d.online?"Reported online":"Reported offline"):"Unverified";};
  const selectedAccess = selection?.scope === scope && canDevices && ready ? access?.find(d=>String(d.device_id||d.deviceId)===selection.id) : null;
  const visitors = data?.visitors?.filter(v => ["active","approved","entered"].includes(String(v.status).toLowerCase()) && (Number.isFinite(Date.parse(v.expires_at||"")) && Date.parse(v.expires_at||"") > Date.now())) ?? null;
  const cameraOffline = data?.cameras?.filter(c => c.runtimeState === "offline" || c.runtimeState === "degraded") ?? [];
  const deviceOffline = devices?.filter(d => d.online === false || d.state?.online === false) ?? [];
  const unavailable = Boolean(data && ((canDevices && data.devices === null) || (canVisitors && data.visitors === null) || (canCameras && data.cameras === null)));
  const batteryValue=(d:any)=>{const p=profileFor(d);const raw=p?.truth?.battery_level ?? p?.state?.batteryPercentage ?? d.canonical_state?.batteryPercentage ?? d.state?.battery_percentage ?? d.state?.battery ?? d.normalized_state?.battery_percentage;const value=raw==null||raw===""?NaN:Number(raw);return Number.isFinite(value)&&value>=0&&value<=100?value:null;};
  const batteryAlerts = (access || []).flatMap(d => {const value=batteryValue(d);return value!==null&&value<=20?[{device:d,value}]:[];});
  const attention = cameraOffline.length + deviceOffline.length + batteryAlerts.length;
  const status = !ready ? "Select an authorized home" : loading ? "Checking security information…" : attention ? "Attention needed" : unavailable ? "Some security information is unavailable" : "Security information available";
  const links = [
    {label:"Overview",href:"/security",Icon:LayoutDashboard,show:true},
    {label:"Access points",href:"/devices?category=security",Icon:KeyRound,show:canDevices},
    {label:"Cameras",href:"/cameras",Icon:Camera,show:canCameras},
    {label:"Visitors",href:"/visitors",Icon:UserPlus,show:canVisitors},
    {label:"Activity",href:"/activity",Icon:History,show:allowed("activity")}
  ].filter(x=>x.show);
  const cards = [
    {label:"Access points",value:access?.length,href:"/devices?category=security",Icon:KeyRound,show:canDevices},
    {label:"Cameras",value:data?.cameras?.length,href:"/cameras",Icon:Camera,show:canCameras},
    {label:"Active visitor passes",value:visitors?.length,href:"/visitors",Icon:UserPlus,show:canVisitors}
  ].filter(x=>x.show);
  return <PhysicalWorkspaceChrome view="Security" switchDisabled={Boolean(selectedAccess||selectedVisitorId)} sidebar={<nav aria-label="Security sections">{links.map(({label,href,Icon})=>label === "Overview" || label === "Access points" || label === "Visitors" || label === "Cameras" || label === "Activity" ? <button type="button" key={label} aria-current={(label==="Overview"?section==="overview":label==="Visitors"?section==="visitors":label==="Cameras"?section==="cameras":label==="Activity"?section==="activity":section==="access")?"page":undefined} className="oyi-security-section-link flex items-center gap-2" onClick={()=>{setSelection(null);setVisitorSelection(null);setCameraSelection(null);setSection(label==="Overview"?"overview":label==="Visitors"?"visitors":label==="Cameras"?"cameras":label==="Activity"?"activity":"access");}}><Icon size={16}/>{label}</button> : <Link key={label} href={href} className="flex items-center gap-2"><Icon size={16}/>{label}</Link>)}</nav>}>
    <div className="oyi-security-shell">
      <ConsumerShell title="Access & Security" backHref="/home" wide>
        <div className="space-y-4 pb-8">
          <CompactModuleSections label="Security sections" current={section}>
            {links.map(({label,Icon})=>{
              const target=label==="Overview"?"overview":label==="Visitors"?"visitors":label==="Cameras"?"cameras":label==="Activity"?"activity":"access";
              return <button type="button" key={label} aria-current={section===target?"page":undefined}
                className="oyi-mobile-module-tab"
                onClick={()=>{setSelection(null);setVisitorSelection(null);setCameraSelection(null);setSection(target);}}>
                <Icon size={16} aria-hidden="true"/>{label}
              </button>;
            })}
          </CompactModuleSections>
          <div className="hidden items-center justify-between lg:flex"><div><h1 className="text-[25px] font-semibold tracking-tight">{section==="overview"?"Security overview":section==="visitors"?"Visitors":section==="members"?"Home members":section==="cameras"?"Cameras":section==="activity"?"Security activity":"Access points"}</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">{section==="visitors"?"Manage temporary access to your home.":section==="members"?"Manage the people who have access to your home.":section==="cameras"?"Live surveillance and authorized camera activity.":section==="activity"?"Authorized security and visitor events for this home.":"Access, cameras and people in your selected home."}</p></div>{section!=="cameras" && <button type="button" disabled={!ready || loading} onClick={()=>setRefresh(v=>v+1)} className="flex items-center gap-2 rounded-lg border border-[var(--ois-line-100)] px-3 py-2 text-xs disabled:opacity-40"><RefreshCw size={14}/>Refresh</button>}</div>
          {section==="overview" && !selectedAccess ? <><div className="oyi-security-summary grid grid-cols-2 gap-2">{cards.map(({label,value,href,Icon})=><Link href={label==="Access points"?"/security":href} onClick={label==="Access points"||label==="Active visitor passes"||label==="Cameras"?e=>{e.preventDefault();setSelection(null);setSection(label==="Access points"?"access":label==="Cameras"?"cameras":"visitors");}:undefined} key={label} className="flex min-h-[68px] flex-col gap-1 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3 hover:bg-[var(--ois-module-card-raised)]"><Icon size={19} className="text-sky-200"/><div className="text-lg font-semibold">{value ?? "—"}</div><span className="text-xs text-[color:var(--ois-ink-600)]">{label}</span></Link>)}</div>
          <section aria-live="polite" className="rounded-xl border border-[var(--ois-line-100)] p-3"><div className="flex items-center gap-2">{attention || unavailable ? <ShieldAlert size={18} className="text-amber-200"/> : <ShieldCheck size={18} className="text-sky-200"/>}<h2 className="text-sm font-medium">{status}</h2></div>{unavailable ? <p className="mt-2 text-xs text-amber-200">Some sources could not be loaded.</p> : null}{attention ? <div className="mt-3 space-y-2">{deviceOffline.map((d,i)=><Link key={String(d.device_id||i)} href="/devices?category=security" className="flex justify-between rounded-lg bg-[var(--ois-wash-35)] p-3 text-sm"><span>{d.name || "Security device"}</span><span className="text-amber-200">Offline</span></Link>)}{batteryAlerts.map(({device:d,value},i)=><Link key={"battery-"+String(d.device_id||i)} href={"/devices?deviceId="+encodeURIComponent(String(d.device_id||d.deviceId))} className="flex justify-between rounded-lg bg-[var(--ois-wash-35)] p-3 text-sm"><span>{d.name || "Access device"}</span><span className="text-amber-200">Last reported battery {value}%</span></Link>)}{cameraOffline.map(c=><Link key={c.id} href={"/cameras?cameraId="+encodeURIComponent(c.id)} className="flex justify-between rounded-lg bg-[var(--ois-wash-35)] p-3 text-sm"><span>{c.name}</span><span className="text-amber-200">Unavailable</span></Link>)}</div> : <p className="mt-2 text-xs text-[color:var(--ois-ink-550)]">{loading || !data || unavailable ? "Attention status is incomplete." : "No attention conditions reported by loaded sources. This does not establish that the property is secure."}</p>}</section>
          </> : null}
          {section==="activity" ? null : section==="cameras" ? (ready && canCameras ? <CameraWorkspace key={scope} homeId={active.home_id!} estateId={active.estate_id!} onCameraSelected={onCameraSelected}/> : <p className="text-sm text-[color:var(--ois-ink-550)]">Camera access is unavailable.</p>) : section==="visitors" ? (ready && canVisitors ? <VisitorsWorkspace key={scope} embedded homeId={active.home_id!} estateId={active.estate_id!} onVisitorSelected={id=>setVisitorSelection(id?{scope,id}:null)}/> : <p className="text-sm text-[color:var(--ois-ink-550)]">Visitor access is unavailable for this home.</p>) : selectedAccess ? <section className="rounded-xl border border-[var(--ois-line-100)] p-3"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-lg font-medium">{selectedAccess.name||"Access point"}</h2><p className="text-xs text-[color:var(--ois-ink-550)]">{selectedAccess.room_name||"Location not assigned"}</p></div><button type="button" className="rounded-lg border border-[var(--ois-line-100)] px-3 py-2 text-xs" onClick={()=>setSelection(null)}>Close</button></div><DoorPanel key={scope+selection?.id} deviceId={String(selectedAccess.device_id||selectedAccess.deviceId)}/></section> : canDevices ? <section className="rounded-xl border border-[var(--ois-line-100)] p-4"><div className="flex justify-between items-center"><h2 className="text-sm font-medium">{section==="overview"?"Access points":"Authorized access devices"}</h2>{section==="overview"?<button type="button" className="text-xs text-sky-200" onClick={()=>setSection("access")}>View all</button>:null}</div><div className="mt-3 divide-y divide-[var(--ois-line-50)]">{access?.map(d=><button type="button" key={String(d.device_id||d.deviceId)} onClick={()=>{setSection("access");setSelection({scope,id:String(d.device_id||d.deviceId)});}} className="my-2 w-full rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-panel)] p-3 text-left hover:bg-[var(--ois-module-card-raised)]"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-lg bg-sky-900/40"><KeyRound size={20} className="text-sky-200"/></span><span className="flex-1 text-sm font-medium">{d.name||"Access device"}<small className="block font-normal text-[color:var(--ois-ink-550)]">{d.room_name||"Location not assigned"}</small></span><ChevronRight size={16}/></div><div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--ois-line-100)] pt-3 text-xs"><span><small className="block text-[color:var(--ois-ink-500)]">Last lock state</small>{lockLabel(d)}</span><span><small className="block text-[color:var(--ois-ink-500)]">Last battery</small><span className={batteryValue(d)!==null && batteryValue(d)!<=20?"text-amber-200":""}>{batteryValue(d)===null?"Unverified":batteryValue(d)+"%"}</span></span><span><small className="block text-[color:var(--ois-ink-500)]">Connectivity</small>{connectivityLabel(d)}</span></div></button>)}{!access?.length?<p className="text-xs text-[color:var(--ois-ink-550)]">{access===null?"Access information unavailable.":"No access points reported."}</p>:null}</div></section>:null}
          {(section==="overview" || section==="activity") && canActivity ? <section className="rounded-xl border border-[var(--ois-line-100)] p-4"><h2 className="text-sm font-medium">{section==="overview"?"Recent security activity":"Reported events"}</h2>{data?.events?.length ? <div className="mt-3 divide-y divide-[var(--ois-line-50)]">{data.events.slice(0,section==="overview"?8:undefined).map(event=><div key={event.id} className="flex items-start gap-3 py-3"><ShieldCheck size={16} className="mt-1 text-sky-200"/><div className="min-w-0 flex-1"><p className="text-sm">{event.title}</p><p className="text-xs text-[color:var(--ois-ink-550)]">{event.description}</p></div><time className="text-xs text-[color:var(--ois-ink-500)]" dateTime={event.occurred_at}>{new Date(event.occurred_at).toLocaleString()}</time></div>)}</div> : <p className="mt-2 text-xs text-[color:var(--ois-ink-550)]">{data?.events===null||!data?"Security activity unavailable.":"No security or visitor events in the returned activity feed."}</p>}{section==="overview" && canActivity?<button type="button" onClick={()=>{setSelection(null);setVisitorSelection(null);setSection("activity");}} className="mt-3 inline-block text-xs text-sky-200">View authorized activity</button>:null}</section>:null}
          
        </div>
      </ConsumerShell>
      {ready ? <OyiConversationWorkspace key={scope + ":" + (selectedAccess ? String(selectedAccess.device_id||selectedAccess.deviceId) : section+":"+(selectedVisitorId||selectedCameraId||"all"))} embedded selectedVisitorId={selectedVisitorId} selectedCameraId={selectedCameraId} embeddedModule={section==="visitors"?"visitors":section==="cameras"?"cameras":"security"} selectedDeviceId={selectedAccess ? String(selectedAccess.device_id||selectedAccess.deviceId) : null} /> : null}
    </div>
  </PhysicalWorkspaceChrome>;
}
