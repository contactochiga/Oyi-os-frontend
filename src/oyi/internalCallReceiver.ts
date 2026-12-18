import { callFailureCode, FAILURE_LABELS, type CallFailureCode } from "./pilotCallPresentation";

/** Foreground, audio-only peer. The server authorizes each registered socket. */
export type ConsumerCallTarget = { threadId: string; homeId: string; residentId: string; facilityActorId: string };
type Ack = { ok?: boolean; error?: string; callId?: string; threadId?: string; expiresAt?: string | number };
type StateEvent = { callId?: string; homeId?: string; state?: string; reason?: string; ice?: RTCConfiguration };
export interface PilotSocket {
  connected: boolean;
  on(name: string, handler: (...args: any[]) => void): unknown;
  off(name: string, handler: (...args: any[]) => void): unknown;
  emit(name: string, payload: object, ack: (result?: Ack) => void): unknown;
  timeout(ms: number): { emit(name: string, payload: object, ack: (error: Error | null, result?: Ack) => void): unknown };
}

type Phase = "off" | "registering" | "ready" | "dialing" | "outgoing" | "incoming" | "answering" | "connecting" | "connected" | "reconnecting";
export type PilotSnapshot = { phase: Phase; notice?: string; threadId?: string; peerId?: string; localFailure?: boolean; failureAt?: number; failureCode?: CallFailureCode; direction?: "incoming" | "outgoing"; muted?: boolean; connectedAt?: number };
type Call = {
  id: string; threadId?: string; peerId?: string; direction: "incoming" | "outgoing"; status: "outgoing" | "incoming" | "answering" | "connecting" | "connected" | "reconnecting";
  local?: MediaStream; peer?: RTCPeerConnection; ice: RTCIceCandidateInit[];
  connectedAt?: number; muted?: boolean; remoteSet: boolean; descriptionAcked: boolean; localIce: RTCIceCandidateInit[]; timer?: ReturnType<typeof setTimeout>; chain: Promise<void>;
};

const CHANNEL = "internal-call:";
const ICE_LIMIT = 64;
const INVITE_MAX_MS = 2 * 60_000;
const CONNECT_MAX_MS = 25_000;
const END_NOTICE: Record<string, string> = {
  unanswered: "Missed Facility call.",
  cancelled: "Facility cancelled the call.",
  declined: "Call declined.",
  disconnected: "A call device went offline.",
  no_longer_authorized: "Call access changed. No call is open.",
  rtc_unavailable: "The audio relay could not connect. Facility can try again.",
  pilot_timeout: "The call test reached its time limit.",
  pilot_expired: "The call test has closed.",
};

export function foregroundGraceMs(requestingMicrophone: boolean) {
  // iOS can momentarily hide the document for its microphone consent prompt.
  // Established audio is never left running through that grace period.
  return requestingMicrophone ? 20_000 : 750;
}

export function elapsedCallTime(connectedAt: number | undefined, now: number) {
  const total = connectedAt == null ? 0 : Math.max(0, Math.floor((now - connectedAt) / 1000));
  return `${Math.floor(total / 60).toString().padStart(2, "0")}:${(total % 60).toString().padStart(2, "0")}`;
}


export class InternalCallReceiver {
  private armed = false;
  private registering = false;
  private epoch = 0;
  private call: Call | undefined;
  private pendingDial?: { threadId: string; local?: MediaStream; early?: StateEvent; sent?: boolean };
  private epochListeners?: (ok: boolean) => void;

  constructor(
    private socket: PilotSocket,
    private homeId: string,
    private show: (status: PilotSnapshot) => void,
    private playRemote: (stream: MediaStream | null) => void,
    private capture: () => Promise<MediaStream> = () => navigator.mediaDevices.getUserMedia({ audio: true, video: false }),
    private connect: (config: RTCConfiguration) => RTCPeerConnection = config => new RTCPeerConnection(config),
    private residentId?: string,
  ) {
    this.socket.on(CHANNEL + "incoming", this.incoming);
    this.socket.on(CHANNEL + "state", this.state);
    this.socket.on(CHANNEL + "signal", this.signal);
    this.socket.on("disconnect", this.disconnected);
  }

  arm(onResult?: (ok: boolean) => void) {
    if (this.armed) { onResult?.(true); return; }
    if (this.registering) { onResult?.(false); return; }
    if (!this.socket.connected) {
      this.show({ phase: "off", notice: "Oyi is reconnecting. Try again when online." });
      onResult?.(false);
      return;
    }
    const epoch = ++this.epoch;
    this.registering = true;
    this.epochListeners = onResult;
    if (!this.pendingDial) this.show({ phase: "registering" });
    this.socket.timeout(5000).emit(CHANNEL + "register", { surface: "consumer", homeId: this.homeId }, (error, result) => {
      if (this.epoch !== epoch) return;
      this.registering = false;
      this.epochListeners = undefined;
      if (error || result?.ok !== true) {
        if (this.socket.connected) this.socket.emit(CHANNEL + "unregister", {}, () => {});
        if (!this.pendingDial) this.show({ phase: "off", notice: "This device could not join the call pilot." });
        onResult?.(false);
        return;
      }
      this.armed = true;
      if (!this.pendingDial) this.show({ phase: "ready" });
      onResult?.(true);
    });
  }

