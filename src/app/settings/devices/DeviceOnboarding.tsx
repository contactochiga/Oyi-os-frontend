"use client";
import {useEffect,useRef,useState} from "react";
import useActiveContext from "@/hooks/useActiveContext";
import useAuth from "@/hooks/useAuth";
import {deviceService} from "@/services/deviceService";
type Candidate=Record<string,any>;
const external=(d:Candidate)=>String(d.external_id||d.externalId||d.device_id||d.dev_id||d.uuid||"");
export default function DeviceOnboarding({estateId,homeId,onDone,onBusy}:{estateId:string;homeId:string;onDone:()=>void;onBusy:(busy:boolean)=>void}){
const context=useActiveContext(),{user}=useAuth();
const [tab,setTab]=useState<"nearby"|"provider">("nearby"),[rows,setRows]=useState<Candidate[]>([]),[selected,setSelected]=useState<string[]>([]),[room,setRoom]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
const alive=useRef(false),lock=useRef(false);
const ready=Boolean(user?.id&&context.ready&&!context.switching&&context.home_id===homeId&&context.estate_id===estateId);
const authority=useRef(ready);authority.current=ready;
useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
async function scan(kind:typeof tab){
if(!authority.current||lock.current)return;
lock.current=true;setBusy(true);onBusy(true);setError("");setRows([]);setSelected([]);setTab(kind);
try{const result=kind==="nearby"?await deviceService.discoverDevices("ssdp"):await deviceService.getRegistryDevices(estateId);
if(!Array.isArray(result))throw Error("invalid registry");
if(alive.current&&authority.current)setRows(result.filter(d=>external(d)&&!d.home_id&&(!d.estate_id||String(d.estate_id)===estateId)&&(kind==="nearby"||String(d.provider||d.vendor||d.adapter||"").toLowerCase()==="tuya")));
}catch{if(alive.current)setError("Device discovery could not be verified.");}finally{lock.current=false;if(alive.current){setBusy(false);onBusy(false);}}
}
async function bind(){
if(!authority.current||lock.current||!selected.length)return;
const targets=rows.filter(d=>selected.includes(external(d)));
if(!targets.length||!window.confirm("Assign selected devices to this home?"))return;
lock.current=true;setBusy(true);onBusy(true);setError("");
try{if(!authority.current||window.localStorage.getItem("oyi_context_switching")==="1")throw Error("context changed");
await deviceService.assignDevices({devices:targets.map(d=>({external_id:external(d),vendor:d.vendor||d.adapter||"tuya",adapter:d.adapter||d.vendor||"tuya",name:d.name||d.type||"Device",type:d.type||d.category||"device",icon:d.icon,ip:d.ip,protocol:d.protocol,online:typeof d.online==="boolean"?d.online:undefined,metadata:d.metadata??d})),room:room.trim()||null});
if(alive.current&&authority.current)onDone();
}catch{if(alive.current)setError("Assignment could not be confirmed. Refresh the registry before retrying.");}finally{lock.current=false;if(alive.current){setBusy(false);onBusy(false);}}
}
return <section className="space-y-3 rounded-2xl border border-[var(--ois-line-100)] p-4"><h2 className="font-semibold">Add devices</h2><p className="text-xs text-[color:var(--ois-ink-550)]">Discover supported local devices or assign unassigned provider devices to this home.</p><div className="flex gap-2"><button disabled={busy||!ready} onClick={()=>void scan("nearby")} className="rounded-xl border border-[var(--ois-line-150)] p-2 text-sm">Scan nearby</button><button disabled={busy||!ready} onClick={()=>void scan("provider")} className="rounded-xl border border-[var(--ois-line-150)] p-2 text-sm">Provider devices</button></div><a href="/settings/connected-systems" className="text-xs text-[color:var(--ois-semantic-info)]">Manage connected providers</a>{error?<p role="alert" className="text-sm text-[color:var(--ois-semantic-warning)]">{error}</p>:null}{busy?<p className="text-xs">Working…</p>:null}{rows.map((d,i)=><label key={external(d)+":"+i} className="flex items-center gap-3 rounded-xl border border-[var(--ois-line-100)] p-3"><input type="checkbox" checked={selected.includes(external(d))} disabled={busy||!ready} onChange={e=>setSelected(old=>e.target.checked?[...new Set([...old,external(d)])]:old.filter(x=>x!==external(d)))}/><span>{d.name||"Device"}</span></label>)}<input placeholder="Room name (optional)" value={room} disabled={busy} onChange={e=>setRoom(e.target.value)} className="w-full rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] p-3 text-sm"/><button disabled={!selected.length||busy||!ready} onClick={()=>void bind()} className="rounded-full bg-white px-4 py-2 text-sm text-black disabled:opacity-40">Add selected devices</button></section>;
}
