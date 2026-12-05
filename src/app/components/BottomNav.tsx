"use client";
import {useState,useEffect} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {Home,LayoutGrid,ShieldCheck,Users,Wallet,Wrench,Ellipsis,Bell,MessageCircle,UserRound,Settings,LockKeyhole,MapPin,Plug,CircleHelp,Watch,Zap,X} from "lucide-react";
import {OyiOrb} from "oyi-interaction";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import {CONSUMER_MODULES,visibleModules} from "@/lib/moduleRegistry";
import {contextScopeKey,useNotificationStore} from "@/store/useNotificationStore";
import MessagesInboxButton from "./MessagesInboxButton";

export default function BottomNav(){
 const pathname=usePathname()||"/";
 const {user}=useAuth();
 const context=useActiveContext();
 const [more,setMore]=useState(false);
 useEffect(()=>setMore(false),[pathname,context.contextKey]);
 const modules=visibleModules(user,CONSUMER_MODULES);
 const href=(key:string)=>user?modules.find(m=>m.key===key)?.href:undefined;
 const scope=contextScopeKey({userId:user?.id||null,estateId:context.estate_id,homeId:context.home_id});
 const unread=useNotificationStore(s=>s.scopeKey===scope?s.unreadCount:0);
 const primary=[
 {label:"Home",href:href("intelligence"),Icon:Home,routes:["/ai","/home"]},
 {label:"Devices",href:href("devices")||href("rooms"),Icon:LayoutGrid,routes:["/devices","/spaces","/rooms","/room","/scenes"]},
 {label:"Access",href:href("security")||(href("visitors")?"/security?section=visitors":undefined),Icon:ShieldCheck,routes:["/security","/visitors","/cameras"]},
 {label:"Community",href:href("community"),Icon:Users,routes:["/community"]},
 {label:"Wallet",href:href("wallet"),Icon:Wallet,routes:["/wallet","/services","/utilities"]},
 {label:"Maintenance",href:href("maintenance"),Icon:Wrench,routes:["/maintenance"]}
 ].filter(item=>item.href);
 const extras=[
 {label:"Automation",href:href("automation"),Icon:Zap},
 {label:"Spaces",href:href("rooms"),Icon:LayoutGrid},
 {label:"Messages",href:href("messages"),Icon:MessageCircle},
 {label:"Notifications",href:href("activity")?"/notifications":undefined,Icon:Bell},
 {label:"Profile",href:user?"/profile":undefined,Icon:UserRound},
 {label:"Settings",href:user?"/settings":undefined,Icon:Settings},
 {label:"Account security",href:user?"/account":undefined,Icon:LockKeyhole},
 {label:"Proximity awareness",href:user?"/profile/proximity":undefined,Icon:MapPin},
 {label:"Connected systems",href:href("devices")?"/devices/integrations":undefined,Icon:Plug},
 {label:"Help & support",href:user?"/support":undefined,Icon:CircleHelp},
 {label:"Watch",href:href("watch"),Icon:Watch}
 ].filter(item=>item.href);
 const matches=(path:string)=>pathname===path||pathname.startsWith(path+"/");
 if(!user)return null;
 return <>
 <nav aria-label="Oyi navigation" className="fixed inset-y-0 left-0 z-[95] hidden w-[108px] flex-col items-center gap-2 border-r border-white/10 bg-[#101a27] px-2 py-4 md:flex lg:hidden">
 <OyiOrb size="identity" state="idle"/>
 {primary.map(({label,href,Icon,routes})=><Link key={label} href={href!} aria-current={routes.some(matches)?"page":undefined} className="flex w-full flex-col items-center gap-1 rounded-lg p-2 text-xs text-white/65 aria-[current=page]:bg-sky-400/15 aria-[current=page]:text-sky-200"><Icon size={20}/>{label}</Link>)}
 <button type="button" aria-expanded={more} onClick={()=>setMore(v=>!v)} className="mt-auto flex flex-col items-center gap-1 p-2 text-xs text-white/70"><Ellipsis size={22}/>More</button>
 </nav>
 <nav aria-label="Oyi navigation" className="fixed inset-x-0 bottom-0 z-[95] border-t border-white/10 bg-[#101a27] px-1 md:hidden" style={{paddingBottom:"calc(4px + var(--sab,0px))"}}>
 <div className="flex items-stretch justify-around gap-0.5">
 {primary.map(({label,href,Icon,routes})=><Link key={label} href={href!} aria-current={routes.some(matches)?"page":undefined} aria-label={label} className="relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-2 text-[9px] text-white/65 aria-[current=page]:bg-sky-400/10 aria-[current=page]:text-sky-200"><Icon size={19}/><span className="max-w-full truncate">{label==="Maintenance"?"Maint.":label}</span></Link>)}
 <button type="button" aria-expanded={more} aria-label="More modules" onClick={()=>setMore(v=>!v)} className="relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-2 text-[9px] text-white/65"><Ellipsis size={19}/><span>More</span>{unread>0?<span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-sky-300"/>:null}</button>
 </div></nav>
 {more?<div className="fixed inset-0 z-[110] bg-black/55 lg:hidden" onClick={()=>setMore(false)}><section role="dialog" aria-label="More modules" className="absolute inset-x-3 bottom-[calc(72px+var(--sab,0px))] max-h-[70dvh] overflow-auto rounded-2xl border border-white/10 bg-[#131e2b] p-3 shadow-2xl md:bottom-4 md:left-[116px] md:right-auto md:w-72" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")setMore(false);}}><div className="mb-2 flex items-center justify-between px-2"><h2 className="text-sm font-semibold">More</h2><button type="button" aria-label="Close menu" onClick={()=>setMore(false)}><X size={20}/></button></div>{extras.map(({label,href,Icon})=><Link key={label} href={href!} onClick={()=>setMore(false)} className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm hover:bg-white/5"><Icon size={18}/>{label}{label==="Notifications"&&unread>0?<span className="ml-auto text-xs text-sky-200">{unread}</span>:null}</Link>)}<div className="sr-only"><MessagesInboxButton/></div></section></div>:null}
 </>;
}