  start = async (target: ConsumerCallTarget) => {
    if (!this.socket.connected || this.registering || this.pendingDial || this.call ||
        !this.residentId || target.residentId !== this.residentId || target.homeId !== this.homeId ||
        !target.threadId || !target.facilityActorId || target.facilityActorId === this.residentId) return;
    const attempt: NonNullable<InternalCallReceiver["pendingDial"]> = { threadId: target.threadId };
    this.pendingDial = attempt;
    this.show({ phase: "dialing", direction: "outgoing", threadId: target.threadId, peerId: target.facilityActorId });
    try {
      const stream = await this.capture();
      if (this.pendingDial !== attempt) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      attempt.local = stream;
      const armed = await new Promise<boolean>(resolve => this.arm(resolve));
      if (this.pendingDial !== attempt) return;
      if (!armed || !this.socket.connected) {
        this.finishDial("registration_failed");
        return;
      }
      attempt.sent = true;
      this.socket.timeout(5000).emit(CHANNEL + "start", {
        threadId: target.threadId, homeId: target.homeId, residentId: target.residentId,
      }, (error, result) => {
        const id = result?.callId;
        const matching = typeof id === "string" && id.length > 0 && id.length <= 96 && result?.threadId === target.threadId;
        if (this.pendingDial !== attempt) {
          if (matching && result?.ok === true && this.socket.connected) this.socket.emit(CHANNEL + "hangup", { callId: id }, () => {});
          return;
        }
        if (error) { this.disarm("The call could not be confirmed. Try again."); return; }
        const expiry = typeof result?.expiresAt === "number" ? result.expiresAt : Date.parse(result?.expiresAt || "");
        const wait = expiry - Date.now();
        if (result?.ok !== true || !matching || !Number.isFinite(wait) || wait < 1 || wait > INVITE_MAX_MS) {
          if (matching && result?.ok === true) this.socket.emit(CHANNEL + "hangup", { callId: id }, () => {});
          const code = result?.error || "";
          this.finishDial(callFailureCode(code));
          return;
        }
        const call: Call = { id, threadId: target.threadId, peerId: target.facilityActorId, direction: "outgoing", status: "outgoing", local: stream, ice: [], remoteSet: false, descriptionAcked: false, localIce: [], chain: Promise.resolve() };
        // The server owns ring expiry and outcomes; a local timeout must not turn a missed call into cancel/decline.
        call.timer = setTimeout(() => this.finish(call, null, "Facility did not answer."), wait + 1000);
        this.pendingDial = undefined;
        this.call = call;
        this.show({ phase: "outgoing", direction: "outgoing", threadId: call.threadId, peerId: call.peerId });
        if (attempt.early?.callId === id) this.state(attempt.early);
      });
    } catch {
      if (this.pendingDial === attempt) this.finishDial("microphone");
    }
  };

  private finishDial(failureCode?: CallFailureCode) {
    const pending = this.pendingDial;
    this.pendingDial = undefined;
    for (const track of pending?.local?.getTracks() || []) track.stop();
    this.show({ phase: this.armed ? "ready" : "off", notice: failureCode ? FAILURE_LABELS[failureCode] : undefined, direction: "outgoing", threadId: pending?.threadId, localFailure: Boolean(failureCode), failureCode, failureAt: failureCode ? Date.now() : undefined });
  }

  disarm = (notice?: string) => {
    this.epoch++;
    this.epochListeners?.(false);
    this.epochListeners = undefined;
    const pending = this.pendingDial;
    const direction = pending ? "outgoing" : this.call?.direction;
    this.pendingDial = undefined;
    for (const track of pending?.local?.getTracks() || []) track.stop();
    const wasEnabled = this.armed || this.registering;
    this.armed = false;
    this.registering = false;
    if (wasEnabled && this.socket.connected) this.socket.emit(CHANNEL + "unregister", {}, () => {});
    this.closeCall();
    this.show({ phase: "off", notice, direction });
  };

  dispose() {
    this.socket.off(CHANNEL + "incoming", this.incoming);
    this.socket.off(CHANNEL + "state", this.state);
    this.socket.off(CHANNEL + "signal", this.signal);
    this.socket.off("disconnect", this.disconnected);
    this.disarm();
  }

