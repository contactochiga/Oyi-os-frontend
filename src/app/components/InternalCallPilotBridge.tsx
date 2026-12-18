"use client";

import { createContext, useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Maximize2, Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import { getSocket } from "@/services/socket";
import { elapsedCallTime, foregroundGraceMs, InternalCallReceiver, type ConsumerCallTarget, type PilotSnapshot } from "@/oyi/internalCallReceiver";
import styles from "./InternalCallPilotBridge.module.css";

type CallSettings = { status: PilotSnapshot; arm: () => void; disarm: () => void; start: (target: ConsumerCallTarget) => void; connected: boolean };
export function MessagesCallButton({ target, peerName }: { target?: ConsumerCallTarget | null; peerName: string }) {
  const settings = useContext(CallSettingsContext);
  if (!target || !settings) return null;
  const { connected, status, start } = settings;
  return <div className="ml-auto flex shrink-0 items-center gap-1">
    {status.direction === "outgoing" && status.notice ? <span role="status" className="max-w-[8rem] text-right text-[11px] text-[color:var(--ois-ink-600)]">{status.notice}</span> : null}
    <button type="button" title="Voice call" aria-label={`Voice call ${peerName}`}
      className="grid h-11 w-11 place-items-center rounded-full text-[color:var(--ois-ink-720)] hover:bg-[var(--ois-wash-60)] disabled:opacity-40"
      disabled={!connected || !["off", "ready"].includes(status.phase)} onClick={() => start(target)}><Phone size={21} aria-hidden="true"/></button>
  </div>;
}
const CallSettingsContext = createContext<CallSettings | null>(null);

export default function InternalCallPilotBridge({ children }: { children: ReactNode }) {
  return process.env.NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT === "true"
    ? <ForegroundCallPilot>{children}</ForegroundCallPilot>
    : <>{children}</>;
}

// Only the Messages workspace renders pilot availability; the root bridge only
// presents actual incoming/active calls so it can ring on any foreground route.
export function MessagesCallSettings() {
  const settings = useContext(CallSettingsContext);
  if (!settings) return null;
  const { status: { phase, notice }, arm, disarm } = settings;
  if (phase !== "off" && phase !== "registering" && phase !== "ready") return null;
  return <section aria-label="Facility calls" className="my-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ois-line-70)] pb-3 text-sm">
    <div>
      <div className="font-medium">Facility calls</div>
      <div role="status" className="text-xs text-[color:var(--ois-ink-550)]">
        {notice || (phase === "ready" ? "Ready while Oyi is open." : phase === "registering" ? "Turning on…" : "Optional foreground test calls.")}
      </div>
    </div>
    <button type="button" className="min-h-11 rounded-full border border-[var(--ois-line-100)] px-3" disabled={phase === "registering"} onClick={phase === "off" ? arm : disarm}>
      {phase === "off" ? "Receive test calls" : phase === "ready" ? "Stop receiving" : "Turning on…"}
    </button>
  </section>;
}

function SlideToAnswer({ answer }: { answer: () => void }) {
  const [offset, setOffset] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; limit: number } | null>(null);
  function start(event: PointerEvent<HTMLSpanElement>) {
    if (event.button !== 0 || !event.isPrimary || !bar.current) return;
    const limit = bar.current.clientWidth - event.currentTarget.offsetWidth - 16;
    if (limit <= 0) return;
    drag.current = { pointer: event.pointerId, x: event.clientX, limit };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLSpanElement>) {
    const info = drag.current;
    if (info?.pointer !== event.pointerId) return;
    setOffset(Math.max(0, Math.min(info.limit, event.clientX - info.x)));
  }
  function finish(event: PointerEvent<HTMLSpanElement>) {
    const info = drag.current;
    if (info?.pointer !== event.pointerId) return;
    drag.current = null;
    setOffset(0);
    if (event.type === "pointerup" && event.clientX - info.x >= info.limit * .8) answer();
  }
  return <div className={styles.slide} ref={bar} aria-hidden="true">
    <span>Slide to answer <ChevronRight size={18}/></span>
    <span
      className={styles.thumb}
      style={{ transform: `translateX(${offset}px)` }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    ><Phone size={23}/></span>
  </div>;
}

function ForegroundCallPilot({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const { ready, estate_id, home_id } = useActiveContext();
  const receiver = useRef<InternalCallReceiver | null>(null);
  const chime = useRef<AudioContext | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [status, setStatus] = useState<PilotSnapshot>({ phase: "off" });
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!token || !user?.id || !ready || !estate_id || !home_id ||
        !globalThis.isSecureContext || !globalThis.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) return;
    const socket = getSocket();
    if (!socket) return;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const pilot: InternalCallReceiver = new InternalCallReceiver(socket, home_id, next => {
      if (next.phase === "incoming" || next.phase === "dialing") setExpanded(true);
      setStatus(next);
      if (next.connectedAt != null) setNow(Date.now());
      // Re-evaluate the shorter background grace if consent completed while
      // iOS was still returning from its system permission prompt.
      if (document.hidden && (next.phase === "outgoing" || next.phase === "connecting" || next.phase === "connected")) visibility();
    }, stream => {
      const el = player.current;
      if (!el) return;
      el.srcObject = stream;
      setAudioBlocked(false);
      if (stream) void el.play().catch(() => { if (el.srcObject === stream) setAudioBlocked(true); });
      else el.pause();
    }, undefined, undefined, String(user.id));
    const connection = () => setSocketConnected(socket.connected);
    connection();
    socket.on("connect", connection);
    socket.on("disconnect", connection);
    receiver.current = pilot;
    const visibility = () => {
      clearTimeout(hideTimer);
      if (document.hidden) {
        hideTimer = setTimeout(() => {
          if (document.hidden) pilot.disarm("Keep Oyi open, then enable test calls again.");
        }, foregroundGraceMs(pilot.hasPendingMicrophoneConsent()));
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearTimeout(hideTimer);
      document.removeEventListener("visibilitychange", visibility);
      socket.off("connect", connection);
      socket.off("disconnect", connection);
      setSocketConnected(false);
      receiver.current = null;
      pilot.dispose();
    };
  }, [token, user?.id, ready, estate_id, home_id]);

  useEffect(() => {
    if (status.phase !== "incoming" || !chime.current) return;
    const context = chime.current;
    function chirp() {
      if (document.hidden || context.state !== "running") return;
      const note = context.createOscillator();
      const gain = context.createGain();
      note.type = "sine";
      note.frequency.value = 520;
      const start = context.currentTime;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      note.connect(gain);
      gain.connect(context.destination);
      note.start(start);
      note.stop(start + 0.24);
    }
    chirp();
    const ringTimer = window.setInterval(chirp, 2100);
    return () => clearInterval(ringTimer);
  }, [status.phase]);

  useEffect(() => () => {
    const current = chime.current;
    chime.current = null;
    if (current) void current.close().catch(() => {});
  }, []);

  useEffect(() => {
    if (status.connectedAt == null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status.connectedAt]);

  const { phase, connectedAt, muted } = status;
  const inCall = phase === "dialing" || phase === "outgoing" || phase === "incoming" || phase === "answering" || phase === "connecting" || phase === "connected";
  useEffect(() => {
    if (!inCall || !expanded) return;
    const el = dialog.current;
    if (!el) return;
    if (typeof el.showModal === "function") el.showModal();
    else el.setAttribute("open", "");
    return () => { if (el.open && typeof el.close === "function") el.close(); };
  }, [inCall, expanded]);

  function primeAudio() {
    // Prime audio only from a user gesture; microphone access is negotiated separately.
    try {
      chime.current ??= new AudioContext();
      void chime.current.resume().catch(() => {});
    } catch { /* The visual ring remains available. */ }
  }

  function arm() {
    if (!receiver.current) {
      setStatus({ phase: "off", notice: "This device does not support foreground pilot calls." });
      return;
    }
    primeAudio();
    receiver.current.arm();
  }

  function start(target: ConsumerCallTarget) {
    if (!receiver.current || !socketConnected || target.homeId !== home_id || target.residentId !== user?.id) return;
    primeAudio();
    void receiver.current.start(target);
  }

  const answer = () => void receiver.current?.accept();
  const label = {
    off: "Facility calls off",
    registering: "Enabling test calls…",
    ready: "Ready for Facility calls",
    dialing: "Preparing voice call…",
    outgoing: "Calling Facility…",
    incoming: "Incoming Facility call",
    answering: "Waiting for microphone…",
    connecting: "Connecting audio…",
    connected: elapsedCallTime(connectedAt, now),
  }[phase];

  const validContext = Boolean(token && user?.id && ready && estate_id && home_id);
  const callSettings = validContext ? { status, arm, start, connected: socketConnected, disarm: () => receiver.current?.disarm() } : null;
  return <CallSettingsContext.Provider value={callSettings}>
    {children}
    {validContext ? <audio ref={player} autoPlay className={styles.audio}/> : null}
    {validContext && inCall && expanded ? (
      <dialog
        ref={dialog}
        className={styles.fullScreen}
        aria-labelledby="internal-call-title"
        onCancel={event => { event.preventDefault(); setExpanded(false); }}
      >
        <div className={styles.top}>
          <button type="button" className={styles.minimize} onClick={() => setExpanded(false)}><ChevronDown size={20}/> Minimize</button>
          <span>Oyi · Internal audio</span>
        </div>
        <div className={styles.person}>
          <div className={styles.orb} aria-hidden="true"><Phone size={42}/></div>
          <h2 id="internal-call-title">Facility</h2>
          <p role="status">{label}</p>
          {audioBlocked ? <button className={styles.secondary} type="button" onClick={() => void player.current?.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true))}>Play call audio</button> : null}
        </div>
        <div className={styles.controls}>
          {phase === "dialing" || phase === "outgoing" ? <button type="button" className={styles.end} onClick={() => receiver.current?.hangup()}><PhoneOff size={21}/> Cancel call</button> : null}
          {phase === "incoming" ? <>
            <SlideToAnswer answer={answer}/>
            <div className={styles.controlRow}>
              <button type="button" className={styles.end} onClick={() => receiver.current?.decline()}><PhoneOff size={21}/> Decline</button>
              <button type="button" className={styles.answer} onClick={answer}><Phone size={21}/> Answer</button>
            </div>
          </> : null}
          {phase === "answering" ? <button type="button" className={styles.end} onClick={() => receiver.current?.decline()}><PhoneOff size={21}/> Decline</button> : null}
          {phase === "connecting" || phase === "connected" ? (
            <div className={styles.controlRow}>
              <button type="button" className={styles.secondary} aria-pressed={!!muted} onClick={() => receiver.current?.toggleMute()}>
                {muted ? <MicOff size={21}/> : <Mic size={21}/>} {muted ? "Unmute" : "Mute"}
              </button>
              <button type="button" className={styles.end} onClick={() => receiver.current?.hangup()}><PhoneOff size={21}/> End call</button>
            </div>
          ) : null}
        </div>
      </dialog>
    ) : validContext && inCall ? (
      <aside aria-label="Active Facility call" className={styles.compact}>
        <button type="button" className={styles.reopen} onClick={() => setExpanded(true)}><Phone size={17}/><span>{label}</span><Maximize2 size={17} aria-hidden="true"/></button>
      </aside>
    ) : null}
  </CallSettingsContext.Provider>;
}
