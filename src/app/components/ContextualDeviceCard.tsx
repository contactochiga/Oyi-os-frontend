"use client";
import { useEffect, useRef, useState } from "react";
import { AirVent, Lightbulb, Tv, SlidersHorizontal, ChevronRight, Minus, Plus, RefreshCw } from "lucide-react";
import { deviceService, type DeviceRuntimeSummary } from "@/services/deviceService";

type Scope = { homeId: string; estateId: string };
type Props = Scope & { deviceId: string; disabled: boolean; onOpen: () => void; onRequest: (text: string) => void };

// Only an explicit canonical device identity can produce a card. Do not
// extract IDs from prose, guessed names, or unrelated result-set entries.
export function contextualDeviceId(message: { resolved_turn?: Record<string, any>; execution?: Record<string, any> }, scope: Scope): string | null {
  const target = message.execution?.action?.target || message.resolved_turn?.target;
  if (!target || !["device","device_channel"].includes(target.object_type) ||
      target.home_id !== scope.homeId || target.estate_id !== scope.estateId) return null;
  const id = target.canonical_id;
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

export default function ContextualDeviceCard({ deviceId, homeId, estateId, disabled, onOpen, onRequest }: Props) {
  const scopeKey = JSON.stringify([homeId,estateId,deviceId]);
  const current = useRef(scopeKey); current.current = scopeKey;
  const [snapshot,setSnapshot] = useState<{key:string;row:DeviceRuntimeSummary|null;loading:boolean}>({key:"",row:null,loading:true});
  const [refresh,setRefresh] = useState(0);
  const [sending,setSending]=useState(false);
  const [feedback,setFeedback]=useState("");
  const commandLock=useRef(false);
  useEffect(()=>{
    let cancelled=false, inFlight=false;
    const load=async()=>{
      if(inFlight||document.visibilityState!=="visible")return;
      inFlight=true;
      try {
        const rows=await deviceService.getRuntimeDevices(homeId,{force:true});
        const matches=rows.filter(row=>row.device_id===deviceId&&row.home_id===homeId&&row.estate_id===estateId);
        if(!cancelled&&current.current===scopeKey)setSnapshot({key:scopeKey,row:matches.length===1?matches[0]:null,loading:false});
      } catch {
        if(!cancelled&&current.current===scopeKey)setSnapshot({key:scopeKey,row:null,loading:false});
      } finally {inFlight=false;}
    };
    void load();
    const timer=window.setInterval(load,15000);
    window.addEventListener("focus",load);
    document.addEventListener("visibilitychange",load);
    return()=>{cancelled=true;window.clearInterval(timer);window.removeEventListener("focus",load);document.removeEventListener("visibilitychange",load)};
  },[scopeKey,homeId,estateId,deviceId,refresh]);
  const row=snapshot.key===scopeKey?snapshot.row:null;
  if(!row)return null;
  const p=row.canonical_presentation||row.presentation;
  const state=row.canonical_state||row.canonicalState;
  const online=p?.availability==="online";
  const live=online&&p?.primaryState?.confidence==="live"&&row.stale!==true;
  const name=String(row.name||"Device");
  const family=String(row.device_family||row.category||row.type||"").toLowerCase();
  const climate=/air.condition|climate|^ac$|hvac/.test(family);
  const tv=/television|^tv$|entertainment/.test(family);
  const Icon=climate?AirVent:tv?Tv:Lightbulb;
  const channels=(row.channel_definitions||[]).filter(c=>/^switch(?:_\d+)?$/.test(c.code)&&c.controllable===true);
  const actions=new Set((p?.executableActions||state?.executableActions||[]).map(String));
  const powerAllowed=actions.has("power")||actions.has("switch")||actions.has("turn_on")&&actions.has("turn_off");
  // Controls submit a normal governed conversational request, never bypass
  // approval or optimistically change the physical state. Exact device and
  // channel remain the responsibility of the canonical backend resolver.
  const request=(text:string)=>{if(!disabled&&current.current===scopeKey&&live)onRequest(text)};
  const reading=p?.primaryState;
  // Use a reported SETPOINT, never ambient temperature as the requested setting.
  const rawSetpoint=row.normalized_state?.temperature_setpoint ?? row.state?.temp_set ?? row.state?.temperature_setpoint;
  const candidate=typeof rawSetpoint==="number"?rawSetpoint:NaN;
  const setpoint=Number.isFinite(candidate)&&candidate>=16&&candidate<=30?candidate:null;
  const canAdjust=climate&&actions.has("temperature")&&setpoint!==null;
  const power=typeof row.normalized_state?.power==="boolean"?row.normalized_state.power:null;
  // Manual control taps use the exact same authorized endpoint and IR
  // transport as DevicesClient. Natural-language commands remain governed
  // by the conversation workflow. Never turn an acknowledgement into state.
  async function sendClimate(command:Record<string,unknown>){
    if(disabled||!live||commandLock.current||current.current!==scopeKey)return;
    commandLock.current=true;setSending(true);setFeedback("Sending…");
    try{
      const now=Date.now();
      const result=await deviceService.commandDevice(deviceId,{type:"ac_remote",...command},{
        idempotencyKey:scopeKey+":ac:"+now+":"+crypto.randomUUID(),
        tapSequence:now,clientTapTimestamp:now,commandTransport:"ir"
      });
      if(current.current!==scopeKey)return;
      setFeedback(result.ok===false||result.accepted===false||/failed|rejected|denied|error/i.test(String(result.final_status||result.status||""))?"Command was not accepted.":"Command sent. Physical state not yet verified.");
      setRefresh(n=>n+1);
    }catch{if(current.current===scopeKey)setFeedback("Command could not be completed.");}
    finally{commandLock.current=false;setSending(false);}
  }
  return <section className="oyi-context-device" aria-label={name+" controls"}>
    <header><Icon size={20}/><div><strong>{name}</strong><small>{live?"Current reported state":p?.availability==="offline"?"Offline":"State not verified"}</small></div><button type="button" aria-label="Refresh device state" onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={15}/></button></header>
    {live&&reading?.label?<p className="oyi-context-device-reading">{reading.label}</p>:null}
    {!climate&&!tv&&powerAllowed?channels.map(c=><div className="oyi-context-device-channel" key={c.code}><span>{c.name||"Channel "+c.index}<small>{live&&typeof c.state==="boolean"?(c.state?"On":"Off"):"Unknown"}</small></span><button type="button" disabled={disabled||!live||typeof c.state!=="boolean"} onClick={()=>request("Turn "+(c.state?"off":"on")+" "+name+(c.code==="switch"?"":" channel "+c.index))}>{c.state?"Turn off":"Turn on"}</button></div>):null}
    {climate?<div className="oyi-context-climate">
      {powerAllowed&&power!==null?<button type="button" disabled={disabled||sending||!live} onClick={()=>void sendClimate({power:!power})}>{power?"Turn off":"Turn on"}</button>:null}
      {canAdjust&&setpoint!==null?<div className="oyi-context-temperature"><button type="button" aria-label="Decrease set temperature" disabled={disabled||sending||!live||setpoint<=16} onClick={()=>void sendClimate({temperature:Math.max(16,setpoint-1)})}><Minus size={18}/></button><div><strong>{live?setpoint+"°C":"—"}</strong><small>Set temperature</small></div><button type="button" aria-label="Increase set temperature" disabled={disabled||sending||!live||setpoint>=30} onClick={()=>void sendClimate({temperature:Math.min(30,setpoint+1)})}><Plus size={18}/></button></div>:<p className="oyi-context-device-note">Set temperature unavailable. Open the full device interface.</p>}
      {feedback?<small role="status">{feedback}</small>:null}
    </div>:null}
    <button className="oyi-context-device-open" type="button" disabled={disabled} onClick={onOpen}><SlidersHorizontal size={17}/><span>View device<small>Full controls, configuration and activity</small></span><ChevronRight size={16}/></button>
  </section>
}
