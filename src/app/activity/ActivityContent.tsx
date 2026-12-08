"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Bolt,
  ChevronRight,
  CreditCard,
  Grid2X2,
  ShieldCheck,
  UserRound,
  Users,
  Wallet,
  Wrench,
  Cpu,
  Home,
  AlertTriangle,
  CheckCircle2,
  MessageCircle,
  Sparkles,
  UserPlus,
  Watch,
} from "lucide-react";


import { getSocket } from "@/services/socket";
import { getDeviceIconFromText } from "@/lib/devicePresentation";
import { acknowledgeActivityEvent, acknowledgeSeenActivityEvents, getActivityFeed, notificationIdFromActivity, type ActivityCategory, type ActivityEvent, type ActivitySummary } from "@/services/activityService";
import { useNotificationStore } from "@/store/useNotificationStore";
import useActiveContext from "@/hooks/useActiveContext";
import useAuth from "@/hooks/useAuth";
import { scopeMatches, type BadgeScope } from "@/lib/footerBadges";
import { intelligenceService, type IntelligenceMetricSummary } from "@/services/intelligenceService";
import { loadOyiCoreExecutionHistory } from "@/services/oyiCoreRuntimeService";
import { cleanRuntimeText, runtimeSourceLabel } from "@/lib/consumerAwareness";
import { activitySummary as runtimeActivitySummary, healthLabel, originLabel, statusLabel } from "@/lib/deviceRuntimeContract";

type FilterKey = "all" | "alerts" | "devices" | "people";

const EMPTY_SUMMARY: ActivitySummary = { total_events: 0, alerts: 0, visitors: 0, actions: 0 };

const FILTERS: Array<{ key: FilterKey; label: string; icon: any }> = [
  { key: "all", label: "All Activity", icon: Grid2X2 },
  { key: "alerts", label: "Alerts", icon: ShieldCheck },
  { key: "devices", label: "Devices", icon: Cpu },
  { key: "people", label: "People", icon: UserRound },
];

