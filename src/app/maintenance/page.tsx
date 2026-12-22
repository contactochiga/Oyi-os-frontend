// src/app/maintenance/page.tsx
"use client";
import {createResumeRevalidation,subscribeConsumerResume} from "@/lib/resumeRevalidation";

import { maintenanceMessageAllowed, maintenanceThreadHref } from "@/lib/maintenanceCommunication";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import ConsumerShell from "../components/ConsumerShell";
import {OyiStarRating} from "../components/OyiRefreshControls";
import { PhysicalWorkspaceChrome } from "../components/ConsumerDesktopRail";
import OyiConversationWorkspace from "../components/OyiConversationWorkspace";
import { LayoutDashboard, ClipboardList, History, Paperclip, Camera, Image as ImageIcon, X, RefreshCw, ChevronDown, MessageCircle, Phone, Check } from "lucide-react";
import useActiveContext from "@/hooks/useActiveContext";
import { getSocket } from "@/services/socket";
import {roomsService,type RoomDTO} from "@/services/roomsService";
import { maintenanceService, type MaintenanceTicket, type MaintenanceDetail } from "@/services/maintenanceService";
import { FiChevronRight, FiDroplet, FiTool, FiWind, FiZap } from "react-icons/fi";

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

function isTerminal(status?: string) { return ["resolved","completed","verified","closed","cancelled","canceled"].includes(String(status||"").toLowerCase()); }
function progressIndex(status?: string) {
  const s = String(status || "open").toLowerCase();
  if (/resolved|completed|verified|closed/.test(s)) return 3;
  if (/in_progress|in progress|working/.test(s)) return 2;
  if (/assigned|accepted|scheduled/.test(s)) return 1;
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
  if (["cancelled","canceled","blocked","verified","closed","accepted"].includes(String(status||"").toLowerCase())) return {key:String(status),text:nice(status),accent:"text-[color:var(--ois-ink-650)]",line:"bg-[var(--ois-wash-300)]",dot:"border-[var(--ois-line-300)] bg-[var(--ois-wash-300)]",pill:"border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-[color:var(--ois-ink-700)]",icon:"border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-[color:var(--ois-ink-700)]"};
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
    text: nice(status),
    accent: "text-amber-200",
    line: "bg-amber-300/68",
    dot: "border-amber-200 bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.38)]",
    pill: "border-amber-300/18 bg-amber-400/10 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.08)]",
    icon: "border-amber-300/12 bg-amber-400/10 text-amber-200",
  };
  return {
    key: "requested",
    text: nice(status),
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

function MaintenanceProgress({status,overdue=false}:{status?:string;overdue?:boolean}){
 const active=progressIndex(status), tone=statusTone(status,overdue);
 if(["cancelled","canceled","blocked","waiting_for_resident","waiting_for_parts"].includes(String(status||"").toLowerCase()))return null;
 return <div className="grid grid-cols-4 gap-1.5" aria-label="Request progress">{["Requested","Assigned","In progress","Completed"].map((label,index)=><div key={label} className="min-w-0"><div className={`h-1 rounded-full ${index<=active?tone.line:"bg-[var(--ois-wash-100)]"}`}/><span className={`mt-1.5 block text-[10px] ${index===active?"text-[color:var(--ois-ink-850)] font-medium":"text-[color:var(--ois-ink-400)]"}`}>{label}</span></div>)}</div>;
}

function StatusPill({ status, overdue = false }: { status?: string; overdue?: boolean }) {
  const tone = statusTone(status, overdue);
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tone.pill}`}>{overdue ? "Overdue" : tone.text}</span>;
}

function RequestFeatureCard({ticket,onOpen}:{ticket:MaintenanceTicket;onOpen:()=>void}){
 const overdue=isOverdue(ticket),tone=statusTone(ticket.status,overdue),Icon=categoryIcon(ticket.category||cleanRequestTitle(ticket));
 return <button type="button" onClick={onOpen} className="group flex min-w-0 w-full items-center gap-3 rounded-xl border border-[var(--ois-line-70)] bg-[var(--ois-wash-25)] px-3 py-2.5 text-left transition hover:border-sky-300/20 hover:bg-[var(--ois-wash-50)]">
 <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tone.icon}`}><Icon size={16}/></span>
 <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-[color:var(--ois-foreground)]">{requestSubject(ticket)}</span><span className="mt-0.5 block truncate text-[11px] text-[color:var(--ois-ink-480)]">{ticket.category?nice(ticket.category):"General"} · {when(ticket.created_at)}</span></span>
 <StatusPill status={ticket.status} overdue={overdue}/><FiChevronRight size={14} className="shrink-0 text-[color:var(--ois-ink-350)]"/>
 </button>;
}
function RecentRequestCard(props:{ticket:MaintenanceTicket;onOpen:()=>void}){return <RequestFeatureCard {...props}/>}

