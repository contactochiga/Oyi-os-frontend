"use client";

import Link from "next/link";
import {CircleHelp, ShieldCheck, Wrench, Bell, Plug, UserRound} from "lucide-react";
import AccountConversation from "@/app/components/AccountConversation";
import SettingsSidebar from "../SettingsSidebar";
import ConsumerShell from "@/app/components/ConsumerShell";
import {PhysicalWorkspaceChrome} from "@/app/components/ConsumerDesktopRail";
import useAuth from "@/hooks/useAuth";
import {CONSUMER_MODULES,visibleModules} from "@/lib/moduleRegistry";

export default function SupportPage(){
 const {user}=useAuth();
 const modules=visibleModules(user,CONSUMER_MODULES);
 const allowed=(key:string)=>Boolean(user)&&modules.some(m=>m.key===key);
 const destinations=[
 {label:"Maintenance",description:"Report an issue and review your existing requests.",href:"/maintenance",Icon:Wrench,show:allowed("maintenance")},
 {label:"Access & Security",description:"Review access points, visitors and authorized security information.",href:"/security",Icon:ShieldCheck,show:allowed("security")},
 {label:"Notifications",description:"Review alerts and recent activity.",href:"/notifications",Icon:Bell,show:allowed("activity")},
 {label:"Connected systems",description:"Check configured device integrations.",href:"/settings/connected-systems",Icon:Plug,show:allowed("devices")},
 {label:"Account",description:"Review your profile and account security.",href:"/settings",Icon:UserRound,show:Boolean(user)}
 ];
 return <PhysicalWorkspaceChrome view="Settings" sidebar={<SettingsSidebar active="support"/>}>
 <div className="oyi-security-shell"><ConsumerShell title="Settings" hideStrip backHref="/settings">
 <div className="oyi-living-page mx-auto w-full max-w-[760px] space-y-4 pb-8 lg:max-w-[860px]">
 <div className="hidden lg:block"><h1 className="text-[25px] font-semibold tracking-tight">Help &amp; Support</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Find the right place to resolve an issue.</p></div>
 <section className="rounded-[20px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-4"><div className="flex items-center gap-3"><CircleHelp className="text-sky-200" size={22}/><h2 className="text-base font-semibold">How can we help?</h2></div><p className="mt-2 text-sm leading-6 text-[color:var(--ois-ink-600)]">Use the relevant workspace to keep your request linked to the correct home and permissions.</p></section>
 <section className="divide-y divide-[var(--ois-line-100)] overflow-hidden rounded-[20px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-25)]">{destinations.filter(d=>d.show).map(({label,description,href,Icon})=><Link key={href} href={href} className="flex items-center gap-3 p-4 hover:bg-[var(--ois-wash-50)]"><Icon size={20} className="shrink-0 text-sky-200"/><span><strong className="block text-sm font-medium">{label}</strong><span className="mt-1 block text-xs text-[color:var(--ois-ink-550)]">{description}</span></span></Link>)}</section>
 </div></ConsumerShell><AccountConversation workspace="Settings · Help & Support"/></div></PhysicalWorkspaceChrome>;
}
