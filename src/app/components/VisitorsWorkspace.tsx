"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import ConsumerShell from "@/app/components/ConsumerShell";
import VisitorPassCard from "./VisitorPassCard";
import {visitorService,type VisitorAccess} from "@/services/visitorService";
import {useSessionStore} from "@/store/useSessionStore";
import {hasPermission} from "@/lib/oyiFoundation";
import {effectiveVisitorStatus,formatVisitorTime,isVisitorActive,isVisitorPending,sameVisitorScope,validateVisitorCreateDraft,VISITOR_DURATION_HOURS,VISITOR_NAME_MAX,VISITOR_PURPOSE_MAX,visitorStatusLabel} from "@/lib/visitorPass";
import {UserPlus,RefreshCw,ChevronRight,UserRound} from "lucide-react";

type Props={embedded?:boolean;homeId?:string;estateId?:string;onVisitorSelected?:(id:string|null)=>void;onCreated?:()=>void};
const control="min-h-11 w-full min-w-0 rounded-xl border border-[var(--ois-line-150)] bg-[var(--ois-settings-control)] px-3 py-2 text-sm text-[color:var(--ois-foreground)] focus-visible:outline focus-visible:outline-2";
const secondary="min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--ois-line-100)] px-3 py-2 text-xs font-medium";
const primary=secondary+" oyi-visitor-selected bg-[#254565] text-white disabled:opacity-40";
export default function VisitorsWorkspace({embedded=false,homeId,estateId,onVisitorSelected,onCreated}:Props){
  const user=useSessionStore(s=>s.user),token=useSessionStore(s=>s.token);
  const actor=user?.id;
  const ready=Boolean(actor&&token&&homeId&&estateId);
  const allowed=ready&&hasPermission(user,"visitors.create");
  const key=JSON.stringify([actor,token,homeId,estateId]);
  const scopeRef=useRef(key);scopeRef.current=key;
  const scope={home_id:homeId||"",estate_id:estateId||""};
  const mounted=useRef(false);
  const [name,setName]=useState(""),[phone,setPhone]=useState(""),[purpose,setPurpose]=useState("");
  const [expiry,setExpiry]=useState(6);
  const [formOpen,setFormOpen]=useState(false),[creating,setCreating]=useState(false);
  const form=useRef<HTMLFormElement>(null),nameField=useRef<HTMLInputElement>(null),inFlight=useRef(false);
  const [formError,setFormError]=useState("");
  const [state,setState]=useState<{key:string;items:VisitorAccess[];error?:string;loading:boolean}>({key,items:[],loading:true});
  const [selected,setSelected]=useState<string|null>(null),[refreshKey,setRefreshKey]=useState(0);
  const [notice,setNotice]=useState("");
  const [now,setNow]=useState(Date.now);
  const [tab,setTab]=useState<"all"|"pending"|"active">("all");
  const listFlight=useRef(false);
  const latestDetails=useRef(new Map<string,{row:VisitorAccess;checkedAt:number}>());
  const load=useRef<()=>void>(()=>{});
  const items=useMemo(()=>state.key===key?state.items:[],[state,key]);
  const validScope=()=>mounted.current&&scopeRef.current===key&&useSessionStore.getState().token===token&&useSessionStore.getState().user?.id===actor;
  useEffect(()=>{
    mounted.current=true;setState({key,items:[],loading:true});setSelected(null);setNotice("");setFormOpen(false);setName("");setPhone("");setPurpose("");setFormError("");
    let disposed=false;listFlight.current=false;latestDetails.current.clear();
    const refresh=async()=>{
      if(!ready||disposed||document.hidden||listFlight.current)return;
      listFlight.current=true;const startedAt=Date.now();
      try{
        const list=await visitorService.listMine({strict:true,scope});
        if(!disposed&&validScope())setState({key,items:list.filter(row=>row.created_by===actor&&sameVisitorScope(row,scope)).map(row=>{const detail=latestDetails.current.get(row.id);return {...(detail&&detail.checkedAt>=startedAt?detail.row:row),access_code:null};}),loading:false});
      }catch(error){if(!disposed&&validScope())setState({key,items:[],loading:false,error:error instanceof Error?error.message:"Visitor records unavailable."});}
      finally{if(!disposed)listFlight.current=false;}
    };
    load.current=()=>void refresh();void refresh();
    const focus=()=>void refresh();window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
    const timer=window.setInterval(()=>{setNow(Date.now());void refresh();},15000);
    return()=>{mounted.current=false;disposed=true;window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);window.clearInterval(timer);};
    // scope is captured by key; a context change clears the form, result and pending reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,ready]);
  useEffect(()=>{if(formOpen){form.current?.scrollIntoView({block:"nearest",behavior:"smooth"});nameField.current?.focus({preventScroll:true});}},[formOpen]);
  const consumed=useRef("");
  useEffect(()=>{
    if(!ready||state.key!==key)return;
    const id=new URLSearchParams(window.location.search).get("visitorId");
    if(id&&items.some(v=>v.id===id)&&consumed.current!==key+id){consumed.current=key+id;setSelected(id);onVisitorSelected?.(id);}
  },[items,key,ready,state.key,onVisitorSelected]);
  const pending=useMemo(()=>items.filter(v=>isVisitorPending(v,now)),[items,now]);
  const active=useMemo(()=>items.filter(v=>isVisitorActive(v,now)),[items,now]);
  const visible=(tab==="pending"?pending:tab==="active"?active:items).slice().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
  const selectedItem=items.find(v=>v.id===selected);
  function observedDetail(row:VisitorAccess){
    if(!validScope()||row.created_by!==actor||!sameVisitorScope(row,scope))return;
    const safe={...row,access_code:null};latestDetails.current.set(row.id,{row:safe,checkedAt:Date.now()});
    setState(previous=>previous.key===key?{...previous,items:previous.items.map(item=>item.id===safe.id?safe:item)}:previous);
  }
  const draft=validateVisitorCreateDraft({name,phone,purpose,expires_hours:expiry,navigation_mode:"code"});
  const draftValid=draft.ok;
  async function submit(e:React.FormEvent){
    e.preventDefault();if(!allowed||inFlight.current||!validScope())return;
    if(!draft.ok){setFormError(draft.error);return;}
    inFlight.current=true;setCreating(true);setFormError("");setNotice("");
    try{
      const result=await visitorService.create({...scope,...draft.payload});
      if(!validScope())return;
      if(result?.error){setFormError(result.error);return;}
      const v:VisitorAccess|undefined=result?.visitor;
      if(result?.ok!==true||!v?.id||v.created_by!==actor||!sameVisitorScope(v,scope)){
        setFormError("Creation could not be confirmed for this home. Refresh the pass list before trying again.");return;
      }
      // Keep the created row only for identity and list presentation; never show its code
      // until the owner-scoped detail endpoint confirms the pass.
      setState(previous=>({key,loading:false,items:[{...v,access_code:null},...(previous.key===key?previous.items.filter(item=>item.id!==v.id):[])]}));
      setFormOpen(false);setSelected(v.id);setRefreshKey(n=>n+1);setTab("all");setName("");setPhone("");setPurpose("");setNotice("Visitor pass created. Check its status and share the code.");onVisitorSelected?.(v.id);onCreated?.();load.current();
    }catch{if(validScope())setFormError("Creation outcome is unknown. Refresh your visitors before retrying.");}
    finally{inFlight.current=false;if(validScope())setCreating(false);}
  }
  const add=allowed?<button type="button" className={primary} onClick={()=>{setFormOpen(v=>!v);setFormError("");}}><UserPlus size={16}/>{formOpen?"Close form":"Add visitor"}</button>:null;
  const content= <div className="oyi-living-page min-w-0 space-y-3 pb-6">
    {!ready?<p role="status" className="text-sm">Select an authorized home to manage visitors.</p>:<>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="text-base font-semibold">Visitor access</h2><p className="mt-1 text-xs text-[color:var(--ois-ink-600)]">Create and track temporary passes for this home.</p></div>
        <div className="flex flex-wrap gap-2">{add}<button type="button" className={secondary} onClick={()=>{load.current();setRefreshKey(n=>n+1)}}><RefreshCw size={15}/> Refresh</button></div>
      </header>
      {formOpen&&allowed&&<form ref={form} onSubmit={submit} aria-label="Create visitor pass" className="min-w-0 scroll-mt-16 space-y-3 rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3">
        <h3 className="text-sm font-semibold">Create visitor pass</h3>
        <label className="block text-xs">Visitor name <span aria-hidden="true">*</span><input ref={nameField} required maxLength={VISITOR_NAME_MAX} aria-invalid={!!name&&!draft.ok&&draft.field==="name"} value={name} onChange={e=>setName(e.target.value)} autoComplete="off" placeholder="Visitor full name" className={control+" mt-1"} disabled={creating}/></label>
        <label className="block text-xs">Visitor phone <span aria-hidden="true">*</span><input type="tel" required aria-invalid={!!phone&&!draft.ok&&draft.field==="phone"} value={phone} onChange={e=>setPhone(e.target.value)} placeholder="e.g. +234..." className={control+" mt-1"} disabled={creating}/><span className="mt-1 block text-[color:var(--ois-ink-600)]">Enter 7 to 15 digits, with optional + country code. Spaces, brackets and hyphens are accepted.</span></label>
        <label className="block text-xs">Purpose (optional)<input maxLength={VISITOR_PURPOSE_MAX} aria-invalid={!!purpose&&!draft.ok&&draft.field==="purpose"} value={purpose} onChange={e=>setPurpose(e.target.value)} placeholder="e.g. Personal visit" className={control+" mt-1"} disabled={creating}/></label>
        <label className="block text-xs">Valid for<select value={expiry} onChange={e=>setExpiry(Number(e.target.value))} className={control+" mt-1"} disabled={creating}>{VISITOR_DURATION_HOURS.map(n=><option key={n} value={n}>{n} {n===1?"hour":"hours"}</option>)}</select></label>
        <p className="text-xs text-[color:var(--ois-ink-600)]">You’ll receive a gate code to share. Gate approval is required. A verified navigation link is not available.</p>
        {!draft.ok&&!formError&&(name||phone||purpose)&&<p aria-live="polite" className="text-xs text-[color:var(--ois-ink-600)]">{draft.error}</p>}
        {formError&&<p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-200">{formError}</p>}
        <div className="flex flex-wrap gap-2"><button type="button" disabled={creating} className={secondary+" flex-1"} onClick={()=>setFormOpen(false)}>Cancel</button><button type="submit" className={primary+" flex-1"} disabled={!draftValid||creating}>{creating?"Creating…":"Create pass"}</button></div>
      </form>}
      {notice&&<p role="status" className="text-xs text-[color:var(--ois-ink-700)]">{notice}</p>}
      {selected&&actor&&(!state.error||selectedItem)&&<section className="space-y-2"><div className="flex justify-end"><button type="button" className={secondary} onClick={()=>{setSelected(null);onVisitorSelected?.(null)}}>Close pass</button></div><VisitorPassCard key={selected} reference={{...scope,visitor_id:selected}} actor={actor} refreshKey={refreshKey} onDetail={observedDetail}/></section>}
      <div className="grid grid-cols-3 gap-2">
        {[{label:"All passes",value:items.length,id:"all"},{label:"Pending",value:pending.length,id:"pending"},{label:"Active",value:active.length,id:"active"}].map(metric=><button key={metric.id} type="button" aria-pressed={tab===metric.id} onClick={()=>setTab(metric.id as typeof tab)} className={"min-h-16 min-w-0 rounded-xl border border-[var(--ois-line-100)] p-2 text-left "+(tab===metric.id?"oyi-visitor-selected bg-[#254565] text-white":"bg-[var(--ois-module-card)]")}><span className="block text-lg font-semibold">{state.loading||state.error?"—":metric.value}</span><span className="block text-xs">{metric.label}</span></button>)}
      </div>
      {state.error?<p role="alert" className="text-sm text-red-200">{state.error}</p>:state.loading?<p role="status" className="text-xs">Loading visitors…</p>:visible.length===0?<p className="rounded-xl border border-[var(--ois-line-100)] p-3 text-sm text-[color:var(--ois-ink-600)]">No {tab==="all"?"":tab+" "}visitor passes.</p>:<div className={embedded?"grid gap-2":"grid gap-2 lg:grid-cols-2"}>
        {visible.slice(0,50).map(v=><button type="button" key={v.id} onClick={()=>{setSelected(v.id);setRefreshKey(n=>n+1);onVisitorSelected?.(v.id)}} className="min-h-16 min-w-0 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3 text-left transition hover:bg-[var(--ois-module-card-raised)]">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--ois-wash-100)]"><UserRound size={16}/></span><span className="min-w-0 break-words text-sm font-semibold">{v.visitor_name}</span></div><span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--ois-line-100)] px-2 py-1 text-[11px]">{visitorStatusLabel(effectiveVisitorStatus(v,now))}</span></div>
          <div className="mt-2 flex justify-between gap-2 text-xs text-[color:var(--ois-ink-600)]"><span className="min-w-0 break-words">{v.purpose||"Visitor pass"} · Valid until {formatVisitorTime(v.expires_at)}</span><ChevronRight size={16} className="shrink-0"/></div>
        </button>)}
      </div>}
    </>}
  </div>;
  return embedded?content:<ConsumerShell title="Visitor access" hideStrip wide>{content}</ConsumerShell>;
}