export default function MaintenancePage() {
  const router = useRouter();
  const activeContext = useActiveContext();
  const contextReady = activeContext.ready;
  const requestRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<MaintenanceTicket | null>(null);
  const openedFromChat=useRef("");
  useEffect(()=>{if(!contextReady||activeContext.switching||!tickets.length)return;const q=new URLSearchParams(window.location.search),id=q.get("requestId"),estate=q.get("estateId"),home=q.get("homeId");if(!id||estate!==activeContext.estate_id||home!==activeContext.home_id||openedFromChat.current===id)return;const match=tickets.find(t=>t.id===id&&(!t.home_id||t.home_id===home)&&(!t.estate_id||t.estate_id===estate));if(match){openedFromChat.current=id;setSelectedTicket(match);}},[tickets,contextReady,activeContext.contextKey,activeContext.switching,activeContext.estate_id,activeContext.home_id]);
  const [detail,setDetail]=useState<MaintenanceDetail|null>(null);
  const [detailError,setDetailError]=useState<string|null>(null);
  const [detailLoading,setDetailLoading]=useState(false);
  const [communicationBusy,setCommunicationBusy]=useState(false);
  const [communicationNotice,setCommunicationNotice]=useState("");
  const communicationFlight=useRef<AbortController|null>(null);
  useEffect(()=>{
    setCommunicationBusy(false);
    setCommunicationNotice("");
    return ()=>{communicationFlight.current?.abort();communicationFlight.current=null;};
  },[selectedTicket?.id,activeContext.contextKey]);
  async function openJobMessage() {
    const requestId=selectedTicket?.id, homeId=activeContext.home_id, estateId=activeContext.estate_id;
    if (!contextReady || !requestId || !homeId || !estateId || detail?.request.id!==requestId ||
        !maintenanceMessageAllowed(detail.request.communication ?? detail.communication) || communicationFlight.current) return;
    const flight=new AbortController();
    communicationFlight.current=flight;
    setCommunicationBusy(true);
    setCommunicationNotice("");
    try {
      const result=await maintenanceService.openCommunicationThread(requestId,{home_id:homeId,estate_id:estateId},flight.signal);
      if (flight.signal.aborted) return;
      const href=maintenanceThreadHref(result,{request_id:requestId,home_id:homeId,estate_id:estateId});
      if (href) { setSelectedTicket(null); router.push(href); }
      else setCommunicationNotice("The job conversation could not be confirmed.");
    } catch { if (!flight.signal.aborted) setCommunicationNotice("Couldn’t open the job conversation. Try again."); }
    finally { if (communicationFlight.current===flight) { communicationFlight.current=null; setCommunicationBusy(false); } }
  }
  const [detailRevision,setDetailRevision]=useState(0);
  const [reviewBusy,setReviewBusy]=useState(false);
  const [reviewRating,setReviewRating]=useState(0);
  const [reviewFeedback,setReviewFeedback]=useState("");
  const [reviewNotice,setReviewNotice]=useState<string|null>(null);
  const reviewEpoch=useRef(0);
  const reviewLock=useRef(false);
  const appointmentLock=useRef(false);
  const [appointmentBusy,setAppointmentBusy]=useState(false);
  const [appointmentReason,setAppointmentReason]=useState("");
  const [appointmentNotice,setAppointmentNotice]=useState<string|null>(null);
  useEffect(()=>{appointmentLock.current=false;setAppointmentBusy(false);setAppointmentReason("");setAppointmentNotice(null);},[selectedTicket?.id,activeContext.contextKey]);
  async function respondAppointment(decision:"confirm"|"reschedule"){
    const row=detail?.request;
    if(appointmentLock.current||reviewLock.current||!row||row.id!==selectedTicket?.id||!contextReady||!activeContext.home_id||!row.scheduled_at||!row.scheduled_end_at||!row.updated_at)return;
    if(row.appointment_status!=="proposed"&&!(row.appointment_status==="confirmed"&&decision==="reschedule"))return;
    if(Date.parse(row.scheduled_end_at)<=Date.now())return;
    const epoch=reviewEpoch.current;
    appointmentLock.current=true;setAppointmentBusy(true);setAppointmentNotice(null);
    const result=await maintenanceService.respondAppointment(row.id,{home_id:activeContext.home_id,estate_id:activeContext.estate_id},{decision,scheduled_at:row.scheduled_at,scheduled_end_at:row.scheduled_end_at,expected_updated_at:row.updated_at,reason:appointmentReason.trim()||undefined});
    if(epoch!==reviewEpoch.current)return;
    appointmentLock.current=false;setAppointmentBusy(false);
    setAppointmentNotice(result.ok?(result.timeline_recorded===false?"Response saved; history synchronization needs attention.":decision==="confirm"?"Appointment confirmed.":"Facility has received your rescheduling request."):result.error||"Response not confirmed. Refresh before retrying.");
    if(result.ok)setAppointmentReason("");
    setDetailRevision(v=>v+1);await load();
  }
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
  const [mediaLoaded,setMediaLoaded]=useState(false);
  const [expandedPhoto,setExpandedPhoto]=useState<{id:string;url:string}|null>(null);
  const [failedPhotos,setFailedPhotos]=useState<Record<string,boolean>>({});
  const createLock=useRef(false);
  const mediaEpoch=useRef(0);
  function addFiles(files:FileList|null){
    if(!files)return;
    const incoming=Array.from(files);
    if(incoming.some(file=>file.size>5*1024*1024||!["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type))){setAttachmentError("Choose JPEG, PNG, WebP or PDF files up to 5 MB each.");return;}
    if(attachments.length+incoming.length>5){setAttachmentError("Attach up to five files at a time.");return;}
    setAttachmentError("");setAttachments(old=>[...old,...incoming]);
  }
  useEffect(()=>{mediaEpoch.current++;setMediaItems([]);setMediaError("");setMediaBusy(false);setMediaLoaded(false);setExpandedPhoto(null);setFailedPhotos({});},[selectedTicket?.id,activeContext.contextKey]);
  async function retrieveEvidence(openId?:string){
    if(!selectedTicket?.id||!activeContext.home_id||mediaBusy)return;
    const epoch=++mediaEpoch.current;
    setMediaBusy(true);setMediaError("");setMediaItems([]);setMediaLoaded(false);
    const result=await maintenanceService.listMedia(selectedTicket.id,{home_id:activeContext.home_id,estate_id:activeContext.estate_id});
    if(epoch!==mediaEpoch.current)return;
    setMediaBusy(false);
    if("error" in result)setMediaError(result.error);else {setMediaItems(result.items);setMediaLoaded(true);setFailedPhotos({});if(openId){const item=result.items.find(x=>x.id===openId);if(item)setExpandedPhoto({id:item.id,url:item.url});else setMediaError("Attachment is no longer available.");}}
  }

  useEffect(()=>{
    if(!selectedTicket?.id||!contextReady||!activeContext.home_id)return;
    void retrieveEvidence();
    // Refresh signed file links when the resident reopens the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[selectedTicket?.id,activeContext.contextKey,contextReady,activeContext.home_id]);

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
  const nav=(mobile=false)=><nav aria-label="Maintenance sections" className={mobile?"oyi-mobile-module-tabs lg:hidden":undefined}>{sections.map(({key,label,Icon})=><button key={key} type="button" aria-current={view===key?"page":undefined} onClick={()=>{setView(key);setQuery("");setSelectedTicket(null);}} className={mobile?"oyi-mobile-module-tab":"oyi-security-section-link flex items-center gap-2"}><Icon size={16}/>{label}</button>)}</nav>;
  const matches=(ticket:MaintenanceTicket)=>[ticket.title,ticket.description,ticket.category,ticket.status].join(" ").toLowerCase().includes(query.toLowerCase());
  async function load(silent=false) {
    if(createLock.current)return;
    if (!contextReady || !activeContext.home_id) {
      setTickets([]);
      setSelectedTicket(null);
      setLoading(activeContext.loading || activeContext.switching);
      return;
    }

    const requestId = ++requestRef.current;
    if(!silent)setLoading(true);
    setErr(null);

    try {
      const res: any = await maintenanceService.listMyTickets({ estate_id: activeContext.estate_id, homeId: activeContext.home_id || undefined });
      if (requestId !== requestRef.current) return;
      if (res?.error) throw new Error(res.error);
      setTickets(Array.isArray(res) ? res : []);
    } catch (e: any) {
      if (requestId !== requestRef.current) return;
      if(!silent)setTickets([]);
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
      createLock.current=false;await load();
    } catch (e: any) {
      if(requestId===requestRef.current)setErr(pickErr(e, "Failed to create request"));
    } finally {
      createLock.current=false;
      if(requestId===requestRef.current)setLoading(false);
    }
  }



  useEffect(() => {
    requestRef.current += 1;
    setTickets([]);
    setSelectedTicket(null);setQuery("");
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

  useEffect(()=>{
    if(!contextReady||!activeContext.home_id)return;
    const gate=createResumeRevalidation(()=>load(true),20_000,()=>document.visibilityState==="visible"&&navigator.onLine!==false&&!createLock.current&&!reviewLock.current&&!appointmentLock.current&&!showNew,Date.now,true);
    const refresh=()=>{void gate.refresh();};
    const unsubscribe=subscribeConsumerResume(refresh);
    const socket=getSocket();
    let timer:ReturnType<typeof setTimeout>|undefined;
    const queueRefresh=()=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>{if(createLock.current||reviewLock.current||appointmentLock.current){queueRefresh();return}void gate.refresh(true);if(selectedTicket?.id)setDetailRevision(v=>v+1);},250)};
    const onMaintenance=(payload:any)=>{const estate=payload?.estate_id||payload?.payload?.estate_id;const home=payload?.home_id||payload?.payload?.home_id;if(estate!==activeContext.estate_id||home!==activeContext.home_id)return;queueRefresh()};
    const onNotification=(payload:any)=>{if(payload?.type==="maintenance")onMaintenance(payload)};
    socket?.on("maintenance.updated",onMaintenance);socket?.on("notification:new",onNotification);socket?.on("connect",refresh);
    return()=>{if(timer)clearTimeout(timer);socket?.off("maintenance.updated",onMaintenance);socket?.off("notification:new",onNotification);socket?.off("connect",refresh);gate.dispose();unsubscribe()};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[contextReady,activeContext.contextKey,activeContext.home_id,selectedTicket?.id,showNew]);

  return (
    <PhysicalWorkspaceChrome view="Maintenance" switchDisabled={loading||showNew||reviewBusy||appointmentBusy} sidebar={nav()}>
    <div className="oyi-security-shell"><ConsumerShell title="Maintenance" hideStrip onRefresh={()=>load()} refreshDisabled={loading||!contextReady||showNew||!!selectedTicket||reviewBusy}>
      <div className="oyi-living-page mx-auto w-full max-w-[860px] xl:max-w-[1100px] space-y-4 pb-24">
      {nav(true)}
      <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-[25px] font-semibold tracking-tight">{sections.find(s=>s.key===view)?.label}</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Manage your home’s maintenance and repairs.</p></div><button type="button" disabled={!contextReady||!activeContext.home_id||loading} onClick={()=>setShowNew(true)} className="rounded-xl border border-sky-300/20 bg-sky-400/10 px-4 py-2 text-sm text-sky-100 disabled:opacity-40">New request</button></header>
      {view==="overview"?<section className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Active",openCount],["Assigned",assignedCount],["In progress",inProgressCount],["Completed",completedCount]].map(([label,count])=><div key={label} className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-3"><p className="text-xs text-[color:var(--ois-ink-550)]">{label}</p><p className="mt-1 text-xl">{err?"—":loading?"…":count}</p></div>)}</section>:null}
      {overdueCount>0?<p className="text-xs text-amber-200">{overdueCount} request(s) recorded as overdue.</p>:null}
      {view!=="overview"?<input aria-label="Search maintenance requests" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search requests" className="w-full rounded-xl border border-[var(--ois-line-100)] bg-black/20 p-3 text-sm"/>:null}

      {err ? <div className="rounded-[18px] border border-red-300/16 bg-red-500/10 px-3.5 py-3 text-xs text-red-100">{err}</div> : null}

      {view!=="history"?<section>
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[color:var(--ois-foreground)]">Active requests</div>
            
          </div>
        </div>

        {loading ? <p className="mt-3 text-xs text-[color:var(--ois-ink-550)]">Loading requests…</p> : err ? null : !ongoingTickets.filter(matches).length ? (
          <div className="mt-3 rounded-[24px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-5 text-sm text-[color:var(--ois-ink-600)]">
            No matching active requests.
          </div>
        ) : (
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            {ongoingTickets.filter(matches).map((t) => (
              <RequestFeatureCard key={t.id} ticket={t} onOpen={() => setSelectedTicket(t)} />
            ))}
          </div>
        )}
      </section>:null}

      {view!=="requests" ? (
        <section>
          <div className="px-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--ois-ink-380)]">{view==="history"?"Request history":"Recent requests"}</div>
          {!loading&&!err&&!recentTickets.filter(matches).length?<p className="mt-3 text-xs text-[color:var(--ois-ink-550)]">No matching completed or closed requests.</p>:null}
          <div className="mt-2 grid gap-2 md:grid-cols-2">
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
              <div role="dialog" aria-modal="true" aria-labelledby="maintenance-new-title" className="rounded-[28px] border border-sky-200/15 bg-[var(--ois-maintenance-canvas)] overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--ois-line-100)] flex items-start justify-between gap-3">
                  <div className="min-w-0 flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-sky-300/20 bg-sky-400/10 text-sky-200"><FiTool size={20}/></span><div>
                    <div id="maintenance-new-title" className="text-lg font-semibold tracking-tight text-[color:var(--ois-foreground)]">
                      New maintenance request
                    </div>
                    <div className="text-xs text-[color:var(--ois-ink-400)] mt-1">
                      Facility will receive your request and keep you updated.
                    </div></div>
                  </div>

                  <button
                    className="rounded-xl px-2 py-1 text-[color:var(--ois-ink-700)] hover:bg-[var(--ois-wash-50)]"
                    onClick={() => !loading && !uploadTicketId && setShowNew(false)}
                    aria-label="Close"
                    type="button"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  <div className="overflow-hidden rounded-[22px] border border-[var(--ois-line-150)] bg-[var(--ois-maintenance-panel)] focus-within:border-sky-300/40">
                    <textarea aria-label="Describe the issue" autoFocus maxLength={10000} disabled={loading}
                      className="block w-full min-h-[130px] resize-y bg-transparent px-4 py-4 text-sm leading-6 text-[color:var(--ois-foreground)] placeholder:text-[color:var(--ois-ink-450)] outline-none"
                      placeholder="Describe the issue..."
                      readOnly={!!uploadTicketId}
                      value={form.description}
                      onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    />
                    <div className="flex items-center gap-4 border-t border-[var(--ois-line-100)] px-4 py-3 text-sky-100/80">
                      <label className="cursor-pointer" title="Attach document or photo"><Paperclip size={18}/><input aria-label="Attach files" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={loading} className="sr-only" onChange={e=>{addFiles(e.target.files);e.target.value="";}}/></label>
                      <label className="cursor-pointer" title="Take photo"><Camera size={18}/><input aria-label="Take photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={loading} className="sr-only" onChange={e=>{addFiles(e.target.files);e.target.value="";}}/></label>
                      <label className="cursor-pointer" title="Select photos"><ImageIcon size={18}/><input aria-label="Select photos" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={loading} className="sr-only" onChange={e=>{addFiles(e.target.files);e.target.value="";}}/></label>
                      <span className="ml-auto text-[11px] text-[color:var(--ois-ink-450)]">{attachments.length}/5 files</span>
                    </div>
                    {attachments.length?<div className="space-y-1 px-4 pb-3">{attachments.map((file,index)=><div key={index} className="flex items-center gap-2 rounded-lg bg-[var(--ois-wash-50)] p-2 text-xs"><span className="min-w-0 flex-1 truncate">{file.name}</span><button type="button" disabled={loading} aria-label={"Remove "+file.name} onClick={()=>setAttachments(old=>old.filter((_,i)=>i!==index))}><X size={15}/></button></div>)}</div>:null}
                  </div>
                  {attachmentError?<p role="alert" className="text-xs text-amber-200">{attachmentError}</p>:null}
                  <fieldset disabled={loading||!!uploadTicketId} className="space-y-2">
                    <legend className="text-xs font-medium text-[color:var(--ois-ink-700)]">Service category</legend>
                    <div className="flex flex-wrap gap-2">
                      {([["Electrical","electricity"],["Plumbing","water"],["HVAC","hvac"],["Carpentry","carpentry"],["Cleaning","cleaning"],["Generator","generator"],["Garden","gardening"],["Painting","painting"],["Security","security"],["Device","device"],["Other","general"]] as const).map(([label,value])=>{const Icon=categoryIcon(value);const selected=form.category===value;return <button key={value} type="button" aria-pressed={selected} onClick={()=>setForm(p=>({...p,category:value}))} className={"inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs transition "+(selected?"border-sky-300/40 bg-sky-400/15 text-sky-100":"border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] text-[color:var(--ois-ink-750)] hover:bg-[var(--ois-wash-70)]")}><Icon size={15}/>{label}</button>})}
                    </div>
                  </fieldset>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block min-w-0 space-y-2 text-xs font-medium text-[color:var(--ois-ink-700)]">Space (optional)<select aria-label="Space" value={roomId} disabled={loading||!!uploadTicketId} onChange={e=>setRoomId(e.target.value)} className="w-full rounded-2xl bg-[var(--ois-maintenance-panel)] border border-[var(--ois-line-150)] px-3 py-3 text-sm text-[color:var(--ois-foreground)]"><option value="">Entire home</option>{rooms.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
                    <label className="block min-w-0 space-y-2 text-xs font-medium text-[color:var(--ois-ink-700)]">Priority<select aria-label="Priority" disabled={loading||!!uploadTicketId} value={form.priority} onChange={e=>setForm(p=>({...p,priority:e.target.value}))} className="w-full rounded-2xl bg-[var(--ois-maintenance-panel)] border border-[var(--ois-line-150)] px-3 py-3 text-sm text-[color:var(--ois-foreground)]"><option value="low">Low</option><option value="medium">Normal</option><option value="high">High</option></select></label>
                  </div>
                  {roomError?<p className="text-xs text-[color:var(--ois-ink-500)]">{roomError}</p>:null}
                  {err?<p role="alert" className="rounded-xl border border-red-300/20 bg-red-500/10 p-3 text-xs text-red-100">{err}</p>:null}
                  <div className="flex gap-2 pt-1">
                    <button
                      className="flex-1 py-3 rounded-full bg-[var(--ois-wash-100)] text-[color:var(--ois-foreground)] text-sm border border-[var(--ois-line-100)] hover:bg-[var(--ois-wash-150)] transition disabled:opacity-50"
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
      {selectedTicket && typeof document !== "undefined" ? createPortal(
        <div className="fixed inset-0 z-[1000] flex items-end justify-center sm:items-center">
          <button type="button" aria-label="Close request details" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => !reviewBusy&&!appointmentBusy&&setSelectedTicket(null)} />
          <section role="dialog" aria-modal="true" aria-label="Maintenance request details" className="relative mx-2 mb-2 flex w-full max-w-lg max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-24px)] flex-col overflow-hidden rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-maintenance-canvas)] shadow-xl sm:mx-4 sm:mb-0 sm:max-h-[85dvh]" style={{paddingBottom:"env(safe-area-inset-bottom)"}}>
            <div className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--ois-line-100)] bg-[var(--ois-maintenance-canvas)] px-4 py-3">
              <div className="min-w-0">

                <h2 className="break-words text-base font-semibold tracking-tight text-[color:var(--ois-foreground)]">{requestSubject(selectedTicket)}</h2>
                <div className="mt-1 text-xs text-[color:var(--ois-ink-420)]">{when(selectedTicket.created_at)} · {selectedTicket.category ? String(selectedTicket.category).toUpperCase() : "GENERAL"}</div>
              </div>
              <div className="flex items-center gap-2"><StatusPill status={detail?.request.status||selectedTicket.status}/><button type="button" aria-label="Close details" disabled={reviewBusy||appointmentBusy} onClick={()=>setSelectedTicket(null)} className="rounded-lg p-1.5 text-[color:var(--ois-ink-600)] hover:bg-[var(--ois-wash-100)]"><X size={18}/></button></div>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 pt-1">
            {selectedTicket.description&&selectedTicket.description.trim().toLowerCase()!==selectedTicket.title.trim().toLowerCase()?<p className="mt-3 whitespace-pre-line text-sm leading-5 text-[color:var(--ois-ink-700)]">{selectedTicket.description}</p>:null}
            <div className="mt-3"><MaintenanceProgress status={detail?.request.status||selectedTicket.status}/></div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-y border-[var(--ois-line-100)] py-2.5 text-xs"><div><dt className="text-[color:var(--ois-ink-450)]">Priority</dt><dd className="mt-1 text-[color:var(--ois-ink-850)]">{nice(selectedTicket.priority||"medium")}</dd></div><div><dt className="text-[color:var(--ois-ink-450)]">Location</dt><dd className="mt-1 text-[color:var(--ois-ink-850)]">{detail?.request.room?.name || ((selectedTicket.description || selectedTicket.title || "").match(/\b(kitchen|bathroom|living room|master bedroom|bedroom\s*\d*|laundry room|garage)\b/i)?.[0] ? nice((selectedTicket.description || selectedTicket.title || "").match(/\b(kitchen|bathroom|living room|master bedroom|bedroom\s*\d*|laundry room|garage)\b/i)![0])+" (reported, not registered)" : "No specific room recorded")}</dd></div></dl>
            <div className="mt-4 flex items-center justify-between"><h3 className="text-sm font-semibold text-[color:var(--ois-foreground)]">Assigned contact</h3><button type="button" aria-label="Refresh request details" title="Refresh request details" disabled={detailLoading||reviewBusy||appointmentBusy} onClick={()=>{setDetailRevision(v=>v+1);void retrieveEvidence();}} className="rounded-md p-1 text-[color:var(--ois-ink-450)] hover:text-sky-200"><RefreshCw size={14} className={detailLoading?"animate-spin":""}/></button></div>
            {detailLoading?<p className="mt-2 text-xs text-[color:var(--ois-ink-550)]">Loading verified request details…</p>:detailError?<p role="alert" className="mt-2 text-xs text-red-200">{detailError}</p>:detail?<div className="mt-2 space-y-3">
              <section aria-label="Assigned Facility contact" className="text-xs">
                {detail.request.technician?.verified ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-25)] p-3">
                    <span className="relative shrink-0" aria-label="Verified Facility membership" title="Verified Facility membership">
                      <span className="relative grid h-12 w-12 place-items-center overflow-hidden rounded-full border border-sky-500/70 bg-[var(--ois-wash-100)] text-sm font-semibold text-[color:var(--ois-foreground)]">
                        {(detail.request.technician.display_name||"Facility contact").trim().split(/\s+/).filter(Boolean).map(part=>part[0]).filter((_,index,all)=>index===0||index===all.length-1).join("").slice(0,2).toUpperCase()}
                        {detail.request.technician.avatar_url?<img src={detail.request.technician.avatar_url} alt="" className="absolute inset-0 h-full w-full rounded-full object-cover" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.style.display="none";}}/>:null}
                      </span>
                      <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-blue-600 ring-2 ring-[var(--ois-maintenance-canvas)] text-white"><Check size={11} strokeWidth={3}/></span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-[color:var(--ois-foreground)]">{detail.request.technician.display_name||"Facility team member"}</p>
                      <p className="mt-0.5 text-[11px] leading-tight text-[color:var(--ois-ink-550)]">{detail.request.technician.role==="maintenance_operator"?(detail.request.technician.specialization||"Maintenance team member"):"Facility "+nice(detail.request.technician.role)}</p>
                      {detail.request.technician.role!=="maintenance_operator"?<p className="mt-0.5 text-[10px] leading-tight text-[color:var(--ois-ink-500)]">Attending technician not confirmed</p>:null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" aria-label="Message about this request" title="Message assigned contact" disabled={communicationBusy||!contextReady||detail.request.id!==selectedTicket.id||!maintenanceMessageAllowed(detail.request.communication ?? detail.communication)} onClick={()=>void openJobMessage()} className="grid h-10 w-10 place-items-center rounded-full border border-[var(--ois-line-100)] text-[color:var(--ois-foreground)] disabled:opacity-40"><MessageCircle size={18}/></button>
                      <button type="button" aria-label="Call assigned contact (unavailable)" title="Maintenance calling is not available yet" disabled className="grid h-10 w-10 place-items-center rounded-full border border-[var(--ois-line-100)] text-[color:var(--ois-foreground)] opacity-40"><Phone size={17}/></button>
                    </div>
                  </div>
                ) : <p className="rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-25)] px-3 py-3 text-[color:var(--ois-ink-600)]">{detail.request.assigned?"Assigned · identity not yet verified":"Not assigned yet"}</p>}
              </section>
              {communicationNotice?<p role="status" className="text-xs">{communicationNotice}</p>:null}
              <section className="border-t border-[var(--ois-line-100)] pt-3 space-y-2" aria-label="Maintenance appointment"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium">Visit appointment</h3>{detail.request.appointment_status?<span className="rounded-full bg-sky-400/10 px-2 py-1 text-[10px] text-sky-200">{nice(detail.request.appointment_status)}</span>:null}</div>
              {detail.request.scheduled_at&&detail.request.scheduled_end_at?<div className="rounded-xl border border-[var(--ois-line-100)] p-3 text-xs space-y-2"><p className="text-[color:var(--ois-ink-850)]">{new Date(detail.request.scheduled_at).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})} – {new Date(detail.request.scheduled_end_at).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})}</p><p className="text-[10px] text-[color:var(--ois-ink-500)]">Times shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
              {Date.parse(detail.request.scheduled_end_at)>Date.now()&&!["completed","resolved","verified","closed","cancelled","canceled"].includes(detail.request.status)&&["proposed","confirmed"].includes(detail.request.appointment_status||"")?<><textarea aria-label="Optional rescheduling reason" maxLength={1000} value={appointmentReason} onChange={e=>setAppointmentReason(e.target.value)} disabled={appointmentBusy} placeholder="Optional reason for rescheduling" className="w-full rounded-lg border border-[var(--ois-line-100)] bg-black/20 p-2 text-xs"/><div className="flex flex-wrap gap-2"><button type="button" disabled={appointmentBusy||!detail.request.updated_at} onClick={()=>void respondAppointment("reschedule")} className="rounded-lg border border-[var(--ois-line-150)] px-3 py-2 text-xs disabled:opacity-40">Request another time</button>{detail.request.appointment_status==="proposed"?<button type="button" disabled={appointmentBusy||!detail.request.updated_at||!detail.request.technician?.verified} onClick={()=>void respondAppointment("confirm")} className="rounded-lg bg-sky-400/15 px-3 py-2 text-xs text-sky-100 disabled:opacity-40">{appointmentBusy?"Saving…":"Confirm visit"}</button>:null}</div></>:null}</div>:<p className="text-xs text-[color:var(--ois-ink-500)]">{detail.request.appointment_status==="cancelled"?"Previous appointment cancelled.":"Facility will propose a visit window."}</p>}
              {appointmentNotice?<p role="status" className="text-xs text-sky-200">{appointmentNotice}</p>:null}</section>
              <section className="border-t border-[var(--ois-line-100)] pt-3"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium">Attachments & evidence</h3><span className="text-xs text-[color:var(--ois-ink-450)]">{mediaBusy?"Loading…":mediaLoaded?mediaItems.length+" files":""}</span></div>{detail.request.completion_summary?<p className="mt-2 whitespace-pre-line text-xs text-[color:var(--ois-ink-650)]">{detail.request.completion_summary}</p>:null}{mediaError?<div className="mt-2 flex items-center gap-2"><p role="alert" className="flex-1 text-xs text-red-200">{mediaError}</p><button type="button" onClick={()=>void retrieveEvidence()} className="text-xs text-sky-200">Retry</button></div>:null}{mediaLoaded&&!mediaItems.length?<p className="mt-2 text-xs text-[color:var(--ois-ink-450)]">No attachments available.</p>:null}{mediaItems.length?<div className="mt-3 grid grid-cols-3 gap-2">{mediaItems.map((item,index)=>{const image=/\.(jpg|png|webp)$/i.test(item.id);const label=(item.kind==="completion"?"Completion evidence":"Request attachment")+" "+(index+1);return image?<button key={item.kind+item.id} type="button" disabled={mediaBusy} onClick={()=>void retrieveEvidence(item.id)} className="min-w-0 text-left"><span className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-lg border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-sky-200"><ImageIcon size={20}/>{!failedPhotos[item.id]?<img src={item.url} alt={label} referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={()=>setFailedPhotos(old=>({...old,[item.id]:true}))}/>:null}</span><span className="mt-1 block truncate text-[10px] text-[color:var(--ois-ink-550)]">{label}</span></button>:<a key={item.kind+item.id} href={item.url} target="_blank" rel="noopener noreferrer" className="min-w-0 text-left"><span className="grid aspect-[4/3] place-items-center rounded-lg border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-sky-200"><Paperclip size={20}/></span><span className="mt-1 block truncate text-[10px] text-[color:var(--ois-ink-550)]">{label}</span></a>})}</div>:null}</section>
              <details className="border-t border-[var(--ois-line-100)] pt-3"><summary className="cursor-pointer text-sm font-medium">Request activity</summary><div className="mt-3 border-l border-[var(--ois-line-150)] pl-3 space-y-3">{!detail.items.some(item=>item.action==="created")?<div><p className="text-xs">Request submitted</p><p className="text-[11px] text-[color:var(--ois-ink-450)]">{when(detail.request.created_at)}</p></div>:null}{detail.items.map(item=><div key={item.id}><p className="text-xs">{item.action==="created"?"Request submitted":item.action==="assigned"?"Facility contact assigned":item.action==="updated"?"Facility updated request":/^(maintenance_)?appointment_/.test(item.action)?nice(item.action.replace(/^(maintenance_)?appointment_/,"Appointment ")):item.action==="resident_verified"?"Resident confirmed resolution":item.action==="resident_reported_unresolved"?"Resident reported issue persists":item.to_status?nice(item.to_status):"Status updated"}</p><p className="text-[11px] text-[color:var(--ois-ink-450)]">{when(item.created_at)}</p></div>)}</div></details>
            </div>:null}
            {detail&&["completed","resolved"].includes(detail.request.status)?<details open className="mt-3 border-t border-[var(--ois-line-100)] pt-3"><summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium">Review completed work<ChevronDown size={16} className="text-[color:var(--ois-ink-500)]"/></summary><div className="mt-3 space-y-3 rounded-xl bg-[var(--ois-wash-35)] p-3"><p className="text-xs text-[color:var(--ois-ink-700)]">The Facility team has marked this work as completed. Has the issue been resolved to your satisfaction?</p><OyiStarRating value={reviewRating} onChange={setReviewRating} disabled={reviewBusy}/><textarea aria-label="Review feedback" value={reviewFeedback} maxLength={2000} disabled={reviewBusy} onChange={e=>setReviewFeedback(e.target.value)} placeholder="Share your experience or remaining issue" className="w-full rounded-xl border border-[var(--ois-line-100)] bg-black/20 p-3 text-xs"/><div className="grid gap-2 sm:grid-cols-2"><button type="button" disabled={reviewBusy||!reviewFeedback.trim()} onClick={()=>void submitReview("unresolved")} className="rounded-xl border border-[var(--ois-line-150)] px-3 py-2 text-xs disabled:opacity-40">Issue still persists</button><button type="button" disabled={reviewBusy} onClick={()=>void submitReview("resolved")} className="rounded-xl border border-sky-300/20 bg-sky-400/15 px-3 py-2 text-xs font-medium text-sky-100 disabled:opacity-40">Confirm issue resolved</button></div></div></details>:null}
            {reviewNotice?<p role="status" className="mt-3 text-xs text-sky-200">{reviewNotice}</p>:null}
            </div>
          </section>
          {expandedPhoto?<div role="dialog" aria-modal="true" aria-label="Attachment preview" className="absolute inset-0 z-10 flex items-center justify-center bg-black/90 p-4" onClick={()=>setExpandedPhoto(null)}><button type="button" aria-label="Close attachment preview" className="absolute right-5 top-5 rounded-full bg-[var(--ois-wash-100)] p-3 text-[color:var(--ois-foreground)]" onClick={()=>setExpandedPhoto(null)}><X size={20}/></button><img src={expandedPhoto.url} alt="Maintenance attachment" referrerPolicy="no-referrer" className="max-h-[80dvh] max-w-full rounded-lg object-contain" onClick={e=>e.stopPropagation()}/></div>:null}
        </div>, document.body
      ) : null}
      </div>
    </ConsumerShell>
    {contextReady&&activeContext.home_id?<OyiConversationWorkspace key={activeContext.contextKey+":"+view} embedded embeddedModule="maintenance"/>:null}</div>
    </PhysicalWorkspaceChrome>
  );
}
