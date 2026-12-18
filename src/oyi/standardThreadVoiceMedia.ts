import type { BoundEvent, CallView } from "./standardThreadVoice";

type VoiceSignal = { kind: "offer" | "answer" | "ice"; data: object };
type CallBinding = { threadId: string; callId: string };
type Adapter = {
  send: (binding: CallBinding, signal: VoiceSignal, accepted: (ok: boolean) => void) => boolean;
  mediaMode: (binding: CallBinding, state: "connected" | "reconnecting") => void;
  failed: (binding: CallBinding) => void;
  play: (stream: MediaStream | null) => void;
};
const MAX_CANDIDATES = 64;

/** Owns one explicitly authorised foreground microphone and RTC peer, without any socket access. */
export class StandardVoiceMedia {
  private stream: MediaStream | null = null;
  private peer: RTCPeerConnection | null = null;
  private binding: CallBinding | null = null;
  private generation = 0;
  private chain = Promise.resolve();
  private outboundIce: RTCIceCandidateInit[] = [];
  private inboundIce: RTCIceCandidateInit[] = [];
  private remoteReady = false;
  private outboundReady = false;
  private everConnected = false;
  private lostTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private adapter: Adapter,
    private getStream: () => Promise<MediaStream> = () => navigator.mediaDevices.getUserMedia({ audio:true, video:false }),
    private newPeer: (configuration: RTCConfiguration) => RTCPeerConnection = configuration => new RTCPeerConnection(configuration),
  ) {}

  async permission(): Promise<boolean> {
    const owner = this.generation;
    try {
      const stream = await this.getStream();
      if (owner !== this.generation || !stream.getAudioTracks().length) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }
      for (const track of this.stream?.getTracks() || []) track.stop();
      this.stream = stream;
      return true;
    } catch { return false; }
  }

  grantEvent(event: BoundEvent, call: CallView | null) {
    if (event.kind === "reset" || (event.kind === "state" && event.body.state === "ended")) { this.stop(); return; }
    if (!call?.callId || call.threadId !== event.body.threadId || call.callId !== event.body.callId) return;
    if (event.kind === "state" && event.body.state === "accepted") {
      const binding = { threadId: call.threadId, callId: call.callId };
      if (this.peer) return;
      try {
        const ice = event.body.ice as RTCConfiguration;
        if (!this.stream || !ice || ice.iceTransportPolicy !== "relay" || !Array.isArray(ice.iceServers) || !ice.iceServers.length) throw new Error("relay_required");
        this.binding = binding;
        const peer = this.newPeer(ice);
        this.peer = peer;
        for (const track of this.stream.getAudioTracks()) peer.addTrack(track, this.stream);
        peer.ontrack = event => {
          if (this.peer === peer && event.track.kind === "audio") this.adapter.play(event.streams[0] || new MediaStream([event.track]));
        };
        peer.onicecandidate = event => {
          if (this.peer !== peer || !event.candidate) return;
          const candidate = event.candidate.toJSON();
          if (this.outboundReady) this.sendIce(binding, candidate);
          else if (this.outboundIce.length < MAX_CANDIDATES) this.outboundIce.push(candidate);
        };
        peer.onconnectionstatechange = () => {
          if (this.peer !== peer) return;
          if (peer.connectionState === "connected") {
            clearTimeout(this.lostTimer);
            this.everConnected = true;
            this.adapter.mediaMode(binding, "connected");
          } else if (peer.connectionState === "failed" || peer.connectionState === "closed") this.fail(binding);
          else if (peer.connectionState === "disconnected" && this.everConnected) {
            clearTimeout(this.lostTimer);
            this.adapter.mediaMode(binding, "reconnecting");
            this.lostTimer = setTimeout(() => this.fail(binding), 10_000);
          }
        };
        this.lostTimer = setTimeout(() => this.fail(binding), 25_000);
        if (call.direction === "outgoing") this.queue(binding, async () => {
          const offer = await peer.createOffer();
          if (this.binding !== binding) return;
          await peer.setLocalDescription(offer);
          if (this.binding === binding) this.sendDescription(binding, offer);
        });
      } catch { this.binding = binding; this.fail(binding); }
      return;
    }
    if (event.kind !== "signal" || !this.peer || !this.binding) return;
    const peer = this.peer;
    const binding = this.binding;
    this.queue(binding, async () => {
      if (event.body.kind === "ice") {
        const candidate = event.body.data as RTCIceCandidateInit;
        if (this.remoteReady) await peer.addIceCandidate(candidate);
        else if (this.inboundIce.length < MAX_CANDIDATES) this.inboundIce.push(candidate);
        return;
      }
      if (this.remoteReady) return;
      const description = event.body.data as RTCSessionDescriptionInit;
      await peer.setRemoteDescription(description);
      if (this.binding !== binding) return;
      this.remoteReady = true;
      for (const candidate of this.inboundIce.splice(0)) {
        if (this.binding !== binding) return;
        await peer.addIceCandidate(candidate);
      }
      if (description.type === "offer" && this.binding === binding) {
        const answer = await peer.createAnswer();
        if (this.binding !== binding) return;
        await peer.setLocalDescription(answer);
        if (this.binding === binding) this.sendDescription(binding, answer);
      }
    });
  }

  private queue(binding: CallBinding, operation: () => Promise<void>) {
    this.chain = this.chain.then(async () => {
      if (this.binding === binding) await operation();
    }).catch(() => this.fail(binding));
  }

  private sendIce(binding: CallBinding, candidate: RTCIceCandidateInit) {
    if (this.binding !== binding) return;
    this.adapter.send(binding,{ kind:"ice",data:candidate },() => {});
  }

  private sendDescription(binding: CallBinding, description: RTCSessionDescriptionInit) {
    if (description.type !== "offer" && description.type !== "answer") { this.fail(binding); return; }
    const sent = this.adapter.send(binding,{ kind:description.type,data:description },ok => {
      if (this.binding !== binding) return;
      if (!ok) { this.fail(binding); return; }
      this.outboundReady = true;
      for (const candidate of this.outboundIce.splice(0)) this.sendIce(binding,candidate);
    });
    if (!sent) this.fail(binding);
  }

  private fail(binding: CallBinding) {
    if (this.binding !== binding) return;
    this.stop();
    this.adapter.failed(binding);
  }

  mute(muted: boolean) {
    const tracks = this.stream?.getAudioTracks() || [];
    for (const track of tracks) track.enabled = !muted;
    return tracks.length > 0;
  }

  stop() {
    this.generation++;
    clearTimeout(this.lostTimer);
    this.binding = null;
    if (this.peer) {
      this.peer.onconnectionstatechange = null;
      this.peer.onicecandidate = null;
      this.peer.ontrack = null;
      this.peer.close();
    }
    this.peer = null;
    for (const track of this.stream?.getTracks() || []) track.stop();
    this.stream = null;
    this.chain = Promise.resolve();
    this.outboundIce = [];
    this.inboundIce = [];
    this.outboundReady = false;
    this.remoteReady = false;
    this.everConnected = false;
    this.adapter.play(null);
  }
}
