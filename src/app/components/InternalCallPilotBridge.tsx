"use client";

import { useEffect, useRef, useState } from "react";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import { getSocket } from "@/services/socket";
import { InternalCallReceiver, type PilotSnapshot } from "@/oyi/internalCallReceiver";

export default function InternalCallPilotBridge() {
  return process.env.NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT === "true" ? <ForegroundCallPilot/> : null;
}

const actions = "rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300";

function ForegroundCallPilot() {
  const { token, user } = useAuth();
  const { ready, estate_id, home_id } = useActiveContext();
  const receiver = useRef<InternalCallReceiver | null>(null);
  const chime = useRef<AudioContext | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const [status, setStatus] = useState<PilotSnapshot>({ phase: "off" });
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    if (!token || !user?.id || !ready || !estate_id || !home_id ||
        !globalThis.isSecureContext || !globalThis.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) {
      setStatus({ phase: "off" });
      return;
    }
    const socket = getSocket();
    if (!socket) return;
    const pilot = new InternalCallReceiver(socket, home_id, setStatus, stream => {
      const el = player.current;
      if (!el) return;
      el.srcObject = stream;
      setAudioBlocked(false);
      if (stream) void el.play().catch(() => { if (el.srcObject === stream) setAudioBlocked(true); });
      else el.pause();
    });
    receiver.current = pilot;
    const visibility = () => { if (document.hidden) pilot.disarm(); };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      receiver.current = null;
      pilot.dispose();
    };
  }, [token, user?.id, ready, estate_id, home_id]);

  useEffect(() => {
    if (status.phase !== "incoming" || !chime.current || chime.current.state !== "running") return;
    const context = chime.current;
    const note = context.createOscillator();
    const gain = context.createGain();
    note.type = "sine";
    note.frequency.value = 520;
    const start = context.currentTime;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.06, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    note.connect(gain);
    gain.connect(context.destination);
    note.start(start);
    note.stop(start + 0.24);
  }, [status.phase]);

  useEffect(() => () => { if (chime.current) void chime.current.close().catch(() => {}); }, []);

  function arm() {
    if (!receiver.current) {
      setStatus({ phase: "off", notice: "This device does not support foreground pilot calls." });
      return;
    }
    // Unlock only during this explicit user gesture; no microphone access here.
    try {
      chime.current ??= new AudioContext();
      void chime.current.resume().catch(() => {});
    } catch { /* Visual ring remains available. */ }
    receiver.current.arm();
  }

  if (!token || !user?.id || !ready || !home_id) return null;
  const { phase, notice } = status;
  const inCall = phase === "incoming" || phase === "answering" || phase === "connecting" || phase === "connected";
  const label = {
    off: "Facility call pilot",
    registering: "Enabling test calls…",
    ready: "Ready for a test call",
    incoming: "Incoming Facility call",
    answering: "Waiting for microphone…",
    connecting: "Connecting audio…",
    connected: "Facility call connected",
  }[phase];
  return <aside aria-label="Foreground call pilot" className="fixed right-3 top-[max(.75rem,env(safe-area-inset-top))] z-[170] w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-white/15 bg-slate-900 p-3 text-white shadow-xl">
    <audio ref={player} autoPlay className="hidden"/>
    <p className="text-sm font-semibold" aria-live="assertive">{label}</p>
    <p className="mt-1 text-xs text-slate-300" role="status">{notice || (!inCall ? "Keep this app open on the selected test home." : "Audio only · Oyi to Oyi")}</p>
    <div className="mt-2 flex flex-wrap gap-2">
      {phase === "off" ? <button type="button" className={actions} onClick={arm}>Receive test calls</button> : null}
      {phase === "ready" || phase === "registering" ? <button type="button" className={actions} onClick={() => receiver.current?.disarm()}>Stop receiving</button> : null}
      {phase === "incoming" ? <button type="button" className={actions + " bg-emerald-700"} onClick={() => void receiver.current?.accept()}>Accept</button> : null}
      {phase === "incoming" || phase === "answering" ? <button type="button" className={actions} onClick={() => receiver.current?.decline()}>Decline</button> : null}
      {phase === "connecting" || phase === "connected" ? <button type="button" className={actions + " bg-rose-700"} onClick={() => receiver.current?.hangup()}>End call</button> : null}
      {audioBlocked && inCall ? <button type="button" className={actions} onClick={() => void player.current?.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true))}>Play call audio</button> : null}
    </div>
  </aside>;
}
