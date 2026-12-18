/** Standard voice v1 boundary. Intentionally not imported by any app entry point. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const MAX_CAPABILITY_MS = 2 * 60_000;
export const STANDARD_VOICE_NAMESPACE = "thread-voice:v1:";

export type VoiceScope = { estateId: string; homeId: string; actorId: string; surface: "consumer" };
export type VoiceThread = { id: string; kind: "direct" | "group"; estate_id?: string | null; home_id?: string | null; peer?: { id?: string | null } | null; call_capability?: unknown };
export type StandardVoiceCapability = Readonly<{
  version: 1;
  mode: "standard";
  threadId: string;
  estateId: string;
  homeId: string;
  actorId: string;
  peerId: string;
  canStart: true;
  canReceive: true;
  expiresAt: string;
}>;
export type CapabilityStatus = "unavailable" | "offline" | "ready";
export type ForegroundVoiceState = "dialing" | "ringing" | "incoming" | "connecting" | "connected" | "reconnecting";
export type CallView = { state: ForegroundVoiceState; threadId: string; callId?: string; direction: "incoming" | "outgoing" };
type VoiceAttempt = { request: number; scopeGeneration: number; scope: Readonly<VoiceScope> };
type DataRecord = Record<string, unknown>;
type Ack = { ok: boolean; error?: string; callId?: string; threadId?: string; expiresAt?: string };
export type StandardVoiceWire = {
  connected: boolean;
  on(name: string, callback: (body: unknown) => void): unknown;
  off(name: string, callback: (body: unknown) => void): unknown;
  timeout(ms: number): { emit(name: string, body: object, callback: (error: Error | null, ack?: Ack) => void): void };
};

function object(value: unknown): DataRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype ? value as DataRecord : null;
}
function uuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
function timestamp(value: unknown) {
  if (typeof value !== "string" || !UTC_ISO.test(value)) return NaN;
  const time = Date.parse(value);
  const normalized = value.includes(".") ? value : value.replace(/Z$/, ".000Z");
  return Number.isFinite(time) && new Date(time).toISOString() === normalized ? time : NaN;
}
function validScope(scope: VoiceScope) {
  return scope.surface === "consumer" && uuid(scope.estateId) && uuid(scope.homeId) && uuid(scope.actorId);
}
function same(a: VoiceScope | null, b: VoiceScope) {
  return a?.surface === b.surface && a.actorId === b.actorId && a.estateId === b.estateId && a.homeId === b.homeId;
}

export function parseStandardVoiceCapability(thread: VoiceThread, scope: VoiceScope, now: number): StandardVoiceCapability | null {
  const value = object(thread.call_capability);
  if (!value || value.version !== 1 || value.mode !== "standard" || thread.kind !== "direct" || !validScope(scope)) return null;
  if (("estate_id" in thread && thread.estate_id !== scope.estateId) || ("home_id" in thread && thread.home_id !== scope.homeId)) return null;
  const peerId = thread.peer?.id;
  if (!uuid(thread.id) || !uuid(peerId) || peerId === scope.actorId ||
      value.threadId !== thread.id || value.estateId !== scope.estateId || value.homeId !== scope.homeId ||
      value.actorId !== scope.actorId || value.peerId !== peerId ||
      value.canStart !== true || value.canReceive !== true || typeof value.expiresAt !== "string") return null;
  const expires = timestamp(value.expiresAt);
  if (!Number.isFinite(now) || !Number.isFinite(expires) || expires <= now || expires - now > MAX_CAPABILITY_MS) return null;
  return Object.freeze({ version: 1, mode: "standard", threadId: thread.id, estateId: scope.estateId, homeId: scope.homeId,
    actorId: scope.actorId, peerId, canStart: true, canReceive: true, expiresAt: value.expiresAt });
}

/** Owns only the newest authenticated inbox result in the current attached scope. */
export class StandardVoiceInboxAuthority {
  private scope: VoiceScope | null = null;
  private scopeGeneration = 0;
  private request = 0;
  private appliedRequest = 0;
  private entries = new Map<string, StandardVoiceCapability>();
  private volatile = new Set<() => void>();

