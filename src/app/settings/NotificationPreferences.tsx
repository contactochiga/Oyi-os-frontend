"use client";
import { useEffect, useRef, useState } from "react";
import API from "@/services/api";
type Preference = {category:string;push_enabled:boolean;in_app_enabled:boolean;critical_only:boolean;digest_mode:boolean;cooldown_minutes:number;quiet_hours:Record<string,unknown>};
const labels:Record<string,string>={security:"Security",visitors:"Visitors",maintenance:"Maintenance",services:"Services",wallet:"Wallet",proximity:"Proximity",devices:"Devices",automation:"Automation",community:"Community",intelligence:"Oyi intelligence",messages:"Messages"};
export default function NotificationPreferences(){
  const [items,setItems]=useState<Preference[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState<string|null>(null);
  const lock=useRef(false);
  const alive=useRef(true);
  useEffect(()=>{
    alive.current=true;
    void API.get("/notifications/preferences").then(({data})=>{
      if(!alive.current)return;
      if(!Array.isArray(data?.items))throw new Error("invalid preferences");
      setItems(data.items);
    }).catch(()=>{if(alive.current)setError("Notification preferences are temporarily unavailable.");}).finally(()=>{if(alive.current)setLoading(false);});
    return()=>{alive.current=false;};
  },[]);
  async function toggle(item:Preference,field:"push_enabled"|"in_app_enabled"|"critical_only"|"digest_mode"){
    if(lock.current)return;
    lock.current=true;setBusy(item.category);setError("");
    try{
      const {data}=await API.patch("/notifications/preferences/"+encodeURIComponent(item.category),{[field]:!item[field]});
      if(!alive.current)return;
      if(data?.ok!==true||data?.item?.category!==item.category||data.item[field]!==!item[field])throw new Error("unconfirmed");
      setItems(old=>old.map(row=>row.category===item.category?data.item:row));
    }catch{if(alive.current)setError("Unable to save preference. Your previous setting is retained.");}
    finally{lock.current=false;if(alive.current)setBusy(null);}
  }
  return <section className="space-y-3">
    <p className="text-xs leading-5 text-[color:var(--ois-ink-550)]">Delivery preferences apply to your account across homes. Some routine events remain in Activity according to Oyi’s delivery policy.</p>
    {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
    {loading&&<p className="text-sm text-[color:var(--ois-ink-500)]">Loading preferences…</p>}
    {items.map(item=><article key={item.category} className="space-y-3 rounded-[20px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-25)] p-4">
      <div className="text-sm font-semibold">{labels[item.category]||item.category}</div>
      {(["in_app_enabled","push_enabled","critical_only","digest_mode"] as const).map(field=><div key={field} className="flex items-center justify-between text-sm text-[color:var(--ois-ink-700)]">
        <span>{field==="push_enabled"?"Allow push":field==="in_app_enabled"?"In-app notifications":field==="critical_only"?"Critical only":"Digest mode"}</span>
        <button type="button" role="switch" aria-label={(labels[item.category]||item.category)+" "+field} aria-checked={item[field]} disabled={busy!==null} onClick={()=>void toggle(item,field)} className={`relative h-6 w-11 rounded-full transition disabled:opacity-50 ${item[field]?"bg-sky-500":"bg-[var(--ois-wash-150)]"}`}><span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${item[field]?"left-6":"left-1"}`}/></button>
      </div>)}
      {item.critical_only||item.digest_mode?<p className="text-xs text-[color:var(--ois-ink-450)]">{item.critical_only?"Critical-only policy. ":""}{item.digest_mode?"Digest preference enabled.":""}</p>:null}
    </article>)}
  </section>;
}
