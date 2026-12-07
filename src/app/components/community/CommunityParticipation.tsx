"use client";
import OyiUserAvatar from "@/app/components/OyiUserAvatar";
import {useEffect,useRef,useState} from "react";
import API from "@/services/api";
type EventRecord={id:string;title:string;description:string;location:string;starts_at:string;ends_at:string;status:string;my_response?:string|null};
type Directory={estate_id:string;can_opt_in:boolean;profile:{display_name:string;visible:boolean;share_avatar?:boolean}|null;neighbours:{id:string;display_name:string;avatar_url?:string|null}[]};
type Events={estate_id:string;can_manage:boolean;can_rsvp:boolean;events:EventRecord[]};
const control="oyi-community-control text-[color:var(--ois-foreground)] rounded-lg border border-[var(--ois-line-150)] bg-[var(--ois-module-card)] px-3 py-2 text-sm disabled:opacity-40";
export default function CommunityParticipation({estateId,mode}:{estateId:string;mode:"events"|"neighbours"}){
 const [data,setData]=useState<Events|Directory|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [shareAvatar,setShareAvatar]=useState(false);
 const [name,setName]=useState(""),[title,setTitle]=useState(""),[location,setLocation]=useState(""),[description,setDescription]=useState(""),[starts,setStarts]=useState(""),[ends,setEnds]=useState("");
 const seq=useRef(0),locked=useRef(false);
 const base="/community/"+mode+"/"+encodeURIComponent(estateId);
 async function load(){
 const ticket=++seq.current;setLoading(true);setError("");
 try{const r=await API.get(base);if(ticket!==seq.current)return;if(r.data?.estate_id!==estateId)throw Error("Community scope unavailable");setData(r.data);if(mode==="neighbours"){setName(r.data.profile?.display_name||"");setShareAvatar(r.data.profile?.share_avatar===true);}}
 catch(e:any){if(ticket===seq.current){setData(null);setError(e?.response?.data?.error||"This community service is unavailable.");}}
 finally{if(ticket===seq.current)setLoading(false);}
 }
 useEffect(()=>{void load();return()=>{seq.current++;};},[estateId,mode]);
 async function write(action:()=>Promise<unknown>){
 if(locked.current||loading||!data)return;locked.current=true;setBusy(true);setError("");const ticket=seq.current;
 try{await action();if(ticket===seq.current)await load();}catch(e:any){if(ticket===seq.current)setError(e?.response?.data?.error||"Change could not be confirmed.");}finally{locked.current=false;setBusy(false);}
 }
 if(loading)return <p className="text-sm text-[color:var(--ois-ink-550)]">Loading {mode}…</p>;
 return <section className="oyi-community-participation space-y-3">
 {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
 {!data?<button className={control} onClick={()=>void load()}>Retry</button>:mode==="events"?<>
 {(data as Events).can_manage&&<form className="space-y-3 rounded-xl border border-[var(--ois-line-100)] p-4" onSubmit={e=>{e.preventDefault();if(!window.confirm("Publish this event to your building?"))return;void write(async()=>{await API.post(base,{title,location,description,starts_at:new Date(starts).toISOString(),ends_at:new Date(ends).toISOString()});setTitle("");setLocation("");setDescription("");setStarts("");setEnds("");});}}>
 <h2 className="font-medium">Create event</h2><input required maxLength={160} className={control+" w-full"} placeholder="Event title" value={title} onChange={e=>setTitle(e.target.value)}/><input required maxLength={240} className={control+" w-full"} placeholder="Location" value={location} onChange={e=>setLocation(e.target.value)}/><textarea className={control+" w-full"} placeholder="Description" value={description} onChange={e=>setDescription(e.target.value)}/><label className="block text-sm">Starts (local time)<input required type="datetime-local" className={control+" block w-full"} value={starts} onChange={e=>setStarts(e.target.value)}/></label><label className="block text-sm">Ends (local time)<input required type="datetime-local" className={control+" block w-full"} value={ends} onChange={e=>setEnds(e.target.value)}/></label><button disabled={busy} className={control}>Publish event</button></form>}
 {!(data as Events).events.length&&<p className="text-sm text-[color:var(--ois-ink-550)]">No events published.</p>}
 {(data as Events).events.map(event=><article key={event.id} className="space-y-2 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-4"><div className="flex justify-between gap-2"><h3 className="font-medium">{event.title}</h3><span className="text-xs text-[color:var(--ois-ink-600)]">{event.status==="cancelled"?"Cancelled":Date.parse(event.ends_at)<Date.now()?"Past event":"Published"}</span></div><p className="text-sm text-[color:var(--ois-ink-650)]">{new Date(event.starts_at).toLocaleString()} – {new Date(event.ends_at).toLocaleString()}</p><p className="text-sm">{event.location}</p><p className="whitespace-pre-wrap text-sm text-[color:var(--ois-ink-700)]">{event.description}</p>{event.status==="published"&&Date.parse(event.starts_at)>Date.now()&&<div className="flex flex-wrap gap-2">{(data as Events).can_rsvp&&["going","not_going"].map(response=><button type="button" key={response} aria-pressed={event.my_response===response} className={control+(event.my_response===response?" border-sky-400":"")} disabled={busy} onClick={()=>void write(()=>API.post(base+"/"+encodeURIComponent(event.id)+"/rsvp",{response}))}>{response==="going"?"Going":"Not going"}</button>)}{(data as Events).can_manage&&<button className={control} disabled={busy} onClick={()=>{if(window.confirm("Cancel this event for everyone?"))void write(()=>API.post(base+"/"+encodeURIComponent(event.id)+"/cancel"));}}>Cancel event</button>}</div>}</article>)}
 </>:<>
 <div className="space-y-2 rounded-xl border border-[var(--ois-line-100)] p-4"><h2 className="font-medium">Your directory profile</h2><p className="text-xs text-[color:var(--ois-ink-550)]">Optional. Your chosen display name is visible to building members. Share your account photo only if you choose.</p>{(data as Directory).can_opt_in&&<><input maxLength={80} className={control+" w-full"} value={name} onChange={e=>setName(e.target.value)} placeholder="Display name"/><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={shareAvatar} onChange={e=>setShareAvatar(e.target.checked)}/> Share my profile picture in the directory</label><button disabled={busy||!name.trim()} className={control} onClick={()=>void write(()=>API.put(base+"/profile",{visible:true,display_name:name.trim(),share_avatar:shareAvatar}))}>{(data as Directory).profile?.visible?"Update profile":"Join directory"}</button></>}{(data as Directory).profile?.visible&&<button disabled={busy} className={control} onClick={()=>void write(()=>API.put(base+"/profile",{visible:false}))}>Leave directory</button>}</div>
 {!(data as Directory).neighbours.length&&<p className="text-sm text-[color:var(--ois-ink-550)]">No opted-in neighbours yet.</p>}{(data as Directory).neighbours.map(person=><div key={person.id} className="flex items-center gap-3 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3"><OyiUserAvatar name={person.display_name} url={person.avatar_url}/><span className="text-sm">{person.display_name}</span></div>)}
 </>}
 </section>;
}
