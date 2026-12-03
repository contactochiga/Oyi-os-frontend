// src/app/maintenance/page.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConsumerShell from "../components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "../components/ConsumerDesktopRail";
import OyiConversationWorkspace from "../components/OyiConversationWorkspace";
import { LayoutDashboard, ClipboardList, History, Paperclip, Camera, Image as ImageIcon, X } from "lucide-react";
import useActiveContext from "@/hooks/useActiveContext";
import {roomsService,type RoomDTO} from "@/services/roomsService";
import { maintenanceService, type MaintenanceTicket, type MaintenanceDetail } from "@/services/maintenanceService";
import { FiCheckCircle, FiChevronRight, FiDroplet, FiTool, FiWind, FiZap } from "react-icons/fi";

function pill(status?: string) {
  const s = String(status || "open").toLowerCase();
  const base = "inline-flex text-[11px] px-2 py-1 rounded-full border";

  if (s === "resolved") return `${base} bg-emerald-500/10 text-emerald-200 border-emerald-500/20`;
  if (s === "in_progress" || s === "in progress")
    return `${base} bg-amber-500/10 text-amber-200 border-amber-500/20`;
  return `${base} bg-white/5 text-white/70 border-white/10`;
}

function nice(s?: string) {
  const x = String(s || "open").replaceAll("_", " ");
  return x.charAt(0).toUpperCase() + x.slice(1);
}

