"use client";
import {useEffect,useRef,useState} from "react";
import {readMaintenanceCard,type MaintenanceCardV1} from "oyi-interaction";
import API from "@/services/api";
type RefreshState={key:string;card:MaintenanceCardV1|null;state:"loading"|"fresh"|"stale"|"denied"};
export function exactMaintenanceSnapshot(payload:unknown,expected:Pick<MaintenanceCardV1,"request_id"|"estate_id"|"home_id">):MaintenanceCardV1|null {
 const raw=payload&&typeof payload==="object"?"card" in payload?payload.card:null:null;
 const card=readMaintenanceCard(raw);
 return card&&card.request_id===expected.request_id&&card.estate_id===expected.estate_id&&card.home_id===expected.home_id?card:null;
}
export function useLiveMaintenanceCard(snapshot:MaintenanceCardV1,enabled:boolean,actor:string|undefined|null,token:string|undefined|null,facility=false){
 const ref=useRef<HTMLDivElement>(null);
 const {request_id,estate_id,home_id,observed_at}=snapshot;
 const key=JSON.stringify([actor,estate_id,home_id,request_id]);
 const [state,setState]=useState<RefreshState>({key,card:null,state:"loading"});
 const latest=useRef({key,token,enabled});latest.current={key,token,enabled};
 useEffect(()=>{
  setState({key,card:null,state:"loading"});
  if(!enabled||!actor||!token)return;
  let mounted=true,onscreen=false,flight:AbortController|null=null;
  let lastChecked=Date.parse(observed_at);
  const valid=()=>mounted&&latest.current.enabled&&latest.current.key===key&&latest.current.token===token;
  const refresh=async()=>{
   if(!valid()||!onscreen||document.hidden||flight)return;
   const controller=new AbortController();flight=controller;
   try {
    const response=await API.get("/oyi/runtime/maintenance/"+encodeURIComponent(request_id)+"/card",{
      headers:{"X-Oyi-Estate-Id":estate_id,...(!facility?{"X-Oyi-Home-Id":home_id}:{})},
      signal:controller.signal,timeout:15000
    });
    if(!valid()||controller.signal.aborted)return;
    const card=exactMaintenanceSnapshot(response.data,{request_id,estate_id,home_id});
    if(!card){setState({key,card:null,state:"denied"});return;}
    const observed=Date.parse(card.observed_at);
    if(observed<lastChecked){setState(previous=>({key,card:previous.key===key?previous.card:null,state:"stale"}));return;}
    lastChecked=observed;setState({key,card,state:"fresh"});
   } catch(error) {
    if(!valid()||controller.signal.aborted)return;
    const status=(error as {response?:{status?:number}})?.response?.status;
    if(status===401||status===403||status===404)setState({key,card:null,state:"denied"});
    else setState(previous=>({key,card:previous.key===key?previous.card:null,state:"stale"}));
   } finally {if(flight===controller)flight=null;}
  };
  const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(entries=>{
   onscreen=entries.some(entry=>entry.isIntersecting);
   if(onscreen)void refresh();
  },{threshold:0});
  if(ref.current&&observer)observer.observe(ref.current);else{onscreen=true;void refresh();}
  const focus=()=>{if(!document.hidden)void refresh();};
  window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
  const timer=window.setInterval(()=>void refresh(),30000);
  return()=>{mounted=false;flight?.abort();observer?.disconnect();window.clearInterval(timer);window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);};
 },[key,actor,token,enabled,facility,request_id,estate_id,home_id,observed_at]);
 const current=state.key===key&&enabled?state:{key,card:null,state:"loading" as const};
 return {ref,card:current.card??snapshot,fresh:current.state==="fresh",denied:current.state==="denied",stale:current.state==="stale",loading:current.state==="loading"};
}