  subscribe(invalidate: () => void) {
    this.volatile.add(invalidate);
    return () => { this.volatile.delete(invalidate); };
  }
  private changed() {
    for (const invalidate of this.volatile) invalidate();
  }
  selectScope(scope: VoiceScope | null) {
    if (scope && same(this.scope, scope)) return;
    this.scope = scope && validScope(scope) ? Object.freeze({ ...scope }) : null;
    this.scopeGeneration++;
    this.entries.clear();
    this.changed();
  }
  invalidateInbox() {
    this.request++;
    this.entries.clear();
    this.changed();
  }
  beginInbox(): VoiceAttempt | null {
    if (!this.scope) return null;
    return Object.freeze({ request: ++this.request, scopeGeneration: this.scopeGeneration, scope: this.scope });
  }
  applyInbox(attempt: VoiceAttempt, threads: readonly VoiceThread[] | null, now: number): boolean {
    if (attempt.request !== this.request || attempt.request <= this.appliedRequest ||
        attempt.scopeGeneration !== this.scopeGeneration || attempt.scope !== this.scope) return false;
    this.appliedRequest = attempt.request;
    const parsed = new Map<string, StandardVoiceCapability>();
    const seen = new Set<string>();
    for (const thread of threads || []) {
      if (seen.has(thread.id)) { parsed.delete(thread.id); continue; }
      seen.add(thread.id);
      const grant = parseStandardVoiceCapability(thread, attempt.scope, now);
      if (grant) parsed.set(grant.threadId, grant);
    }
    this.entries = parsed;
    this.changed();
    return true;
  }
  lookup(threadId: string, now: number) {
    const grant = this.entries.get(threadId);
    return grant && Number.isFinite(now) && timestamp(grant.expiresAt) > now ? grant : null;
  }
}

export function standardVoiceAction(
  authority: StandardVoiceInboxAuthority,
  threadId: string,
  now: number,
  rolloutOn: boolean,
  connected: boolean,
): CapabilityStatus {
  if (rolloutOn !== true || !authority.lookup(threadId, now)) return "unavailable";
  return connected ? "ready" : "offline";
}

/** View data only: incoming/ongoing/failed status must never be persisted as message history. */
export function standardVoiceInline(threadId: string, call: CallView | null, failureThreadId?: string) {
  if (call?.threadId === threadId) {
    const phase = call.state === "connected" ? "Ongoing voice call"
      : call.state === "reconnecting" ? "Reconnecting voice call"
      : call.state === "ringing" ? "Ringing" : call.state === "incoming" ? "Incoming voice call" : "Connecting voice call";
    return { kind: "live", phase, direction: call.direction, durable: false } as const;
  }
  if (failureThreadId === threadId) return { kind: "failure", phase: "Couldn’t start voice call", durable: false } as const;
  return null;
}

type VoiceSignal = { kind: "offer" | "answer" | "ice"; data: object };
type VoiceAction = "accept" | "decline" | "hangup";
type ScopedEvent = { kind: "incoming" | "state" | "signal" | "history"; body: DataRecord };
export type BoundEvent = ScopedEvent | { kind: "reset"; body: { threadId: string; callId?: string } };
const EVENTS = ["incoming", "state", "signal", "history"] as const;
function audioSignal(kind: "offer" | "answer" | "ice", payload: unknown) {
  const body = object(payload);
  if (!body) return false;
  if (kind === "ice") return typeof body.candidate === "string" && body.candidate.length <= 2048 &&
    /^candidate:/i.test(body.candidate) && (typeof body.sdpMid === "string" || body.sdpMLineIndex === 0);
  return body.type === kind && typeof body.sdp === "string" && body.sdp.length <= 32768 &&
    /^m=audio\s/m.test(body.sdp) && !/^m=(?!audio\s)/m.test(body.sdp);
}
const unchangedScope = (first: StandardVoiceCapability, next: StandardVoiceCapability) =>
  first.threadId === next.threadId && first.homeId === next.homeId && first.estateId === next.estateId &&
  first.actorId === next.actorId && first.peerId === next.peerId;

