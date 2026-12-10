"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plug, Watch, Home, Speaker, Cloud, Cpu } from "lucide-react";

import useActiveContext from "@/hooks/useActiveContext";
import OyiConversationWorkspace from "@/app/components/OyiConversationWorkspace";
import SettingsSidebar from "../SettingsSidebar";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import useAuth from "@/hooks/useAuth";
import API from "@/services/api";
import { formatTuyaSyncSummary, getGenericIntegration, getTuyaIntegration, saveTuyaIntegration, syncTuyaDevices, type TuyaSyncSummary } from "@/services/integrationsService";
import { describeOyiWatchStatus, getOyiWatchSyncStatus, isOyiWatchConnected, syncOyiWatchSession, type WatchSyncResult } from "@/services/watchSyncService";

type IntegrationItem = {
  key: string;
  label: string;
  status: "Connected" | "Not connected" | "Pending setup" | "Coming soon" | "Needs reconnect" | "Unavailable";
  detail?: string | null;
  icon: any;
};

function watchIntegrationStatus(status: WatchSyncResult | null): IntegrationItem["status"] {
  if (isOyiWatchConnected(status)) return "Connected";
  if (status?.deliveryState === "sync_failed" || status?.lastSyncError || status?.lastWatchError || status?.error) return "Needs reconnect";
  if (status?.deliveryState === "sync_queued" || status?.deliveryState === "sync_sent" || status?.deliveryState === "waiting_for_watch") return "Pending setup";
  if (status?.paired || status?.watchAppInstalled || status?.installed || status?.reachable) return "Pending setup";
  return "Not connected";
}

