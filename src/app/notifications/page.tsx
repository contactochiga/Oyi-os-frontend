"use client";
import { useEffect, useRef, useState } from "react";
import { Bell, Activity, Check, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { consumerMissedVoiceDestination, consumerNotificationDestination } from "@/lib/consumerNotificationDestination";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import OyiConversationWorkspace from "@/app/components/OyiConversationWorkspace";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import { listMyNotifications, acknowledgeNotification, type AppNotification } from "@/services/notificationsService";
import { isInActiveScope, isUnreadNotification } from "@/lib/footerBadges";
import { getSocket } from "@/services/socket";
import { useNotificationStore } from "@/store/useNotificationStore";
import { ActivityContent } from "../activity/ActivityContent";

export default function NotificationsPage() {
  const context = useActiveContext();
  const { user } = useAuth();
  return <NotificationCenter key={String(user?.id || "") + ":" + context.contextKey + ":" + String(context.ready)} />;
}

function NotificationCenter() {
  const router = useRouter();
  const context = useActiveContext();
  const { user } = useAuth();
  const [tab, setTab] = useState<"notifications" | "activity">("notifications");
  const [filter, setFilter] = useState<"all" | "unread" | "attention">("all");
  const visible = (item: AppNotification) => filter === "all" || (filter === "unread" ? isUnreadNotification(item) : item.routing?.attention_eligible === true);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const lock = useRef(false);
  const mounted = useRef(false);
  const confirmedReads = useRef(new Set<string>());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const params=new URLSearchParams(window.location.search);
    const view=params.get("view"), requestedFilter=params.get("filter");
    if(view==="preferences"){router.replace("/settings?section=notifications");return;}
    if(view==="activity")setTab(view);
    if(requestedFilter==="unread"||requestedFilter==="attention")setFilter(requestedFilter);
  }, []);
  const scope = { userId: user?.id, estateId: context.estate_id, homeId: context.home_id };
  useEffect(() => {
    let alive = true;
    let request = 0;
    if (!context.ready || !user?.id) return;
    async function refresh() {
      const seq = ++request;
      try {
        const result = await listMyNotifications({ actor_id: user?.id, estate_id: context.estate_id, home_id: context.home_id });
        if (!alive || seq !== request) return;
        if (!Array.isArray(result)) { setError("Notifications temporarily unavailable."); return; }
        setItems(result.filter(item => item.user_id === user?.id && isInActiveScope(item, scope, { allowUnscoped: true })).map(item => confirmedReads.current.has(item.id) && item.status === "unread" ? {...item,status:"read" as const} : item));
        setError("");
      } catch { if (alive && seq === request) setError("Notifications temporarily unavailable."); }
      finally { if (alive && seq === request) setLoading(false); }
    }
    refreshRef.current = refresh;
    void refresh();
    const socket = getSocket();
    const onNotification = () => { void refresh(); };
    socket?.on("notification:new", onNotification);
    const timer = window.setInterval(onNotification, 15000);
    return () => { alive = false; refreshRef.current = async () => {}; window.clearInterval(timer); socket?.off("notification:new", onNotification); };
  }, [context.ready, context.contextKey, user?.id]);
  async function read(item: AppNotification) {
    if (lock.current || !mounted.current || !context.ready || context.switching || item.user_id !== user?.id || !isInActiveScope(item, scope, {allowUnscoped:true})) return;
    lock.current = true;
    setPending(item.id);
    try {
      const result = await acknowledgeNotification(item.id, {actor_id:user?.id,estate_id:context.estate_id,home_id:context.home_id});
      if (!mounted.current) return;
      if (result?.id !== item.id || result.status !== "read" || result.user_id !== user?.id || !isInActiveScope(result,scope,{allowUnscoped:true})) { setError("Unable to mark notification as read."); return; }
      confirmedReads.current.add(item.id);
      setItems(old => old.map(row => row.id === item.id ? {...row,status:"read"} : row));
      const store = useNotificationStore.getState();
      const key = [scope.userId || "user",scope.estateId || "estate",scope.homeId || "home"].join(":");
      if (store.scopeKey === key) store.markNotificationsRead([item.id]);
    } catch { if(mounted.current)setError("Unable to mark notification as read."); }
    finally { lock.current=false; if(mounted.current)setPending(null); }
  }
  return <PhysicalWorkspaceChrome view="Notifications" switchDisabled={pending!==null} sidebar={<nav aria-label="Notification sections">{([{key:"notifications",label:"Notifications",Icon:Bell},{key:"activity",label:"Activity",Icon:Activity}] as const).map(({key,label,Icon})=><button key={key} type="button" aria-current={tab===key?"page":undefined} className="oyi-security-section-link flex items-center gap-2" onClick={()=>setTab(key)}><Icon size={16}/>{label}</button>)}</nav>}><div className="oyi-security-shell"><ConsumerShell title="Notifications" hideStrip onRefresh={tab==="notifications"?()=>refreshRef.current():undefined} refreshDisabled={!context.ready||pending!==null}>
    <div className="oyi-living-page mx-auto w-full max-w-[760px] space-y-4 pb-8 lg:max-w-[860px]">
      <div className="hidden lg:block"><h1 className="text-[25px] font-semibold tracking-tight">{tab==="activity"?"Activity":"Your notifications"}</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">{tab==="activity"?"Review recent activity in your home.":"Stay informed about your home and household."}</p></div>
      <div className="flex flex-wrap gap-2 border-b border-[var(--ois-line-70)] pb-3 lg:hidden" aria-label="Notification views">
        {([{key:"notifications",label:"Notifications",Icon:Bell},{key:"activity",label:"Activity",Icon:Activity}] as const).map(({key,label,Icon}) => <button key={key} type="button" aria-pressed={tab===key} onClick={()=>setTab(key)} className={`flex items-center gap-2 rounded-full border px-4 py-2 text-sm ${tab===key?"border-sky-400/70 bg-sky-400/10 text-sky-200":"border-[var(--ois-line-100)] text-[color:var(--ois-ink-600)]"}`}><Icon size={16}/>{label}</button>)}
      </div>
      {tab==="activity" ? <ActivityContent initialFilter={filter==="attention"?"alerts":undefined}/> : <>
        <div className="flex gap-2">{(["all","unread","attention"] as const).map(value=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>setFilter(value)} className={`rounded-full px-3 py-1.5 text-xs ${filter===value?"bg-sky-400/10 text-sky-200":"text-[color:var(--ois-ink-500)]"}`}>{value==="attention"?"Needs attention":value==="unread"?"Unread":"All"}</button>)}</div>
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        {loading || !context.ready ? <p className="text-sm text-[color:var(--ois-ink-500)]">Syncing notifications…</p> : null}
        {!loading && context.ready && !error && !items.filter(visible).length && <p className="py-8 text-center text-sm text-[color:var(--ois-ink-500)]">No {filter==="unread"?"unread ":filter==="attention"?"attention-required ":""}notifications.</p>}
        {context.ready && items.filter(visible).map(item=><article key={item.id} className="flex items-start gap-3 rounded-[20px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-25)] p-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-sky-300/15 bg-sky-400/10 text-sky-200"><Bell size={16}/></span>
          <div className="min-w-0 flex-1"><div className="text-sm font-semibold text-[color:var(--ois-foreground)]">{item.title}</div><p className="mt-1 whitespace-pre-wrap break-words text-xs text-[color:var(--ois-ink-600)]">{item.message}</p><p className="mt-2 text-[11px] text-[color:var(--ois-ink-400)]">{new Date(item.created_at).toLocaleString()}</p></div>
          {consumerNotificationDestination(item) ? <button type="button" aria-label={consumerMissedVoiceDestination(item, scope) ? "Open conversation to call back" : "Open related item"} onClick={()=>{const href=consumerNotificationDestination(item);if(context.ready&&!context.switching&&href)router.push(href);}} className="rounded-full p-2 text-[color:var(--ois-ink-600)]"><ChevronRight size={16}/></button> : null}
          {isUnreadNotification(item) ? <button type="button" disabled={pending!==null} aria-label="Mark as read" onClick={()=>void read(item)} className="rounded-full p-2 text-sky-200 disabled:opacity-40"><Check size={16}/></button> : null}
        </article>)}
      </>}
    </div>
  </ConsumerShell>{context.ready?<OyiConversationWorkspace key={context.contextKey+":notifications:"+tab} embedded embeddedModule="notifications"/>:null}</div></PhysicalWorkspaceChrome>;
}
