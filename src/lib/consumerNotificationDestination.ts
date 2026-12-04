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
