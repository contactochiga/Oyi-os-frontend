import type { VisitorAccess, VisitorTimelineEvent } from "@/services/visitorService";

export type VisitorScope = { estate_id: string; home_id: string };
export type VisitorPassReference = VisitorScope & { visitor_id: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readVisitorPassReference(raw: unknown): VisitorPassReference | null {
  if (!raw || typeof raw !== "object") return null;
  const card = raw as Record<string, unknown>;
  if (card.type !== "visitor_pass" || card.version !== 1 ||
      ![card.visitor_id, card.estate_id, card.home_id].every(v => typeof v === "string" && uuid.test(v))) return null;
  return { visitor_id: card.visitor_id as string, estate_id: card.estate_id as string, home_id: card.home_id as string };
}
export function sameVisitorScope(row: VisitorScope, scope: VisitorScope) {
  return row.estate_id === scope.estate_id && row.home_id === scope.home_id;
}
export function effectiveVisitorStatus(visitor: Pick<VisitorAccess, "status" | "expires_at">, now = Date.now()) {
  const status = String(visitor.status || "").toLowerCase();
  const expiry = Date.parse(visitor.expires_at || "");
  // A recorded entry or exit is historical truth, not an unredeemed pass.
  if (["active", "pending", "approved"].includes(status) && Number.isFinite(expiry) && expiry <= now) return "expired";
  return status;
}
export function isVisitorPending(v: VisitorAccess, now = Date.now()) {
  return ["active", "pending"].includes(effectiveVisitorStatus(v, now));
}
export function isVisitorActive(v: VisitorAccess, now = Date.now()) {
  return ["approved", "entered"].includes(effectiveVisitorStatus(v, now));
}
export function visitorStatusLabel(status: string) {
  return ({
    active: "Awaiting approval", pending: "Awaiting approval", approved: "Approved",
    entered: "Checked in", exited: "Checked out", denied: "Denied", rejected: "Denied", expired: "Expired",
  } as Record<string, string>)[status] || "Status unverified";
}
export function canShareVisitorPass(v: VisitorAccess, actor: string, now = Date.now()): v is VisitorAccess & {access_code:string;expires_at:string} {
  return v.created_by === actor && ["active", "pending", "approved"].includes(effectiveVisitorStatus(v, now)) &&
    Date.parse(v.expires_at || "") > now && typeof v.access_code === "string" && /^\d{4,12}$/.test(v.access_code);
}
export function formatVisitorTime(value?: string | null) {
  const stamp = Date.parse(value || "");
  if (!Number.isFinite(stamp)) return "Not recorded";
  return new Date(stamp).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function explicitVisitorShareText(v: VisitorAccess) {
  const status = effectiveVisitorStatus(v);
  return [
    "Oyi visitor pass",
    `Visitor: ${v.visitor_name}`,
    `Gate code: ${v.access_code}`,
    `Expires: ${new Date(v.expires_at!).toLocaleString()}`,
    status === "approved" ? "Present this code to the gate for verification." : "This pass is awaiting approval; present the code to security for verification.",
  ].join("\n");
}
// Mirror the canonical visitorController.createVisitorRecord boundaries.
// The backend remains the authority, including membership and duplicate checks.
export const VISITOR_NAME_MAX = 80;
export const VISITOR_PURPOSE_MAX = 240;
export const VISITOR_DURATION_HOURS = Array.from({length:12}, (_, index) => index + 1);
const invalidVisitorText = /[\p{Cc}\p{Cf}]/u;
export function normalizeVisitorPhone(phone: unknown) {
  return typeof phone === "string" ? phone.trim().replace(/[ ()-]/g, "") : "";
}
export function validVisitorPhone(phone: string) {
  return /^\+?\d{7,15}$/.test(normalizeVisitorPhone(phone));
}
export function validateVisitorCreateDraft(input: {name:unknown; phone:unknown; purpose?:unknown; navigation_mode?:unknown; expires_hours?:unknown}):
  {ok:true; payload:{name:string;phone:string;purpose?:string;navigation_mode:"code";expires_hours?:number}}|
  {ok:false; error:string; field:"name"|"phone"|"purpose"|"expires_hours"|"navigation_mode"} {
  const name=typeof input.name==="string"?input.name.trim():"";
  const phone=normalizeVisitorPhone(input.phone);
  const purpose=typeof input.purpose==="string"?input.purpose.trim():"";
  if(!name||name.length>VISITOR_NAME_MAX||invalidVisitorText.test(name))return {ok:false,field:"name",error:"Enter a visitor name of 1–80 characters, without control characters."};
  if(!/^\+?\d{7,15}$/.test(phone))return {ok:false,field:"phone",error:"Enter a valid visitor phone number (7–15 digits)."};
  if(purpose.length>VISITOR_PURPOSE_MAX||invalidVisitorText.test(purpose))return {ok:false,field:"purpose",error:"Enter a purpose of up to 240 characters, without control characters."};
  const hours=input.expires_hours;
  // Optional duration keeps the server's configured default; manual creation
  // always supplies an explicit bounded numeric option.
  if(hours!==undefined&&hours!==null&&(typeof hours!=="number"||!Number.isInteger(hours)||!VISITOR_DURATION_HOURS.includes(hours)))return {ok:false,field:"expires_hours",error:"Visitor validity must be 1–12 whole hours."};
  if(input.navigation_mode&&input.navigation_mode!=="code")return {ok:false,field:"navigation_mode",error:"Only code-based visitor access is currently available."};
  return {ok:true,payload:{name,phone,purpose:purpose||undefined,navigation_mode:"code",...(typeof hours==="number"?{expires_hours:hours}:{})}};
}
export function verifiedVisitorTimeline(value: unknown): VisitorTimelineEvent[] {
  if (!Array.isArray(value)) return [];
  return value.filter((e): e is VisitorTimelineEvent => !!e && ["created","approved","verified","entered","exited","denied","expired","expires"].includes(e.type) &&
    Number.isFinite(Date.parse(e.at || ""))).slice(0, 20);
}

// A conversation contains references, never a bearer credential or model-supplied URL.
export const VISITOR_DETAIL_LINK_TEXT = "Open the pass for current details";
export function conversationVisitorPresentation(text: string, cards: unknown[], scope: VisitorScope | null) {
  if (!scope) return null;
  const refs = cards.map(readVisitorPassReference).filter((ref): ref is VisitorPassReference => !!ref && sameVisitorScope(ref,scope));
  if (refs.length !== 1) return null;
  // Historic status prose is an observation, not a live status. The independently
  // hydrated card is authoritative. Only normalize our exact legacy template.
  const normalized = text.trim();
  const legacy = /^[^\n]+['’]s visitor pass is [^\n]+\. Open the pass for current details and sharing if eligible\.$/i;
  const base = legacy.test(normalized) ? "Here is the visitor pass." :
    normalized.replace(/\s*Open the pass for current details(?: and sharing if eligible)?\.?$/i, "").trim();
  return { text:base || "Here is the visitor pass.", linkText:VISITOR_DETAIL_LINK_TEXT,
    href:"/security?"+new URLSearchParams({section:"visitors",visitorId:refs[0].visitor_id}).toString() };
}
