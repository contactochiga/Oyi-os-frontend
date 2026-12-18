/** Local pilot UI only. No call event, peer photo, message text or notification is stored. */
export const FAILURE_CODES = ["facility_not_ready", "retry_later", "call_in_progress", "thread_not_available", "not_available", "microphone", "registration_failed", "start_failed"] as const;
export type CallFailureCode = typeof FAILURE_CODES[number];
export const FAILURE_LABELS: Record<CallFailureCode, string> = {
  facility_not_ready: "Facility isn’t ready to take a call.",
  retry_later: "Wait a few seconds, then try again.",
  call_in_progress: "A call is already in progress.",
  thread_not_available: "This conversation is no longer eligible for calls.",
  not_available: "The call test is no longer available.",
  microphone: "Microphone access is needed to place a call.",
  registration_failed: "This device could not join the call pilot.",
  start_failed: "This conversation can’t start a call right now.",
};
export function callFailureCode(value: unknown): CallFailureCode {
  return typeof value === "string" && Object.hasOwn(FAILURE_LABELS, value) ? value as CallFailureCode : "start_failed";
}
export type CallLocalScope = { actorId: string; estateId: string; homeId: string };
type CallLocalFailure = CallLocalScope & { threadId: string; code: CallFailureCode; createdAt: number };
export type DurableCallMarker = { created_at?: string | null; sender_id?: string | null; message_type?: string; metadata?: { call?: { callerId?: unknown; kind?: unknown } } | null };
type StorageLike = Pick<Storage,"getItem" | "setItem" | "removeItem">;
const STORAGE_KEY = "oyi:foreground-pilot:local-attempt";
export const CALL_FAILURE_TTL_MS = 15 * 60_000;
const MAX_RECORDS = 8;
const cleanId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-zA-Z_-]{1,96}$/.test(value);
const sameScope = (a: CallLocalScope, b: CallLocalScope) => a.actorId === b.actorId && a.estateId === b.estateId && a.homeId === b.homeId;

function read(store: StorageLike, now: number): CallLocalFailure[] {
  try {
    const raw = store.getItem(STORAGE_KEY) || "[]";
    if (raw.length > 8192) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.flatMap(row => cleanId(row?.actorId) && cleanId(row?.estateId) && cleanId(row?.homeId) && cleanId(row?.threadId)
      && typeof row.code === "string" && Object.hasOwn(FAILURE_LABELS,row.code) && Number.isFinite(row.createdAt) &&
      row.createdAt <= now && now - row.createdAt < CALL_FAILURE_TTL_MS
      ? [{ actorId:row.actorId, estateId:row.estateId, homeId:row.homeId, threadId:row.threadId, code:row.code as CallFailureCode,createdAt:row.createdAt }] : [])
      .sort((a,b) => b.createdAt - a.createdAt).slice(0,MAX_RECORDS);
  } catch { return []; }
}
function write(store: StorageLike, records: CallLocalFailure[]) {
  try {
    if (!records.length) store.removeItem(STORAGE_KEY);
    else store.setItem(STORAGE_KEY, JSON.stringify(records.slice(0,MAX_RECORDS)));
  } catch { /* Storage can be disabled; no network fallback. */ }
}
export function saveLocalCallFailure(store: StorageLike, scope: CallLocalScope, threadId: string, code: CallFailureCode, now = Date.now()) {
  if (!cleanId(scope.actorId) || !cleanId(scope.estateId) || !cleanId(scope.homeId) || !cleanId(threadId) ||
      !Object.hasOwn(FAILURE_LABELS,code) || !Number.isFinite(now)) return;
  const records = read(store,now).filter(row => !sameScope(row,scope) || row.threadId !== threadId);
  write(store,[{ actorId:scope.actorId, estateId:scope.estateId, homeId:scope.homeId, threadId, code, createdAt:now }, ...records]);
}
export function supersededLocalFailure(actorId: string, createdAt: number, records: readonly DurableCallMarker[]) {
  return records.some(msg => msg.message_type === "system_call" && msg.sender_id === null &&
    msg.metadata?.call?.kind === "voice" && msg.metadata.call.callerId === actorId &&
    Date.parse(msg.created_at || "") >= createdAt);
}
export function getLocalCallFailure(
  store: StorageLike, scope: CallLocalScope, threadId: string, authorized: boolean,
  durable: readonly DurableCallMarker[], now = Date.now(),
) {
  if (!authorized) return null;
  const records = read(store,now);
  const found = records.find(row => sameScope(row,scope) && row.threadId === threadId);
  if (found && supersededLocalFailure(scope.actorId, found.createdAt, durable)) {
    write(store,records.filter(row => row !== found));
    return null;
  }
  // Age-off is physical as well as logical, even if the user did not dismiss the row.
  write(store,records);
  return found || null;
}
export function deleteLocalCallFailure(store: StorageLike, scope: CallLocalScope, threadId?: string, now = Date.now()) {
  write(store,read(store,now).filter(row => !sameScope(row,scope) || (threadId != null && row.threadId !== threadId)));
}
export function retainAuthorizedLocalCallFailures(store: StorageLike, scope: CallLocalScope, threadIds: readonly string[], now = Date.now()) {
  const allowed = new Set(threadIds);
  write(store,read(store,now).filter(row => !sameScope(row,scope) || allowed.has(row.threadId)));
}
export function clearLocalCallFailures(store: StorageLike) {
  write(store,[]);
}

/** Presentation data can only come from an authorized inbox result for this exact home/chat/peer. */
export type CallPeer = { id: string; name: string; avatar?: string };
type InboxPeer = {
  id?: string | null; full_name?: string | null; username?: string | null; avatar_url?: string | null;
};
export function safeCallAvatar(input: unknown) {
  if (typeof input !== "string" || input.length > 2048 || !input.startsWith("https://")) return undefined;
  try {
    const u = new URL(input);
    if (u.protocol !== "https:" || u.username || u.password || u.port || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) ||
        /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) || /\.(local|internal|localhost|home|lan)$/i.test(u.hostname)) return undefined;
    return u.href;
  } catch { return undefined; }
}
export function matchingCallPeer(
  scope: CallLocalScope, thread: { id: string; kind: string; peer?: InboxPeer | null; call_target?: {
    threadId: string; homeId: string; residentId: string; facilityActorId: string;
  } | null },
  threadId: string, peerId: string,
): CallPeer | null {
  const target = thread.call_target;
  const peer = thread.peer;
  if (thread.id !== threadId || thread.kind !== "direct" || !cleanId(peerId) || peerId === scope.actorId ||
      peer?.id !== peerId || !target || target.threadId !== threadId || target.homeId !== scope.homeId ||
      target.residentId !== scope.actorId || target.facilityActorId !== peerId) return null;
  const raw = peer.full_name || peer.username || "";
  const name = raw.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g,"").trim().slice(0,80);
  return { id: peerId, name: name || "Voice call", avatar: safeCallAvatar(peer.avatar_url) };
}
