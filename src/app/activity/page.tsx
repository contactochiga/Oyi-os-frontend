"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
export default function LegacyPage(){
 const router=useRouter();
 useEffect(()=>{
  const incoming=new URLSearchParams(window.location.search);
  const params=new URLSearchParams({"view":"activity"});
  const value=incoming.get("filter");
  if(value==="attention"||value==="alerts")params.set("filter","attention");
  router.replace("/notifications"+(params.size?"?"+params.toString():""));
 },[router]);
 return <div role="status" className="p-6 text-sm text-white/60">Opening workspace…</div>;
}
