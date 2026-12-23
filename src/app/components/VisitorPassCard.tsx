"use client";
import { useEffect, useRef, useState } from "react";
import { Copy, Share2, UserRound, CheckCircle2, Clock3, MessageSquare, Phone, RefreshCw } from "lucide-react";
import { securityDeskThreadHref } from "@/lib/securityDeskCommunication";
import { useRouter } from "next/navigation";
import { useSessionStore } from "@/store/useSessionStore";
import { visitorService, type VisitorAccess, type VisitorDetail, type SecurityDeskContact } from "@/services/visitorService";
import { canShareVisitorPass, effectiveVisitorStatus, explicitVisitorShareText, formatVisitorTime, sameVisitorScope, verifiedVisitorTimeline, visitorStatusLabel, type VisitorPassReference } from "@/lib/visitorPass";

export default function VisitorPassCard({reference,actor,compact=false,refreshKey=0,onDetail}:{reference:VisitorPassReference;actor:string;compact?:boolean;refreshKey?:number;onDetail?:(visitor:VisitorAccess)=>void}){
  const {estate_id,home_id,visitor_id}=reference;
  const router=useRouter();
  const deskFlight=useRef(false);
  const token=useSessionStore(s=>s.token);
  const [state,setState]=useState<{key:string;detail:VisitorDetail|null;status:"loading"|"fresh"|"error";reason?:string;checkedAt?:number}>({key:"",detail:null,status:"loading"});
  const [notice,setNotice]=useState("");
  const [now,setNow]=useState(Date.now);
  const key=JSON.stringify([actor,estate_id,home_id,visitor_id,token]);
  const current=useRef(key);current.current=key;
  const box=useRef<HTMLDivElement>(null);
  const refreshAction=useRef<()=>void>(()=>{});
  const detailCallback=useRef(onDetail);detailCallback.current=onDetail;
  const shareFlight=useRef(false);
  useEffect(()=>{
    setState({key,detail:null,status:"loading"});setNotice("");
    if(!actor||!token)return;
    let mounted=true,visible=true,flight:AbortController|null=null;
    const valid=()=>mounted&&current.current===key&&useSessionStore.getState().user?.id===actor&&useSessionStore.getState().token===token;
    const refresh=async()=>{
      if(!valid()||flight||document.hidden||!visible)return;
      const ctrl=new AbortController();flight=ctrl;
      try{
        const detail:VisitorDetail=await visitorService.getInfo(visitor_id,{signal:ctrl.signal,strict:true,scope:{estate_id,home_id}});
        if(!valid()||ctrl.signal.aborted)return;
        if(!detail?.visitor||detail.visitor.id!==visitor_id||detail.visitor.created_by!==actor||!sameVisitorScope(detail.visitor,{estate_id,home_id}))throw new Error("This pass is unavailable for your account.");
        setNow(Date.now());setState({key,detail,status:"fresh",checkedAt:Date.now()});detailCallback.current?.(detail.visitor);
      }catch(error){
        if(valid()&&!ctrl.signal.aborted)setState({key,detail:null,status:"error",reason:error instanceof Error?error.message:"Pass details unavailable."});
      }finally{if(flight===ctrl)flight=null;}
    };
    refreshAction.current=()=>void refresh();
    const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(entries=>{
      visible=entries.some(e=>e.isIntersecting);if(visible)void refresh();
    });
    if(box.current&&observer)observer.observe(box.current);
    void refresh();
    const focus=()=>void refresh();window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
    const interval=window.setInterval(()=>{setNow(Date.now());void refresh();},15000);
    return()=>{mounted=false;flight?.abort();observer?.disconnect();window.clearInterval(interval);window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);};
  },[key,actor,token,estate_id,home_id,visitor_id,refreshKey]);
  const detail=state.key===key&&state.status==="fresh"?state.detail:null;
  const v=detail?.visitor;
  const desks=detail?.security_contacts??(detail?.security_contact?[detail.security_contact]:[]);
  async function messageSecurity(desk:SecurityDeskContact){
    if(!desk?.can_message||deskFlight.current||current.current!==key||useSessionStore.getState().token!==token||useSessionStore.getState().user?.id!==actor)return;
    deskFlight.current=true;
    try{
      const result=await visitorService.openSecurityThread(visitor_id,desk.id,{estate_id,home_id});
      if(current.current!==key||useSessionStore.getState().token!==token||useSessionStore.getState().user?.id!==actor)return;
      const href=securityDeskThreadHref(result,{actor,deskId:desk.id,estate_id,home_id,visitorId:visitor_id});
      if(!href)throw new Error("Security conversation could not be verified.");
      router.push(href);
    }catch{if(current.current===key)setNotice("Security conversation unavailable. Please refresh and try again.");}finally{deskFlight.current=false;}
  }
  const status=v?effectiveVisitorStatus(v,now):"";
  const canShare=!!v&&canShareVisitorPass(v,actor,now)&&now-(state.checkedAt||0)<=30000;
  async function share(kind:"copy"|"invite"){
    if(!v||!canShare||shareFlight.current||current.current!==key||useSessionStore.getState().token!==token||useSessionStore.getState().user?.id!==actor)return;
    shareFlight.current=true;setNotice("");
    try{
      // This card is owner-fetched every 15 seconds while visible. Require a recent
      // read and check actual expiry at click time without losing iOS user activation.
      // The gate independently checks current server state and never trusts this UI.
      if(Date.now()-(state.checkedAt||0)>30000||!canShareVisitorPass(v,actor)){
        refreshAction.current();setNotice("Refreshing pass. Please tap share again.");return;
      }
      const text=kind==="copy"?v.access_code:explicitVisitorShareText(v);
      // Native share and clipboard are triggered only by the resident's explicit tap.
      if(kind==="invite"&&typeof navigator.share==="function"){
        try{await navigator.share({title:"Oyi visitor pass",text});return;}catch(error){if((error as Error)?.name==="AbortError")return;}
      }
      if(!navigator.clipboard?.writeText)throw new Error("Clipboard is unavailable. Select and copy the access code.");
      await navigator.clipboard.writeText(text);
      if(current.current===key)setNotice(kind==="copy"?"Code copied.":"Invitation copied. Paste it into a message to your visitor.");
    }catch(error){if(current.current===key)setNotice(error instanceof Error?error.message:"Could not share this pass.");}
    finally{shareFlight.current=false;}
  }
  const base="min-h-11 rounded-xl border border-[var(--ois-line-100)] px-3 text-xs font-medium";
  return <article aria-label="Visitor access pass" ref={box} className="min-w-0 w-full rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3 text-[color:var(--ois-foreground)]">
    {!v?<div role="status" className="space-y-2 text-xs text-[color:var(--ois-ink-600)]">{state.key===key&&state.status==="error"?state.reason:"Checking latest visitor pass…"}{state.status==="error"&&<button type="button" className={base+" block"} onClick={()=>refreshAction.current()}>Refresh pass</button>}</div>:<>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--ois-wash-100)]"><UserRound size={18}/></span><div className="min-w-0"><div className="text-xs text-[color:var(--ois-ink-600)]">Visitor access</div><h3 className="break-words text-sm font-semibold">{v.visitor_name}</h3></div></div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="rounded-full border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-2 py-1 text-xs">{visitorStatusLabel(status)}</span>
          {compact&&<button type="button" aria-label="Refresh status" title="Refresh status" className="grid size-10 place-items-center rounded-full text-[color:var(--ois-ink-600)]" onClick={()=>refreshAction.current()}><RefreshCw size={15}/></button>}
        </div>
      </div>
      <div className="mt-3 grid gap-2 text-xs"><p><span className="text-[color:var(--ois-ink-600)]">Created </span>{formatVisitorTime(v.created_at)}</p><p><span className="text-[color:var(--ois-ink-600)]">Valid until </span>{formatVisitorTime(v.expires_at)}</p>{!compact&&v.purpose&&<p className="break-words"><span className="text-[color:var(--ois-ink-600)]">Purpose </span>{v.purpose}</p>}</div>
      <ol aria-label="Visitor progress" className={compact?"mt-2 grid grid-cols-5 gap-1 border-t border-[var(--ois-line-100)] pt-2 text-[10px]":"mt-3 flex flex-wrap gap-2 border-t border-[var(--ois-line-100)] pt-3 text-xs"}>
        {["Created","Approved","Gate check","Entered","Exited"].map((label,i)=>{
          const verified=verifiedVisitorTimeline(detail?.timeline).some(e=>e.type==="verified");
          const approved=status==="approved"||verifiedVisitorTimeline(detail?.timeline).some(e=>e.type==="approved");
          const entered=status==="entered"||verifiedVisitorTimeline(detail?.timeline).some(e=>e.type==="entered");
          const completed=[true,approved,verified,entered,status==="exited"][i];
          return <li key={label} className={(compact?"flex min-w-0 flex-col items-center gap-1 text-center leading-tight ":"flex items-center gap-1 ")+(completed?"text-emerald-600":"text-[color:var(--ois-ink-600)]")}>
            {completed?<CheckCircle2 size={14}/>:<Clock3 size={14}/>} {label}
          </li>;
        })}
      </ol>
      {!compact&&verifiedVisitorTimeline(detail?.timeline).length>0&&<ol aria-label="Recorded visitor events" className="mt-2 space-y-1 text-xs">{verifiedVisitorTimeline(detail?.timeline).filter(event=>event.type!=="expires").map((event,index)=><li key={event.type+event.at+index}><span className="capitalize">{event.type==="verified"?"Code checked at gate":event.type==="expires"?"Scheduled expiry":event.type}</span> · {formatVisitorTime(event.at)}</li>)}</ol>}
      {!compact&&(detail?.timeline_complete===false||(!detail?.timeline_complete&&["approved","entered","exited","denied"].includes(status)&&!verifiedVisitorTimeline(detail?.timeline).some(e=>e.type===status)))&&<p className="mt-2 text-xs text-[color:var(--ois-ink-600)]">Some historical events could not be confirmed.</p>}
      {!compact&&["active","pending"].includes(status)&&<p className="mt-3 text-xs text-[color:var(--ois-ink-600)]">Security approval is still required. This is not confirmation of entry.</p>}
      {canShare&&<div className={compact?"mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--ois-wash-50)] p-2":"mt-3 space-y-2 rounded-xl bg-[var(--ois-wash-50)] p-3"}>
        <div className="min-w-0"><div className="text-xs text-[color:var(--ois-ink-600)]">Gate code</div><div className="select-all break-all font-mono text-lg font-semibold tracking-widest">{v.access_code}</div></div>
        <div className="flex flex-wrap gap-2"><button type="button" aria-label="Copy code" className={compact?"grid size-11 place-items-center rounded-full border border-[var(--ois-line-100)]":base+" inline-flex items-center gap-1"} onClick={()=>void share("copy")}><Copy size={15}/>{!compact&&" Copy code"}</button><button type="button" className={base+" inline-flex items-center gap-1 oyi-visitor-selected bg-[#254565] text-white"} onClick={()=>void share("invite")}><Share2 size={15}/> Share invitation</button></div>
      </div>}
      {!compact&&<div className="mt-3 flex flex-wrap gap-2"><button type="button" className={base} onClick={()=>refreshAction.current()}>Refresh status</button></div>}
      <div className="mt-3 space-y-2 border-t border-[var(--ois-line-100)] pt-3"><p className="text-xs font-medium">Security desk</p>{desks.length===0?<div className="flex items-center justify-between gap-2"><p className="text-xs text-[color:var(--ois-ink-600)]">No verified desk available.</p><div className="flex gap-2"><button type="button" aria-label="Message security (unavailable)" disabled className="grid size-11 place-items-center rounded-full border border-[var(--ois-line-100)] opacity-40"><MessageSquare size={18}/></button><button type="button" aria-label="Call security (unavailable)" disabled className="grid size-11 place-items-center rounded-full border border-[var(--ois-line-100)] opacity-40"><Phone size={18}/></button></div></div>:desks.map(desk=><div key={desk.id} className="flex items-center justify-between gap-2"><p className="min-w-0 truncate text-xs">{desk.name}</p><div className="flex gap-2"><button type="button" aria-label={"Message "+desk.name} disabled={!desk.can_message} onClick={()=>void messageSecurity(desk)} className="grid size-11 place-items-center rounded-full border border-[var(--ois-line-100)] disabled:opacity-40"><MessageSquare size={18}/></button><button type="button" aria-label={"Call "+desk.name+" (not yet available)"} title="Calling is not yet available" disabled className="grid size-11 place-items-center rounded-full border border-[var(--ois-line-100)] opacity-40"><Phone size={18}/></button></div></div>)}</div>
      {notice&&<p role="status" className="mt-2 text-xs">{notice}</p>}
    </>}
  </article>;
}
