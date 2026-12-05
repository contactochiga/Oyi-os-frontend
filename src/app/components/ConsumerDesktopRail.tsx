"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Home, LayoutGrid, ShieldCheck, Users, Wallet, Ellipsis, Menu, UserRound, Settings, Plug, CircleHelp, LogOut, Bell, ChevronDown, Building2, Check, Wrench, LockKeyhole } from "lucide-react";
import { OyiOrb } from "oyi-interaction";
import "oyi-interaction/styles.css";
import "./consumer-desktop.css";
import useAuth from "@/hooks/useAuth";
import useActiveContext, { type AvailableHomeContext } from "@/hooks/useActiveContext";
import { CONSUMER_MODULES, visibleModules } from "@/lib/moduleRegistry";
import { contextScopeKey, useNotificationStore } from "@/store/useNotificationStore";
import MessagesInboxButton from "./MessagesInboxButton";

export function ConsumerDesktopRail({ active, collapsed, onToggle, toggleLabel = "Toggle workspace sidebar" }: { active: string; collapsed: boolean; onToggle: () => void; toggleLabel?: string }) {
  const { user, logout } = useAuth();
  const [failedAvatar,setFailedAvatar]=useState("");
  const [confirmLogout,setConfirmLogout]=useState(false);
  const name=String(user?.full_name || user?.username || user?.email || "Resident").trim();
  const words=name.split(/\s+/).filter(Boolean);
  const initials=(words.length>1?words[0][0]+words[words.length-1][0]:name.slice(0,2)).toUpperCase();
  const avatar=String(user?.avatar_url || user?.profile_image_url || "").trim();
  const modules = visibleModules(user, CONSUMER_MODULES);
  const href = (key: string) => modules.find(m => m.key === key)?.href;
  const primary = [
    { label: "Home", href: href("intelligence"), Icon: Home },
    { label: "Devices", href: href("devices") || href("rooms"), Icon: LayoutGrid },
    { label: "Access", href: href("security") || href("visitors"), Icon: ShieldCheck },
    { label: "Community", href: href("community"), Icon: Users },
    { label: "Wallet", href: href("wallet"), Icon: Wallet },
    { label: "Maintenance", href: href("maintenance"), Icon: Wrench },
  ];
  // Reserved for future capabilities.
  const more: Array<[string, string | undefined]> = [["Automation", href("automation")],["Watch",href("watch")]].filter(item => Boolean(item[1])) as Array<[string, string | undefined]>;
  return <nav className="oyi-desktop-rail" aria-label="Primary navigation">
    <span className="oyi-reference-identity"><OyiOrb size="identity" state="idle" /></span>
    <button type="button" className="oyi-icon-button" aria-label={toggleLabel} title={toggleLabel} aria-expanded={!collapsed} onClick={onToggle}><Menu size={20}/></button>
    <div className="oyi-desktop-primary">
      {primary.map(({label, href, Icon}) => href ? <Link key={label} href={href} className="oyi-desktop-nav-link" aria-label={label} title={label} aria-current={active === label ? "page" : undefined}><Icon size={20}/></Link> : null)}
      <details className="oyi-desktop-menu oyi-desktop-more" onToggle={e => { const menu = e.currentTarget; if (menu.open) { const panel = menu.querySelector<HTMLElement>(".oyi-desktop-menu-items"); if (panel) { const rect = menu.getBoundingClientRect(); const height = Math.min(panel.scrollHeight + 2, window.innerHeight - 16); const top = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)); panel.style.top = top + "px"; panel.style.maxHeight = Math.max(0, window.innerHeight - top - 8) + "px"; } } }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }} onKeyDown={e => { if (e.key === "Escape") { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}>
        <summary className="oyi-desktop-nav-link" aria-label="More modules" title="More"><Ellipsis size={20}/></summary>
        <div className="oyi-desktop-menu-items">{more.length === 0 ? <span className="block px-3 py-2 text-xs text-white/50">No additional modules</span> : null}{more.map(([label, url]) => url ? <Link key={label} href={url} aria-current={active===label?"page":undefined} onClick={e => { const menu = e.currentTarget.closest("details"); if (menu) menu.open = false; }}>{label}</Link> : null)}</div>
      </details>
    </div>
    {user ? <details className="oyi-desktop-menu oyi-desktop-account" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) {e.currentTarget.open=false;setConfirmLogout(false);} }} onKeyDown={e => { if(e.key==="Escape"){e.currentTarget.open=false;setConfirmLogout(false);e.currentTarget.querySelector("summary")?.focus();} }}>
      <summary className="oyi-desktop-nav-link" title="Account and settings" aria-label="Account and settings"><span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-sky-200/30 bg-[#203b5d] text-[11px] font-semibold text-sky-100">{initials}{avatar&&failedAvatar!==avatar?<img src={avatar} alt="" className="absolute inset-0 h-full w-full object-cover" onError={()=>setFailedAvatar(avatar)}/>:null}</span></summary>
      <div className="oyi-desktop-menu-items min-w-[220px]">
        <div className="border-b border-white/10 px-3 py-2"><p className="truncate text-sm font-semibold text-white">{name}</p><p className="text-xs text-white/50">My account</p></div>
        <Link href="/profile"><UserRound size={15}/> My profile</Link>
        <Link href="/settings"><Settings size={15}/> Settings</Link>
        <Link href="/account"><LockKeyhole size={15}/> Account security</Link>
        {href("devices")?<Link href="/devices/integrations"><Plug size={15}/> Connected systems</Link>:null}
        {href("maintenance")?<Link href="/support"><CircleHelp size={15}/> Help &amp; support</Link>:null}
        <div className="border-t border-white/10 p-2">{confirmLogout?<div className="space-y-2"><p className="text-xs text-white/70">Log out of Oyi?</p><div className="flex gap-2"><button type="button" className="rounded-lg bg-white/10 px-2 py-2 text-xs" onClick={()=>setConfirmLogout(false)}>Cancel</button><button type="button" className="rounded-lg bg-red-500/15 px-2 py-2 text-xs text-red-200" onClick={()=>logout()}>Log out</button></div></div>:<button type="button" className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-red-200 hover:bg-white/5" onClick={()=>setConfirmLogout(true)}><LogOut size={15}/> Log out</button>}</div>
      </div></details> : null}
  </nav>;
}