/**
 * Synthetic/integration boundary only; no runtime endpoint, app flag, WebRTC,
 * standard transport effect, push, or history writer is activated by this module.
 * Bind a fresh selected-thread grant, never a pilot socket façade or peer label.
 */
export class StandardForegroundVoiceLane {
  private grant?: StandardVoiceCapability;
  private registration: "off" | "registering" | "ready" = "off";
  private epoch = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private callTimer?: ReturnType<typeof setTimeout>;
  private pending = false;
  private decisionPending = false;
  private localDescription: "off" | "pending" | "confirmed" = "off";
  private early: ScopedEvent[] = [];
  private call: CallView | null = null;
  private failureThreadId?: string;
  private handlers = new Map<string, (payload: unknown) => void>();
  private unsubscribe: () => void;
  constructor(
    private wire: StandardVoiceWire,
    private authority: StandardVoiceInboxAuthority,
    private rolloutOn: boolean,
    private show: (state: { ready: boolean; call: CallView | null; failureThreadId?: string }) => void,
    private rtcEvent: (event: BoundEvent) => void,
    private now: () => number = Date.now,
  ) {
    this.unsubscribe = authority.subscribe(() => this.refresh());
    for (const kind of EVENTS) {
      const handler = (body: unknown) => this.event(kind, body);
      this.handlers.set(kind, handler);
      this.wire.on(STANDARD_VOICE_NAMESPACE + kind, handler);
    }
    const onDisconnect = () => {
      this.unbind(false);
      this.authority.invalidateInbox();
    };
    this.handlers.set("disconnect", onDisconnect);
    this.wire.on("disconnect", onDisconnect);
  }

  private paint() {
    this.show({ ready: this.registration === "ready", call: this.call ? { ...this.call } : null, failureThreadId: this.failureThreadId });
  }
  private send(command: string, body: object, done: (error: Error | null, ack?: Ack) => void) {
    this.wire.timeout(5000).emit(STANDARD_VOICE_NAMESPACE + command, body, done);
  }
  private scheduleExpiry() {
    clearTimeout(this.timer);
    if (this.grant) this.timer = setTimeout(() => this.refresh(), Math.max(1, timestamp(this.grant.expiresAt) - this.now()));
  }
  private scheduleCallLimit(deadline: number) {
    clearTimeout(this.callTimer);
    const call = this.call;
    if (call) this.callTimer = setTimeout(() => {
      if (this.call === call) {
        this.call = null;
        this.decisionPending = false;
        this.localDescription = "off";
        this.paint();
        this.rtcEvent({ kind: "reset", body: { threadId: call.threadId, callId: call.callId } });
      }
    }, Math.max(1, deadline - this.now() + 750));
  }
  private refresh() {
    const grant = this.grant;
    if (!grant) return;
    const latest = this.authority.lookup(grant.threadId, this.now());
    if (!latest || !unchangedScope(grant, latest) || !this.wire.connected || !this.rolloutOn) this.unbind();
    else { this.grant = latest; this.scheduleExpiry(); }
  }

  bind(threadId: string) {
    if (this.grant?.threadId === threadId && this.registration !== "off") { this.refresh(); return; }
    this.unbind();
    if (standardVoiceAction(this.authority, threadId, this.now(), this.rolloutOn, this.wire.connected) !== "ready") return;
    const grant = this.authority.lookup(threadId, this.now());
    if (!grant) return;
    this.grant = grant;
    this.registration = "registering";
    this.paint();
    this.scheduleExpiry();
    const epoch = this.epoch;
    this.send("register", { threadId, estateId: grant.estateId, homeId: grant.homeId, peerId: grant.peerId }, (error, ack) => {
      if (this.epoch !== epoch || this.registration !== "registering") return;
      this.refresh();
      if (this.epoch !== epoch) return;
      if (error || ack?.ok !== true) this.unbind();
      else { this.registration = "ready"; this.paint(); }
    });
  }

