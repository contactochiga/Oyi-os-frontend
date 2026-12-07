"use client";
import OyiUserAvatar from "@/app/components/OyiUserAvatar";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, UserPlus, ArrowLeft, Lightbulb, KeyRound, Camera, Users, MessageSquare, Wallet, ShieldCheck } from "lucide-react";
import useActiveContext from "@/hooks/useActiveContext";
import useAuth from "@/hooks/useAuth";
import { homeAccessService, type HomeAccessMember } from "@/services/homeAccessService";

const accessGroups=[{name:"Devices & Spaces",Icon:Lightbulb,keys:["devices.read","devices.control"]},{name:"Access Points",Icon:KeyRound,keys:[]},{name:"Cameras",Icon:Camera,keys:["cameras.view"]},{name:"Visitor Management",Icon:UserPlus,keys:["visitors.create","visitors.manage"]},{name:"Household Management",Icon:Users,keys:[]},{name:"Community",Icon:MessageSquare,keys:["community.read","community.write"]},{name:"Wallet & Utilities",Icon:Wallet,keys:["wallets.read","wallets.manage","services.read","services.pay"]}];
const permissionLabels:Record<string,string>={"devices.read":"View devices","devices.control":"Control devices","cameras.view":"View cameras","visitors.create":"Invite visitors","visitors.manage":"Manage visitor access","community.read":"View community","community.write":"Post and participate","wallets.read":"View wallet","wallets.manage":"Manage wallet","services.read":"View utilities","services.pay":"Pay utility bills"};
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
  async function mutate(action:(freshMember?:HomeAccessMember)=>Promise<unknown>,message:string){
    if(!manage||running.current)return;
    running.current=true;setBusy(true);setNotice("");
    try{const fresh=await homeAccessService.getHomeMemberships(homeId);if(!fresh.canManage){setCanManage(false);setNotice("Management permission is no longer available.");return;}if(selected&&!fresh.members.some(m=>m.id===selected&&m.home_id===homeId&&m.users?.id&&m.users.id!==user?.id&&m.role!=="owner")){setNotice("Member access could not be verified.");return;}if(window.localStorage.getItem("oyi_context_switching")==="1"){setNotice("Home is switching. Retry after it is verified.");return;}await action(fresh.members.find(m=>m.id===selected));setNotice(message);await load();}
    catch{setCanManage(false);setNotice("The membership change could not be confirmed. Refresh before retrying.");}
    finally{running.current=false;setBusy(false);}
  }
  const control="rounded-lg border border-[var(--ois-line-150)] bg-[var(--ois-module-card)] px-3 py-2 text-sm disabled:opacity-40";
  if(!ready)return <p className="text-sm text-[color:var(--ois-ink-550)]">Select an authorized home.</p>;
  return <div className="space-y-4">
    {error&&<p role="alert" className="text-sm text-[color:var(--ois-semantic-warning)]">{error}</p>}
    {notice&&<p role="status" className="text-sm text-[color:var(--ois-semantic-info)]">{notice}</p>}
    {member&&!loading&&!error?<section className="space-y-4 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-4">
      <button className={control} onClick={()=>setSelected(null)}><ArrowLeft size={14} className="inline"/> All members</button>
      <div className="flex items-center gap-3"><OyiUserAvatar name={name(member)} url={member.users?.id===user?.id ? (user?.avatar_url||user?.profile_image_url) : (member.users?.avatar_url||member.users?.profile_image_url)} className="h-12 w-12"/><div className="min-w-0 flex-1"><h2 className="text-xl font-medium">{name(member)}</h2><p className="text-xs text-[color:var(--ois-ink-550)] break-all">{member.users?.email} · {member.role||"Role unavailable"}</p></div><span className="rounded-full border border-[var(--ois-line-100)] px-3 py-1 text-xs">{member.status||"Unknown"}</span></div>
      <div className="border-t border-[var(--ois-line-100)] pt-3"><h3 className="text-sm font-medium">Access & permissions</h3><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Manage available household permissions. Changes are verified by the server.</p></div>
      <div className="divide-y divide-[var(--ois-line-100)]">{accessGroups.map(({name:label,Icon,keys})=><div key={label} className="flex items-start gap-3 py-3"><Icon size={17} className="mt-0.5 text-[color:var(--ois-semantic-info)]"/><div className="min-w-0 flex-1"><h4 className="text-sm font-medium">{label}</h4>{keys.map(key=>{const state=member.effective_permissions?.[key]||"unavailable";const editable=manage&&!busy&&member.users?.id!==user?.id&&member.role!=="owner"&&member.editable_permissions?.includes(key)&&state!=="unavailable";return <div key={key} className="mt-2 flex items-center gap-3 text-sm"><span className="flex-1 text-[color:var(--ois-ink-750)]">{permissionLabels[key]||"Access"}</span><span className="text-xs text-[color:var(--ois-ink-550)]">{state==="allowed"?"Allowed":state==="restricted"?"Restricted":"Unavailable"}</span><button type="button" role="switch" aria-label={permissionLabels[key]} aria-checked={state==="allowed"} disabled={!editable} onClick={()=>void mutate(async fresh=>{if(!fresh?.editable_permissions?.includes(key)||fresh.effective_permissions?.[key]!==state)throw new Error("Permission changed");await homeAccessService.updateHomeUser(member.id,{permissions:{...fresh.permissions,[key]:state!=="allowed"}});},"Permission updated.")} className={`relative h-5 w-9 rounded-full transition-colors disabled:opacity-40 ${state==="allowed"?"bg-sky-500":"bg-[var(--ois-wash-200)]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${state==="allowed"?"left-[18px]":"left-0.5"}`}/></button></div>})}{!keys.length?<p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">{label==="Household Management"&&member.users?.id===user?.id?(canManage?"Allowed":"Restricted"):"Unavailable"}</p>:null}</div></div>)}</div>
      {manage&&member.users?.id&&member.users.id!==user?.id&&member.role!=="owner"?<div className="flex flex-wrap gap-2">
        <select aria-label="Member role" value={member.role||"resident"} disabled={busy} className={control} onChange={e=>{const next=e.target.value;if(window.confirm("Change this member’s household role?"))void mutate(()=>homeAccessService.updateHomeUser(member.id,{role:next}),"Role update accepted.");}}><option value="admin">Administrator</option><option value="resident">Resident</option><option value="guest">Restricted member</option></select>
        <button className={control} disabled={busy} onClick={()=>{if(window.confirm("Change this member’s access status?"))void mutate(()=>homeAccessService.updateHomeUser(member.id,{status:member.status==="disabled"?"active":"disabled"}),"Status update accepted.");}}>{member.status==="disabled"?"Activate":"Suspend"}</button>
        <button className={control+" text-rose-200"} disabled={busy} onClick={()=>{if(window.confirm("Remove this member from the selected home?"))void mutate(()=>homeAccessService.removeHomeUser(member.id),"Removal accepted.");}}>Remove access</button>
      </div>:null}
    </section>:<>
      <div className="flex items-center justify-between"><h2 className="text-sm font-medium">Household</h2>{manage&&<button className={control} onClick={()=>setInvite(v=>!v)}><UserPlus size={15} className="inline"/> Invite member</button>}</div>
      {invite&&manage?<form className="space-y-3 rounded-xl border border-[var(--ois-line-100)] p-4" onSubmit={e=>{e.preventDefault();const address=email.trim();if(address&&window.confirm("Create this household invitation?"))void mutate(async()=>{await homeAccessService.inviteHomeUser(homeId,{email:address,role});setInvite(false);setEmail("");},"Invitation created.");}}><label className="block text-sm">Email address<input required type="email" className={control+" mt-1 block w-full"} value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="block text-sm">Household role<select className={control+" mt-1 block w-full"} value={role} onChange={e=>setRole(e.target.value)}><option value="resident">Resident</option><option value="admin">Administrator</option><option value="guest">Restricted member</option></select></label><button disabled={busy} className={control}>Create invitation</button></form>:null}
      <div className="grid grid-cols-3 gap-2">{[{label:"Members",value:members.length},{label:"Active",value:members.filter(m=>m.status==="active").length},{label:"Invited",value:members.filter(m=>["invited","pending"].includes(String(m.status))).length}].map(m=><div key={m.label} className="rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3"><div className="text-xl">{loading||error?"—":m.value}</div><div className="text-xs text-[color:var(--ois-ink-550)]">{m.label}</div></div>)}</div>
      <input aria-label="Search members" placeholder="Search household members" className={control+" w-full"} value={query} onChange={e=>setQuery(e.target.value)}/>
      {loading?<p className="text-sm text-[color:var(--ois-ink-550)]">Loading members…</p>:!error&&members.filter(m=>name(m).toLowerCase().includes(query.toLowerCase())).map(m=><button key={m.id} onClick={()=>setSelected(m.id)} className="flex w-full items-center gap-3 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3 text-left"><OyiUserAvatar name={name(m)} url={m.users?.id===user?.id ? (user?.avatar_url||user?.profile_image_url) : (m.users?.avatar_url||m.users?.profile_image_url)}/><span className="flex-1 text-sm">{name(m)}<small className="block text-[color:var(--ois-ink-500)]">{m.role||"Role unavailable"}</small></span><span className="text-xs text-[color:var(--ois-ink-600)]">{m.status||"Unknown"}</span><ChevronRight size={15}/></button>)}
      {!loading&&!error&&!members.length&&<p className="text-sm text-[color:var(--ois-ink-550)]">No household memberships returned.</p>}
    </>}
  </div>;
}