  hasPendingMicrophoneConsent() {
    return Boolean((this.pendingDial && !this.pendingDial.local) || (this.call?.status === "answering" && !this.call.local));
  }

  toggleMute = () => {
    const call = this.call;
    const tracks = call?.local?.getAudioTracks() || [];
    if (!call || !tracks.length || !["connecting", "connected", "reconnecting"].includes(call.status)) return;
    call.muted = !call.muted;
    for (const track of tracks) track.enabled = !call.muted;
    this.show({ phase: call.status, direction: call.direction, threadId: call.threadId, peerId: call.peerId, connectedAt: call.connectedAt, muted: call.muted });
  };

  accept = async () => {
    const call = this.call;
    if (!call || call.status !== "incoming") return;
    call.status = "answering";
    this.show({ phase: "answering", direction: call.direction, threadId: call.threadId, peerId: call.peerId });
    try {
      const stream = await this.capture();
      if (this.call !== call || !this.armed || !this.socket.connected) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      call.local = stream;
      this.socket.timeout(5000).emit(CHANNEL + "accept", { callId: call.id }, (error, result) => {
        if (this.call === call && call.status === "answering" && (error || result?.ok !== true)) {
          this.finish(call, "hangup", "Facility could not connect.");
        }
      });
    } catch {
      this.finish(call, "decline", "Microphone access is needed to answer.");
    }
  };

  decline = () => {
    if (this.call && ["incoming", "answering"].includes(this.call.status)) this.finish(this.call, this.call.local ? "hangup" : "decline");
  };

  hangup = () => {
    if (this.pendingDial) {
      if (this.pendingDial.sent || this.registering) this.disarm("Call cancelled.");
      else this.finishDial();
      return;
    }
    if (this.call) this.finish(this.call, "hangup");
  };

  private incoming = (event: { callId?: string; homeId?: string; threadId?: string; expiresAt?: string | number; callerId?: string }) => {
    if (!this.armed || !this.socket.connected || this.call || this.pendingDial || !event || event.homeId !== this.homeId || typeof event.callId !== "string" || !event.callId || event.callId.length > 96) return;
    const until = typeof event.expiresAt === "number" ? event.expiresAt : Date.parse(event.expiresAt || "");
    const wait = until - Date.now();
    if (!Number.isFinite(wait) || wait < 1 || wait > INVITE_MAX_MS) return;
    const call: Call = { id: event.callId, threadId: typeof event.threadId === "string" && event.threadId.length <= 96 ? event.threadId : undefined, peerId: typeof event.callerId === "string" && event.callerId.length <= 96 ? event.callerId : undefined, direction: "incoming", status: "incoming", ice: [], remoteSet: false, descriptionAcked: false, localIce: [], chain: Promise.resolve() };
    call.timer = setTimeout(() => this.finish(call, null, "The invitation expired."), wait + 1000);
    this.call = call;
    this.show({ phase: "incoming", direction: call.direction, threadId: call.threadId, peerId: call.peerId });
  };

  private state = (event: StateEvent) => {
    const call = this.call;
    if (!call && this.pendingDial?.sent && event?.homeId === this.homeId && (event.state === "accepted" || event.state === "ended")) {
      this.pendingDial.early = event;
      return;
    }
    if (!call || !event || event.callId !== call.id || event.homeId !== this.homeId) return;
    if (event.state === "ended") {
      const reason = event.reason || "";
      const directionNotice = reason === "unanswered" && call.direction === "outgoing" ? "Facility did not answer."
        : reason === "cancelled" ? "The call was cancelled." : null;
      this.finish(call, null, directionNotice || (Object.hasOwn(END_NOTICE, reason) ? END_NOTICE[reason] : "The call ended."));
      return;
    }
    if (event.state !== "accepted" || !["answering", "outgoing"].includes(call.status) || !call.local) return;
    try {
      if (!event.ice || !Array.isArray(event.ice.iceServers) || !event.ice.iceServers.length) throw new Error("ice_config_missing");
      const peer = this.connect(event.ice);
      call.peer = peer;
      call.status = "connecting";
      clearTimeout(call.timer);
      call.timer = setTimeout(() => this.finish(call, "hangup", "No audio connection was established."), CONNECT_MAX_MS);
      for (const track of call.local.getAudioTracks()) peer.addTrack(track, call.local);
      peer.ontrack = e => {
        if (this.call === call && e.track.kind === "audio") {
          this.playRemote(e.streams[0] || new MediaStream([e.track]));
        }
      };
      peer.onicecandidate = e => {
        if (this.call === call && e.candidate && this.socket.connected) {
          const candidate = e.candidate.toJSON();
          if (call.descriptionAcked) this.sendSignal(call, "ice", candidate);
          else if (call.localIce.length < ICE_LIMIT) call.localIce.push(candidate);
        }
      };
      peer.onconnectionstatechange = () => {
        if (this.call !== call) return;
        if (peer.connectionState === "connected") {
          clearTimeout(call.timer);
          call.status = "connected";
          call.connectedAt ??= Date.now();
          this.show({ phase: "connected", direction: call.direction, threadId: call.threadId, peerId: call.peerId, connectedAt: call.connectedAt, muted: call.muted });
        } else if (peer.connectionState === "failed" || peer.connectionState === "closed") {
          this.finish(call, "hangup", "The audio connection ended.");
        } else if (peer.connectionState === "disconnected") {
          if (call.connectedAt != null) {
            call.status = "reconnecting";
            this.show({ phase: "reconnecting", direction: call.direction, threadId: call.threadId, peerId: call.peerId, connectedAt: call.connectedAt, muted: call.muted });
          }
          clearTimeout(call.timer);
          call.timer = setTimeout(() => this.finish(call, "hangup", "The audio connection was lost."), 10_000);
        }
      };
      this.show({ phase: "connecting", direction: call.direction, threadId: call.threadId, peerId: call.peerId, muted: call.muted });
      if (call.direction === "outgoing") {
        call.chain = call.chain.then(async () => {
          const offer = await peer.createOffer();
          if (this.call !== call) return;
          await peer.setLocalDescription(offer);
          if (this.call === call) this.sendSignal(call, "offer", { type: offer.type, sdp: offer.sdp });
        }).catch(() => this.finish(call, "hangup", "Audio negotiation did not complete."));
      }
    } catch {
      this.finish(call, "hangup", "Audio could not connect on this device.");
    }
  };