  /** Invoke only from the selected thread's explicit handset gesture, after permission. */
  start(selectedThreadId: string) {
    this.refresh();
    if (this.grant?.threadId !== selectedThreadId || this.registration !== "ready" || this.pending || this.call) return false;
    this.failureThreadId = undefined;
    this.pending = true;
    this.call = { state: "dialing", direction: "outgoing", threadId: selectedThreadId };
    this.paint();
    const epoch = this.epoch;
    this.send("start", { threadId: selectedThreadId }, (error, ack) => {
      if (epoch !== this.epoch || !this.pending) return;
      this.refresh();
      if (epoch !== this.epoch || !this.pending) return;
      this.pending = false;
      const expires = timestamp(ack?.expiresAt);
      if (error || ack?.ok !== true || !uuid(ack.callId) || ack.threadId !== selectedThreadId ||
          !Number.isFinite(expires) || expires <= this.now() || expires - this.now() > 2 * 60_000) {
        const uncertain = error || ack?.ok === true;
        if (uncertain) this.unbind(); // drop the registration so no ambiguous attempt keeps ringing
        this.call = null;
        this.early = [];
        this.failureThreadId = selectedThreadId;
        this.paint();
        return;
      }
      const id = ack.callId;
      this.call = { state: "ringing", direction: "outgoing", threadId: selectedThreadId, callId: id };
      this.scheduleCallLimit(expires);
      this.paint();
      for (const next of this.early.splice(0)) if (next.body.callId === id) this.event(next.kind, next.body);
    });
    return true;
  }

  dismissFailure(selectedThreadId: string) {
    if (this.failureThreadId === selectedThreadId) {
      this.failureThreadId = undefined;
      this.paint();
    }
  }

  control(selectedThreadId: string, action: VoiceAction) {
    this.refresh();
    if (!this.grant || this.grant.threadId !== selectedThreadId || !this.call) return false;
    if (action === "hangup" && this.pending) { this.unbind(); return true; }
    const call = this.call;
    if (!call.callId || (action !== "hangup" && (this.decisionPending || call.direction !== "incoming" || call.state !== "incoming"))) return false;
    if (action !== "hangup") this.decisionPending = true;
    this.send(action, { threadId: selectedThreadId, callId: call.callId }, (error, ack) => {
      if (this.call === call && (error || ack?.ok !== true)) {
        this.decisionPending = false;
        if (action === "accept") this.control(selectedThreadId, "decline");
      }
    });
    if ((action === "hangup" || action === "decline") && this.call === call) {
      clearTimeout(this.callTimer);
      this.call = null;
      this.decisionPending = false;
      this.localDescription = "off";
      this.paint();
      this.rtcEvent({ kind:"reset", body:{threadId:call.threadId, callId:call.callId} });
    }
    return true;
  }

  signal(selectedThreadId: string, callId: string, value: VoiceSignal, complete?: (accepted: boolean) => void) {
    this.refresh();
    const grant = this.grant;
    if (!grant || grant.threadId !== selectedThreadId || this.call?.callId !== callId ||
        !["connecting", "connected", "reconnecting"].includes(this.call.state) ||
        (value.kind === "offer" && this.call.direction !== "outgoing") ||
        (value.kind === "answer" && this.call.direction !== "incoming") ||
        !["offer", "answer", "ice"].includes(value.kind) || !audioSignal(value.kind, value.data) ||
        (value.kind === "ice" ? this.localDescription !== "confirmed" : this.localDescription !== "off")) return false;
    if (value.kind !== "ice") this.localDescription = "pending";
    const call = this.call;
    this.send("signal", { threadId: grant.threadId, homeId: grant.homeId, callId, kind: value.kind, data: value.data }, (error, ack) => {
      this.refresh();
      if (this.call !== call) return;
      const accepted = !error && ack?.ok === true;
      if (value.kind !== "ice") this.localDescription = accepted ? "confirmed" : "off";
      complete?.(accepted);
    });
    return true;
  }