function formatTime(value?: string | null) {
  if (!value) return "Now";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Now";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function activityDay(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}

function eventTone(item: ActivityEvent) {
  const {category,severity}=item;
  // Preserve authoritative severity even when the event reports a successful outcome.
  const success=category==="automation" && /^automation ran successfully[.!]?$/i.test(item.title.trim()) && !/fail|error|reject|timeout/i.test(String(item.metadata?.status||""));
  const icons:Partial<Record<ActivityCategory,any>>={security:ShieldCheck,visitor:UserRound,device:Cpu,maintenance:Wrench,message:MessageCircle,service:CreditCard,invite:UserPlus,scene:Sparkles,automation:Sparkles,watch:Watch,ai:Bolt,wallet:Wallet,community:Users};
  if(severity==="critical"||severity==="high")return {Icon:AlertTriangle,tone:"danger"};
  if(severity==="warning"||severity==="medium")return {Icon:AlertTriangle,tone:"warning"};
  if(success)return {Icon:CheckCircle2,tone:"success"};
  return {Icon:icons[category]||Bell,tone:"info"};
}

function matchesFilter(item: ActivityEvent, filter: FilterKey) {
  if (filter === "all") return true;
  if (filter === "alerts") return item.category === "security" || item.severity === "critical" || item.severity === "warning" || item.severity === "high" || item.severity === "medium";
  if (filter === "devices") return item.category === "device" || item.category === "scene" || item.category === "automation" || item.category === "watch" || item.category === "ai";
  if (filter === "people") return item.category === "visitor" || item.category === "community" || item.category === "message" || item.category === "invite";
  return true;
}

function summaryValue(value: number | undefined) {
  return Number.isFinite(value) ? String(value) : "0";
}

export function ActivityContent({initialFilter}:{initialFilter?:FilterKey}={}) {
  const { user, token, ready } = useAuth();
  const activeContext = useActiveContext();
  const [filter, setFilter] = useState<FilterKey>(initialFilter||"all");
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [summary, setSummary] = useState<ActivitySummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [intelligenceMetrics, setIntelligenceMetrics] = useState<IntelligenceMetricSummary | null>(null);
  const [runtimeExecutions, setRuntimeExecutions] = useState<Array<Record<string, any>>>([]);
  const acknowledgedRef = useRef<Set<string>>(new Set());
  const requestRef = useRef(0);
  const markNotificationsRead = useNotificationStore((state) => state.markNotificationsRead);
  const markBucketViewed = useNotificationStore((state) => state.markBucketViewed);
  const scope = useMemo<BadgeScope>(() => ({ userId: (user as any)?.id || null, estateId: activeContext.estate_id, homeId: activeContext.home_id }), [user, activeContext.estate_id, activeContext.home_id]);
  const contextReady = Boolean(ready && token && activeContext.ready);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("filter") === "attention") setFilter("alerts");
  }, []);

  function activityInScope(item: ActivityEvent) {
    return scopeMatches({ userId: item.user_id, estateId: item.estate_id, homeId: item.home_id }, scope, { allowUnscoped: false });
  }

  async function load(silent = false) {
    if (!contextReady) {
      setEvents([]);
      setSummary(EMPTY_SUMMARY);
      setLoading(activeContext.loading || activeContext.switching);
      return;
    }
    const requestId = ++requestRef.current;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    const [result, intelligenceResult] = await Promise.all([
      getActivityFeed(),
      intelligenceService.summary("consumer").catch(() => null),
    ]);
    if (requestId !== requestRef.current) return;
    if ("error" in result) {
      setError(result.error);
      setEvents([]);
      setSummary(EMPTY_SUMMARY);
    } else {
      const scopedItems = result.items.filter(activityInScope);
      setEvents(scopedItems);
      setSummary(result.summary ? { ...result.summary, total_events: scopedItems.length, events: scopedItems.length } : EMPTY_SUMMARY);
      setLastSync(result.generated_at || new Date().toISOString());
      if (intelligenceResult) setIntelligenceMetrics(intelligenceResult.metrics);
    }
    setLoading(false);
    setRefreshing(false);
  }

  useEffect(() => {

    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey]);

  useEffect(() => {
    if (!contextReady) {
      setRuntimeExecutions([]);
      return;
    }
    let alive = true;
    void loadOyiCoreExecutionHistory({ limit: 8 }).then((executions) => {
      if (alive) setRuntimeExecutions(Array.isArray(executions) ? executions : []);
    }).catch(() => {
      if (alive) setRuntimeExecutions([]);
    });
    return () => {
      alive = false;
    };
  }, [contextReady, activeContext.contextKey]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !contextReady) return;
    const refresh = (payload: any) => {
      const data = payload?.payload || payload?.data || payload || {};
      if (data?.estate_id || data?.home_id) {
        if (!scopeMatches({ userId: data.user_id, estateId: data.estate_id || data.estateId, homeId: data.home_id || data.homeId }, scope, { allowUnscoped: false })) return;
      }
      void load(true);
    };
    const events = [
      "notification",
      "notification:new",
      "signal",
      "device:update",
      "device.status.updated",
      "device.registry.updated",
      "visitor.created",
      "visitor.updated",
      "maintenance.updated",
      "community.updated",
      "dm:new",
      "message.created",
      "wallet.updated",
      "service.updated",
      "security.alert",
      "audit.recorded",
      "ai.tool.executed",
    ];
    events.forEach((eventName) => socket.on(eventName, refresh));
    return () => {
      events.forEach((eventName) => socket.off(eventName, refresh));
    };
  }, [contextReady, activeContext.contextKey]);

  const visibleEvents = useMemo(() => events.filter((item) => matchesFilter(item, filter)), [events, filter]);
  const strip = [
    { label: "Events", value: summaryValue(summary.total_events) },
    { label: "Alerts", value: summaryValue(summary.alerts) },
    { label: "Visitors", value: summaryValue(summary.visitors) },
    { label: "Actions", value: summaryValue(summary.actions) },
    { label: "Runtime", value: runtimeExecutions.length },
    { label: "Predictions", value: summaryValue(intelligenceMetrics?.predictions) },
  ];

  return (
    <>
      <div className="oyi-living-page space-y-4 pb-8">
            <section className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Activity filters">
              {FILTERS.map((item) => {
                const Icon = item.icon;
                const active = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    aria-pressed={active}
                    className="oyi-activity-filter flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </section>

            {error ? (
              <section className="rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] px-4 py-3 text-sm text-[color:var(--ois-semantic-warning)]">
                <div className="font-medium">Activity temporarily unavailable.</div>
                <div className="mt-1 text-xs text-[color:var(--ois-ink-650)]">{error}</div>
              </section>
            ) : null}

            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <div className="text-xs text-[color:var(--ois-ink-550)]">{lastSync ? `Synced ${formatTime(lastSync)}` : loading ? "Syncing activity" : "Live feed"}</div>
                <div className="text-[11px] text-[color:var(--ois-ink-550)]">{refreshing ? "Refreshing…" : "Runtime-aware feed"}</div>
              </div>

              {loading ? <ActivitySkeleton /> : null}

              {!loading && !visibleEvents.length ? (
                <div className="rounded-xl border border-[var(--ois-line-100)] p-5 text-center">
                  <div className="mx-auto grid h-8 w-8 place-items-center rounded-full bg-[var(--ois-wash-100)] text-[color:var(--ois-semantic-info)]">
                    <Home className="h-5 w-5" />
                  </div>
                  <h2 className="mt-3 text-base font-semibold tracking-[-0.04em]">No activity yet.</h2>
                  <p className="mt-1.5 text-xs leading-5 text-[color:var(--ois-ink-550)]">Your home updates will appear here.</p>
                </div>
              ) : null}

              {!loading && visibleEvents.length ? (
                <div className="oyi-activity-timeline relative pl-[64px]">
                  <div className="absolute bottom-5 left-[55px] top-5 w-px bg-[var(--ois-line-150)]" />
                  <div className="space-y-0">
                    {visibleEvents.map((item, index) => (
                      <div key={item.id}>
                        {(index === 0 || activityDay(item.occurred_at) !== activityDay(visibleEvents[index - 1].occurred_at)) && <div className="relative bg-[var(--ois-module-card)] py-2 text-xs font-medium text-[color:var(--ois-ink-550)]">{activityDay(item.occurred_at)}</div>}
                        <ActivityRow item={item} />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
      </div>
    </>
  );
}

function ActivityRow({ item }: { item: ActivityEvent }) {
  const router = useRouter();
  const markNotificationsRead = useNotificationStore((state) => state.markNotificationsRead);
  const tone = eventTone(item);
  const Icon = item.category === "device" ? getDeviceIconFromText(String(item.target?.name || item.metadata?.device_name || item.label || item.title)) : tone.Icon;
  const actionable = Boolean(item.action?.href);
  const deviceSummary = item.category === "device" && item.source !== "device_events"
    ? runtimeActivitySummary(
        {
          name: item.target?.name || item.metadata?.device_name || item.title,
          activity_summary: item.metadata?.activity_summary,
          last_signal: item.metadata?.last_signal,
        },
        {
          state: item.metadata?.new_state || {},
          normalized_state: item.metadata?.normalized_state || {},
          primary_state: item.metadata?.primary_state,
          health_status: item.metadata?.health_status,
          activity_summary: item.metadata?.activity_summary,
          last_signal: item.metadata?.last_signal,
        },
        item.description,
      )
    : item.description;
  const runtimeMeta = [
    item.metadata?.origin ? originLabel(item.metadata.origin) : null,
    item.metadata?.initiatorType ? cleanRuntimeText(item.metadata.initiatorType, "") : null,
    item.metadata?.primary_state ? statusLabel(item.metadata.primary_state, "") : null,
    item.metadata?.health_status ? healthLabel(item.metadata.health_status, "") : null,
    typeof item.metadata?.confidence === "number" ? `Confidence ${Math.round(item.metadata.confidence * 100)}%` : null,
    item.metadata?.recommendedAction ? cleanRuntimeText(item.metadata.recommendedAction, "") : null,
  ].filter(Boolean);
  const deviceName = [item.target?.name, item.metadata?.device_name].find((value) => typeof value === "string" && value.trim() && !/^(unknown|device|switch|lock)$/i.test(value.trim()));
  const title = item.category === "device" && deviceName && /^device\b/i.test(item.title) ? item.title.replace(/^device\b/i, () => String(deviceName)) : item.title;
  const detail = item.category === "device" && /^(online|offline)$/i.test(String(deviceSummary).trim()) && title.toLowerCase().endsWith(String(deviceSummary).trim().toLowerCase()) ? null : deviceSummary;
  const content = (
    <>
      <div className="flex items-center gap-2.5">
        <span className="oyi-activity-event-icon grid h-7 w-7 shrink-0 place-items-center rounded-full"><Icon className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium tracking-[-0.015em] text-[color:var(--ois-foreground)]">{title}</div>
          {detail ? <div className="mt-0.5 break-words text-[12px] text-[color:var(--ois-ink-550)]">{detail}</div> : null}
        </div>
        {item.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.thumbnail_url} alt="" className="h-8 w-8 rounded-[12px] object-cover" />
        ) : item.severity === "critical" || item.severity === "high" ? (
          <span className="rounded-full bg-[var(--ois-wash-50)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--ois-semantic-danger)]">{item.severity === "critical" ? "Critical" : "High"}</span>
        ) : (
          <span className="max-w-[58px] truncate text-[11px] text-[color:var(--ois-ink-550)]">{item.label && item.label !== "unknown" ? item.label : item.category}</span>
        )}
        {actionable ? <ChevronRight className="h-4 w-4 text-[color:var(--ois-ink-550)]" /> : null}
      </div>
      {runtimeMeta.length ? <div className="mt-1 pl-[42px] text-[10px] text-[color:var(--ois-ink-550)]">{runtimeMeta.slice(0, 3).join(" • ")}</div> : null}
    </>
  );
  return (
    <article className="relative oyi-activity-entry" data-tone={tone.tone}>
      <div className="absolute -left-[64px] top-[15px] w-[48px] pr-1 text-right text-[11px] font-medium text-[color:var(--ois-ink-550)]">{formatTime(item.occurred_at)}</div>
      <div className="oyi-activity-marker absolute -left-[12px] top-[18px] h-[7px] w-[7px] rounded-full" aria-hidden="true"/>
      {actionable ? (
        <button type="button" onClick={() => {
          const notificationId = notificationIdFromActivity(item);
          if (notificationId) {
            markNotificationsRead([notificationId]);
            void acknowledgeActivityEvent(item);
          }
          if (item.action?.href) router.push(item.action.href);
        }} aria-label={`${title}: ${item.action?.label || "Open"}`} className="oyi-activity-row w-full text-left transition">
          {content}
        </button>
      ) : (
        <div className="oyi-activity-row">
          {content}
        </div>
      )}
    </article>
  );
}

function ActivitySkeleton() {
  return (
    <div className="space-y-2.5">
      {[0, 1, 2].map((item) => (
        <div key={item} className="oyi-activity-row">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-[var(--ois-wash-100)]" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-2/3 rounded-full bg-[var(--ois-wash-100)]" />
              <div className="h-2.5 w-1/2 rounded-full bg-[var(--ois-wash-50)]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