export function PhysicalWorkspaceChrome({ view, children, sidebar, switchDisabled = false }: { view: "Devices" | "Spaces" | "Security" | "Community" | "Wallet" | "Maintenance" | "Scenes" | "Integrations" | "Automation" | "Messages" | "Notifications" | "Profile" | "Settings" | "Account" | "Proximity" | "Support" | "Watch"; children: ReactNode; sidebar: ReactNode; switchDisabled?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const { user } = useAuth();
  const context = useActiveContext();
  const modules = visibleModules(user, CONSUMER_MODULES);
  const allowed = (key: string) => modules.some(m => m.key === key);
  const scope = contextScopeKey({userId: user?.id || null, estateId: context.estate_id, homeId: context.home_id});
  const unread = useNotificationStore(s => s.scopeKey === scope ? s.unreadCount : 0);
  const label = context.home?.name || [context.home?.block, context.home?.unit].filter(Boolean).join(" / ");
  const blocked = switchBusy || switchError;
  const security = view === "Security";
  const community = view === "Community";
  const wallet = view === "Wallet";
  const maintenance = view === "Maintenance";
  const automation = view === "Automation";
  const communication = view === "Messages" || view === "Notifications";
  const account = view === "Profile" || view === "Settings" || view === "Account" || view === "Proximity" || view === "Support" || view === "Watch";
  const workspaceRoute = account ? (view==="Watch"?"/watch":view==="Proximity"?"/profile/proximity":view==="Support"?"/support":view==="Settings"?"/settings":view==="Account"?"/account":"/profile") : communication ? (view === "Messages" ? "/messages" : "/notifications") : automation ? "/automation" : view === "Scenes" ? "/scenes" : view === "Integrations" ? "/devices/integrations" : maintenance ? "/maintenance" : wallet ? "/wallet" : community ? "/community" : security ? "/security" : view === "Devices" ? "/devices" : "/spaces";
  async function switchHome(home: AvailableHomeContext) {
    if (blocked || switchDisabled || !context.ready || context.switching) return;
    if (home.home_id === context.home_id && home.estate_id === context.estate_id) return;
    setSwitchBusy(true);
    try {
      const result = await context.selectContext(home, {requireBackendConfirmation: true});
      if (!result.ok) { setSwitchError(true); return; }
      window.location.replace(workspaceRoute);
    } catch { setSwitchError(true); }
    finally { setSwitchBusy(false); }
  }
  return <div className="oyi-physical-workspace" data-sidebar-collapsed={collapsed}>
    <div className="oyi-physical-chrome">
      <ConsumerDesktopRail active={(communication || account) ? view : automation ? "Automation" : maintenance ? "Maintenance" : wallet ? "Wallet" : community ? "Community" : security ? "Access" : "Devices"} collapsed={collapsed} onToggle={() => setCollapsed(v => !v)}/>
      {!collapsed ? <aside className="oyi-physical-sidebar" aria-label={(communication || account) ? view : automation ? "Automation" : maintenance ? "Maintenance" : wallet ? "Wallet" : community ? "Community" : security ? "Access and security" : "Physical environment"}><h2>{(communication || account) ? view : automation ? "Automation" : maintenance ? "Maintenance" : wallet ? "Wallet" : community ? "Community" : security ? "Access & Security" : "Spaces & Devices"}</h2>{account || communication || security || community || wallet || maintenance || automation ? sidebar : <><nav aria-label="Physical views">{allowed("devices") ? <Link href="/devices" aria-current={view === "Devices" ? "page" : undefined}>All devices</Link> : null}{allowed("rooms") ? <Link href="/spaces" aria-current={view === "Spaces" ? "page" : undefined}>Spaces</Link> : null}{allowed("scenes") ? <Link href="/scenes" aria-current={view === "Scenes" ? "page" : undefined}>Scenes</Link> : null}{allowed("devices") ? <Link href="/devices/integrations" aria-current={view === "Integrations" ? "page" : undefined}>Integrations</Link> : null}</nav>{sidebar}</>}</aside> : null}
      <header className="oyi-physical-header"><span>{view}</span><details className="oyi-physical-home-switcher" onKeyDown={e => { if (e.key === "Escape" && !blocked) { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}><summary aria-label="Switch home">{label || "Home"}<ChevronDown size={14}/></summary><div className="oyi-physical-home-menu"><h3>Choose your home</h3>{context.loading ? <p>Loading linked homes…</p> : context.available_contexts.length ? context.available_contexts.map(home => { const selected = home.home_id === context.home_id && home.estate_id === context.estate_id; return <button type="button" key={home.home_id + ":" + home.estate_id} disabled={selected || switchDisabled || blocked || !context.ready || context.switching} onClick={() => void switchHome(home)}><Building2 size={17}/><span><strong>{home.home_name || [home.block, home.unit].filter(Boolean).join(" / ") || "Home"}</strong><small>{home.estate_name || "Estate"}</small></span>{selected ? <Check size={15}/> : null}</button>; }) : <p>No linked homes available.</p>}{switchDisabled ? <p>Finish the current interaction before switching.</p> : null}</div></details><div className="oyi-physical-global-actions">{allowed("messages") ? <div className="oyi-physical-global"><MessagesInboxButton/></div> : null}{allowed("activity") ? <Link className="oyi-physical-global" href="/notifications" aria-label="Notifications and activity"><Bell size={19}/>{unread > 0 ? <span className="oyi-physical-unread">{unread > 99 ? "99+" : unread}</span> : null}</Link> : null}</div></header>
    </div>
    <div inert={blocked || context.switching}>{children}</div>
    {blocked ? <div className="oyi-physical-switch-overlay" role="alert"><div>{switchError ? <>Home switching could not be verified. Reload before continuing.<button type="button" onClick={() => window.location.replace(workspaceRoute)}>Reload</button></> : "Switching home…"}</div></div> : null}
  </div>;
}