function when(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString([], {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pickErr(e: any, fallback: string) {
  return e?.response?.data?.error || e?.response?.data?.message || e?.message || fallback;
}

const QUICK_CATEGORIES = [
  ["Electrician", "electricity", FiZap],
  ["Plumber", "water", FiDroplet],
  ["HVAC", "hvac", FiWind],
  ["Carpenter", "carpentry", FiTool],
  ["Cleaning", "cleaning", FiCheckCircle],
  ["Gardening", "gardening", FiCheckCircle],
  ["Generator", "generator", FiZap],
  ["Water System", "water", FiDroplet],
] as const;

function isTerminal(status?: string) { return ["resolved","completed","verified","closed","cancelled","canceled"].includes(String(status||"").toLowerCase()); }
function progressIndex(status?: string) {
  const s = String(status || "open").toLowerCase();
  if (/resolved|completed|verified|closed/.test(s)) return 3;
  if (/in_progress|in progress|working/.test(s)) return 2;
  if (/assigned|accepted/.test(s)) return 1;
  return 0;
}

function isOverdue(ticket: MaintenanceTicket) {
  const status = String(ticket.status || "").toLowerCase();
  // No local time-based SLA inference. Only a recorded overdue status is evidence.
  return status === "overdue";
}

function cleanRequestTitle(ticket: MaintenanceTicket) {
  const raw = String(ticket.title || ticket.description || "Maintenance request").trim();
  return raw
    .replace(/^create\s+(a\s+)?(?:maintenance|maintainance)\s+request\s+(for\s+)?/i, "")
    .replace(/^(?:maintenance|maintainance)\s+request\s+(for\s+)?/i, "")
    .replace(/\s+/g, " ")
    .replace(/^ac\b/i, "AC")
    .replace(/^hvac\b/i, "HVAC")
    .trim() || "Maintenance request";
}

function requestSubject(ticket: MaintenanceTicket) {
  const title = cleanRequestTitle(ticket);
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function statusTone(status?: string, overdue = false) {
  const active = progressIndex(status);
  const done = active >= 3;
  if (["cancelled","canceled","blocked","verified","closed","accepted"].includes(String(status||"").toLowerCase())) return {key:String(status),text:nice(status),accent:"text-white/65",line:"bg-white/30",dot:"border-white/30 bg-white/30",pill:"border-white/10 bg-white/5 text-white/70",icon:"border-white/10 bg-white/5 text-white/70"};
  if (overdue) return {
    key: "overdue",
    text: "Overdue",
    accent: "text-red-200",
    line: "bg-red-300/68",
    dot: "border-red-200 bg-red-300 shadow-[0_0_10px_rgba(248,113,113,0.42)]",
    pill: "border-red-300/18 bg-red-500/10 text-red-100 shadow-[0_0_12px_rgba(248,113,113,0.08)]",
    icon: "border-red-300/12 bg-red-400/10 text-red-100",
  };
  if (done) return {
    key: "completed",
    text: "Completed",
    accent: "text-emerald-200",
    line: "bg-emerald-300/72",
    dot: "border-emerald-200 bg-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.40)]",
    pill: "border-emerald-300/18 bg-emerald-400/10 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.08)]",
    icon: "border-emerald-300/12 bg-emerald-400/10 text-emerald-200",
  };
  if (active === 2) return {
    key: "in_progress",
    text: "In Progress",
    accent: "text-violet-200",
    line: "bg-violet-300/68",
    dot: "border-violet-200 bg-violet-300 shadow-[0_0_10px_rgba(167,139,250,0.42)]",
    pill: "border-violet-300/18 bg-violet-400/10 text-violet-200 shadow-[0_0_12px_rgba(167,139,250,0.08)]",
    icon: "border-violet-300/12 bg-violet-400/10 text-violet-200",
  };
  if (active === 1) return {
    key: "assigned",
    text: "Assigned",
    accent: "text-amber-200",
    line: "bg-amber-300/68",
    dot: "border-amber-200 bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.38)]",
    pill: "border-amber-300/18 bg-amber-400/10 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.08)]",
    icon: "border-amber-300/12 bg-amber-400/10 text-amber-200",
  };
  return {
    key: "requested",
    text: "Open",
    accent: "text-sky-200",
    line: "bg-sky-300/70",
    dot: "border-sky-100 bg-sky-300 shadow-[0_0_10px_rgba(56,189,248,0.44)]",
    pill: "border-sky-300/20 bg-sky-400/10 text-sky-200 shadow-[0_0_12px_rgba(56,189,248,0.10)]",
    icon: "border-sky-300/12 bg-sky-400/10 text-sky-200",
  };
}

function categoryIcon(category?: string) {
  const text = String(category || "").toLowerCase();
  if (/water|plumb|leak/.test(text)) return FiDroplet;
  if (/hvac|ac|air|cool/.test(text)) return FiWind;
  if (/electric|power|light|generator/.test(text)) return FiZap;
  return FiTool;
}

function MaintenanceProgress({ status, overdue = false }: { status?: string; overdue?: boolean }) {
  const active = progressIndex(status);
  const labels = ["Requested", "Assigned", "In Progress", "Completed"];
  if (["cancelled","canceled","blocked"].includes(String(status||"").toLowerCase())) return <p className="mt-3 text-xs text-white/60">{nice(status)}</p>;
  const tone = statusTone(status, overdue);
  return (
    <div className="mt-3.5 w-full max-w-[240px]">
      <div className="flex items-center">
        {labels.map((label, index) => (
          <div key={label} className="flex flex-1 items-center last:flex-none">
            <span className={`relative z-10 h-2.5 w-2.5 rounded-full border transition ${index === active || active >= 3 ? tone.dot : index < active ? "border-white/42 bg-transparent" : "border-white/20 bg-[#07101a]"}`} />
            {index < labels.length - 1 ? <span className={`-mx-px h-px flex-1 transition ${index < active || active >= 3 ? tone.line : "bg-white/14"}`} /> : null}
          </div>
        ))}
      </div>
      <div className={`mt-1.5 text-[11px] font-medium tracking-[-0.025em] ${tone.accent}`}>{overdue ? "Overdue" : nice(status)}</div>
    </div>
  );
}

function QuickRequestChip({ label, category, Icon, onClick }: { label: string; category: string; Icon: any; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-11 shrink-0 snap-start items-center gap-1.5 rounded-full border border-white/[0.075] bg-[linear-gradient(145deg,rgba(255,255,255,0.046),rgba(255,255,255,0.014))] px-3.5 text-[12px] font-semibold text-white/80 shadow-[0_10px_26px_rgba(0,0,0,0.22)] backdrop-blur-2xl transition hover:border-sky-300/20 hover:bg-sky-400/[0.052] active:scale-[0.98]"
    >
      <Icon className={`h-3.5 w-3.5 ${/water/.test(category) ? "text-cyan-200" : /hvac/.test(category) ? "text-sky-200" : /clean|garden/.test(category) ? "text-violet-200" : "text-amber-200"}`} />
      {label}
    </button>
  );
}

function StatusPill({ status, overdue = false }: { status?: string; overdue?: boolean }) {
  const tone = statusTone(status, overdue);
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tone.pill}`}>{overdue ? "Overdue" : tone.text}</span>;
}

function RequestFeatureCard({ ticket, onOpen }: { ticket: MaintenanceTicket; onOpen: () => void }) {
  const overdue = isOverdue(ticket);
  const tone = statusTone(ticket.status, overdue);
  const Icon = categoryIcon(ticket.category || cleanRequestTitle(ticket));
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group w-full rounded-[24px] border border-white/[0.07] bg-[linear-gradient(145deg,rgba(255,255,255,0.048),rgba(255,255,255,0.012))] p-3.5 text-left shadow-[0_14px_44px_rgba(0,0,0,0.30)] backdrop-blur-2xl transition hover:border-sky-300/16 hover:bg-white/[0.052] hover:shadow-[0_0_28px_rgba(56,189,248,0.08),0_16px_48px_rgba(0,0,0,0.32)] active:scale-[0.99]"
    >
      <div className="flex items-center gap-3">
        <span className={`grid h-[48px] w-[48px] shrink-0 place-items-center rounded-[16px] border ${tone.icon} shadow-[0_0_18px_rgba(56,189,248,0.07)]`}>
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-tight tracking-[-0.035em] text-white">{requestSubject(ticket)}</span>
          <span className="mt-1 block truncate text-[11.5px] text-white/42">{ticket.category ? nice(String(ticket.category)) : "General"} • {when(ticket.created_at)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <StatusPill status={ticket.status} overdue={overdue} />
          <FiChevronRight className="h-4 w-4 text-white/42 transition group-hover:translate-x-0.5 group-hover:text-sky-100/74" />
        </span>
      </div>
      <div className="pl-[60px]">
        <MaintenanceProgress status={ticket.status} overdue={overdue} />
      </div>
    </button>
  );
}

function RecentRequestCard({ ticket, onOpen }: { ticket: MaintenanceTicket; onOpen: () => void }) {
  const Icon = categoryIcon(ticket.category || cleanRequestTitle(ticket));
  const tone = statusTone(ticket.status, false);
  return (
    <button type="button" onClick={onOpen} className="group flex w-full items-center gap-3 rounded-[22px] border border-white/[0.07] bg-[linear-gradient(145deg,rgba(255,255,255,0.045),rgba(255,255,255,0.012))] p-3 text-left shadow-[0_12px_38px_rgba(0,0,0,0.26)] backdrop-blur-2xl transition hover:bg-white/[0.055] active:scale-[0.99]">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[14px] border ${tone.icon}`}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold tracking-[-0.035em] text-white">{requestSubject(ticket)}</span>
        <span className="mt-1 block truncate text-[12px] text-white/44">{ticket.category ? nice(String(ticket.category)) : "General"} • {when(ticket.created_at)}</span>
      </span>
      <span className={`shrink-0 text-[11px] font-medium ${tone.accent}`}>{tone.text}</span>
      <FiChevronRight className="h-4 w-4 shrink-0 text-white/42 transition group-hover:translate-x-0.5 group-hover:text-white/70" />
    </button>
  );
}

export default function MaintenancePage() {
  const activeContext = useActiveContext();
  const contextReady = activeContext.ready;
  const requestRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<MaintenanceTicket | null>(null);
  const [detail,setDetail]=useState<MaintenanceDetail|null>(null);
  const [detailError,setDetailError]=useState<string|null>(null);
  const [detailLoading,setDetailLoading]=useState(false);
  const [detailRevision,setDetailRevision]=useState(0);
  const [reviewBusy,setReviewBusy]=useState(false);
  const [reviewRating,setReviewRating]=useState(0);
  const [reviewFeedback,setReviewFeedback]=useState("");
  const [reviewNotice,setReviewNotice]=useState<string|null>(null);
  const reviewEpoch=useRef(0);
  const reviewLock=useRef(false);
  const [askTarget,setAskTarget]=useState<string|null>(null);
  const [view,setView]=useState<"overview"|"requests"|"history">("overview");
  const [query,setQuery]=useState("");

  useEffect(()=>{
    setDetail(null);setDetailError(null);setDetailLoading(false);
    if(!selectedTicket?.id||!contextReady||!activeContext.home_id)return;
    let alive=true;
    setDetailLoading(true);
    void maintenanceService.detail(selectedTicket.id,{home_id:activeContext.home_id,estate_id:activeContext.estate_id}).then(result=>{
      if(!alive)return;
      setDetailLoading(false);
      if("error" in result)setDetailError(result.error);
      else if(result.request?.id===selectedTicket.id)setDetail(result);
      else setDetailError("Request detail confirmation unavailable.");
    });
    return()=>{alive=false;};
  },[selectedTicket?.id,contextReady,activeContext.contextKey,activeContext.home_id,activeContext.estate_id,detailRevision]);

  useEffect(()=>{reviewEpoch.current++;reviewLock.current=false;setReviewBusy(false);setReviewRating(0);setReviewFeedback("");setReviewNotice(null);},[selectedTicket?.id,activeContext.contextKey]);
  async function submitReview(decision:"resolved"|"unresolved"){
    if(reviewLock.current||!selectedTicket?.id||!activeContext.home_id||!contextReady||detail?.request.id!==selectedTicket.id||!["completed","resolved"].includes(detail.request.status))return;
    if(decision==="unresolved"&&!reviewFeedback.trim()){setReviewNotice("Please describe what remains unresolved.");return;}
    const epoch=reviewEpoch.current;
    reviewLock.current=true;setReviewBusy(true);setReviewNotice(null);
    const result=await maintenanceService.review(selectedTicket.id,{home_id:activeContext.home_id,estate_id:activeContext.estate_id},{decision,rating:reviewRating||undefined,feedback:reviewFeedback.trim()||undefined});
    if(epoch!==reviewEpoch.current)return;
    reviewLock.current=false;setReviewBusy(false);
    if(!result.ok){setReviewNotice(result.error||"Review confirmation unavailable. Refresh before retrying.");return;}
    setReviewNotice(result.timeline_recorded===false?"Review saved; history synchronization needs attention.":decision==="resolved"?"Resolution confirmed.":"Request reopened for Facility follow-up.");
    if(result.status)setSelectedTicket(old=>old?{...old,status:result.status!}:old);
    setDetailRevision(v=>v+1);await load();
  }
  const [showNew, setShowNew] = useState(false);
  const [attachments,setAttachments]=useState<File[]>([]);
  const [attachmentError,setAttachmentError]=useState("");
  const [uploadTicketId,setUploadTicketId]=useState<string|null>(null);
  const [mediaItems,setMediaItems]=useState<Array<{id:string;kind:string;url:string;expires_in:number}>>([]);
  const [mediaError,setMediaError]=useState("");
  const [mediaBusy,setMediaBusy]=useState(false);
  const createLock=useRef(false);
  const mediaEpoch=useRef(0);
  function addFiles(files:FileList|null){
    if(!files)return;
    const incoming=Array.from(files);
    if(incoming.some(file=>file.size>5*1024*1024||!["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type))){setAttachmentError("Choose JPEG, PNG, WebP or PDF files up to 5 MB each.");return;}
    if(attachments.length+incoming.length>5){setAttachmentError("Attach up to five files at a time.");return;}
    setAttachmentError("");setAttachments(old=>[...old,...incoming]);
  }
  useEffect(()=>{mediaEpoch.current++;setMediaItems([]);setMediaError("");setMediaBusy(false);},[selectedTicket?.id,activeContext.contextKey]);
  async function retrieveEvidence(){
    if(!selectedTicket?.id||!activeContext.home_id||mediaBusy)return;
    const epoch=++mediaEpoch.current;
    setMediaBusy(true);setMediaError("");setMediaItems([]);
    const result=await maintenanceService.listMedia(selectedTicket.id,{home_id:activeContext.home_id,estate_id:activeContext.estate_id});
    if(epoch!==mediaEpoch.current)return;
    setMediaBusy(false);
    if("error" in result)setMediaError(result.error);else setMediaItems(result.items);
  }

  const [rooms,setRooms]=useState<RoomDTO[]>([]);
  const [roomId,setRoomId]=useState("");
  const [roomError,setRoomError]=useState("");
  useEffect(()=>{setRooms([]);setRoomId("");setRoomError("");if(!contextReady||!activeContext.home_id)return;let alive=true;const home=activeContext.home_id;void roomsService.getRooms(home).then(rows=>{if(alive)setRooms(Array.isArray(rows)?rows.filter(r=>r.home_id===home):[]);}).catch(()=>{if(alive)setRoomError("Rooms unavailable. You may submit a general home request.");});return()=>{alive=false;};},[contextReady,activeContext.contextKey,activeContext.home_id]);
  const [form, setForm] = useState({
    description: "",
    category: "general",
    priority: "medium",
  });

  const openCount = useMemo(
    () => tickets.filter((t) => !isTerminal(t.status)).length,
    [tickets]
  );
  const assignedCount = useMemo(() => tickets.filter((t) => /assigned|accepted/i.test(String(t.status || ""))).length, [tickets]);
  const inProgressCount = useMemo(() => tickets.filter((t) => /in_progress|in progress|working/i.test(String(t.status || ""))).length, [tickets]);
  const overdueCount = useMemo(() => tickets.filter(isOverdue).length, [tickets]);
  const completedCount = useMemo(() => tickets.filter((ticket) => isTerminal(ticket.status)&&!["cancelled","canceled"].includes(String(ticket.status).toLowerCase())).length, [tickets]);
  const ongoingTickets = useMemo(() => tickets.filter((ticket) => !isTerminal(ticket.status)), [tickets]);
  const recentTickets = useMemo(() => tickets.filter((ticket) => isTerminal(ticket.status)), [tickets]);
  const sections = [{key:"overview",label:"Overview",Icon:LayoutDashboard},{key:"requests",label:"Requests",Icon:ClipboardList},{key:"history",label:"History",Icon:History}] as const;
  const nav=(mobile=false)=><nav aria-label="Maintenance sections" className={mobile?"flex gap-2 overflow-x-auto lg:hidden":undefined}>{sections.map(({key,label,Icon})=><button key={key} type="button" aria-current={view===key?"page":undefined} onClick={()=>{setView(key);setQuery("");setSelectedTicket(null);setAskTarget(null);}} className={mobile?"shrink-0 rounded-full border border-white/10 px-3 py-2 text-xs "+(view===key?"bg-sky-900/50 text-sky-200":"text-white/60"):"oyi-security-section-link flex items-center gap-2"}><Icon size={16}/>{label}</button>)}</nav>;
  const matches=(ticket:MaintenanceTicket)=>[ticket.title,ticket.description,ticket.category,ticket.status].join(" ").toLowerCase().includes(query.toLowerCase());
  async function load() {
    if (!contextReady || !activeContext.home_id) {
      setTickets([]);
      setSelectedTicket(null);
      setLoading(activeContext.loading || activeContext.switching);
      return;
    }

    const requestId = ++requestRef.current;
    setLoading(true);
    setErr(null);

    try {
      const res: any = await maintenanceService.listMyTickets({ estate_id: activeContext.estate_id, homeId: activeContext.home_id || undefined });
      if (requestId !== requestRef.current) return;
      if (res?.error) throw new Error(res.error);
      setTickets(Array.isArray(res) ? res : []);
    } catch (e: any) {
      if (requestId !== requestRef.current) return;
      setTickets([]);
      setErr(pickErr(e, "Failed to load maintenance"));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }

  async function create() {
    if (loading || createLock.current || (!uploadTicketId&&form.description.trim().length<3)) return;
    if (!contextReady || !activeContext.home_id) { setErr("Select a home before creating a maintenance request."); return; }
    const requestId = ++requestRef.current;

    createLock.current=true;
    setLoading(true);
    setErr(null);
    setAttachmentError("");

    try {
      const created: any = uploadTicketId?{id:uploadTicketId}:await maintenanceService.createTicket({
        home_id: activeContext.home_id || undefined,
        room_id: roomId || undefined,
        title: form.description.trim().replace(/\s+/g," ").slice(0,100),
        description: form.description.trim() || undefined,
        category: form.category,
        priority: form.priority,
      });

      if (requestId !== requestRef.current) return;
      if (created?.error) throw new Error(created.error);
      if (!created?.id) throw new Error("Request confirmation unavailable. Refresh before retrying.");

      setUploadTicketId(created.id);
      const scope={home_id:activeContext.home_id,estate_id:activeContext.estate_id};
      for(const file of attachments){
        const result=await maintenanceService.uploadMedia(created.id,scope,file);
        if(requestId!==requestRef.current)return;
        if("error" in result){setAttachmentError("Request saved. "+result.error+" Retry remaining attachments or finish without them.");return;}
        setAttachments(old=>old.filter(item=>item!==file));
      }
      setUploadTicketId(null);setAttachments([]);
      setShowNew(false);
      setRoomId("");
      setForm({ description: "", category: "general", priority: "medium" });
      await load();
    } catch (e: any) {
      if(requestId===requestRef.current)setErr(pickErr(e, "Failed to create request"));
    } finally {
      createLock.current=false;
      if(requestId===requestRef.current)setLoading(false);
    }
  }

  function startQuickRequest(_label: string, category: string) {
    setForm((current) => ({
      ...current,
      category,

    }));
    setShowNew(true);
  }

  useEffect(() => {
    requestRef.current += 1;
    setTickets([]);
    setSelectedTicket(null);setAskTarget(null);setQuery("");
    setShowNew(false);
    setAttachments([]);setAttachmentError("");setUploadTicketId(null);
    setForm({ description: "", category: "general", priority: "medium" });
    setErr(null);
  }, [activeContext.contextKey]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const requestId = String(params.get("requestId") || params.get("ticketId") || "").trim();
    if (!requestId || !tickets.length) return;
    const found = tickets.find((ticket) => String(ticket.id) === requestId);
    if (found) setSelectedTicket(found);
  }, [tickets]);

  return (
    <PhysicalWorkspaceChrome view="Maintenance" switchDisabled={loading||showNew||reviewBusy} sidebar={nav()}>
    <div className="oyi-security-shell"><ConsumerShell title="Maintenance" hideStrip>
      <div className="oyi-living-page mx-auto w-full max-w-[860px] xl:max-w-[1100px] space-y-4 pb-24">
      {nav(true)}
      <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-[25px] font-semibold tracking-tight">{sections.find(s=>s.key===view)?.label}</h1><p className="mt-1 text-xs text-white/55">Manage your home’s maintenance and repairs.</p></div><button type="button" disabled={!contextReady||!activeContext.home_id||loading} onClick={()=>setShowNew(true)} className="rounded-xl border border-sky-300/20 bg-sky-400/10 px-4 py-2 text-sm text-sky-100 disabled:opacity-40">New request</button></header>
      {view==="overview"?<section className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Active",openCount],["Assigned",assignedCount],["In progress",inProgressCount],["Completed",completedCount]].map(([label,count])=><div key={label} className="rounded-2xl border border-white/10 bg-white/[0.035] p-3"><p className="text-xs text-white/55">{label}</p><p className="mt-1 text-xl">{err?"—":loading?"…":count}</p></div>)}</section>:null}
      {overdueCount>0?<p className="text-xs text-amber-200">{overdueCount} request(s) recorded as overdue.</p>:null}
      {view!=="overview"?<input aria-label="Search maintenance requests" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search requests" className="w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm"/>:null}
      <button type="button" disabled={loading||!contextReady} onClick={()=>void load()} className="text-xs text-sky-200">Refresh requests</button>
      {err ? <div className="rounded-[18px] border border-red-300/16 bg-red-500/10 px-3.5 py-3 text-xs text-red-100">{err}</div> : null}

      {view==="overview"?<section className="overflow-hidden rounded-[22px] border border-white/[0.06] bg-[linear-gradient(145deg,rgba(255,255,255,0.04),rgba(255,255,255,0.012))] px-2.5 py-2.5 shadow-[0_14px_44px_rgba(0,0,0,0.28)] backdrop-blur-2xl">
        <div className="flex snap-x snap-mandatory gap-1.5 overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {QUICK_CATEGORIES.map(([label, category, Icon]) => (
            <QuickRequestChip key={label} label={label} category={category} Icon={Icon} onClick={() => startQuickRequest(label, category)} />
          ))}
        </div>
      </section>:null}

      {view!=="history"?<section>
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-[17px] font-semibold tracking-[-0.04em] text-white">Active Requests</div>
            <div className="mt-1 text-xs text-white/40">Ongoing requests appear first.</div>
          </div>
        </div>

        {loading ? <p className="mt-3 text-xs text-white/55">Loading requests…</p> : err ? null : !ongoingTickets.filter(matches).length ? (
          <div className="mt-3 rounded-[24px] border border-white/10 bg-white/[0.035] p-5 text-sm text-white/60">
            No matching active requests.
          </div>
        ) : (
          <div className="mt-2.5 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {ongoingTickets.filter(matches).map((t) => (
              <RequestFeatureCard key={t.id} ticket={t} onOpen={() => setSelectedTicket(t)} />
            ))}
          </div>
        )}
      </section>:null}

      {view!=="requests" ? (
        <section>
          <div className="px-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/38">{view==="history"?"Request history":"Recent requests"}</div>
          {!loading&&!err&&!recentTickets.filter(matches).length?<p className="mt-3 text-xs text-white/55">No matching completed or closed requests.</p>:null}
          <div className="mt-2.5 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {(view==="overview"?recentTickets.slice(0,5):recentTickets.filter(matches)).map((t) => (
              <RecentRequestCard key={t.id} ticket={t} onOpen={() => setSelectedTicket(t)} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Create modal (composer style) */}
      {showNew && (
        <div className="fixed inset-0 z-[120]">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => !loading && !uploadTicketId && setShowNew(false)}
          />

          <div className="absolute inset-x-4 top-4 bottom-4 flex items-center justify-center pointer-events-none">
            <div className="w-full max-w-xl max-h-full overflow-y-auto rounded-[28px] pointer-events-auto shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
              <div role="dialog" aria-modal="true" aria-labelledby="maintenance-new-title" className="rounded-[28px] border border-sky-200/15 bg-[#0b1422] overflow-hidden">
                <div className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-sky-300/20 bg-sky-400/10 text-sky-200"><FiTool size={20}/></span><div>
                    <div id="maintenance-new-title" className="text-lg font-semibold tracking-tight text-white">
                      New maintenance request
                    </div>
                    <div className="text-xs text-white/40 mt-1">
                      Facility will receive your request and keep you updated.
                    </div></div>
                  </div>

                  <button
                    className="rounded-xl px-2 py-1 text-white/70 hover:bg-white/5"
                    onClick={() => !loading && !uploadTicketId && setShowNew(false)}
                    aria-label="Close"
                    type="button"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  <div className="overflow-hidden rounded-[22px] border border-white/15 bg-[#111e2d] focus-within:border-sky-300/40">
                    <textarea aria-label="Describe the issue" autoFocus maxLength={10000} disabled={loading}
                      className="block w-full min-h-[130px] resize-y bg-transparent px-4 py-4 text-sm leading-6 text-white placeholder:text-white/45 outline-none"
                      placeholder="Describe the issue..."
                      readOnly={!!uploadTicketId}
                      value={form.description}
                      onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    />
                    <div className="flex items-center gap-4 border-t border-white/10 px-4 py-3 text-sky-100/80">
                      <label className="cursor-pointer" title="Attach document or photo"><Paperclip size={18}/><input aria-label="Attach files" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={loading} className="sr-only" onChange={e=>{addFiles(e.target.files);e.target.value="";}}/></label>
                      <label className="cursor-pointer" title="Take photo"><Camera size={18}/><input aria-label="Take photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={loading} className="sr-only" onChange={e=>{addFiles(e.target.files);e.target.value="";}}/></label>
                      <label className="cursor-pointer" title="Select photos"><ImageIcon size={18}/><input aria-label="Select photos" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={loading} className="sr-only" onChange={e=>{addFiles(e.target.files);e.target.value="";}}/></label>
                      <span className="ml-auto text-[11px] text-white/45">{attachments.length}/5 files</span>
                    </div>
                    {attachments.length?<div className="space-y-1 px-4 pb-3">{attachments.map((file,index)=><div key={index} className="flex items-center gap-2 rounded-lg bg-white/5 p-2 text-xs"><span className="min-w-0 flex-1 truncate">{file.name}</span><button type="button" disabled={loading} aria-label={"Remove "+file.name} onClick={()=>setAttachments(old=>old.filter((_,i)=>i!==index))}><X size={15}/></button></div>)}</div>:null}
                  </div>
                  {attachmentError?<p role="alert" className="text-xs text-amber-200">{attachmentError}</p>:null}
                  <fieldset disabled={loading||!!uploadTicketId} className="space-y-2">
                    <legend className="text-xs font-medium text-white/70">Service category</legend>
                    <div className="flex flex-wrap gap-2">
                      {([["Electrical","electricity"],["Plumbing","water"],["HVAC","hvac"],["Carpentry","carpentry"],["Cleaning","cleaning"],["Generator","generator"],["Garden","gardening"],["Painting","painting"],["Security","security"],["Device","device"],["Other","general"]] as const).map(([label,value])=>{const Icon=categoryIcon(value);const selected=form.category===value;return <button key={value} type="button" aria-pressed={selected} onClick={()=>setForm(p=>({...p,category:value}))} className={"inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs transition "+(selected?"border-sky-300/40 bg-sky-400/15 text-sky-100":"border-white/10 bg-white/[0.035] text-white/75 hover:bg-white/[0.07]")}><Icon size={15}/>{label}</button>})}
                    </div>
                  </fieldset>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block min-w-0 space-y-2 text-xs font-medium text-white/70">Space (optional)<select aria-label="Space" value={roomId} disabled={loading||!!uploadTicketId} onChange={e=>setRoomId(e.target.value)} className="w-full rounded-2xl bg-[#111e2d] border border-white/15 px-3 py-3 text-sm text-white"><option value="">Entire home</option>{rooms.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
                    <label className="block min-w-0 space-y-2 text-xs font-medium text-white/70">Priority<select aria-label="Priority" disabled={loading||!!uploadTicketId} value={form.priority} onChange={e=>setForm(p=>({...p,priority:e.target.value}))} className="w-full rounded-2xl bg-[#111e2d] border border-white/15 px-3 py-3 text-sm text-white"><option value="low">Low</option><option value="medium">Normal</option><option value="high">High</option></select></label>
                  </div>
                  {roomError?<p className="text-xs text-white/50">{roomError}</p>:null}
                  {err?<p role="alert" className="rounded-xl border border-red-300/20 bg-red-500/10 p-3 text-xs text-red-100">{err}</p>:null}
                  <div className="flex gap-2 pt-1">
                    <button
                      className="flex-1 py-3 rounded-full bg-white/10 text-white text-sm border border-white/10 hover:bg-white/15 transition disabled:opacity-50"
                      onClick={()=>{setShowNew(false);setAttachments([]);setAttachmentError("");if(uploadTicketId){setUploadTicketId(null);setForm({description:"",category:"general",priority:"medium"});setRoomId("");void load();}}}
                      disabled={loading}
                      type="button"
                    >
                      {uploadTicketId?"Finish without remaining files":"Cancel"}
                    </button>

                    <button
                      className="flex-1 py-3 rounded-full border border-sky-300/25 bg-sky-500/20 text-sky-100 text-sm font-semibold hover:bg-sky-500/30 transition disabled:opacity-40"
                      onClick={create}
                      disabled={loading || (!uploadTicketId&&form.description.trim().length<3)}
                      type="button"
                    >
                      {loading ? "Submitting…" : uploadTicketId?"Retry attachments":"Submit request"}
                    </button>
                  </div>

                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {selectedTicket ? (
        <div className="fixed inset-0 z-[125]">
          <button type="button" aria-label="Close request details" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => !reviewBusy&&setSelectedTicket(null)} />
          <section className="absolute inset-x-4 bottom-[calc(16px+var(--sab))] mx-auto max-h-[80vh] overflow-y-auto max-w-xl rounded-[26px] border border-white/10 bg-zinc-950 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.22em] text-sky-100/54">Maintenance request</div>
                <h2 className="mt-1 truncate text-lg font-semibold tracking-[-0.04em] text-white">{selectedTicket.title || "Maintenance request"}</h2>
                <div className="mt-1 text-xs text-white/42">{when(selectedTicket.created_at)} · {selectedTicket.category ? String(selectedTicket.category).toUpperCase() : "GENERAL"}</div>
              </div>
              <span className={pill(detail?.request.status||selectedTicket.status)}>{nice(detail?.request.status||selectedTicket.status)}</span>
            </div>
            <p className="mt-4 whitespace-pre-line text-sm leading-6 text-white/62">{selectedTicket.description || "No description provided."}</p>
            <MaintenanceProgress status={detail?.request.status||selectedTicket.status} />
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3"><div className="text-white/38">Priority</div><div className="mt-1 font-medium uppercase text-white/76">{selectedTicket.priority || "—"}</div></div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3"><div className="text-white/38">Updated</div><div className="mt-1 font-medium text-white/76">{when((selectedTicket as any).updated_at || selectedTicket.created_at)}</div></div>
            </div>
            <div className="mt-4 flex items-center justify-between"><h3 className="text-sm font-medium">Facility updates</h3><button type="button" disabled={detailLoading} onClick={()=>setDetailRevision(v=>v+1)} className="text-xs text-sky-200">Refresh</button></div>
            {detailLoading?<p className="mt-2 text-xs text-white/55">Loading verified request details…</p>:detailError?<p role="alert" className="mt-2 text-xs text-red-200">{detailError}</p>:detail?<div className="mt-2 space-y-3">
              <section className="rounded-xl border border-white/10 p-3 text-xs space-y-2"><p>Current status: {nice(detail.request.status)}</p><p>Space: {detail.request.room?.name||"General home request"}</p>{detail.request.technician?.verified?<div className="flex items-center gap-3 rounded-xl border border-sky-300/15 bg-sky-400/[0.035] p-3"><span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border border-white/15 bg-sky-950 text-sm font-semibold text-sky-100">{(detail.request.technician.display_name||"Facility technician").trim().split(/\s+/).filter(Boolean).map(part=>part[0]).filter((_,index,all)=>index===0||index===all.length-1).join("").slice(0,2).toUpperCase()}{detail.request.technician.avatar_url?<img src={detail.request.technician.avatar_url} alt="" className="absolute inset-0 h-full w-full rounded-full object-cover" onError={e=>{e.currentTarget.style.display="none";}}/>:null}</span><div className="min-w-0 flex-1"><p className="text-[10px] uppercase tracking-wide text-sky-200/70">Assigned professional</p><p className="truncate text-sm font-semibold text-white">{detail.request.technician.display_name||"Facility team member"}</p><p className="text-xs text-white/55">{detail.request.technician.specialization||nice(detail.request.technician.role)}</p><p className="mt-1 flex items-center gap-1 text-[10px] text-emerald-200"><FiCheckCircle size={12}/>Verified Facility membership</p></div></div>:<p>Technician assignment: {detail.request.assigned?"Assigned · identity not yet verified":"Not assigned yet"}</p>}<p>Accepted: {when(detail.request.accepted_at||undefined)}</p><p>Completed: {when(detail.request.completed_at||undefined)}</p><p>Resident verification: {detail.request.verified_by_resident?"Verified":"Not verified"}</p></section>
              <section className="rounded-xl border border-white/10 p-3 space-y-2"><h3 className="text-sm font-medium">Completion evidence</h3><p className="whitespace-pre-line text-xs text-white/65">{detail.request.completion_summary||"No completion summary reported."}</p><p className="text-xs text-white/55">{detail.request.evidence_count?detail.request.evidence_count+" evidence record(s) registered. Select View evidence to retrieve available private files.":"No completion evidence registered."}</p><button type="button" disabled={mediaBusy} onClick={()=>void retrieveEvidence()} className="rounded-full border border-sky-300/20 px-3 py-2 text-xs text-sky-100">{mediaBusy?"Retrieving…":"View evidence"}</button>{mediaError?<p role="alert" className="text-xs text-red-200">{mediaError}</p>:null}{mediaItems.map(item=><a key={item.kind+item.id} href={item.url} target="_blank" rel="noopener noreferrer" className="block text-xs text-sky-200 underline">{item.kind==="completion"?"Completion":"Request"} evidence · {item.id.slice(-8)}</a>)}{mediaItems.length?<p className="text-xs text-white/45">Links expire after 60 seconds. Select View evidence again to refresh.</p>:null}</section>
              <section className="rounded-xl border border-white/10 p-3"><h3 className="text-sm font-medium">Request timeline</h3><div className="mt-3 border-l border-white/15 pl-3 space-y-3"><div><p className="text-xs">Request submitted</p><p className="text-[11px] text-white/45">{when(detail.request.created_at)}</p></div>{detail.items.map(item=><div key={item.id}><p className="text-xs">{item.action==="assigned"?"Technician assigned":item.action==="updated"?"Facility updated request":item.to_status?nice(item.to_status):"Status updated"}</p><p className="text-[11px] text-white/45">{when(item.created_at)}</p></div>)}</div></section>
            </div>:null}
            {detail&&["completed","resolved"].includes(detail.request.status)?<section className="mt-3 space-y-3 rounded-xl border border-white/10 p-3"><h3 className="text-sm font-medium">Review completed work</h3><label className="block text-xs text-white/60">Rating (optional)<select value={reviewRating} onChange={e=>setReviewRating(Number(e.target.value))} disabled={reviewBusy} className="mt-1 block w-full rounded-lg border border-white/10 bg-zinc-900 p-2"><option value={0}>No rating</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} / 5</option>)}</select></label><textarea aria-label="Review feedback" value={reviewFeedback} maxLength={2000} disabled={reviewBusy} onChange={e=>setReviewFeedback(e.target.value)} placeholder="Describe your experience or remaining issue" className="w-full rounded-xl border border-white/10 bg-black/20 p-3 text-xs"/><div className="grid gap-2 sm:grid-cols-2"><button type="button" disabled={reviewBusy} onClick={()=>void submitReview("resolved")} className="rounded-xl bg-white px-3 py-2 text-xs font-medium text-black disabled:opacity-40">Confirm resolved</button><button type="button" disabled={reviewBusy||!reviewFeedback.trim()} onClick={()=>void submitReview("unresolved")} className="rounded-xl border border-white/15 px-3 py-2 text-xs disabled:opacity-40">Still unresolved</button></div></section>:null}
            {reviewNotice?<p role="status" className="mt-3 text-xs text-sky-200">{reviewNotice}</p>:null}
            <button type="button" disabled={reviewBusy} onClick={()=>{setAskTarget(selectedTicket.id);setSelectedTicket(null);}} className="mt-4 w-full rounded-xl border border-sky-300/20 py-2 text-sm text-sky-200">Ask Oyi about this request</button>
            <button type="button" disabled={reviewBusy} onClick={() => setSelectedTicket(null)} className="mt-4 h-11 w-full rounded-full bg-white text-sm font-semibold text-black">Close</button>
          </section>
        </div>
      ) : null}
      </div>
    </ConsumerShell>
    {contextReady&&activeContext.home_id?<OyiConversationWorkspace key={activeContext.contextKey+":"+view+":"+(askTarget||"all")} embedded embeddedModule="maintenance" selectedMaintenanceId={askTarget}/>:null}</div>
    </PhysicalWorkspaceChrome>
  );
}
