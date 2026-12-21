"use client";

import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { ChevronDown, Mic, MicOff, Phone, PhoneOff, Volume2, X } from "lucide-react";
import { getSocket } from "@/services/socket";
import messagesService from "@/services/messagesService";
import { StandardForegroundVoiceLane, StandardVoiceInboxAuthority, standardVoiceInline, type CallView, type StandardVoiceWire } from "@/oyi/standardThreadVoice";
import { StandardVoiceMedia } from "@/oyi/standardThreadVoiceMedia";
import { safeCallAvatar, type CallPeer } from "@/oyi/pilotCallPresentation";
import { CallAvatar } from "./InternalCallPilotBridge";
import styles from "./InternalCallPilotBridge.module.css";

type Props = {
  actorId: string; estateId: string; homeId: string; threadId: string; sessionToken: string;
  header: HTMLElement; inline: HTMLElement; callbackTarget?: HTMLElement | null; onHistory: () => void;
};
type View = { ready: boolean; call: CallView | null; failureThreadId?: string };
const READY_EMPTY: View = { ready:false, call:null };
const REFRESH_MS = 10_000;
type AudioRoute = { speaker: boolean };
const callAudio = registerPlugin<{
  getRoute(options: { callId: string }): Promise<AudioRoute>;
  setSpeaker(options: { enabled: boolean; callId: string }): Promise<AudioRoute>;
  reset(options: { callId: string }): Promise<void>;
  addListener(eventName: "routeChanged", listener: (route: AudioRoute) => void): Promise<PluginListenerHandle>;
}>("OyiCallAudio");


export default function StandardThreadVoiceControls(props: Props) {
  if (process.env.NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE !== "true") return null;
  return <AuthorizedStandardVoice key={`${props.actorId}:${props.estateId}:${props.homeId}:${props.threadId}`} {...props}/>;
}

