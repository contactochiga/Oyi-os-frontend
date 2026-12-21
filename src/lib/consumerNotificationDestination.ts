import type { AppNotification } from "@/services/notificationsService";

const routes: Record<string, [string,string]> = {
  message: ["/messages","threadId"],
  visitor: ["/visitors","visitorId"],
  maintenance: ["/maintenance","requestId"],
  wallet: ["/wallet","transactionId"],
  service: ["/services","serviceId"],
  community: ["/community","postId"],
  device: ["/devices","deviceId"],
  incident: ["/security","incidentId"],
};
export function consumerNotificationDestination(item: AppNotification): string | null {
  const routing = item.routing;
  if (!routing || !["page","drawer","attention","queue"].includes(routing.destination)) return null;
  const target = routing.target;
  if (!target || !Object.prototype.hasOwnProperty.call(routes,target.target_type)) return null;
  const id = typeof target.target_id === "string" ? target.target_id.trim() : "";
  if (!id || id.length > 200) return null;
  const [path,param] = routes[target.target_type];
  return path + "?" + param + "=" + encodeURIComponent(id);
}


const scopedUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function consumerMissedVoiceDestination(item: AppNotification, scope: {userId?: string | null; estateId?: string | null; homeId?: string | null}): string | null {
  const payload = item.payload;
  const thread = payload?.thread_id;
  const id = payload?.message_id;
  if (!scope.userId || !scope.estateId || !scope.homeId || item.user_id !== scope.userId ||
    typeof thread !== "string" || !scopedUuid.test(thread) || typeof id !== "string" || !scopedUuid.test(id) ||
    item.notification_key !== `thread-voice:v1:${id}` || payload?.kind !== "chat.dm" ||
    payload.estate_id !== scope.estateId || payload.home_id !== scope.homeId ||
    item.routing?.target?.target_type !== "message" || item.routing.target.target_id !== thread) return null;
  return consumerNotificationDestination(item);
}
