"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
export default function LegacyPage(){
 const router=useRouter();
 useEffect(()=>{
  const incoming=new URLSearchParams(window.location.search);
  const params=new URLSearchParams();
  const value=incoming.get("roomId");
  if(value&&value.trim()&&value.length<=128)params.set("roomId",value);
  router.replace("/spaces"+(params.size?"?"+params.toString():""));
 },[router]);
 return <div role="status" className="p-6 text-sm text-white/60">Opening workspace…</div>;
}
