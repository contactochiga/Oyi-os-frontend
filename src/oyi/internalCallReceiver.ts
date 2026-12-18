/** Foreground, audio-only callee. The server authorizes each registered socket. */
export interface PilotSocket {
  connected: boolean;
  on(name: string, handler: (...args: any[]) => void): unknown;
  off(name: string, handler: (...args: any[]) => void): unknown;
  emit(name: string, payload: object, ack: (result?: { ok?: boolean }) => void): unknown;
  timeout(ms: number): { emit(name: string, payload: object, ack: (error: Error | null, result?: { ok?: boolean }) => void): unknown };
}

type Phase = "off" | "registering" | "ready" | "incoming" | "answering" | "connecting" | "connected";
export type PilotSnapshot = { phase: Phase; notice?: string; muted?: boolean; connectedAt?: number };
type Call = {
  id: string; status: "incoming" | "answering" | "connecting" | "connected";
  local?: MediaStream; peer?: RTCPeerConnection; ice: RTCIceCandidateInit[];
  connectedAt?: number; muted?: boolean; remoteSet: boolean; answerAcked: boolean; localIce: RTCIceCandidateInit[]; timer?: ReturnType<typeof setTimeout>; chain: Promise<void>;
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

  constructor(
    private socket: PilotSocket,
    private homeId: string,
    private show: (status: PilotSnapshot) => void,
    private playRemote: (stream: MediaStream | null) => void,
    private capture: () => Promise<MediaStream> = () => navigator.mediaDevices.getUserMedia({ audio: true, video: false }),
    private connect: (config: RTCConfiguration) => RTCPeerConnection = config => new RTCPeerConnection(config),
  ) {
    this.socket.on(CHANNEL + "incoming", this.incoming);
    this.socket.on(CHANNEL + "state", this.state);
    this.socket.on(CHANNEL + "signal", this.signal);
    this.socket.on("disconnect", this.disconnected);
  }

  arm() {
    if (this.armed || this.registering) return;
    if (!this.socket.connected) {
      this.show({ phase: "off", notice: "Oyi is reconnecting. Try again when online." });
      return;
    }
    const epoch = ++this.epoch;
    this.registering = true;
    this.show({ phase: "registering" });
    this.socket.timeout(5000).emit(CHANNEL + "register", { surface: "consumer", homeId: this.homeId }, (error, result) => {
      if (this.epoch !== epoch) return;
      this.registering = false;
      if (error || result?.ok !== true) {
        if (this.socket.connected) this.socket.emit(CHANNEL + "unregister", {}, () => {});
        this.show({ phase: "off", notice: "This device could not join the call pilot." });
        return;
      }
      this.armed = true;
      this.show({ phase: "ready" });
    });
  }

  disarm = (notice?: string) => {
    this.epoch++;
    const wasEnabled = this.armed || this.registering;
    this.armed = false;
    this.registering = false;
    if (wasEnabled && this.socket.connected) this.socket.emit(CHANNEL + "unregister", {}, () => {});
    this.closeCall();
    this.show({ phase: "off", notice });
  };

  dispose() {
    this.socket.off(CHANNEL + "incoming", this.incoming);
    this.socket.off(CHANNEL + "state", this.state);
    this.socket.off(CHANNEL + "signal", this.signal);
    this.socket.off("disconnect", this.disconnected);
    this.disarm();
  }

  hasPendingMicrophoneConsent() {
    return this.call?.status === "answering" && !this.call.local;
  }

  toggleMute = () => {
    const call = this.call;
    const tracks = call?.local?.getAudioTracks() || [];
    if (!call || !tracks.length || (call.status !== "connecting" && call.status !== "connected")) return;
    call.muted = !call.muted;
    for (const track of tracks) track.enabled = !call.muted;
    this.show({ phase: call.status, connectedAt: call.connectedAt, muted: call.muted });
  };

  accept = async () => {
    const call = this.call;
    if (!call || call.status !== "incoming") return;
    call.status = "answering";
    this.show({ phase: "answering" });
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
    if (this.call) this.finish(this.call, "hangup");
  };

  private incoming = (event: { callId?: string; homeId?: string; expiresAt?: string | number }) => {
    if (!this.armed || !this.socket.connected || this.call || !event || event.homeId !== this.homeId || typeof event.callId !== "string" || !event.callId || event.callId.length > 96) return;
    const until = typeof event.expiresAt === "number" ? event.expiresAt : Date.parse(event.expiresAt || "");
    const wait = until - Date.now();
    if (!Number.isFinite(wait) || wait < 1 || wait > INVITE_MAX_MS) return;
    const call: Call = { id: event.callId, status: "incoming", ice: [], remoteSet: false, answerAcked: false, localIce: [], chain: Promise.resolve() };
    call.timer = setTimeout(() => this.finish(call, call.local ? "hangup" : "decline", "The invitation expired."), wait);
    this.call = call;
    this.show({ phase: "incoming" });
  };

  private state = (event: { callId?: string; homeId?: string; state?: string; reason?: string; ice?: RTCConfiguration }) => {
    const call = this.call;
    if (!call || !event || event.callId !== call.id || event.homeId !== this.homeId) return;
    if (event.state === "ended") {
      const reason = event.reason || "";
      this.finish(call, null, Object.hasOwn(END_NOTICE, reason) ? END_NOTICE[reason] : "The call ended.");
      return;
    }
    if (event.state !== "accepted" || call.status !== "answering" || !call.local) return;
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
          if (call.answerAcked) this.sendSignal(call, "ice", candidate);
          else if (call.localIce.length < ICE_LIMIT) call.localIce.push(candidate);
        }
      };
      peer.onconnectionstatechange = () => {
        if (this.call !== call) return;
        if (peer.connectionState === "connected") {
          clearTimeout(call.timer);
          call.status = "connected";
          call.connectedAt ??= Date.now();
          this.show({ phase: "connected", connectedAt: call.connectedAt, muted: call.muted });
        } else if (peer.connectionState === "failed" || peer.connectionState === "closed") {
          this.finish(call, "hangup", "The audio connection ended.");
        } else if (peer.connectionState === "disconnected") {
          clearTimeout(call.timer);
          call.timer = setTimeout(() => this.finish(call, "hangup", "The audio connection was lost."), 10_000);
        }
      };
      this.show({ phase: "connecting", muted: call.muted });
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
      if (event.kind !== "offer" || call.remoteSet || type !== "offer" || typeof sdp !== "string" || sdp.length > 32_768 || !/^m=audio\s/m.test(sdp) || /^m=(?!audio\s)/m.test(sdp)) return;
      await peer.setRemoteDescription({ type, sdp });
      if (this.call !== call) return;
      call.remoteSet = true;
      for (const candidate of call.ice.splice(0)) await peer.addIceCandidate(candidate);
      const answer = await peer.createAnswer();
      if (this.call !== call) return;
      await peer.setLocalDescription(answer);
      if (this.call === call && this.socket.connected) {
        this.sendSignal(call, "answer", { type: answer.type, sdp: answer.sdp });
      }
    }).catch(() => this.finish(call, "hangup", "Audio negotiation did not complete."));
  };

  private sendSignal(call: Call, kind: "answer" | "ice", data: object) {
    if (this.call !== call || !this.socket.connected) return;
    this.socket.timeout(5000).emit(CHANNEL + "signal", { callId: call.id, kind, data }, (error, result) => {
      if (this.call !== call) return;
      if (error || result?.ok !== true) {
        this.finish(call, "hangup", "Audio negotiation did not complete.");
      } else if (kind === "answer") {
        call.answerAcked = true;
        for (const candidate of call.localIce.splice(0)) this.sendSignal(call, "ice", candidate);
      }
    });
  }

  private disconnected = () => this.disarm("Connection lost. Turn on receiving again when online.");

  private finish(call: Call, action: "decline" | "hangup" | null, notice?: string) {
    if (this.call !== call) return;
    if (action && this.socket.connected) this.socket.emit(CHANNEL + action, { callId: call.id }, () => {});
    this.closeCall();
    this.show({ phase: this.armed ? "ready" : "off", notice });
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