  private signal = (event: { callId?: string; kind?: string; data?: any }) => {
    const call = this.call;
    const peer = call?.peer;
    if (!call || !peer || !event || event.callId !== call.id) return;
    call.chain = call.chain.then(async () => {
      if (this.call !== call) return;
      if (event.kind === "ice") {
        const candidate = event.data;
        if (!candidate || typeof candidate.candidate !== "string" || candidate.candidate.length > 4096) return;
        if (call.remoteSet) await peer.addIceCandidate(candidate);
        else if (call.ice.length < ICE_LIMIT) call.ice.push(candidate);
        return;
      }
      const { type, sdp } = event.data || {};
      const expected = call.direction === "outgoing" ? "answer" : "offer";
      if (event.kind !== expected || call.remoteSet || type !== expected || typeof sdp !== "string" || sdp.length > 32_768 || !/^m=audio\s/m.test(sdp) || /^m=(?!audio\s)/m.test(sdp)) return;
      await peer.setRemoteDescription({ type, sdp });
      if (this.call !== call) return;
      call.remoteSet = true;
      for (const candidate of call.ice.splice(0)) await peer.addIceCandidate(candidate);
      if (call.direction === "outgoing") return;
      const answer = await peer.createAnswer();
      if (this.call !== call) return;
      await peer.setLocalDescription(answer);
      if (this.call === call && this.socket.connected) {
        this.sendSignal(call, "answer", { type: answer.type, sdp: answer.sdp });
      }
    }).catch(() => this.finish(call, "hangup", "Audio negotiation did not complete."));
  };

  private sendSignal(call: Call, kind: "offer" | "answer" | "ice", data: object) {
    if (this.call !== call || !this.socket.connected) return;
    this.socket.timeout(5000).emit(CHANNEL + "signal", { callId: call.id, kind, data }, (error, result) => {
      if (this.call !== call) return;
      if (error || result?.ok !== true) {
        this.finish(call, "hangup", "Audio negotiation did not complete.");
      } else if (kind === "answer" || kind === "offer") {
        call.descriptionAcked = true;
        for (const candidate of call.localIce.splice(0)) this.sendSignal(call, "ice", candidate);
      }
    });
  }

  private disconnected = () => this.disarm("Connection lost. Turn on receiving again when online.");

  private finish(call: Call, action: "decline" | "hangup" | null, notice?: string) {
    if (this.call !== call) return;
    if (action && this.socket.connected) this.socket.emit(CHANNEL + action, { callId: call.id }, () => {});
    this.closeCall();
    this.show({ phase: this.armed ? "ready" : "off", notice, direction: call.direction, threadId: call.threadId, peerId: call.peerId });
  }

  private closeCall() {
    const call = this.call;
    this.call = undefined;
    if (!call) return;
    clearTimeout(call.timer);
    if (call.peer) {
      call.peer.onconnectionstatechange = null;
      call.peer.onicecandidate = null;
      call.peer.ontrack = null;
      call.peer.close();
    }
    for (const track of call.local?.getTracks() || []) track.stop();
    this.playRemote(null);
  }
}
