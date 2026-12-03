"use client";

import {useEffect,useRef,useState,type RefObject} from "react";
import {RefreshCw,Star} from "lucide-react";

/** Opt-in gesture for the actual scrolling surface. Native non-passive move
 * handler prevents browser refresh only after a downward pull at its top. */
export function useOyiPullToRefresh(ref:RefObject<HTMLDivElement|null>,onRefresh?:()=>Promise<void>,disabled=false){
 const latest=useRef(onRefresh);latest.current=onRefresh;
 const locked=useRef(false);
 const [distance,setDistance]=useState(0),[refreshing,setRefreshing]=useState(false);
 async function refresh(){
   if(locked.current||disabled||!latest.current)return;
   locked.current=true;setRefreshing(true);setDistance(0);
   try{await latest.current();}finally{locked.current=false;setRefreshing(false);}
 }
 useEffect(()=>{
   const node=ref.current;if(!node||disabled||!latest.current)return;
   let startX=0,startY=0,pull=0,tracking=false;
   const reset=()=>{tracking=false;pull=0;setDistance(0)};
   const start=(e:TouchEvent)=>{reset();if(locked.current||node.scrollTop>1||e.touches.length!==1)return;
     if((e.target as HTMLElement)?.closest("input,textarea,select,button,a,[role=dialog]"))return;
     startX=e.touches[0].clientX;startY=e.touches[0].clientY;tracking=true;};
   const move=(e:TouchEvent)=>{if(!tracking||e.touches.length!==1)return;const dy=e.touches[0].clientY-startY,dx=e.touches[0].clientX-startX;
     if(dy<0||Math.abs(dx)>Math.max(12,dy)||node.scrollTop>1){reset();return;}if(dy<8)return;
     if(e.cancelable)e.preventDefault();pull=Math.min(100,dy*.55);setDistance(pull);};
   const end=()=>{const ready=tracking&&pull>=64;reset();if(ready)void refresh().catch(()=>{});};
   node.addEventListener("touchstart",start,{passive:true});node.addEventListener("touchmove",move,{passive:false});node.addEventListener("touchend",end);node.addEventListener("touchcancel",reset);
   return()=>{node.removeEventListener("touchstart",start);node.removeEventListener("touchmove",move);node.removeEventListener("touchend",end);node.removeEventListener("touchcancel",reset);};
 // latest holds the current callback without resetting an in-flight gesture.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[ref,disabled,Boolean(onRefresh)]);
 return {distance,refreshing,refresh};
}

export function OyiRefreshIndicator({distance,refreshing}:{distance:number;refreshing:boolean}){
 if(!distance&&!refreshing)return null;
 return <div role="status" className="flex items-center justify-center overflow-hidden text-sky-300" style={{height:refreshing?40:distance*.65}}><span className="relative grid h-8 w-8 place-items-center"><svg className="absolute inset-0" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" opacity=".15"/><circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${Math.min(distance/64,1)*82} 82`} transform="rotate(-90 16 16)"/></svg><RefreshCw size={15} className={refreshing?"animate-spin":""} style={refreshing?undefined:{transform:`rotate(${distance*4}deg)`}}/></span><span className="sr-only">{refreshing?"Refreshing":distance>=64?"Release to refresh":"Pull to refresh"}</span></div>;
}

export function OyiStarRating({value,onChange,disabled=false}:{value:number;onChange:(value:number)=>void;disabled?:boolean}){
 return <fieldset disabled={disabled} className="space-y-2"><legend className="w-full text-center text-xs text-white/70">How was your service?</legend><div className="flex justify-center gap-2">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-label={n+" out of 5 stars"} aria-pressed={value===n} onClick={()=>onChange(value===n?0:n)} className="rounded-lg p-1.5 transition hover:bg-white/5 focus-visible:outline focus-visible:outline-sky-300"><Star size={25} className={n<=value?"fill-amber-300 text-amber-300":"text-white/35"}/></button>)}</div><p aria-live="polite" className="text-center text-[11px] text-white/50">{["Rating optional","Poor","Fair","Good","Very good","Excellent"][value]}</p></fieldset>;
}
