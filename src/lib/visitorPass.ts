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
export function validVisitorPhone(phone: string) {
  return /^\+?[\d\s().-]+$/.test(phone.trim()) && phone.replace(/\D/g, "").length >= 7 && phone.replace(/\D/g, "").length <= 15;
}
export function verifiedVisitorTimeline(value: unknown): VisitorTimelineEvent[] {
  if (!Array.isArray(value)) return [];
  return value.filter((e): e is VisitorTimelineEvent => !!e && ["created","approved","verified","entered","exited","denied","expired","expires"].includes(e.type) &&
    Number.isFinite(Date.parse(e.at || ""))).slice(0, 20);
}
