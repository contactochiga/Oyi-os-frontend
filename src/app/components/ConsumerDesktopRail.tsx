"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Home, LayoutGrid, ShieldCheck, Users, Wallet, Ellipsis, Menu, UserRound, Bell, ChevronDown, Building2, Check } from "lucide-react";
import { OyiOrb } from "oyi-interaction";
import "oyi-interaction/styles.css";
import "./consumer-desktop.css";
import useAuth from "@/hooks/useAuth";
import useActiveContext, { type AvailableHomeContext } from "@/hooks/useActiveContext";
import { CONSUMER_MODULES, visibleModules } from "@/lib/moduleRegistry";
import { hasPermission } from "@/lib/oyiFoundation";
import { contextScopeKey, useNotificationStore } from "@/store/useNotificationStore";
import MessagesInboxButton from "./MessagesInboxButton";

export function ConsumerDesktopRail({ active, collapsed, onToggle, toggleLabel = "Toggle workspace sidebar" }: { active: string; collapsed: boolean; onToggle: () => void; toggleLabel?: string }) {
  const { user } = useAuth();
  const modules = visibleModules(user, CONSUMER_MODULES);
  const href = (key: string) => modules.find(m => m.key === key)?.href;
  const primary = [
    { label: "Home", href: href("intelligence"), Icon: Home },
    { label: "Devices", href: href("devices") || href("rooms"), Icon: LayoutGrid },
    { label: "Access", href: href("security") || href("visitors"), Icon: ShieldCheck },
    { label: "Community", href: href("community"), Icon: Users },
    { label: "Wallet", href: href("wallet"), Icon: Wallet },
  ];
  // Keep only secondary destinations that are not already represented by a primary workspace.
  // Watch remains reachable here until its dedicated destination is agreed.
  const more = [
    ["Maintenance", href("maintenance")],
    ["Scenes", href("scenes")],
    ["Cameras", hasPermission(user, "cameras.view") ? "/cameras" : undefined],
    ["Watch", href("watch")],
    ["Help & support", href("maintenance") ? "/support" : undefined],
  ];
  return <nav className="oyi-desktop-rail" aria-label="Primary navigation">
    <span className="oyi-reference-identity"><OyiOrb size="identity" state="idle" /></span>
    <button type="button" className="oyi-icon-button" aria-label={toggleLabel} title={toggleLabel} aria-expanded={!collapsed} onClick={onToggle}><Menu size={20}/></button>
    <div className="oyi-desktop-primary">
      {primary.map(({label, href, Icon}) => href ? <Link key={label} href={href} className="oyi-desktop-nav-link" aria-label={label} title={label} aria-current={active === label ? "page" : undefined}><Icon size={20}/></Link> : null)}
      <details className="oyi-desktop-menu oyi-desktop-more" onToggle={e => { const menu = e.currentTarget; if (menu.open) { const panel = menu.querySelector<HTMLElement>(".oyi-desktop-menu-items"); if (panel) { const rect = menu.getBoundingClientRect(); const height = Math.min(panel.scrollHeight + 2, window.innerHeight - 16); const top = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)); panel.style.top = top + "px"; panel.style.maxHeight = Math.max(0, window.innerHeight - top - 8) + "px"; } } }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }} onKeyDown={e => { if (e.key === "Escape") { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}>
        <summary className="oyi-desktop-nav-link" aria-label="More modules" title="More"><Ellipsis size={20}/></summary>
        <div className="oyi-desktop-menu-items">{more.map(([label, url]) => url ? <Link key={label} href={url} aria-current={active===label?"page":undefined} onClick={e => { const menu = e.currentTarget.closest("details"); if (menu) menu.open = false; }}>{label}</Link> : null)}</div>
      </details>
    </div>
    {user ? <details className="oyi-desktop-menu oyi-desktop-account" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }} onKeyDown={e => { if (e.key === "Escape") { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}><summary className="oyi-desktop-nav-link" title="Account and settings" aria-label="Account and settings"><UserRound size={20}/></summary><div className="oyi-desktop-menu-items"><Link href="/profile">My profile &amp; home access</Link><Link href="/settings">Settings</Link>{href("maintenance") ? <Link href="/support">Help &amp; support</Link> : null}</div></details> : null}
  </nav>;
}

export function PhysicalWorkspaceChrome({ view, children, sidebar, switchDisabled = false }: { view: "Devices" | "Spaces" | "Security" | "Community" | "Wallet" | "Maintenance"; children: ReactNode; sidebar: ReactNode; switchDisabled?: boolean }) {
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
  const workspaceRoute = maintenance ? "/maintenance" : wallet ? "/wallet" : community ? "/community" : security ? "/security" : view === "Devices" ? "/devices" : "/spaces";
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
      <ConsumerDesktopRail active={maintenance ? "Maintenance" : maintenance ? "Maintenance" : wallet ? "Wallet" : community ? "Community" : security ? "Access" : "Devices"} collapsed={collapsed} onToggle={() => setCollapsed(v => !v)}/>
      {!collapsed ? <aside className="oyi-physical-sidebar" aria-label={maintenance ? "Maintenance" : wallet ? "Wallet" : community ? "Community" : security ? "Access and security" : "Physical environment"}><h2>{maintenance ? "Maintenance" : wallet ? "Wallet" : community ? "Community" : security ? "Access & Security" : "Devices & Spaces"}</h2>{security || community || wallet || maintenance ? sidebar : <><nav aria-label="Physical views">{allowed("devices") ? <Link href="/devices" aria-current={view === "Devices" ? "page" : undefined}>All devices</Link> : null}{allowed("rooms") ? <Link href="/spaces" aria-current={view === "Spaces" ? "page" : undefined}>Spaces</Link> : null}</nav>{sidebar}<div className="oyi-physical-manage">{allowed("scenes") ? <Link href="/scenes">Scenes</Link> : null}{allowed("devices") ? <Link href="/devices/integrations">Integrations</Link> : null} </div></>}</aside> : null}
      <header className="oyi-physical-header"><span>{view}</span><details className="oyi-physical-home-switcher" onKeyDown={e => { if (e.key === "Escape" && !blocked) { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}><summary aria-label="Switch home">{label || "Home"}<ChevronDown size={14}/></summary><div className="oyi-physical-home-menu"><h3>Choose your home</h3>{context.loading ? <p>Loading linked homes…</p> : context.available_contexts.length ? context.available_contexts.map(home => { const selected = home.home_id === context.home_id && home.estate_id === context.estate_id; return <button type="button" key={home.home_id + ":" + home.estate_id} disabled={selected || switchDisabled || blocked || !context.ready || context.switching} onClick={() => void switchHome(home)}><Building2 size={17}/><span><strong>{home.home_name || [home.block, home.unit].filter(Boolean).join(" / ") || "Home"}</strong><small>{home.estate_name || "Estate"}</small></span>{selected ? <Check size={15}/> : null}</button>; }) : <p>No linked homes available.</p>}{switchDisabled ? <p>Finish the current interaction before switching.</p> : null}</div></details><div className="oyi-physical-global-actions">{allowed("messages") ? <div className="oyi-physical-global"><MessagesInboxButton/></div> : null}{allowed("activity") ? <Link className="oyi-physical-global" href="/activity" aria-label="Notifications and activity"><Bell size={19}/>{unread > 0 ? <span className="oyi-physical-unread">{unread > 99 ? "99+" : unread}</span> : null}</Link> : null}</div></header>
    </div>
    <div inert={blocked || context.switching}>{children}</div>
    {blocked ? <div className="oyi-physical-switch-overlay" role="alert"><div>{switchError ? <>Home switching could not be verified. Reload before continuing.<button type="button" onClick={() => window.location.replace(workspaceRoute)}>Reload</button></> : "Switching home…"}</div></div> : null}
  </div>;
}