  media(selectedThreadId: string, callId: string, state: "connected" | "reconnecting") {
    this.refresh();
    if (this.grant?.threadId !== selectedThreadId || this.registration !== "ready" ||
        this.call?.threadId !== selectedThreadId || this.call.callId !== callId || this.call.state === state ||
        !["connecting", "connected", "reconnecting"].includes(this.call.state) ||
        (state === "reconnecting" && this.call.state !== "connected")) return;
    this.call.state = state;
    this.paint();
    // Only a real local media transition reports state; never send a duration
    // or timestamp. Older servers may ignore this optional observation.
    this.send("media", { threadId:selectedThreadId, callId, state }, () => {});
  }

  private event(kind: ScopedEvent["kind"], payload: unknown) {
    this.refresh();
    const grant = this.grant;
    const body = object(payload);
    if (!grant || this.registration !== "ready" || !body || body.threadId !== grant.threadId ||
        body.homeId !== grant.homeId || !uuid(body.callId)) return;
    if (kind === "history") { this.rtcEvent({ kind, body }); return; }
    if (kind === "incoming") {
      const expiry = timestamp(body.expiresAt);
      if (this.call || this.pending || body.callerId !== grant.peerId || !Number.isFinite(expiry) ||
          expiry <= this.now() || expiry - this.now() > 2 * 60_000) return;
      this.failureThreadId = undefined;
      this.call = { threadId: grant.threadId, callId: body.callId, state: "incoming", direction: "incoming" };
      this.scheduleCallLimit(expiry);
      this.paint();
      return;
    }
    if (this.pending) {
      if (this.early.length < 8 && kind === "state") this.early.push({ kind, body });
      return;
    }
    if (!this.call || this.call.callId !== body.callId) return;
    if (kind === "state") {
      if (body.state === "ended") { clearTimeout(this.callTimer); this.decisionPending = false; this.localDescription = "off"; this.call = null; this.paint(); this.rtcEvent({ kind, body }); return; }
      const expected = this.call.direction === "incoming" ? "incoming" : "ringing";
      const expires = body.expiresAt == null ? this.now() + 5 * 60_000 : timestamp(body.expiresAt);
      const ice = object(body.ice);
      if (body.state !== "accepted" || this.call.state !== expected || !ice || !Array.isArray(ice.iceServers) || !ice.iceServers.length ||
          !Number.isFinite(expires) || expires <= this.now() || expires - this.now() > 5 * 60_000) return;
      this.call.state = "connecting";
      this.scheduleCallLimit(expires);
      this.paint();
    } else {
      if (!["connecting", "connected", "reconnecting"].includes(this.call.state) ||
          (body.kind !== "offer" && body.kind !== "answer" && body.kind !== "ice") || !audioSignal(body.kind, body.data) ||
          (body.kind === "offer" && this.call.direction !== "incoming") ||
          (body.kind === "answer" && this.call.direction !== "outgoing")) return;
    }
    this.rtcEvent({ kind, body });
  }

  backgrounded() { this.unbind(); }

  unbind(notify = true) {
    this.epoch++;
    clearTimeout(this.timer);
    clearTimeout(this.callTimer);
    const previous = this.call;
    const grant = this.grant;
    this.grant = undefined;
    this.pending = false;
    this.decisionPending = false;
    this.localDescription = "off";
    this.early = [];
    this.call = null;
    this.failureThreadId = undefined;
    const registered = this.registration !== "off";
    this.registration = "off";
    if (notify && registered && grant && this.wire.connected) this.send("unregister", { threadId: grant.threadId }, () => {});
    this.paint();
    if (previous) this.rtcEvent({ kind: "reset", body: { threadId: previous.threadId, callId: previous.callId } });
  }
  dispose() {
    this.unsubscribe();
    for (const [kind, handler] of this.handlers) this.wire.off(kind === "disconnect" ? kind : STANDARD_VOICE_NAMESPACE + kind, handler);
    this.handlers.clear();
    this.unbind();
  }
}
