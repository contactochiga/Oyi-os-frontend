"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConsumerShell from "@/app/components/ConsumerShell";
import RuntimeExplainabilityCard from "@/app/components/runtime/RuntimeExplainabilityCard";
import {
  visitorService,
  type VisitorAccess,
  type VisitorStatus,
} from "@/services/visitorService";
import { loadOyiCoreExecutionHistory } from "@/services/oyiCoreRuntimeService";
import { useRuntimeIntelligenceStore } from "@/store/useRuntimeIntelligenceStore";

import {
  UserPlus,
  Clock,
  CheckCircle,
  XCircle,
  User,
  Phone,
  Calendar,
  QrCode,
  Link as LinkIcon,
} from "lucide-react";

import { motion } from "framer-motion";

// -------------------------------
// helpers (prefixed to avoid collisions)
// -------------------------------
function vWhen(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function vClampCount(n: any) {
  const x = Number(n ?? 0);
  if (!Number.isFinite(x) || x < 0) return 0;
  return Math.floor(x);
}

function vMaskPhone(p?: string | null) {
  const s = String(p || "");
  if (s.length < 6) return s || "—";
  return `${s.slice(0, 3)}•••${s.slice(-2)}`;
}

function vInitialsFromName(name?: string | null) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!parts.length) return "V";
  const a = parts[0]?.[0] || "V";
  const b = parts.length > 1 ? parts[1]?.[0] : "";
  return (a + b).toUpperCase();
}

function vEffectiveStatus(v:VisitorAccess, now=Date.now()):VisitorStatus {
  const status=String(v.status||"").toLowerCase();
  const expiry=Date.parse(v.expires_at||"");
  if(["active","approved","pending","entered"].includes(status)&&Number.isFinite(expiry)&&expiry<=now)return "expired";
  return status;
}
function vStatusLabel(status: VisitorStatus) {
  const s = String(status || "").toLowerCase();
  if (s === "expired") return "Expired";
  if (s === "approved") return "Approved";
  if (s === "active") return "Active";
  if (s === "entered") return "Checked-in";
  if (s === "exited") return "Checked-out";
  if (s === "denied") return "Rejected";
  if (s === "pending") return "Pending";
  return String(status || "—");
}

function vStatusTone(status: VisitorStatus) {
  const s = String(status || "").toLowerCase();

  if (s === "approved" || s === "active")
    return {
      pill: "border-emerald-500/20 bg-emerald-500/10 text-emerald-200",
      iconBg: "bg-emerald-500/10 border-emerald-500/20",
      icon: <CheckCircle className="h-4 w-4 text-emerald-200" />,
    };

  if (s === "entered")
    return {
      pill: "border-sky-500/20 bg-sky-500/10 text-sky-200",
      iconBg: "bg-sky-500/10 border-sky-500/20",
      icon: <CheckCircle className="h-4 w-4 text-sky-200" />,
    };

  if (s === "exited")
    return {
      pill: "border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-[color:var(--ois-ink-700)]",
      iconBg: "bg-[var(--ois-wash-50)] border-[var(--ois-line-100)]",
      icon: <Clock className="h-4 w-4 text-[color:var(--ois-ink-700)]" />,
    };

  if (s === "denied" || s === "rejected")
    return {
      pill: "border-red-500/20 bg-red-500/10 text-red-200",
      iconBg: "bg-red-500/10 border-red-500/20",
      icon: <XCircle className="h-4 w-4 text-red-200" />,
    };

  if (s === "pending")
    return {
      pill: "border-amber-500/20 bg-amber-500/10 text-amber-200",
      iconBg: "bg-amber-500/10 border-amber-500/20",
      icon: <Clock className="h-4 w-4 text-amber-200" />,
    };

  return {
    pill: "border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-[color:var(--ois-ink-700)]",
    iconBg: "bg-[var(--ois-wash-50)] border-[var(--ois-line-100)]",
    icon: <User className="h-4 w-4 text-[color:var(--ois-ink-700)]" />,
  };
}

function vIsActiveStatus(status: VisitorStatus) {
  const s = String(status || "").toLowerCase();
  return s === "active" || s === "entered" || s === "checked-in";
}

function vIsPendingStatus(status: VisitorStatus) {
  const s = String(status || "").toLowerCase();
  return s === "pending";
}

function vIsApprovedStatus(status: VisitorStatus) {
  const s = String(status || "").toLowerCase();
  return s === "approved";
}