export default function DeviceIntegrationsPage() {
  const router = useRouter();
  const { token, user, ready } = useAuth() as any;
  const activeContext = useActiveContext();
  const [expanded,setExpanded]=useState<string|null>(null);
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingTuya, setSyncingTuya] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [lastTuyaSync, setLastTuyaSync] = useState<TuyaSyncSummary | null>(null);
  const [reload,setReload]=useState(0);
  const [loadedScope,setLoadedScope]=useState("");
  const scope=String(user?.id||"")+":"+activeContext.contextKey;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const currentScope=loadedScope===scope&&activeContext.ready&&!activeContext.switching;

  const [tuyaStatus, setTuyaStatus] = useState<any>(null);
  const [tuyaUid, setTuyaUid] = useState("");
  const [savingTuya, setSavingTuya] = useState(false);
  const [showAdvancedTuya, setShowAdvancedTuya] = useState(false);
  const [watchStatus, setWatchStatus] = useState<WatchSyncResult | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);
  const [watchMessage, setWatchMessage] = useState("");
  const busy=loading||syncingTuya||savingTuya||watchBusy||!currentScope;

  async function syncTuya() {
    if(busy||!tuyaStatus?.connected||tuyaStatus?.provider_ready!==true)return;
    const startedScope=scope;
    setSyncingTuya(true);
    setSyncMessage("");
    try {
      const result = await syncTuyaDevices();
      if(scopeRef.current!==startedScope)return;
      setLastTuyaSync(result);
      setSyncMessage(`${result.errors?.length?"Smart Life sync returned errors":"Smart Life sync finished"}. ${formatTuyaSyncSummary(result)}.`);
      setReload(n=>n+1);
    } catch (err: any) {
      if(scopeRef.current===startedScope)setSyncMessage(err?.response?.data?.error || err?.message || "Tuya sync failed.");
    } finally {
      if(scopeRef.current===startedScope)setSyncingTuya(false);
    }
  }

  async function saveTuyaUid() {
    if(busy||!tuyaUid.trim())return;
    const startedScope=scope;
    setSavingTuya(true);setSyncMessage("");
    try{
      const result:any=await saveTuyaIntegration(tuyaUid.trim());
      if(scopeRef.current!==startedScope)return;
      if(result?.error)throw new Error(result.error);
      const next=await getTuyaIntegration();
      if(scopeRef.current!==startedScope)return;
      setTuyaStatus(next);
      if(!next?.connected||next?.error)throw new Error("UID link could not be verified.");
      setTuyaUid("");setShowAdvancedTuya(false);setSyncMessage("Smart Life / Tuya UID linked. Sync devices to import your registry.");
      setReload(n=>n+1);
    }catch(err:any){if(scopeRef.current===startedScope)setSyncMessage(err?.message||"Could not verify the UID link.");}
    finally{if(scopeRef.current===startedScope)setSavingTuya(false);}
  }

  async function updateWatch(sync:boolean) {
    if(busy)return;
    const startedScope=scope;
    setWatchBusy(true);setWatchMessage("");
    try{
      const status=sync?await syncOyiWatchSession(token,user):await getOyiWatchSyncStatus();
      if(scopeRef.current!==startedScope)return;
      setWatchStatus(status);setWatchMessage(describeOyiWatchStatus(status));
    }catch{if(scopeRef.current===startedScope){setWatchStatus(null);setWatchMessage("Watch status could not be verified.");}}
    finally{if(scopeRef.current===startedScope)setWatchBusy(false);}
  }
  const refreshWatch=()=>updateWatch(false);
  const syncWatch=()=>updateWatch(true);

  useEffect(() => {
    if (!ready || !token || !activeContext.ready || activeContext.switching || !activeContext.home_id) return;
    let cancelled = false;
    if(loadedScope!==scope){setItems([]);setLastTuyaSync(null);setTuyaStatus(null);setWatchStatus(null);setSyncMessage("");setWatchMessage("");setTuyaUid("");setShowAdvancedTuya(false);setExpanded(null);setSyncingTuya(false);setSavingTuya(false);setWatchBusy(false);}
    async function load() {
      setLoading(true);
      const [watch, tuya, appleHome, google, alexa, edge] = await Promise.allSettled([
        getOyiWatchSyncStatus().catch(() => null),
        getTuyaIntegration(),
        API.get("/me/integrations/apple_home").then((res) => res.data),
        getGenericIntegration("google_assistant"),
        getGenericIntegration("alexa"),
        API.get("/me/integrations/oyi_edge").then((res) => res.data),
      ]);
      if (cancelled) return;
      const watchValue: any = watch.status === "fulfilled" ? watch.value : null;
      setWatchStatus(watchValue);
      const tuyaValue: any = tuya.status === "fulfilled" ? tuya.value : null;
      setTuyaStatus(tuyaValue);
      const appleValue: any = appleHome.status === "fulfilled" ? appleHome.value : null;
      const googleValue: any = google.status === "fulfilled" ? google.value : null;
      const alexaValue: any = alexa.status === "fulfilled" ? alexa.value : null;
      const edgeValue: any = edge.status === "fulfilled" ? edge.value : null;
      setItems([
        { key: "watch", label: "Oyi Watch", status: watchValue ? watchIntegrationStatus(watchValue) : "Unavailable", detail: describeOyiWatchStatus(watchValue), icon: Watch },
        { key: "tuya", label: "Tuya / Smart Life", status: !tuyaValue || tuyaValue.error ? "Unavailable" : tuyaValue?.provider_ready === false ? "Needs reconnect" : tuyaValue?.connected ? "Connected" : "Not connected", detail: tuyaValue?.masked_uid || null, icon: Plug },
        { key: "apple", label: "Apple Home", status: !appleValue||appleValue.error?"Unavailable":appleValue.connected ? "Connected" : "Coming soon", detail: appleValue?.masked_external_user_id || null, icon: Home },
        { key: "google", label: "Google Assistant", status: !googleValue || googleValue.error ? "Unavailable" : googleValue?.connected ? "Connected" : "Not connected", detail: googleValue?.masked_external_user_id || null, icon: Cloud },
        { key: "alexa", label: "Alexa", status: !alexaValue || alexaValue.error ? "Unavailable" : alexaValue?.connected ? "Connected" : "Not connected", detail: alexaValue?.masked_external_user_id || null, icon: Speaker },
        { key: "edge", label: "Oyi Edge", status: !edgeValue||edgeValue.error?"Unavailable":edgeValue.connected ? "Connected" : "Pending setup", detail: edgeValue?.label || "Local discovery requires an installed Edge node", icon: Cpu },
      ]);
      setLoadedScope(scope);setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [ready, token, scope, activeContext.ready, activeContext.switching, reload]);
  const displayedItems=items.map(item=>item.key==="watch"?{...item,status:watchStatus?watchIntegrationStatus(watchStatus):"Unavailable" as const,detail:describeOyiWatchStatus(watchStatus)}:item.key==="tuya"?{...item,status:(!tuyaStatus||tuyaStatus.error?"Unavailable":tuyaStatus.provider_ready===false?"Needs reconnect":tuyaStatus.connected?"Connected":"Not connected") as IntegrationItem["status"],detail:tuyaStatus?.masked_uid||null}:item);

  return (
    <PhysicalWorkspaceChrome view="Settings" sidebar={<SettingsSidebar active="integrations"/>} switchDisabled={busy}>
    <div className="oyi-security-shell"><ConsumerShell title="Settings" backHref="/settings" hideStrip onRefresh={async()=>{setReload(n=>n+1);}} refreshDisabled={busy}>
      <header className="mb-4"><h1 className="text-[25px] font-semibold tracking-tight">Integrations</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Manage connected systems and device providers.</p></header>
      <section className="overflow-hidden rounded-[22px] border border-[var(--ois-line-70)] bg-[linear-gradient(145deg,rgba(255,255,255,0.042),rgba(255,255,255,0.012))] shadow-[0_14px_48px_rgba(0,0,0,0.29)] backdrop-blur-2xl">
        {loading||!currentScope ? <div className="px-4 py-5 text-sm text-[color:var(--ois-ink-500)]">Loading integrations…</div> : null}
        {!loading && currentScope && displayedItems.map((item, index) => {
          const Icon = item.icon;
          const connected = item.status === "Connected";
          return (
            <div key={item.key} className={index ? "border-t border-[var(--ois-line-55)]" : ""}><button type="button" aria-expanded={expanded===item.key} onClick={()=>setExpanded(v=>v===item.key?null:item.key)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
              <span className={`grid h-9 w-9 place-items-center rounded-full border ${connected ? "border-emerald-300/15 bg-emerald-400/10 text-[color:var(--ois-semantic-success)]" : "border-[var(--ois-line-70)] bg-[var(--ois-wash-35)] text-[color:var(--ois-ink-480)]"}`}><Icon className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[color:var(--ois-foreground)]">{item.label}</span>{item.detail ? <span className="mt-0.5 block truncate text-xs text-[color:var(--ois-ink-420)]">{item.detail}</span> : null}</span>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${connected ? "bg-emerald-400/10 text-[color:var(--ois-semantic-success)]" : "bg-[var(--ois-wash-45)] text-[color:var(--ois-ink-480)]"}`}>{item.status}</span><span aria-hidden="true" className="text-[color:var(--ois-ink-500)]">{expanded===item.key?"−":"+"}</span></button>
            {expanded===item.key ? item.key==="tuya" ? (      <section className="px-4 pb-4 pt-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            
            <p className="mt-1 text-xs leading-5 text-[color:var(--ois-ink-460)]">Cloud sync imports devices into Oyi without changing existing home or room assignments.</p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-medium ${tuyaStatus?.provider_ready === true ? "bg-emerald-400/10 text-[color:var(--ois-semantic-success)]" : "bg-amber-400/10 text-[color:var(--ois-semantic-warning)]"}`}>
            {tuyaStatus?.provider_ready === true ? "Provider Ready" : tuyaStatus?.provider_ready === false ? "Backend credentials missing" : "Provider status unavailable"}
          </span>
        </div>
        {tuyaStatus?.connected && !showAdvancedTuya ? (
          <div className="mt-3 rounded-[18px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-30)] p-3">
            <div className="text-xs font-medium text-[color:var(--ois-ink-760)]">UID linked {tuyaStatus?.masked_uid ? `· ${tuyaStatus.masked_uid}` : ""}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => void syncTuya()} disabled={syncingTuya || !tuyaStatus?.provider_ready} className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-45">{syncingTuya ? "Syncing…" : "Sync Now"}</button>
              <button type="button" onClick={() => router.push("/devices?add=device")} className="rounded-full border border-sky-300/18 bg-sky-400/10 px-3 py-2 text-xs text-[color:var(--ois-semantic-info)]">Open Add Device</button>
              <button type="button" onClick={() => setShowAdvancedTuya(current=>!current)} className="rounded-full border border-[var(--ois-line-90)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-680)]">Manage UID</button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <button type="button" onClick={() => setSyncMessage("Smart Life app-account QR linking is pending provider authorization setup. Use the advanced UID fallback for pilot accounts.")} disabled={tuyaStatus?.provider_ready === false} className="h-10 rounded-full bg-white px-4 text-xs font-semibold text-black disabled:opacity-45">Connect Smart Life</button>
            <button type="button" onClick={() => setShowAdvancedTuya((current) => !current)} className="ml-2 h-10 rounded-full border border-[var(--ois-line-90)] bg-[var(--ois-wash-40)] px-4 text-xs text-[color:var(--ois-ink-680)]">Advanced UID fallback</button>
            {showAdvancedTuya ? <div className="mt-3 rounded-[18px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-25)] p-3">
              <label className="text-xs text-[color:var(--ois-ink-540)]">Developer / pilot Tuya UID</label>
              <div className="mt-2 flex gap-2">
                <input value={tuyaUid} onChange={(event) => setTuyaUid(event.target.value)} placeholder="Enter Tuya UID" className="h-10 min-w-0 flex-1 rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-settings-control)] px-4 text-sm text-[color:var(--ois-foreground)] outline-none placeholder:text-[color:var(--ois-ink-300)]" />
                <button type="button" onClick={() => void saveTuyaUid()} disabled={savingTuya || !tuyaUid.trim()} className="rounded-full bg-white px-3 text-xs font-semibold text-black disabled:opacity-45">{savingTuya ? "Saving…" : "Save UID"}</button>
              </div>
            </div> : null}
          </div>
        )}
        {lastTuyaSync ? <div className="mt-3 text-[11px] leading-5 text-[color:var(--ois-ink-420)]">Last sync {new Date(lastTuyaSync.synced_at).toLocaleString()} · {formatTuyaSyncSummary(lastTuyaSync)} · Unchanged {lastTuyaSync.unchanged || 0}{lastTuyaSync.errors?.length ? ` · Errors ${lastTuyaSync.errors.length}` : ""}</div> : null}
        <p className="mt-3 text-[11px] leading-5 text-[color:var(--ois-ink-360)]">Provider scenes, automations, and room metadata are not executed or assigned until supported safely by the provider contract.</p>
      </section>
) : item.key==="watch" ? (      <section className="px-4 pb-4 pt-2">
        
        <p className="mt-1 text-xs leading-5 text-[color:var(--ois-ink-460)]">{describeOyiWatchStatus(watchStatus)}. Apple Watch may sleep between refreshes; if paired and installed, Oyi will queue sync and refresh when the Watch is reachable.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void syncWatch()} disabled={watchBusy} className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-45">{watchBusy ? "Syncing..." : "Sync Watch"}</button>
          <button type="button" onClick={() => void refreshWatch()} disabled={watchBusy} className="rounded-full border border-[var(--ois-line-90)] bg-[var(--ois-wash-40)] px-3 py-2 text-xs text-[color:var(--ois-ink-680)] disabled:opacity-45">Refresh status</button>
        </div>
        {watchMessage ? <p className="mt-2 text-xs leading-5 text-[color:var(--ois-ink-480)]">{watchMessage}</p> : null}
        <button type="button" onClick={() => router.push("/watch")} className="mt-3 rounded-full border border-sky-300/18 bg-sky-400/10 px-3 py-2 text-xs text-[color:var(--ois-semantic-info)]">Open Watch</button>
      </section>
) : <p className="px-4 pb-4 text-xs text-[color:var(--ois-ink-550)]">{item.status==="Coming soon"?"This integration is not available for setup yet.":item.key==="edge"?"Requires an installed and configured Oyi Edge node.":item.status==="Connected"?"Connection reported by the provider. Additional management controls are not available here.":"Connection setup is not available from this screen."}</p>:null}</div>
          );
        })}
        {currentScope && syncMessage ? <div className="border-t border-[var(--ois-line-55)] px-3.5 py-3 text-xs text-[color:var(--ois-ink-540)]">{syncMessage}</div> : null}

      </section>
    </ConsumerShell>{activeContext.ready && activeContext.home_id ? <OyiConversationWorkspace key={activeContext.contextKey+":integrations"} embedded embeddedModule="integrations" settingsCategory="Connected Systems"/> : null}</div>
    </PhysicalWorkspaceChrome>
  );
}
