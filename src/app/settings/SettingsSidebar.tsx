"use client";
import Link from "next/link";
import { User, Home, ShieldCheck, Bell, MapPin, Plug, Settings, HelpCircle, LayoutDashboard, LogOut } from "lucide-react";
const sections = [
  {key:"overview",label:"Overview",href:"/settings",Icon:LayoutDashboard},
  {key:"personal",label:"Account",href:"/settings?section=personal",Icon:User},
  {key:"access",label:"Home & Household",href:"/settings?section=household",Icon:Home},
  {key:"security",label:"Privacy & Security",href:"/settings?section=security",Icon:ShieldCheck},
  {key:"notifications",label:"Notifications",href:"/settings?section=notifications",Icon:Bell},
  {key:"proximity",label:"Proximity Awareness",href:"/settings/proximity",Icon:MapPin},
  {key:"devices",label:"Devices & Spaces",href:"/settings/devices",Icon:Plug},
  {key:"integrations",label:"Connected Systems",href:"/settings/connected-systems",Icon:Plug},
  {key:"preferences",label:"System Preferences",href:"/settings?section=preferences",Icon:Settings},
  {key:"support",label:"Help & Support",href:"/settings/support",Icon:HelpCircle},
] as const;
export default function SettingsSidebar({active,onSelect,onLogout}:{active:string;onSelect?:(key:string)=>void;onLogout?:()=>void}){
return <nav aria-label="Settings sections">{sections.map(({key,label,href,Icon})=>onSelect?<button key={key} type="button" className="oyi-security-section-link flex items-center gap-2" aria-current={active===key?"page":undefined} onClick={()=>onSelect(key)}><Icon size={16}/>{label}</button>:<Link key={key} href={href} className="oyi-security-section-link flex items-center gap-2" aria-current={active===key?"page":undefined}><Icon size={16}/>{label}</Link>)}{onLogout?<button type="button" className="oyi-security-section-link flex items-center gap-2" onClick={onLogout}><LogOut size={16}/>Log out</button>:null}</nav>;
}