function Pill({ className = "", children }: { className?: string; children: any }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] leading-none px-2 py-1.5 rounded-full border ${className}`}
    >
      {children}
    </span>
  );
}

// -------------------------------
// Page (ONLY ONE DEFAULT EXPORT)
// -------------------------------
export default function VisitorsWorkspace({ embedded = false, homeId, estateId, onVisitorSelected }: { embedded?: boolean; homeId?: string; estateId?: string; onVisitorSelected?: (id: string | null)=>void }) {
  // form (same logic)
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [purpose, setPurpose] = useState("");
  const [mode, setMode] = useState<"code" | "link">("code");
  const [expiresHours, setExpiresHours] = useState<number>(6);

  const canCreate = useMemo(
    () => name.trim().length >= 2 && phone.trim().length >= 7,
    [name, phone]
  );

  // create response
  const [created, setCreated] = useState<{
    id?: string;
    code?: string | null;
    link?: string | null;
    qr?: string | null;
  } | null>(null);

  // list
  const [items, setItems] = useState<VisitorAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30000);return()=>window.clearInterval(timer);},[]);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // details modal
  const [openInfo, setOpenInfo] = useState(false);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoErr, setInfoErr] = useState<string | null>(null);
  const [infoItem, setInfoItem] = useState<VisitorAccess | null>(null);
  const [visitorExecutions, setVisitorExecutions] = useState<Array<Record<string, any>>>([]);

  // UI state
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [tab, setTab] = useState<"all" | "pending" | "active">("all");
  const latestAwareness = useRuntimeIntelligenceStore((state) => state.latestAwareness);
  const latestRecommendations = useRuntimeIntelligenceStore((state) => state.latestRecommendations);

  async function loadMine() {
    setLoading(true);
    setErr(null);
    try {
      const list = await visitorService.listMine({strict:true});
      setItems(Array.isArray(list) ? list.filter(v=>!embedded || (v.home_id===homeId && v.estate_id===estateId)) : []);
    } catch (e: any) {
      setItems([]);
      setErr(e?.message || "Failed to load visitors");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMine();
  }, []);

  const consumedVisitorLink=useRef("");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const visitorId = String(new URLSearchParams(window.location.search).get("visitorId") || "").trim();
    if (!visitorId || !items.length) return;
    const found = items.find((item) => String(item.id) === visitorId);
    if (found && consumedVisitorLink.current!==visitorId) {consumedVisitorLink.current=visitorId;void openVisitorInfo(visitorId);}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  async function createVisitor() {
    if (!canCreate || (embedded && (!homeId || !estateId))) return;

    setCreating(true);
    setErr(null);
    setCreated(null);

    try {
      const res: any = await visitorService.create({
        name: name.trim(),
        phone: phone.trim(),
        purpose: purpose.trim() || undefined,
        navigation_mode: mode,
        expires_hours: Number.isFinite(expiresHours) ? expiresHours : undefined,
      });

      if (res?.error) {
        setErr(String(res.error));
        return;
      }

      const v: VisitorAccess | undefined = res?.visitor;
      if (embedded && (v?.home_id!==homeId || v?.estate_id!==estateId)) { setErr("Invitation response scope could not be verified. Refresh visitors before retrying."); return; }

      setCreated({
        id: v?.id,
        code: res?.code ?? v?.access_code ?? null,
        link: res?.link ?? null,
        qr: res?.qr ?? null,
      });

      // reset form lightly (keep mode/expiry)
      setName("");
      setPhone("");
      setPurpose("");

      setShowAddDialog(false);
      await loadMine();
    } catch (e: any) {
      setErr(e?.message || "Failed to create visitor");
    } finally {
      setCreating(false);
    }
  }

  const detailSequence = useRef(0);
  function closeVisitorInfo(){detailSequence.current++;setOpenInfo(false);setInfoItem(null);onVisitorSelected?.(null);}
  async function openVisitorInfo(id: string) {
    if (embedded && !items.some(v=>v.id===id && v.home_id===homeId && v.estate_id===estateId)) return;
    const ticket=++detailSequence.current;
    onVisitorSelected?.(null);
    setOpenInfo(true);
    setInfoLoading(true);
    setInfoErr(null);
    setInfoItem(null);
    setVisitorExecutions([]);

    try {
      const res: any = await visitorService.getInfo(id);
      if(ticket!==detailSequence.current)return;
      if (res?.error) {
        setInfoErr(String(res.error));
        return;
      }
      if (embedded && (res?.visitor?.home_id!==homeId || res?.visitor?.estate_id!==estateId)) { setInfoErr("Visitor context could not be verified."); return; }
      setInfoItem(res?.visitor || null);
      if (embedded) { if(res?.visitor?.id===id)onVisitorSelected?.(id); return; }
      const runtime = await loadOyiCoreExecutionHistory({ limit: 8, action: "visitor" }).catch(() => []);
      setVisitorExecutions(Array.isArray(runtime) ? runtime : []);
    } catch (e: any) {
      if(ticket===detailSequence.current)setInfoErr(e?.message || "Failed to load visitor info");
    } finally {
      if(ticket===detailSequence.current)setInfoLoading(false);
    }
  }

  function copy(text?: string | null) {
    if (!text) return;
    try {
      navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
  }

  const activeVisitors = useMemo(
    () => items.filter((v) => vIsActiveStatus(vEffectiveStatus(v,now)) && Number.isFinite(Date.parse(v.expires_at||"")) && Date.parse(v.expires_at||"")>now),
    [items,now]
  );
  const pendingVisitors = useMemo(
    () => items.filter((v) => vIsPendingStatus(vEffectiveStatus(v,now))),
    [items,now]
  );
  const approvedVisitors = useMemo(
    () => items.filter((v) => vIsApprovedStatus(v.status)),
    [items]
  );

  const tabItems = useMemo(() => {
    if (tab === "pending") return pendingVisitors;
    if (tab === "active") return activeVisitors;
    return items;
  }, [tab, items, pendingVisitors, activeVisitors]);

  const sortedTabItems = useMemo(() => {
    return [...tabItems].sort((a, b) => {
      const ta = new Date(a.created_at || 0).getTime();
      const tb = new Date(b.created_at || 0).getTime();
      return tb - ta;
    });
  }, [tabItems]);

  const pendingCount = vClampCount(pendingVisitors.length);
  const strip = [
    { label: "Active", value: activeVisitors.length },
    { label: "Pending", value: pendingVisitors.length },
    { label: "Approved", value: approvedVisitors.length },
    { label: "Runtime", value: visitorExecutions.length },
  ];
  const addVisitorAction = (
    <section className="flex items-center justify-end gap-2">
      <button
        onClick={() => setShowAddDialog(true)}
        className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/18 bg-sky-400/10 px-3 py-2 text-xs font-medium text-sky-100 shadow-[0_0_18px_rgba(0,132,255,0.14)] transition active:scale-[0.98]"
        type="button"
      >
        <UserPlus className="h-3.5 w-3.5" />
        Add Visitor
      </button>
    </section>
  );

  const content = (<> {embedded ? <div className="mb-4 space-y-3">{addVisitorAction}<div className="grid grid-cols-3 gap-2">{[{label:"Active",count:activeVisitors.length},{label:"Pending",count:pendingVisitors.length},{label:"Total passes",count:items.length}].map(metric=><div key={metric.label} className="rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-module-card)] p-3"><div className="text-xl font-semibold">{loading || err ? "—" : metric.count}</div><div className="mt-1 text-xs text-[color:var(--ois-ink-550)]">{metric.label}</div></div>)}</div></div> : null}
      <div className="oyi-living-page space-y-3 pb-8">
      {err && (
        <div className="mb-4 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {err}
        </div>
      )}

      {/* Created result */}
      {created && (
        <div className="mt-4 rounded-3xl border border-emerald-500/20 bg-emerald-500/10 p-4">
          <div className="text-sm font-medium text-emerald-100">Access created</div>
          <div className="text-xs text-emerald-100/70 mt-1">
            Share the code/link with security or the visitor.
          </div>

          <div className="mt-4 grid gap-3">
            <div className="rounded-2xl border border-emerald-500/20 bg-black/20 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-[11px] text-emerald-100/70 inline-flex items-center gap-2">
                  <QrCode className="h-3 w-3" />
                  Access code
                </div>
                <button
                  onClick={() => copy(created.code)}
                  className="text-[11px] text-emerald-100 underline"
                  type="button"
                >
                  Copy
                </button>
              </div>
              <div className="mt-1 text-sm text-[color:var(--ois-foreground)] font-mono">{created.code || "—"}</div>
            </div>

            {created.link ? (
              <div className="rounded-2xl border border-emerald-500/20 bg-black/20 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[11px] text-emerald-100/70 inline-flex items-center gap-2">
                    <LinkIcon className="h-3 w-3" />
                    Access link
                  </div>
                  <button
                    onClick={() => copy(created.link)}
                    className="text-[11px] text-emerald-100 underline"
                    type="button"
                  >
                    Copy
                  </button>
                </div>
                <div className="mt-2 text-xs text-[color:var(--ois-ink-900)] break-all">{created.link}</div>
              </div>
            ) : null}

            {created.qr ? (
              <div className="rounded-2xl border border-emerald-500/20 bg-black/20 px-4 py-3">
                <div className="text-[11px] text-emerald-100/70 mb-2 inline-flex items-center gap-2">
                  <QrCode className="h-3 w-3" />
                  QR
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={created.qr}
                  alt="Visitor QR"
                  className="w-40 h-40 rounded-2xl border border-emerald-500/20 bg-black/30"
                />
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="grid grid-cols-3 rounded-[18px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-1">
        <button
          type="button"
          onClick={() => setTab("all")}
          className={`rounded-xl px-3 py-1.5 text-[12px] transition ${
            tab === "all" ? "oyi-visitor-selected bg-[#254565] text-white" : "text-[color:var(--ois-ink-700)] hover:bg-[var(--ois-wash-100)]"
          }`}
        >
          All
        </button>

        <button
          type="button"
          onClick={() => setTab("pending")}
          className={`rounded-xl px-3 py-1.5 text-[12px] transition inline-flex items-center justify-center gap-2 ${
            tab === "pending" ? "oyi-visitor-selected bg-[#254565] text-white" : "text-[color:var(--ois-ink-700)] hover:bg-[var(--ois-wash-100)]"
          }`}
        >
          Pending
          {pendingCount > 0 ? (
            <span className="inline-flex min-w-6 justify-center rounded-full bg-[var(--ois-wash-100)] border border-[var(--ois-line-100)] text-[11px] px-2 py-0.5">
              {pendingCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setTab("active")}
          className={`rounded-xl px-3 py-1.5 text-[12px] transition ${
            tab === "active" ? "oyi-visitor-selected bg-[#254565] text-white" : "text-[color:var(--ois-ink-700)] hover:bg-[var(--ois-wash-100)]"
          }`}
        >
          Active
        </button>
      </div>

      {/* List */}
      <div>
        {loading && items.length === 0 ? (
          <div className="flex items-center gap-3 text-sm text-[color:var(--ois-ink-600)]">
            <div className="w-4 h-4 border-2 border-[var(--ois-line-200)] border-t-white rounded-full animate-spin" />
            Loading…
          </div>
        ) : sortedTabItems.length === 0 ? (
          <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] p-5 text-sm text-[color:var(--ois-ink-600)]">
            {tab === "pending"
              ? "No pending visitor requests."
              : tab === "active"
              ? "No active visitors in the estate."
              : "No visitors yet."}
          </div>
        ) : (
          <div className={embedded?"grid gap-2":"grid gap-3 lg:grid-cols-2 xl:grid-cols-3"}>
            {sortedTabItems.slice(0, 50).map((v) => (
              <VisitorCard
                key={v.id}
                v={v}
                onOpen={() => openVisitorInfo(v.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Add Visitor Dialog */}
      {showAddDialog && (
        <div className="fixed inset-0 z-[130]">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => (creating ? null : setShowAddDialog(false))}
          />
          <div className="absolute left-0 right-0 top-16 px-4">
            <div className="max-w-xl mx-auto">
              <div className="rounded-3xl border border-[var(--ois-line-100)] bg-[var(--ois-module-dialog)] shadow-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--ois-line-100)] flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[color:var(--ois-foreground)]">Register New Visitor</div>
                    <div className="text-xs text-[color:var(--ois-ink-400)] mt-1">Submit a visitor access request</div>
                  </div>

                  <button
                    className="rounded-xl px-2 py-1 text-[color:var(--ois-ink-700)] hover:bg-[var(--ois-wash-50)]"
                    onClick={() => (creating ? null : setShowAddDialog(false))}
                    aria-label="Close"
                    type="button"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-4 space-y-3">
                  <div>
                    <div className="text-[12px] text-[color:var(--ois-ink-600)] mb-2">Visitor Name *</div>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter visitor name"
                      className="w-full rounded-2xl bg-[var(--ois-settings-control)] border border-[var(--ois-line-150)] px-4 py-3 text-sm text-[color:var(--ois-foreground)] placeholder-[var(--ois-ink-300)] outline-none"
                      disabled={creating}
                    />
                  </div>

                  <div>
                    <div className="text-[12px] text-[color:var(--ois-ink-600)] mb-2">Phone Number *</div>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 08012345678"
                      className="w-full rounded-2xl bg-[var(--ois-settings-control)] border border-[var(--ois-line-150)] px-4 py-3 text-sm text-[color:var(--ois-foreground)] placeholder-[var(--ois-ink-300)] outline-none"
                      disabled={creating}
                    />
                  </div>

                  <div>
                    <div className="text-[12px] text-[color:var(--ois-ink-600)] mb-2">Purpose (optional)</div>
                    <input
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      placeholder="e.g., Delivery, Personal visit"
                      className="w-full rounded-2xl bg-[var(--ois-settings-control)] border border-[var(--ois-line-150)] px-4 py-3 text-sm text-[color:var(--ois-foreground)] placeholder-[var(--ois-ink-300)] outline-none"
                      disabled={creating}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[12px] text-[color:var(--ois-ink-600)] mb-2">Mode</div>
                      <select
                        value={mode}
                        onChange={(e) => setMode(e.target.value as any)}
                        className="w-full rounded-2xl bg-[var(--ois-settings-control)] border border-[var(--ois-line-150)] px-4 py-3 text-sm text-[color:var(--ois-foreground)] outline-none"
                        disabled={creating}
                      >
                        <option value="code">Access Code</option>
                        <option value="link">Access Link</option>
                      </select>
                    </div>

                    <div>
                      <div className="text-[12px] text-[color:var(--ois-ink-600)] mb-2">Expires</div>
                      <select
                        value={expiresHours}
                        onChange={(e) => setExpiresHours(Number(e.target.value))}
                        className="w-full rounded-2xl bg-[var(--ois-settings-control)] border border-[var(--ois-line-150)] px-4 py-3 text-sm text-[color:var(--ois-foreground)] outline-none"
                        disabled={creating}
                      >
                        <option value={1}>1 hour</option>
                        <option value={3}>3 hours</option>
                        <option value={6}>6 hours</option>
                        <option value={12}>12 hours</option>
                        <option value={24}>24 hours</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-2 flex gap-2">
                    <button
                      onClick={() => setShowAddDialog(false)}
                      disabled={creating}
                      className="flex-1 py-3 rounded-2xl bg-[var(--ois-wash-100)] text-[color:var(--ois-foreground)] text-sm border border-[var(--ois-line-100)] hover:bg-[var(--ois-wash-150)] transition disabled:opacity-50"
                      type="button"
                    >
                      Cancel
                    </button>

                    <button
                      onClick={createVisitor}
                      disabled={!canCreate || creating}
                      className="flex-1 py-3 rounded-2xl oyi-visitor-selected bg-[#254565] text-white text-sm font-semibold hover:opacity-90 disabled:opacity-40 transition"
                      type="button"
                    >
                      {creating ? "Submitting…" : "Submit Request"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Info modal */}
      {openInfo && (
        <div className={embedded?"relative":"fixed inset-0 z-[120]"}>
          <div
            className={embedded?"hidden":"absolute inset-0 bg-black/70 backdrop-blur-sm"}
            onClick={closeVisitorInfo}
          />
          <div className={embedded?"relative":"absolute left-0 right-0 top-20 px-4"}>
            <div className="max-w-3xl mx-auto">
              <div className="rounded-3xl border border-[var(--ois-line-100)] bg-[var(--ois-module-dialog)] shadow-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--ois-line-100)] flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[color:var(--ois-foreground)] truncate">Visitor</div>
                    <div className="text-xs text-[color:var(--ois-ink-400)] mt-1">Details & access info</div>
                  </div>

                  <button
                    className="rounded-xl px-2 py-1 text-[color:var(--ois-ink-700)] hover:bg-[var(--ois-wash-50)]"
                    onClick={closeVisitorInfo}
                    aria-label="Close"
                    type="button"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-4">
                  {infoLoading ? (
                    <div className="flex items-center gap-3 text-sm text-[color:var(--ois-ink-600)]">
                      <div className="w-4 h-4 border-2 border-[var(--ois-line-200)] border-t-white rounded-full animate-spin" />
                      Loading…
                    </div>
                  ) : infoErr ? (
                    <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                      {infoErr}
                    </div>
                  ) : infoItem ? (
                    <div className="space-y-3">
                      {!embedded ? <RuntimeExplainabilityCard
                        heading={`${infoItem.visitor_name || "Visitor"} execution timeline`}
                        summary="Arrival, verification, approval chain, and departure are paired with runtime history when available."
                        awareness={latestAwareness}
                        recommendation={latestRecommendations[0] || null}
                        executionHistory={visitorExecutions}
                      /> : null}

                      <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                        <div className="text-[11px] text-[color:var(--ois-ink-400)]">Name</div>
                        <div className="text-sm text-[color:var(--ois-foreground)] mt-1">{infoItem.visitor_name}</div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                          <div className="text-[11px] text-[color:var(--ois-ink-400)]">Phone</div>
                          <div className="text-sm text-[color:var(--ois-foreground)] mt-1">{infoItem.visitor_phone}</div>
                        </div>

                        <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                          <div className="text-[11px] text-[color:var(--ois-ink-400)]">Status</div>
                          <div className="text-sm text-[color:var(--ois-foreground)] mt-1">{vStatusLabel(vEffectiveStatus(infoItem,now))}</div>
                        </div>
                      </div>

                      <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                        <div className="text-[11px] text-[color:var(--ois-ink-400)]">Purpose</div>
                        <div className="text-sm text-[color:var(--ois-foreground)] mt-1">{infoItem.purpose || "—"}</div>
                      </div>

                      <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                        <div className="text-[11px] text-[color:var(--ois-ink-400)]">Access code</div>
                        <div className="text-sm text-[color:var(--ois-foreground)] mt-1 font-mono">{infoItem.access_code}</div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                          <div className="text-[11px] text-[color:var(--ois-ink-400)]">Created</div>
                          <div className="text-sm text-[color:var(--ois-foreground)] mt-1">{vWhen(infoItem.created_at)}</div>
                        </div>

                        <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-4 py-3">
                          <div className="text-[11px] text-[color:var(--ois-ink-400)]">Expires</div>
                          <div className="text-sm text-[color:var(--ois-foreground)] mt-1">{vWhen(infoItem.expires_at)}</div>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => copy(infoItem.access_code)}
                          className="flex-1 py-3 rounded-2xl bg-[var(--ois-wash-100)] text-[color:var(--ois-foreground)] text-sm border border-[var(--ois-line-100)] hover:bg-[var(--ois-wash-150)] transition"
                          type="button"
                        >
                          Copy code
                        </button>

                        <button
                          onClick={closeVisitorInfo}
                          className="flex-1 py-3 rounded-2xl oyi-visitor-selected bg-[#254565] text-white text-sm font-medium hover:opacity-90 transition"
                          type="button"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm text-[color:var(--ois-ink-600)]">—</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </>
  );
  return embedded ? content : <ConsumerShell title="Visitor Access" strip={strip} hideStrip preStripSlot={addVisitorAction} wide>{content}</ConsumerShell>;
}

function VisitorCard({ v, onOpen }: { v: VisitorAccess; onOpen: () => void }) {
  const tone = vStatusTone(vEffectiveStatus(v));
  const initials = vInitialsFromName(v.visitor_name);

  return (
    <motion.button
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onOpen}
      className="oyi-presence-row w-full text-left rounded-[20px] transition hover:bg-[var(--ois-wash-55)]"
      type="button"
    >
      <div className="p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`h-9 w-9 rounded-[16px] border flex items-center justify-center ${tone.iconBg}`}>
              <span className="text-[color:var(--ois-foreground)] font-semibold text-sm">{initials}</span>
            </div>

            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[color:var(--ois-foreground)] truncate">
                {v.visitor_name || "Visitor"}
              </div>

              <div className="text-xs text-[color:var(--ois-ink-450)] mt-1 flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <Phone className="h-3 w-3" />
                  {vMaskPhone(v.visitor_phone)}
                </span>

                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {vWhen(v.created_at)}
                </span>
              </div>
            </div>
          </div>

          <Pill className={tone.pill}>
            {tone.icon}
            {vStatusLabel(vEffectiveStatus(v))}
          </Pill>
        </div>

        <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-[color:var(--ois-ink-420)]">
          <span className="truncate">{v.purpose || "Visitor access"} · {v.expires_at ? "Expires "+vWhen(v.expires_at) : "Expiry unverified"}</span>
          <span className="shrink-0 text-sky-100/54">View details →</span>
        </div>
      </div>
    </motion.button>
  );
}