function AuthorizedStandardVoice({ actorId, estateId, homeId, threadId, sessionToken, header, inline, callbackTarget, onHistory }: Props) {
  const [view, setView] = useState<View>(READY_EMPTY);
  const [peer, setPeer] = useState<CallPeer | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [permissionPending, setPermissionPending] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [routePending, setRoutePending] = useState(false);
  const [routeNotice, setRouteNotice] = useState("");
  const routeEpoch = useRef(0);
  const [blockedPlayback, setBlockedPlayback] = useState(false);
  const [startedAt, setStartedAt] = useState<number>();
  const [now, setNow] = useState(0);
  const snapshot = useRef<View>(READY_EMPTY);
  const sessionOwner = useRef<string | null>(null);
  const httpCallback = useRef(onHistory);
  httpCallback.current = onHistory;
  const busy = useRef(false);
  const permissionEpoch = useRef(0);
  const control = useRef<{ lane: StandardForegroundVoiceLane; media: StandardVoiceMedia } | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const chime = useRef<AudioContext | null>(null);
  const heading = useId();

  useEffect(() => {
    sessionOwner.current = null;
    setView(READY_EMPTY);
    setPeer(null);
    setLocalNotice("");
    setStartedAt(undefined);
    setExpanded(false);
    setMuted(false);
    setPermissionPending(false);
    if (!sessionToken || !isSecureContext || !navigator.mediaDevices?.getUserMedia || !globalThis.RTCPeerConnection) return;
    const raw = getSocket();
    if (!raw) return;
    sessionOwner.current = sessionToken;
    const socket = raw as unknown as StandardVoiceWire;
    const authority = new StandardVoiceInboxAuthority();
    authority.selectScope({ actorId, estateId, homeId, surface:"consumer" });
    let mounted = true;
    let refreshing = false;
    let backgroundTimer: ReturnType<typeof setTimeout> | undefined;
    const media = new StandardVoiceMedia({
      send: (binding, signal, complete) => lane.signal(binding.threadId,binding.callId,signal,complete),
      mediaMode: (binding, state) => lane.media(binding.threadId,binding.callId,state),
      failed: binding => {
        setLocalNotice("The audio connection didn’t complete.");
        lane.control(binding.threadId,"hangup");
      },
      play: stream => {
        const el = audio.current;
        if (!el) return;
        el.srcObject = stream;
        if (!stream) { el.pause(); if (mounted) setBlockedPlayback(false); return; }
        void el.play().catch(() => { if (mounted && el.srcObject === stream) setBlockedPlayback(true); });
      },
    });
    const lane = new StandardForegroundVoiceLane(socket,authority,true,next => {
      if (!mounted) return;
      const previous = snapshot.current.call;
      snapshot.current = next;
      if (next.call && !previous) { setExpanded(true); setLocalNotice(""); }
      if (next.call?.state === "connected" && previous?.state !== "connected") {
        const instant = Date.now();
        setStartedAt(current => current ?? instant);
        setNow(instant);
      }
      if (!next.call && previous) {
        permissionEpoch.current++;
        busy.current = false;
        setPermissionPending(false);
        setStartedAt(undefined);
        setExpanded(false);
        setMuted(false);
        media.stop();
      }
      setView(next);
    }, event => {
      if (event.kind === "history") httpCallback.current();
      else media.grantEvent(event,snapshot.current.call);
    });
    control.current = { lane, media };
    async function refresh() {
      if (!mounted || refreshing || document.hidden || !socket.connected) return;
      const attempt = authority.beginInbox();
      if (!attempt) return;
      refreshing = true;
      try {
        const result = await messagesService.listStandardVoiceInbox({ estate_id:estateId,home_id:homeId },threadId);
        if (!mounted || document.hidden || !socket.connected || !authority.applyInbox(attempt,result,Date.now())) return;
        const eligible = authority.lookup(threadId,Date.now());
        const row = result?.find(item => item.id === threadId && item.peer?.id === eligible?.peerId);
        if (!eligible || !row?.peer) { setPeer(null); return; }
        const name = (row.peer.full_name || row.peer.username || "").replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g,"").trim().slice(0,80);
        setPeer({ id:eligible.peerId,name:name || "Voice call",avatar:safeCallAvatar(row.peer.avatar_url) });
        lane.bind(threadId);
      } finally { refreshing = false; }
    }
    function visibility() {
      clearTimeout(backgroundTimer);
      if (!document.hidden) { void refresh(); return; }
      // Briefly tolerate the operating-system microphone prompt. A normal
      // background transition drops the binding and media, not a background ring.
      backgroundTimer = setTimeout(() => {
        if (document.hidden) {
          permissionEpoch.current++;
          busy.current = false;
          setPermissionPending(false);
          setPeer(null);
          authority.invalidateInbox();
          lane.backgrounded();
          media.stop();
        }
      }, busy.current ? 15_000 : 500);
    }
    function disconnected() {
      permissionEpoch.current++;
      busy.current = false;
      setPermissionPending(false);
      setPeer(null);
      media.stop();
    }
    const interval = window.setInterval(() => void refresh(),REFRESH_MS);
    raw.on("connect",refresh);
    raw.on("disconnect",disconnected);
    document.addEventListener("visibilitychange",visibility);
    void refresh();
    return () => {
      mounted = false;
      control.current = null;
      sessionOwner.current = null;
      snapshot.current = READY_EMPTY;
      permissionEpoch.current++;
      busy.current = false;
      clearTimeout(backgroundTimer);
      window.clearInterval(interval);
      raw.off("connect",refresh);
      raw.off("disconnect",disconnected);
      document.removeEventListener("visibilitychange",visibility);
      lane.dispose();
      media.stop();
    };
  }, [actorId, estateId, homeId, threadId, sessionToken]);

  useEffect(() => {
    function prime() {
      try {
        chime.current ??= new AudioContext();
        void chime.current.resume().catch(() => {});
      } catch { /* Ring remains visible if autoplay is unavailable. */ }
    }
    document.addEventListener("pointerdown",prime,{capture:true,once:true});
    return () => {
      document.removeEventListener("pointerdown",prime,true);
      const context = chime.current;
      chime.current = null;
      if (context) void context.close().catch(() => {});
    };
  }, []);
  useEffect(() => {
    const context = chime.current;
    if (view.call?.state !== "incoming" || !context) return;
    function pulse() {
      if (!context || context.state !== "running" || document.hidden) return;
      const tone = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime;
      tone.frequency.value = 520;
      gain.gain.setValueAtTime(0.0001,start);
      gain.gain.exponentialRampToValueAtTime(0.045,start+0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001,start+0.22);
      tone.connect(gain).connect(context.destination);
      tone.start(start);
      tone.stop(start+0.24);
    }
    pulse();
    const timer = window.setInterval(pulse,2100);
    return () => window.clearInterval(timer);
  }, [view.call?.state]);

  useEffect(() => {
    if (startedAt == null) return;
    const t = window.setInterval(() => setNow(Date.now()),1000);
    return () => window.clearInterval(t);
  }, [startedAt]);
  const activeSession = sessionOwner.current === sessionToken;
  const active = activeSession && Boolean(view.call) && expanded;
  useEffect(() => {
    const el = dialog.current;
    if (!el || !active) return;
    if (typeof el.showModal === "function") el.showModal();
    else el.setAttribute("open","");
    return () => { if (el.open && typeof el.close === "function") el.close(); };
  }, [active]);

  async function askMicrophone(action: "start" | "accept") {
    const driver = control.current;
    if (!driver || busy.current || !snapshot.current.ready || document.hidden) return;
    const original = snapshot.current.call?.callId;
    if (action === "accept" && snapshot.current.call?.state !== "incoming") return;
    if (action === "start" && snapshot.current.call) return;
    const mine = ++permissionEpoch.current;
    busy.current = true;
    setPermissionPending(true);
    setLocalNotice("");
    const canUse = await driver.media.permission();
    if (mine !== permissionEpoch.current || driver !== control.current) return;
    busy.current = false;
    setPermissionPending(false);
    if (document.hidden || !snapshot.current.ready || (action === "accept" && snapshot.current.call?.callId !== original)) {
      driver.media.stop();
      return;
    }
    if (!canUse) { setLocalNotice("Microphone access is needed for the call."); return; }
    const accepted = action === "start" ? driver.lane.start(threadId) : driver.lane.control(threadId,"accept");
    if (!accepted) { driver.media.stop(); setLocalNotice("This conversation can’t place a call right now."); }
  }

  function stop(action: "decline" | "hangup") {
    permissionEpoch.current++;
    busy.current = false;
    setPermissionPending(false);
    control.current?.lane.control(threadId,action);
    control.current?.media.stop();
  }

  const call = activeSession ? view.call : null;
  const inCall = call?.state === "connected" || call?.state === "reconnecting";
  const nativeSpeaker = Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("OyiCallAudio");
  useEffect(() => {
    const callId = call?.callId;
    if (!inCall || !nativeSpeaker || !callId) return;
    const epoch = ++routeEpoch.current;
    const sync = (route: AudioRoute) => {
      if (routeEpoch.current === epoch) setSpeaker(route.speaker === true);
    };
    const listener = callAudio.addListener("routeChanged", sync);
    void listener.catch(() => {});
    void callAudio.getRoute({ callId }).then(sync).catch(() => {});
    return () => {
      routeEpoch.current++;
      void listener.then(handle => handle.remove()).catch(() => {});
      void callAudio.reset({ callId }).catch(() => {});
      setSpeaker(false);
      setRoutePending(false);
      setRouteNotice("");
    };
  }, [inCall, nativeSpeaker, call?.callId]);

  async function toggleSpeaker() {
    const callId = call?.callId;
    if (call?.state !== "connected" || !nativeSpeaker || routePending || !callId) return;
    const epoch = routeEpoch.current;
    setRoutePending(true);
    setRouteNotice("");
    try {
      const route = await callAudio.setSpeaker({ enabled: !speaker, callId });
      if (routeEpoch.current !== epoch) return;
      setSpeaker(route.speaker === true);
      if (route.speaker === speaker) setRouteNotice("The iPhone kept its current audio output.");
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      const stage = code === "route_category" ? "audio session" :
        code === "route_category_write" ? "route settings" : code === "route_override" ? "iPhone output" :
        code === "route_system_call" ? "system call active" : code === "route_scope" ? "call not ready" :
        code === "route_background" ? "app not foregrounded" : null;
      if (routeEpoch.current === epoch) setRouteNotice(stage
        ? `Couldn’t switch the audio output (${stage}).` : "Couldn’t switch the audio output.");
    } finally {
      if (routeEpoch.current === epoch) setRoutePending(false);
    }
  }

  const status = standardVoiceInline(threadId,call,activeSession ? view.failureThreadId : undefined);
  const seconds = startedAt == null ? 0 : Math.max(0,Math.floor((now-startedAt)/1000));
  const elapsed = `${Math.floor(seconds/60).toString().padStart(2,"0")}:${(seconds%60).toString().padStart(2,"0")}`;
  const label = call?.state === "dialing" ? "Preparing voice call" : status?.phase;
  const name = peer?.name || "Voice call";
  const mayDisplay = activeSession && !!peer;
  return <>
    <audio autoPlay className={styles.audio} ref={audio}/>
    {mayDisplay ? createPortal(<button type="button" title="Voice call" aria-label={`Voice call ${name}`}
      className="ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--ois-ink-720)] hover:bg-[var(--ois-wash-60)] disabled:opacity-40"
      disabled={!view.ready || !!call || permissionPending} onClick={() => void askMicrophone("start")}><Phone size={21} aria-hidden="true"/></button>,header) : null}
    {mayDisplay && callbackTarget?.dataset.voiceThread === threadId && view.ready && !call ? createPortal(
      <button type="button" className="min-h-11 px-1 text-xs font-semibold underline" disabled={permissionPending}
        onClick={() => void askMicrophone("start")}>Return call</button>,callbackTarget) : null}
    {((status && !expanded) || (activeSession && localNotice && !call)) ? createPortal(
      <div className={`flex ${call?.direction === "incoming" ? "justify-start" : "justify-end"}`}>
        <div role="status" className="my-2 inline-flex items-center gap-2.5 rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] px-3 py-1.5">
          <Phone size={15} aria-hidden="true"/>
          <span className="text-sm">{localNotice || label}{call?.state === "connected" ? ` · ${elapsed}` : ""}</span>
          {call ? <button type="button" className="min-h-11 text-xs font-semibold" onClick={() => setExpanded(true)}>Return to call</button>
            : <button type="button" className="grid min-h-11 w-9 place-items-center" aria-label="Dismiss call status" onClick={() => {setLocalNotice("");control.current?.lane.dismissFailure(threadId);}}><X size={16}/></button>}
        </div>
      </div>,inline) : null}
    {call && expanded ? <dialog ref={dialog} className={styles.fullScreen} aria-labelledby={heading} onCancel={event => { event.preventDefault(); setExpanded(false); }}>
      <div className={`${styles.top} ${styles.standardTop}`}>
        <button type="button" className={styles.minimizeIcon} aria-label="Minimize" onClick={() => setExpanded(false)}>
          <span aria-hidden="true"><ChevronDown size={17}/></span>
        </button>
        <span>Oyi · Voice call</span>
      </div>
      <div className={styles.person}>
        <CallAvatar peer={peer}/>
        <h2 id={heading}>{name}</h2>
        <p role="status">{call.state === "connected" ? elapsed : label}</p>
        {localNotice ? <p role="status">{localNotice}</p> : null}
        {routeNotice ? <p role="status">{routeNotice}</p> : null}
        {blockedPlayback ? <button type="button" className={styles.secondary} onClick={() => void audio.current?.play().then(() => setBlockedPlayback(false)).catch(() => {})}>Play call audio</button> : null}
      </div>
      <div className={styles.controls}>
        {call.state === "incoming" ? <div className={styles.controlRow}>
          <button type="button" className={styles.end} onClick={() => stop("decline")}><PhoneOff size={21}/> Decline</button>
          <button type="button" className={styles.answer} disabled={permissionPending} onClick={() => void askMicrophone("accept")}><Phone size={21}/>{permissionPending ? "Allow microphone…" : "Answer"}</button>
        </div> : inCall ? <div className={styles.activeControls}>
          {nativeSpeaker ? <button type="button" className={styles.roundAction} aria-pressed={speaker} disabled={routePending || call.state !== "connected"}
            onClick={() => void toggleSpeaker()}><span className={styles.roundIcon}><Volume2 size={25} aria-hidden="true"/></span><span>Speaker</span></button> : null}
          <button type="button" className={styles.roundAction} onClick={() => stop("hangup")}
            aria-label="End call"><span className={`${styles.roundIcon} ${styles.roundEnd}`}><PhoneOff size={25} aria-hidden="true"/></span><span>End</span></button>
          <button type="button" className={styles.roundAction} aria-pressed={muted}
            onClick={() => { if (control.current?.media.mute(!muted)) setMuted(!muted); }}><span className={styles.roundIcon}>{muted ? <MicOff size={25} aria-hidden="true"/> : <Mic size={25} aria-hidden="true"/>}</span><span>Mute</span></button>
        </div> : <div className={styles.controlRow}>
          <button type="button" className={styles.end} onClick={() => stop("hangup")}><PhoneOff size={21}/>{call.state === "dialing" || call.state === "ringing" ? "Cancel call" : "End call"}</button>
        </div>}
      </div>
    </dialog> : null}
  </>;
}
