"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, UserPlus, ArrowLeft } from "lucide-react";
import useActiveContext from "@/hooks/useActiveContext";
import useAuth from "@/hooks/useAuth";
import { homeAccessService, type HomeAccessMember } from "@/services/homeAccessService";

export default function HomeMembersWorkspace({homeId, estateId}:{homeId:string;estateId:string}) {
  const active=useActiveContext();
  const {user}=useAuth();
  const [members,setMembers]=useState<HomeAccessMember[]>([]);
  const [canManage,setCanManage]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [invite,setInvite]=useState(false);
  const [email,setEmail]=useState("");
  const [role,setRole]=useState("resident");
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const sequence=useRef(0);
  const running=useRef(false);
  const ready=Boolean(user?.id && active.ready && !active.switching && active.home_id===homeId && active.estate_id===estateId);
  const manage=ready && !loading && !error && canManage;
  const member=members.find(m=>m.id===selected && m.home_id===homeId);
  const name=(m:HomeAccessMember)=>m.users?.full_name||m.users?.username||m.users?.email||"Household member";
  async function load(){
    const ticket=++sequence.current;
    setLoading(true);setError("");setCanManage(false);
    try{
      const result=await homeAccessService.getHomeMemberships(homeId);
      if(ticket!==sequence.current)return;
      setMembers(result.members);setCanManage(result.canManage);
    }catch{if(ticket===sequence.current){setMembers([]);setError("Home members could not be loaded.");}}
    finally{if(ticket===sequence.current)setLoading(false);}
  }
  useEffect(()=>{if(ready)void load();else{setMembers([]);setSelected(null);setCanManage(false);}return()=>{sequence.current++;};},[ready,homeId,estateId,user?.id]);
  async function mutate(action:()=>Promise<unknown>,message:string){
    if(!manage||running.current)return;
    running.current=true;setBusy(true);setNotice("");
    try{const fresh=await homeAccessService.getHomeMemberships(homeId);if(!fresh.canManage){setCanManage(false);setNotice("Management permission is no longer available.");return;}if(selected&&!fresh.members.some(m=>m.id===selected&&m.home_id===homeId&&m.users?.id&&m.users.id!==user?.id&&m.role!=="owner")){setNotice("Member access could not be verified.");return;}if(window.localStorage.getItem("oyi_context_switching")==="1"){setNotice("Home is switching. Retry after it is verified.");return;}await action();setNotice(message);await load();}
    catch{setCanManage(false);setNotice("The membership change could not be confirmed. Refresh before retrying.");}
    finally{running.current=false;setBusy(false);}
  }
  const control="rounded-lg border border-white/15 bg-[#142231] px-3 py-2 text-sm disabled:opacity-40";
  if(!ready)return <p className="text-sm text-white/55">Select an authorized home.</p>;
  return <div className="space-y-4">
    {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
    {notice&&<p role="status" className="text-sm text-sky-200">{notice}</p>}
    {member&&!loading&&!error?<section className="space-y-4 rounded-xl border border-white/10 bg-[#142231] p-4">
      <button className={control} onClick={()=>setSelected(null)}><ArrowLeft size={14} className="inline"/> All members</button>
      <h2 className="text-xl font-medium">{name(member)}</h2><p className="text-sm text-white/55">{member.users?.email} · {member.role||"Role unavailable"} · {member.status||"Status unavailable"}</p>
      <h3 className="text-sm font-medium">Reported permissions</h3>
      {member.permissions&&Object.keys(member.permissions).length?<dl className="space-y-2">{Object.entries(member.permissions).map(([key,value])=><div key={key} className="flex justify-between gap-3 text-sm"><dt>{key}</dt><dd className="text-white/60">{typeof value==="boolean"?(value?"Granted":"Not granted"):"See role policy"}</dd></div>)}</dl>:<p className="text-xs text-white/55">No explicit permission overrides returned. Effective permissions require backend verification.</p>}
      {manage&&member.users?.id&&member.users.id!==user?.id&&member.role!=="owner"?<div className="flex flex-wrap gap-2">
        <select aria-label="Member role" value={member.role||"resident"} disabled={busy} className={control} onChange={e=>{const next=e.target.value;if(window.confirm("Change this member’s household role?"))void mutate(()=>homeAccessService.updateHomeUser(member.id,{role:next}),"Role update accepted.");}}><option value="admin">Administrator</option><option value="resident">Resident</option><option value="guest">Restricted member</option></select>
        <button className={control} disabled={busy} onClick={()=>{if(window.confirm("Change this member’s access status?"))void mutate(()=>homeAccessService.updateHomeUser(member.id,{status:member.status==="disabled"?"active":"disabled"}),"Status update accepted.");}}>{member.status==="disabled"?"Activate":"Suspend"}</button>
        <button className={control+" text-rose-200"} disabled={busy} onClick={()=>{if(window.confirm("Remove this member from the selected home?"))void mutate(()=>homeAccessService.removeHomeUser(member.id),"Removal accepted.");}}>Remove access</button>
      </div>:null}
    </section>:<>
      <div className="flex items-center justify-between"><h2 className="text-sm font-medium">Household</h2>{manage&&<button className={control} onClick={()=>setInvite(v=>!v)}><UserPlus size={15} className="inline"/> Invite member</button>}</div>
      {invite&&manage?<form className="space-y-3 rounded-xl border border-white/10 p-4" onSubmit={e=>{e.preventDefault();const address=email.trim();if(address&&window.confirm("Create this household invitation?"))void mutate(async()=>{await homeAccessService.inviteHomeUser(homeId,{email:address,role});setInvite(false);setEmail("");},"Invitation created.");}}><label className="block text-sm">Email address<input required type="email" className={control+" mt-1 block w-full"} value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="block text-sm">Household role<select className={control+" mt-1 block w-full"} value={role} onChange={e=>setRole(e.target.value)}><option value="resident">Resident</option><option value="admin">Administrator</option><option value="guest">Restricted member</option></select></label><button disabled={busy} className={control}>Create invitation</button></form>:null}
      <div className="grid grid-cols-3 gap-2">{[{label:"Members",value:members.length},{label:"Active",value:members.filter(m=>m.status==="active").length},{label:"Invited",value:members.filter(m=>["invited","pending"].includes(String(m.status))).length}].map(m=><div key={m.label} className="rounded-xl border border-white/10 bg-[#142231] p-3"><div className="text-xl">{loading||error?"—":m.value}</div><div className="text-xs text-white/55">{m.label}</div></div>)}</div>
      <input aria-label="Search members" placeholder="Search household members" className={control+" w-full"} value={query} onChange={e=>setQuery(e.target.value)}/>
      {loading?<p className="text-sm text-white/55">Loading members…</p>:!error&&members.filter(m=>name(m).toLowerCase().includes(query.toLowerCase())).map(m=><button key={m.id} onClick={()=>setSelected(m.id)} className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-[#142231] p-3 text-left"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-900/50 text-xs">{name(m).slice(0,2).toUpperCase()}</span><span className="flex-1 text-sm">{name(m)}<small className="block text-white/50">{m.role||"Role unavailable"}</small></span><span className="text-xs text-white/60">{m.status||"Unknown"}</span><ChevronRight size={15}/></button>)}
      {!loading&&!error&&!members.length&&<p className="text-sm text-white/55">No household memberships returned.</p>}
    </>}
  </div>;
}
