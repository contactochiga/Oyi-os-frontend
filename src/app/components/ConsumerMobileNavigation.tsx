"use client";
import {useEffect,useState,useRef} from "react";
import {createPortal} from "react-dom";
import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {Home,LayoutGrid,ShieldCheck,Users,Wallet,Wrench,Zap,Watch,Menu,X,Ellipsis,ChevronDown,Plus,Bell,Settings} from "lucide-react";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import {CONSUMER_MODULES,visibleModules} from "@/lib/moduleRegistry";
import {contextScopeKey,useNotificationStore} from "@/store/useNotificationStore";
import {oyiService,type OyiThread} from "@/services/oyiService";
import MessagesInboxButton from "./MessagesInboxButton";
import UnreadBadge from "./UnreadBadge";
import OyiUserAvatar from "./OyiUserAvatar";
import "./consumer-mobile.css";

const DEFAULT_SHORTCUTS=["devices","access"];
const preferenceKey=(actor:string)=>"oyi:mobile-shortcuts:"+actor;
const preferenceEvent="oyi:mobile-shortcuts-changed";
function useMobileShortcuts(actor:string){
 const [saved,setSaved]=useState<{actor:string;keys:string[]}>({actor:"",keys:DEFAULT_SHORTCUTS});
 useEffect(()=>{
  const read=()=>{let keys=DEFAULT_SHORTCUTS;try{const parsed=JSON.parse(localStorage.getItem(preferenceKey(actor))||"null");if(Array.isArray(parsed)&&parsed.length===2&&parsed.every(v=>typeof v==="string")&&parsed[0]!==parsed[1])keys=parsed;}catch{}setSaved({actor,keys});};
  if(!actor)return;read();window.addEventListener(preferenceEvent,read);window.addEventListener("storage",read);return()=>{window.removeEventListener(preferenceEvent,read);window.removeEventListener("storage",read);};
 },[actor]);
 return saved.actor===actor?saved.keys:DEFAULT_SHORTCUTS;
}
function mobileModules(user:ReturnType<typeof useAuth>["user"]){
 const modules=visibleModules(user,CONSUMER_MODULES);
 const href=(key:string)=>user?modules.find(m=>m.key===key)?.href:undefined;
 return [
 {key:"home",label:"Home",href:href("intelligence"),Icon:Home},
 {key:"devices",label:"Devices",href:href("devices")||href("rooms"),Icon:LayoutGrid},
 {key:"access",label:"Access",href:href("security")||href("visitors"),Icon:ShieldCheck},
 {key:"community",label:"Community",href:href("community"),Icon:Users},
 {key:"wallet",label:"Wallet",href:href("wallet"),Icon:Wallet},
 {key:"maintenance",label:"Maintenance",href:href("maintenance"),Icon:Wrench},
 {key:"automation",label:"Automation",href:href("automation"),Icon:Zap},
 {key:"watch",label:"Watch",href:href("watch"),Icon:Watch}
 ].filter(m=>Boolean(m.href));
}
export function MobileShortcutSettings(){
 const {user}=useAuth();const context=useActiveContext();const actor=String(user?.id||"");
 const saved=useMobileShortcuts(actor);const modules=mobileModules(user).filter(m=>m.key!=="home");
 const [error,setError]=useState("");
 function change(index:number,key:string){
  if(!actor||!context.ready||!modules.some(m=>m.key===key))return;
  const next=[...saved];const other=next.indexOf(key);if(other>=0)next[other]=next[index];next[index]=key;
  try{localStorage.setItem(preferenceKey(actor),JSON.stringify(next));window.dispatchEvent(new Event(preferenceEvent));setError("");}catch{setError("Could not save shortcuts on this device.");}
 }
 return <section className="oyi-mobile-only oyi-mobile-shortcut-settings"><h3>Mobile shortcuts</h3><p>Home stays fixed. Choose the other two shortcuts in order. Saved for this account on this device.</p>{[0,1].map(i=><label key={i}>Shortcut {i+1}<select aria-label={"Mobile shortcut "+(i+1)} value={modules.some(m=>m.key===saved[i])?saved[i]:""} disabled={!actor||!context.ready||context.switching} onChange={e=>change(i,e.target.value)}><option value="" disabled>Unavailable</option>{modules.map(m=><option key={m.key} value={m.key}>{m.label}</option>)}</select></label>)}{error?<p role="alert">{error}</p>:null}</section>;
}
export function MobileHeaderActions(){
 const {user}=useAuth();const ctx=useActiveContext();const modules=visibleModules(user,CONSUMER_MODULES);const scope=contextScopeKey({userId:user?.id||null,estateId:ctx.estate_id,homeId:ctx.home_id});const unread=useNotificationStore(s=>s.scopeKey===scope?s.unreadCount:0);
 return <div className="oyi-mobile-header-actions">{user&&modules.some(m=>m.key==="messages")?<div className="oyi-mobile-action"><MessagesInboxButton/></div>:null}{user&&modules.some(m=>m.key==="activity")?<Link className="oyi-mobile-action" href="/notifications" aria-label="Notifications and activity"><Bell size={20}/><UnreadBadge count={unread} kind="notifications"/></Link>:null}</div>;
}
export function MobileDrawer({open,onClose,onNew,onThread,blocked=false}:{open:boolean;onClose:()=>void;onNew?:()=>void;onThread?:(id:string)=>void;blocked?:boolean}){
 const {user,token,ready:authReady}=useAuth();const ctx=useActiveContext();const path=usePathname();const router=useRouter();
 const actor=String(user?.id||"");const saved=useMobileShortcuts(actor);
 const modules=mobileModules(user);const shortcuts=modules.filter(m=>m.key==="home").concat(saved.flatMap(key=>modules.filter(m=>m.key===key&&key!=="home")));
 const rest=modules.filter(m=>!shortcuts.some(s=>s.key===m.key));
 const [more,setMore]=useState(false);const [rows,setRows]=useState<OyiThread[]>([]);const [rowScope,setRowScope]=useState("");const [loading,setLoading]=useState(false);const [error,setError]=useState(false);
 const scope=ctx.ready&&actor&&token?JSON.stringify([actor,token,ctx.contextKey]):"";const current=useRef(scope);current.current=scope;
 const closeRef=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;setMore(false);closeRef.current?.focus();},[open]);
 useEffect(()=>{if(!open||!scope){setRows([]);setLoading(false);return;}let alive=true;setRows([]);setLoading(true);setError(false);void oyiService.listThreads({surface:"consumer",estate_id:ctx.estate_id,home_id:ctx.home_id,limit:24}).then(result=>{if(!alive||current.current!==scope)return;setRowScope(scope);setRows((result.threads||[]).filter(t=>t.surface==="consumer"&&t.estate_id===ctx.estate_id&&t.home_id===ctx.home_id).sort((a,b)=>Date.parse(b.updated_at||b.created_at||"")-Date.parse(a.updated_at||a.created_at||"")));}).catch(()=>{if(alive&&current.current===scope)setError(true);}).finally(()=>{if(alive&&current.current===scope)setLoading(false);});return()=>{alive=false;};},[open,scope,ctx.estate_id,ctx.home_id]);
 if(!open||typeof document==="undefined")return null;
 const signedIn=Boolean(actor&&token);
 const name=String(user?.full_name||user?.username||user?.email||"Resident");
 const navigateThread=(id:string)=>{if(blocked||!scope)return;onClose();if(onThread)onThread(id);else router.push("/ai?threadId="+encodeURIComponent(id));};
 const newThread=()=>{if(blocked||!scope)return;onClose();if(onNew)onNew();else router.push("/ai");};
 const link=(m:ReturnType<typeof mobileModules>[number])=><Link key={m.key} href={m.href!} onClick={onClose} aria-current={path===m.href?"page":undefined}><m.Icon size={19}/><span>{m.label}</span></Link>;
 return createPortal(<div className="oyi-mobile-drawer-backdrop" onClick={onClose}><aside role="dialog" aria-modal="true" aria-label="Consumer navigation" className="oyi-mobile-drawer" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")onClose();if(e.key==="Tab"){const items=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input,select")).filter(el=>el.getClientRects().length);if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items[items.length-1]?.focus();}else if(!e.shiftKey&&document.activeElement===items[items.length-1]){e.preventDefault();items[0]?.focus();}}}}>
 <div className="oyi-mobile-drawer-top"><strong>Oyi</strong><button ref={closeRef} type="button" aria-label="Close navigation" onClick={onClose}><X size={21}/></button></div>
 {!signedIn ? <div className="oyi-mobile-drawer-scroll oyi-mobile-drawer-guest">
   {authReady ? <><p>Sign in to see your home, modules, and conversations.</p><Link href="/auth/login?next=%2Fai" onClick={onClose}>Sign in to Oyi</Link></> : <p role="status">Restoring your session…</p>}
 </div> : <><div className="oyi-mobile-drawer-scroll"><nav aria-label="Consumer modules">{shortcuts.map(link)}{rest.length?<><div id="oyi-mobile-more-modules" hidden={!more}>{rest.map(link)}</div><button type="button" aria-expanded={more} aria-controls="oyi-mobile-more-modules" onClick={()=>setMore(v=>!v)}><Ellipsis size={19}/><span>{more?"Less":"More"}</span><ChevronDown size={16} className={more?"rotate-180":""}/></button></>:null}</nav>
 <div className="oyi-mobile-conversation-heading"><h2>Conversations</h2><button type="button" disabled={blocked||!scope} onClick={newThread}><Plus size={16}/>New conversation</button></div>
 <div className="oyi-mobile-recent">{loading?<p>Loading conversations…</p>:error?<p>Conversations unavailable.</p>:rowScope!==scope||!rows.length?<p>No recent conversations.</p>:rows.map(t=><button type="button" key={t.id} disabled={blocked||!scope} onClick={()=>navigateThread(t.id)}>{t.title||"Oyi conversation"}</button>)}</div></div>
 <Link href="/settings" onClick={onClose} className="oyi-mobile-account"><OyiUserAvatar name={name} url={user?.avatar_url||user?.profile_image_url} className="h-10 w-10"/><span><strong>{name}</strong><small>Settings</small></span><Settings size={19}/></Link></>}</aside></div>,document.body);
}
export default function ConsumerMobileHeader({title}:{title:string}){
 const [open,setOpen]=useState(false);const trigger=useRef<HTMLButtonElement>(null);const pathname=usePathname();useEffect(()=>setOpen(false),[pathname]);
 return <div className="oyi-mobile-only oyi-mobile-header"><button ref={trigger} type="button" aria-label="Open navigation" aria-expanded={open} onClick={()=>setOpen(true)}><Menu size={22}/></button><strong>{title}</strong><MobileHeaderActions/><MobileDrawer open={open} onClose={()=>{setOpen(false);trigger.current?.focus();}}/></div>;
}
