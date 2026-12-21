import API from "./api";

export type NotificationStatus = "unread" | "read";

export type NotificationRouting = {
  source_type: string;
  source_id: string | null;
  destination: "page" | "drawer" | "queue" | "attention" | "external" | "none";
  target: { target_type: string; target_id?: string | null; infrastructure_source?: string; open_as: string; action?: string } | null;
  actionability: string;
  attention_eligible: boolean;
  queue_eligible: boolean;
  acknowledgement_required: boolean;
};

export type AppNotification = {
  id: string;
  user_id: string;
  notification_key?: string | null;
  title: string;
  message: string;
  type: string; // invite | device | wallet | maintenance | security | ...
  payload?: any;
  status: NotificationStatus;
  created_at: string;
  updated_at?: string;
  routing?: NotificationRouting;
};

function pickError(err: any, fallback: string) {
  return err?.response?.data?.error || err?.response?.data?.message || err?.message || fallback;
}

export type NotificationListScope = {
  actor_id?: string | null;
  estate_id?: string | null;
  home_id?: string | null;
  scope?: "home" | "account";
};

const notificationListInFlight = new Map<string, Promise<AppNotification[]>>();

/**
 * GET /notifications
 */
export async function listMyNotifications(scope?: NotificationListScope) {
  const key = `${scope?.actor_id || "legacy"}:${scope?.scope || (scope?.home_id ? "home" : "default")}:${scope?.estate_id || "account"}:${scope?.home_id || "all"}`;
  const existing = notificationListInFlight.get(key);
  if (existing) return existing;
  const request = (async () => {
  try {
    const res = await API.get("/notifications", {
      params: {
        estate_id: scope?.estate_id || undefined,
        home_id: scope?.home_id || undefined,
        scope: scope?.scope || (scope?.home_id ? "home" : undefined),
      },
    });
    if (Array.isArray(res.data)) return res.data as AppNotification[];
    if (Array.isArray(res.data?.items)) return res.data.items as AppNotification[];
    return { error: "Invalid notification response" } as any;
  } catch (err: any) {
    return { error: pickError(err, "Failed to load notifications") } as any;
  }
  })().finally(() => {
    notificationListInFlight.delete(key);
  });
  notificationListInFlight.set(key, request);
  return request;
}

/**
 * POST /notifications/read/:id
 */
export async function markNotificationRead(id: string, scope?: NotificationListScope) {
  try {
    const res = await API.post(`/notifications/read/${encodeURIComponent(id)}`, { estate_id: scope?.estate_id, home_id: scope?.home_id, scope: scope?.scope });
    return (res.data?.item || res.data) as AppNotification;
  } catch (err: any) {
    return { error: pickError(err, "Failed to mark notification as read") } as any;
  }
}

/**
 * POST /notifications/ack/:id
 * Falls back to the legacy read endpoint if the backend has not deployed the alias yet.
 */
export async function acknowledgeNotification(id: string, scope?: NotificationListScope) {
  try {
    const res = await API.post(`/notifications/ack/${encodeURIComponent(id)}`, { estate_id: scope?.estate_id, home_id: scope?.home_id, scope: scope?.scope });
    return (res.data?.item || res.data) as AppNotification;
  } catch (err: any) {
    if (!scope && err?.response?.status === 404) return markNotificationRead(id);
    return { error: pickError(err, "Failed to acknowledge notification") } as any;
  }
}
