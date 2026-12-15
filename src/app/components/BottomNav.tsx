"use client";
import {useState,useEffect} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {Home,LayoutGrid,ShieldCheck,Users,Wallet,Wrench,Ellipsis,Bell,MessageCircle,UserRound,Settings,LockKeyhole,MapPin,Plug,CircleHelp,Watch,Zap,X} from "lucide-react";
import {OyiOrb} from "oyi-interaction";
import {consumerMoreModules} from "./ConsumerMoreMenu";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import {CONSUMER_MODULES,visibleModules} from "@/lib/moduleRegistry";
import {contextScopeKey,useNotificationStore} from "@/store/useNotificationStore";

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
 const extras=[...consumerMoreModules(href),
 {label:"Messages",href:href("messages"),Icon:MessageCircle},
 {label:"Notifications",href:href("activity")?"/notifications":undefined,Icon:Bell},
 {label:"Settings",href:user?"/settings":undefined,Icon:Settings}
 ].filter(item=>item.href);
 const matches=(path:string)=>pathname===path||pathname.startsWith(path+"/");
 if(!user)return null;
 return <>
 <nav aria-label="Oyi navigation" className="fixed inset-y-0 left-0 z-[95] hidden w-[108px] flex-col items-center gap-2 border-r border-[var(--ois-line-100)] bg-[var(--ois-workspace-rail)] px-2 py-4 lg:flex">
 <OyiOrb size="identity" state="idle"/>
 {primary.map(({label,href,Icon,routes})=><Link key={label} href={href!} aria-current={routes.some(matches)?"page":undefined} className="flex w-full flex-col items-center gap-1 rounded-lg p-2 text-xs text-[color:var(--ois-ink-650)] aria-[current=page]:bg-sky-400/15 aria-[current=page]:text-sky-200"><Icon size={20}/>{label}</Link>)}
 <button type="button" aria-expanded={more} onClick={()=>setMore(v=>!v)} className="mt-auto flex flex-col items-center gap-1 p-2 text-xs text-[color:var(--ois-ink-700)]"><Ellipsis size={22}/>More</button>
 </nav>
 {more?<div className="fixed inset-0 z-[110] bg-black/55 hidden lg:block" onClick={()=>setMore(false)}><section role="dialog" aria-label="More modules" className="absolute inset-x-3 bottom-[calc(72px+var(--sab,0px))] max-h-[70dvh] overflow-auto rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-workspace-sidebar)] p-3 shadow-2xl lg:bottom-4 lg:left-[116px] lg:right-auto lg:w-72" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")setMore(false);}}><div className="mb-2 flex items-center justify-between px-2"><h2 className="text-sm font-semibold">More</h2><button type="button" aria-label="Close menu" onClick={()=>setMore(false)}><X size={20}/></button></div>{extras.map(({label,href,Icon})=><Link key={label} href={href!} onClick={()=>setMore(false)} className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm hover:bg-[var(--ois-wash-50)]"><Icon size={18}/>{label}{label==="Notifications"&&unread>0?<span className="ml-auto text-xs text-sky-200">{unread}</span>:null}</Link>)}</section></div>:null}
 </>;
}
