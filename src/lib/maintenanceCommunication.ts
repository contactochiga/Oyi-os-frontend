const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Scope = {request_id:string; estate_id:string; home_id:string};
export function maintenanceMessageAllowed(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.can_accept === "boolean" && row.can_message === true && typeof row.can_call === "boolean";
}
export function maintenanceThreadHref(value: unknown, scope: Scope): string | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (![scope.request_id,scope.estate_id,scope.home_id].every(id => uuid.test(id)) ||
      row.request_id !== scope.request_id || row.estate_id !== scope.estate_id || row.home_id !== scope.home_id ||
      typeof row.thread_id !== "string" || !uuid.test(row.thread_id)) return null;
  return "/messages?" + new URLSearchParams({threadId:row.thread_id,maintenanceRequestId:scope.request_id,
    estateId:scope.estate_id,homeId:scope.home_id}).toString();
}

export function maintenanceThreadMode(row: {kind?:string;context?:unknown} | null | undefined):
  "ordinary" | "active" | "history_only" | "unavailable" {
  if (!row) return "unavailable";
  if (row.kind !== "maintenance") {
    return row.kind === "direct" || row.kind === "group" ? "ordinary" : "unavailable";
  }
  const context = row.context as Record<string, unknown> | null;
  return context?.kind === "maintenance" && typeof context.request_id === "string" && uuid.test(context.request_id)
    && (context.contact_state === "active" || context.contact_state === "history_only") ? context.contact_state : "unavailable";
}
export function matchesMaintenanceDestination(row:{kind?:string;context?:unknown}, requestId:string) {
  const mode=maintenanceThreadMode(row);
  return (mode==="active"||mode==="history_only") && (row.context as {request_id:string}).request_id===requestId;
}
