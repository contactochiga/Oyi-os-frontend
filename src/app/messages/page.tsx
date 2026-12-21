"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import OyiConversationWorkspace from "@/app/components/OyiConversationWorkspace";
import { Inbox, SquarePen, MessageCircle, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing } from "lucide-react";
import { useSearchParams } from "next/navigation";
import StandardThreadVoiceControls from "@/app/components/StandardThreadVoiceControls";
import { MessagesCallButton, MessagesCallSettings, MessagesInlineCallStatus } from "@/app/components/InternalCallPilotBridge";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import OyiUserAvatar from "@/app/components/OyiUserAvatar";
import messagesService, {
  ChatMessage,
  ChatResident,
  InboxThread,
} from "@/services/messagesService";
import { deleteLocalCallFailure, retainAuthorizedLocalCallFailures } from "@/oyi/pilotCallPresentation";
import { conversationUnread } from "@/lib/conversationUnread";
import { getSocket } from "@/services/socket";
import { loadOyiCoreExecutionHistory } from "@/services/oyiCoreRuntimeService";
import { useRuntimeIntelligenceStore } from "@/store/useRuntimeIntelligenceStore";
import { FiCheck, FiChevronLeft, FiEdit2, FiPaperclip, FiRefreshCw, FiSearch, FiSend } from "react-icons/fi";

function displayName(r?: ChatResident | null) {
  if (!r) return "Resident";
  return r.full_name || r.username || "Resident";
}

function initials(r?: ChatResident | null) {
  const d = displayName(r).trim();
  return (d.charAt(0) || "R").toUpperCase();
}

function shortTime(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function presenceLabel(r?: ChatResident | null) {
  if (!r) return "Offline";
  if (r.is_online) return "Online";
  if (r.last_seen_at) return `Seen ${shortTime(r.last_seen_at)}`;
  return "Offline";
}

function pickMessageMedia(message: ChatMessage) {
  const meta = message?.metadata || {};
  const mediaUrl = typeof meta?.media_url === "string" ? meta.media_url : "";
  if (!mediaUrl) return null;
  return {
    url: mediaUrl,
    type: message?.message_type === "video" ? "video" : "image",
    caption: typeof meta?.caption === "string" ? meta.caption : "",
  };
}

const callOutcomes: Record<string, string> = {
  missed: "No answer",
  cancelled: "Cancelled",
  declined: "Declined",
  accepted: "Answered",
  interrupted: "Interrupted",
};
function CallHistoryEntry({ message, thread, actorId, callbackRef }: { message: ChatMessage; thread: InboxThread | null; actorId: string; callbackRef?: (el: HTMLDivElement | null) => void }) {
  const call = message.metadata?.call;
  const outcome = call?.outcome;
  const known = typeof outcome === "string" && Object.hasOwn(callOutcomes, outcome);
  // The legacy, server-only pilot used this exact metadata in a direct Facility
  // → Consumer conversation. Never guess direction for other history formats.
  const peer = thread?.peer;
  const legacyIncoming = call?.callerId == null && thread?.kind === "direct" && peer?.id
    && known && typeof call.endedAt === "string" && Number.isFinite(Date.parse(call.endedAt));
  const direction = thread?.kind !== "direct" ? null
    : actorId && call?.callerId === actorId ? "Outgoing"
    : (peer?.id && call?.callerId === peer.id) || legacyIncoming ? "Incoming" : null;
  const outbound = direction === "Outgoing";
  const missed = outcome === "missed" && direction === "Incoming";
  const received = outcome === "accepted" && direction === "Incoming";
  const failed = outcome === "interrupted";
  const title = missed ? "Missed voice call" : received ? "Received voice call" : failed ? "Failed voice call" : "Voice call";
  const Icon = missed ? PhoneMissed : direction === "Incoming" ? PhoneIncoming : outbound ? PhoneOutgoing : Phone;
  const clock = shortTime(message.created_at);
  const measured = call?.durationSeconds;
  const duration = call?.mode === "standard" && outcome === "accepted" &&
    typeof measured === "number" && Number.isInteger(measured) && measured >= 0 && measured <= 3600
    ? `${Math.floor(measured / 60)}:${String(measured % 60).padStart(2, "0")}` : null;
  return <div className={`flex items-end gap-2 ${outbound ? "justify-end" : "justify-start"}`} aria-label={direction ? `${direction} voice call history` : "Voice call history"}>
    {direction === "Incoming" ? <OyiUserAvatar name={displayName(peer)} url={peer?.avatar_url} className="h-8 w-8 shrink-0"/> : null}
    <div className={`inline-flex max-w-[82%] items-center gap-2.5 rounded-2xl border px-3 py-2 ${outbound ? "rounded-br-lg border-[var(--ois-workspace-border)] bg-[var(--ois-workspace-selection)]" : "rounded-bl-lg border-[var(--ois-line-100)] bg-[var(--ois-wash-50)]"}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--ois-wash-60)] ${missed ? "text-rose-500" : "text-[color:var(--ois-ink-720)]"}`}><Icon size={16} aria-hidden="true"/></span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-[color:var(--ois-foreground)]">{known ? title : message.body || "Voice call"}</p>
        <p className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-[color:var(--ois-ink-600)]">
          {known ? <span>{direction ? `${direction} · ` : ""}{callOutcomes[outcome]}</span> : null}
          {duration !== null ? <span aria-label={`Call duration ${duration}`}>{duration}</span> : null}
          {clock ? <time dateTime={message.created_at || undefined}>{clock}</time> : null}
        </p>
        {callbackRef ? <div ref={callbackRef} data-voice-thread={thread?.id}/> : null}
      </div>
    </div>
  </div>;
}

function wasReadByPeer(message: ChatMessage, peerLastReadAt?: string | null) {
  if (!peerLastReadAt || !message?.created_at) return false;
  return new Date(peerLastReadAt).getTime() >= new Date(message.created_at).getTime();
}

export default function MessagesPage() {
  const { user } = useAuth();
  const context = useActiveContext();
  return <Suspense fallback={null}><MessagesWorkspace key={String(user?.id || "") + ":" + context.contextKey + ":" + String(context.ready)} /></Suspense>;
}

function MessagesWorkspace() {
  const requestedThreadId = (useSearchParams().get("threadId") || "").trim();
  const openedDeepLink = useRef("");
  const { user, token } = useAuth();
  const activeContext = useActiveContext();
  const contextReady = activeContext.ready;
  const activeContextKeyRef = useRef(activeContext.contextKey);
  const scope = useMemo(
    () => ({ estate_id: activeContext.estate_id || null, home_id: activeContext.home_id || null }),
    [activeContext.estate_id, activeContext.home_id],
  );
  const localCallScope = useMemo(() => user?.id && scope.estate_id && scope.home_id
    ? { actorId: String(user.id), estateId: scope.estate_id, homeId: scope.home_id } : null, [user?.id, scope.estate_id, scope.home_id]);
  const myId = useMemo(() => String((user as any)?.id || (user as any)?.user_id || (user as any)?.sub || ""), [user]);

  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [residents, setResidents] = useState<ChatResident[]>([]);
  const [activeThread, setActiveThread] = useState<InboxThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [peerLastReadAt, setPeerLastReadAt] = useState<string | null>(null);

  const [listQuery, setListQuery] = useState("");
  const [peopleQuery, setPeopleQuery] = useState("");
  const [compose, setCompose] = useState("");
  const [showPeople, setShowPeople] = useState(false);
  const [view, setView] = useState<"list" | "chat">("list");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{ url: string; type: "image" | "video"; name?: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [runtimeExecutions, setRuntimeExecutions] = useState<Array<Record<string, any>>>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const chatFrameRef = useRef<HTMLDivElement | null>(null);
  const [chatViewportHeight, setChatViewportHeight] = useState<number | null>(null);
  const [voiceCallback, setVoiceCallback] = useState<HTMLDivElement | null>(null);
  const [voiceHeader, setVoiceHeader] = useState<HTMLElement | null>(null);
  const [voiceInline, setVoiceInline] = useState<HTMLElement | null>(null);
  const latestAwareness = useRuntimeIntelligenceStore((state) => state.latestAwareness);

  const threadRef = useRef<string | null>(null);
  const sendLock = useRef(false);
  const uploadLock = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  function selectThread(thread: InboxThread | null) {
    if (thread && threadRef.current === thread.id) return;
    threadRef.current = thread?.id || null;
    if (thread) setActiveThread(thread);
    else setActiveThread(null);
    setMessages([]); setPeerLastReadAt(null); setCompose(""); setPendingAttachment(null); setErr(null);
  }

  async function loadInbox() {
    if (!contextReady) return;
    const contextKey = activeContext.contextKey;
    const list = await messagesService.listInbox(scope);
    if (!alive.current || contextKey !== activeContextKeyRef.current) return;
    if ((list as any)?.error) {
      if (localCallScope && [401, 403].includes(Number((list as any).status))) {
        try { deleteLocalCallFailure(window.localStorage, localCallScope); } catch {}
        setThreads([]);
      }
      setErr(String((list as any).error));
      return;
    }
    if (localCallScope && Array.isArray(list)) {
      try { retainAuthorizedLocalCallFailures(window.localStorage, localCallScope, list.map(thread => thread.id)); } catch {}
    }
    setThreads(Array.isArray(list) ? list : []);
  }

  async function loadResidents(q = "") {
    if (!contextReady) return;
    const contextKey = activeContext.contextKey;
    const list = await messagesService.listResidents(q, scope);
    if (!alive.current || contextKey !== activeContextKeyRef.current) return;
    if ((list as any)?.error) {
      setErr(String((list as any).error));
      return;
    }
    setResidents(Array.isArray(list) ? list : []);
  }

  async function loadThreadMessages(thread: InboxThread | null) {
    if (!contextReady || !alive.current) return;
    if (!thread?.id) {
      setMessages([]);
      setPeerLastReadAt(null);
      return;
    }
    const contextKey = activeContext.contextKey;
    const res = await messagesService.listMessages(thread.id, undefined, 80, scope);
    if (!alive.current || contextKey !== activeContextKeyRef.current) return;
    if (threadRef.current !== thread.id) return;
    if ((res as any)?.error) {
      setErr(String((res as any).error));
      return;
    }
    const displayed = Array.isArray(res?.messages) ? res.messages.filter(row => row.thread_id === thread.id && !row.is_hidden) : [];
    setMessages(displayed);
    setPeerLastReadAt(res?.peer_last_read_at || null);
    const cursor = displayed.at(-1)?.id;
    if (cursor) await messagesService.markRead(thread.id, cursor, scope);
    await loadInbox();
  }

  async function openThreadFromResident(peerId: string) {
    if (!contextReady || !alive.current || !peerId) return;
    setErr(null);
    const contextKey = activeContext.contextKey;
    const res: any = await messagesService.createOrGetDirectThread(peerId, scope);
    if (!alive.current || contextKey !== activeContextKeyRef.current) return;
    if (res?.error) {
      setErr(String(res.error));
      return;
    }
    await loadInbox();
    const inbox = await messagesService.listInbox(scope);
    if (!alive.current || contextKey !== activeContextKeyRef.current) return;
    setThreads(Array.isArray(inbox) ? inbox : []);
    const found = (inbox || []).find((t) => String(t.id) === String(res?.thread?.id));
    if (found) {
      selectThread(found);
      setView("chat");
    }
    setShowPeople(false);
  }

  async function boot() {
    if (!contextReady) {
      setThreads([]);
      setResidents([]);
      selectThread(null);
      setMessages([]);
      setPeerLastReadAt(null);
      setLoading(activeContext.loading || activeContext.switching);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      await Promise.all([loadInbox(), loadResidents()]);
    } catch (e: any) {
      setErr(e?.message || "Failed to load messages");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    activeContextKeyRef.current = activeContext.contextKey;
    setThreads([]);
    setResidents([]);
    selectThread(null);
    setMessages([]);
    setPeerLastReadAt(null);
    setErr(null);
    setView("list");
  }, [activeContext.contextKey]);

  useEffect(() => {
    void boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey]);

  useEffect(() => {
    if (!contextReady) return;
    const t = window.setInterval(() => {
      void loadInbox();
      if (activeThread?.id) void loadThreadMessages(activeThread);
    }, 12000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey, activeThread?.id]);

  useEffect(() => {
    let alive = true;
    void loadOyiCoreExecutionHistory({ limit: 8, action: "message" }).then((executions) => {
      if (alive) setRuntimeExecutions(Array.isArray(executions) ? executions : []);
    }).catch(() => {
      if (alive) setRuntimeExecutions([]);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!requestedThreadId) { openedDeepLink.current = ""; return; }
    if (!contextReady || requestedThreadId.length > 200 || openedDeepLink.current === requestedThreadId) return;
    // Never fetch an arbitrary thread or switch homes from a notification URL.
    // The existing inbox read already supplies the authorized active scope.
    const found = threads.find((thread) => String(thread.id) === requestedThreadId);
    if (found) {
      openedDeepLink.current = requestedThreadId;
      selectThread(found);
      setView("chat");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threads, requestedThreadId, contextReady]);

  useEffect(() => {
    if (!activeThread?.id) return;
    void loadThreadMessages(activeThread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThread?.id]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !contextReady) return;

    const onDm = (message: ChatMessage) => {
      if (!alive.current || !message?.thread_id || !message?.id || message.is_hidden) return;
      const threadId = String(message.thread_id);
      if (threadId === threadRef.current && threadId === String(activeThread?.id || "")) {
        setMessages((prev) => {
          if (prev.some((item) => String(item.id) === String(message.id))) return prev;
          return [...prev, message];
        });
        void messagesService.markRead(threadId, message.id, scope);
      }
      void loadInbox();
    };

    const onCallHistory = (event: { threadId?: string }) => {
      if (!alive.current || !event?.threadId) return;
      if (activeThread && event.threadId === activeThread.id && threadRef.current === activeThread.id) {
        void loadThreadMessages(activeThread);
      } else {
        void loadInbox();
      }
    };
    socket.on("dm:new", onDm);
    socket.on("internal-call:history", onCallHistory);
    if (activeThread?.id) socket.emit("subscribe:thread", activeThread.id);

    return () => {
      socket.off("dm:new", onDm);
      socket.off("internal-call:history", onCallHistory);
      if (activeThread?.id) socket.emit("unsubscribe:thread", activeThread.id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey, activeThread?.id]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages.length, pendingAttachment]);

  useEffect(() => {
    if (view !== "chat") {
      setChatViewportHeight(null);
      return;
    }

    const measure = () => {
      const node = chatFrameRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const root = document.documentElement;
      const safeBottom = Number.parseFloat(
        getComputedStyle(root).getPropertyValue("--sab") || "0"
      );
      const bottomNavReserve = 86 + (Number.isFinite(safeBottom) ? safeBottom : 0);
      const available = Math.floor(
        window.innerHeight - rect.top - bottomNavReserve
      );
      setChatViewportHeight(Math.max(280, available));
    };

    measure();
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);

    return () => {
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, [view, activeThread?.id]);

  const filteredThreads = useMemo(() => {
    const t = listQuery.trim().toLowerCase();
    if (!t) return threads;
    return threads.filter((th) => {
      const s = `${displayName(th.peer)} ${th.last_message?.body || ""}`.toLowerCase();
      return s.includes(t);
    });
  }, [threads, listQuery]);

  const filteredResidents = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    if (!q) return residents;
    return residents.filter((r) => `${r.full_name || ""} ${r.username || ""}`.toLowerCase().includes(q));
  }, [residents, peopleQuery]);
  const unreadThreads = useMemo(() => threads.reduce((sum, thread) => sum + Number(thread.unread_count || 0), 0), [threads]);
  const strip = [
    { label: "Threads", value: threads.length },
    { label: "Unread", value: unreadThreads },
    { label: "Runtime", value: runtimeExecutions.length },
    { label: "View", value: view === "chat" ? "Conversation" : "Inbox" },
  ];
  const subtitle = activeThread?.peer
    ? `${displayName(activeThread.peer)} · ${presenceLabel(activeThread.peer)}`
    : latestAwareness?.summary
      ? String(latestAwareness.summary)
      : undefined;

  async function send() {
    if (!contextReady || !alive.current || !activeThread?.id || threadRef.current !== activeThread.id || sendLock.current || uploadLock.current) return;
    const threadId = activeThread.id;
    const text = compose.trim();
    if (!text && !pendingAttachment) return;
    sendLock.current = true;
    setSending(true);
    setErr(null);
    let res: any;
    try {
      res = pendingAttachment
      ? await messagesService.sendMediaMessage(activeThread.id, {
          body: text,
          message_type: pendingAttachment.type,
          metadata: {
            media_url: pendingAttachment.url,
            filename: pendingAttachment.name || null,
            caption: text || null,
          },
          ...scope,
        })
      : await messagesService.sendMessage(activeThread.id, text, scope);
    } catch {
      if (alive.current && threadRef.current === threadId) setErr("Message delivery could not be confirmed. Check the conversation before retrying.");
      return;
    } finally {
      sendLock.current = false;
      if (alive.current) setSending(false);
    }
    if (!alive.current) return;
    if (threadRef.current !== threadId) return;
    if (res?.error || !res?.message?.id || res.message.thread_id !== threadId) {
      setErr(String(res?.error || "Message delivery could not be confirmed."));
      return;
    }
    setCompose("");
    setPendingAttachment(null);
    if (res?.message) {
      setMessages((prev) => (prev.some((item) => item.id === res.message.id) ? prev : [...prev, res.message]));
    }
    await loadThreadMessages(activeThread);
  }

  async function toBase64(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsDataURL(file);
    });
  }

  async function onPickMedia(files: FileList | null) {
    const file = files?.[0];
    if (!file || !contextReady || !alive.current || !activeThread?.id || threadRef.current !== activeThread.id || uploadLock.current || sendLock.current) return;
    if (!/^image\/(jpeg|png|webp|gif|heic|heif)$|^video\/(mp4|quicktime|webm)$/i.test(file.type)) { setErr("Choose a supported image or video."); if (fileInputRef.current) fileInputRef.current.value = ""; return; }
    const threadId = activeThread.id;
    uploadLock.current = true;
    setUploadingMedia(true);
    setErr(null);
    try {
      const mediaType = file.type.startsWith("video/") ? "video" : "image";
      const base64 = await toBase64(file);
      if (!alive.current || threadRef.current !== threadId) return;
      const uploaded: any = await messagesService.uploadMedia({
        base64,
        mime: file.type || (mediaType === "video" ? "video/mp4" : "image/jpeg"),
        filename: file.name,
        mediaType,
      });
      if (!alive.current || threadRef.current !== threadId) return;
      if (uploaded?.error || !uploaded?.url) {
        setErr(String(uploaded?.error || "Failed to upload media"));
        return;
      }
      setPendingAttachment({ url: uploaded.url, type: mediaType, name: file.name });
    } catch (e: any) {
      if (alive.current && threadRef.current === threadId) setErr(e?.message || "Failed to upload media");
    } finally {
      uploadLock.current = false;
      if (alive.current) setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const composerDock = view === "chat" ? (
    <div className="shrink-0 pt-2">
        {pendingAttachment ? (
          <div className="mb-2 rounded-2xl border border-[var(--ois-line-100)] bg-black/20 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-xs text-[color:var(--ois-ink-700)]">Attachment ready</div>
              <button type="button" onClick={() => setPendingAttachment(null)} className="text-xs text-[color:var(--ois-ink-450)]">
                Remove
              </button>
            </div>
            {pendingAttachment.type === "video" ? (
              <video src={pendingAttachment.url} controls className="max-h-48 w-full rounded-2xl bg-black object-cover" />
            ) : (
              <img src={pendingAttachment.url} alt="Pending attachment" className="max-h-48 w-full rounded-2xl object-cover" />
            )}
          </div>
        ) : null}

        <div
          className="flex items-end gap-2 rounded-[24px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] px-2.5 py-2 backdrop-blur-xl"
          style={{ paddingBottom: "max(8px, env(safe-area-inset-bottom))" }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => onPickMedia(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingMedia || sending || !contextReady}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[color:var(--ois-ink-720)] transition hover:bg-[var(--ois-wash-100)]"
            title="Attach image or video"
          >
            {uploadingMedia ? <FiRefreshCw className="animate-spin" /> : <FiPaperclip />}
          </button>
          <textarea
            value={compose}
            onChange={(e) => {
              setCompose(e.target.value);
              e.currentTarget.style.height = "0px";
              e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 128)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder="Type a message"
            className="min-h-[40px] max-h-32 flex-1 resize-none bg-transparent px-1 py-2 text-sm text-[color:var(--ois-foreground)] outline-none placeholder:text-[color:var(--ois-ink-350)]"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || uploadingMedia || !contextReady || (!compose.trim() && !pendingAttachment)}
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition ${
              sending || (!compose.trim() && !pendingAttachment) ? "bg-[var(--ois-wash-50)] text-[color:var(--ois-ink-350)]" : "bg-white text-black"
            }`}
          >
            <FiSend className="h-4 w-4" />
          </button>
        </div>
    </div>
  ) : null;

  // Gate the one-tap action on the latest server-supplied target in the
  // current inbox, not merely a selected thread, peer role or display name.
  const callThread = threads.find(thread => thread.id === activeThread?.id);
  const callTarget = callThread?.call_target;
  const currentCallTarget = process.env.NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT === "true" && contextReady && !activeContext.switching && callThread?.kind === "direct" && callTarget &&
    callTarget.threadId === callThread.id && callTarget.homeId === activeContext.home_id &&
    callTarget.residentId === user?.id && callTarget.facilityActorId === callThread.peer?.id && callTarget.facilityActorId !== user?.id
    ? callTarget : null;

  return (
    <PhysicalWorkspaceChrome view="Messages" switchDisabled={sending||uploadingMedia||Boolean(compose.trim()||pendingAttachment)} sidebar={<nav aria-label="Messages sections"><button type="button" aria-current={view==="list"&&!showPeople?"page":undefined} className="oyi-security-section-link flex items-center gap-2" onClick={()=>{selectThread(null);setView("list");setShowPeople(false);}}><Inbox size={16}/>Inbox</button><button type="button" aria-current={showPeople&&view==="list"?"page":undefined} className="oyi-security-section-link flex items-center gap-2" onClick={()=>{selectThread(null);setView("list");setShowPeople(true);}}><SquarePen size={16}/>New message</button>{activeThread?<button type="button" aria-current={view==="chat"?"page":undefined} className="oyi-security-section-link flex items-center gap-2" onClick={()=>setView("chat")}><MessageCircle size={16}/>{displayName(activeThread.peer)}</button>:null}</nav>}>
    <div className="oyi-security-shell"><ConsumerShell title="Messages" subtitle={subtitle} strip={strip} hideStrip disableContentScroll={view === "chat"}>
    <div className="oyi-living-page mx-auto w-full max-w-[760px] lg:max-w-[860px]">
    {view==="list"?<div className="mb-4 hidden lg:block"><h1 className="text-[25px] font-semibold tracking-tight">Your messages</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">Stay connected with your household.</p></div>:null}

      {err ? (
        <div className="mb-3 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {err}
        </div>
      ) : null}

      {view === "list" ? (
        <div className="space-y-1">
          {!showPeople ? <MessagesCallSettings /> : null}
          <div className="flex items-center gap-2 border-b border-[var(--ois-line-70)] pb-3">
            <FiSearch className="text-[color:var(--ois-ink-400)]" />
            <input
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              placeholder="Search messages"
              className="flex-1 bg-transparent text-sm text-[color:var(--ois-foreground)] outline-none placeholder:text-[color:var(--ois-ink-350)]"
            />
            <button
              type="button"
              onClick={() => setShowPeople((v) => !v)}
              className="grid h-9 w-9 place-items-center rounded-full text-[color:var(--ois-ink-720)] transition hover:bg-[var(--ois-wash-60)]"
              title="New message"
            >
              <FiEdit2 />
            </button>
            <button
              type="button"
              onClick={() => void boot()}
              className="grid h-9 w-9 place-items-center rounded-full text-[color:var(--ois-ink-720)] transition hover:bg-[var(--ois-wash-60)]"
              title="Refresh"
            >
              <FiRefreshCw />
            </button>
          </div>

          {showPeople ? (
            <div className="rounded-2xl border border-[var(--ois-line-100)] bg-black/20 p-2">
              <div className="flex items-center gap-2 px-2">
                <FiSearch className="text-[color:var(--ois-ink-450)]" />
                <input
                  value={peopleQuery}
                  onChange={(e) => {
                    setPeopleQuery(e.target.value);
                    void loadResidents(e.target.value);
                  }}
                  placeholder="Find resident"
                  className="flex-1 bg-transparent text-sm text-[color:var(--ois-foreground)] outline-none placeholder:text-[color:var(--ois-ink-350)]"
                />
              </div>
              <div className="mt-2 max-h-44 overflow-auto space-y-1">
                {filteredResidents.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void openThreadFromResident(r.id)}
                    className="w-full rounded-xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] hover:bg-[var(--ois-wash-100)] px-3 py-2 text-left"
                  >
                    <div className="text-sm text-[color:var(--ois-foreground)]">{displayName(r)}</div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--ois-ink-450)]">{presenceLabel(r)}</div>
                  </button>
                ))}
                {filteredResidents.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-[color:var(--ois-ink-500)]">No residents found.</div>
                ) : null}
              </div>
            </div>
          ) : null}

          {loading ? <div className="py-4 text-xs text-[color:var(--ois-ink-500)]">Loading...</div> : null}
          {!loading && filteredThreads.length === 0 ? (
            <div className="rounded-[20px] border border-[var(--ois-line-75)] bg-[var(--ois-wash-30)] px-4 py-8 text-center"><div className="mx-auto grid h-11 w-11 place-items-center rounded-full border border-sky-300/15 bg-sky-400/10 text-sky-200"><MessageCircle size={20}/></div><h2 className="mt-3 text-sm font-semibold">No messages yet</h2><p className="mt-1 text-xs text-[color:var(--ois-ink-500)]">Start a conversation with a household member.</p><button type="button" onClick={()=>setShowPeople(true)} className="mt-4 rounded-lg border border-sky-300/30 bg-sky-900/40 px-4 py-2 text-sm">New message</button></div>
          ) : null}

          <div className="divide-y divide-[var(--ois-line-60)]">
            {filteredThreads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  selectThread(t);
                  setView("chat");
                }}
                className="flex w-full items-center gap-3 py-3 text-left transition hover:bg-[var(--ois-wash-30)]"
              >
                <OyiUserAvatar name={displayName(t.peer)} url={t.peer?.avatar_url} className="h-9 w-9"/>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm text-[color:var(--ois-foreground)] font-medium truncate">{displayName(t.peer)}</div>
                      <div className="text-[11px] text-[color:var(--ois-ink-400)]">{presenceLabel(t.peer)}</div>
                    </div>
                    <div className="text-[10px] text-[color:var(--ois-ink-450)] shrink-0">{shortTime(t.last_message_at)}</div>
                  </div>
                  <div className="mt-0.5 text-xs text-[color:var(--ois-ink-550)] truncate">
                    {t.last_message?.body || "Start conversation"}
                  </div>
                </div>
                {conversationUnread(t).total > 0 ? (
                  <div className="min-w-5 shrink-0 rounded-full bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-100 text-center">
                    {conversationUnread(t).total}
                  </div>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div
          ref={chatFrameRef}
          className="flex h-full flex-col overflow-hidden"
          style={{
            height:
              chatViewportHeight != null
                ? `${chatViewportHeight}px`
                : "calc(100dvh - 240px - var(--sat) - var(--sab) - 112px)",
          }}
        >
          <div className="flex items-center gap-3 border-b border-[var(--ois-line-70)] pb-3">
            <button
              type="button"
              onClick={() => { selectThread(null); setView("list"); }}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[color:var(--ois-ink-720)] transition hover:bg-[var(--ois-wash-60)]"
              aria-label="Back"
            >
              <FiChevronLeft />
            </button>
            <OyiUserAvatar name={displayName(activeThread?.peer)} url={activeThread?.peer?.avatar_url} className="h-8 w-8"/>
            <div className="min-w-0">
              <div className="text-sm text-[color:var(--ois-foreground)] font-semibold truncate">{displayName(activeThread?.peer)}</div>
              <div className="text-[11px] text-[color:var(--ois-ink-450)]">{presenceLabel(activeThread?.peer)}</div>
            </div>
            <MessagesCallButton target={currentCallTarget} peerName={displayName(activeThread?.peer)} />
            {process.env.NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE === "true" && !currentCallTarget ? <div className="ml-auto shrink-0" ref={setVoiceHeader}/> : null}
          </div>

          <div
            ref={scrollRef}
            className="flex-1 overflow-auto py-4 pr-1 space-y-3"
            style={{ minHeight: 0, paddingBottom: "28px", WebkitOverflowScrolling: "touch" }}
          >
            {messages.length === 0 ? (
              <div className="py-8 text-center text-xs text-[color:var(--ois-ink-450)]">No messages yet.</div>
            ) : (
              messages.map((m, index) => {
                // Only a system-authored record delivered by the Messages API
                // can appear as history; live call events are never persisted here.
                if (m.message_type === "system_call" && m.sender_id === null && (m.metadata?.call?.kind === "voice" || m.metadata?.call?.kind == null)) {
                  const eligibleMissed = (row: ChatMessage) => !row.is_hidden && row.thread_id === activeThread?.id &&
                    row.message_type === "system_call" && row.sender_id === null &&
                    row.metadata?.call?.mode === "standard" && row.metadata.call.kind === "voice" &&
                    row.metadata.call.outcome === "missed" && Boolean(activeThread?.peer?.id) &&
                    row.metadata.call.callerId === activeThread?.peer?.id && row.metadata.call.callerId !== myId;
                  const callbackRef = activeThread?.kind === "direct" && eligibleMissed(m) &&
                    !messages.slice(index+1).some(eligibleMissed) ? setVoiceCallback : undefined;
                  return <CallHistoryEntry key={m.id} message={m} thread={activeThread} actorId={myId} callbackRef={callbackRef}/>;
                }
                const mine = String(m.sender_id || "") === myId;
                const media = pickMessageMedia(m);
                const readByPeer = wasReadByPeer(m, peerLastReadAt);
                return (
                  <div key={m.id} className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
                    {!mine ? (
                      <OyiUserAvatar name={displayName(activeThread?.peer)} url={activeThread?.peer?.avatar_url} className="h-8 w-8"/>
                    ) : null}
                    <div
                      className={`max-w-[82%] rounded-[24px] px-3.5 py-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.18)] ${
                        mine
                          ? "bg-[var(--ois-workspace-selection)] text-[color:var(--ois-foreground)] border border-[var(--ois-workspace-border)] rounded-br-[8px]"
                          : "bg-[var(--ois-wash-50)] text-[color:var(--ois-foreground)] border border-[var(--ois-line-100)] rounded-bl-[8px]"
                      }`}
                    >
                      {media ? (
                        <div className="mb-2 overflow-hidden rounded-2xl border border-[var(--ois-line-100)] bg-black/30">
                          {media.type === "video" ? (
                            <video src={media.url} controls className="max-h-72 w-full bg-black object-cover" />
                          ) : (
                            <img src={media.url} alt={media.caption || "Shared image"} className="max-h-72 w-full object-cover" />
                          )}
                        </div>
                      ) : null}
                      {m.body ? <div className="text-sm whitespace-pre-wrap break-words">{m.body}</div> : null}
                      <div className={`mt-1.5 flex items-center gap-1 text-[10px] ${mine ? "justify-end text-[color:var(--ois-ink-650)]" : "justify-end text-[color:var(--ois-ink-450)]"}`}>
                        <span>{shortTime(m.created_at)}</span>
                        {mine ? (
                          readByPeer ? (
                            <span className="inline-flex items-center text-emerald-300">
                              <FiCheck className="h-3 w-3 translate-x-[2px]" />
                              <FiCheck className="h-3 w-3 -ml-1" />
                            </span>
                          ) : (
                            <FiCheck className="h-3 w-3 text-[color:var(--ois-ink-550)]" />
                          )
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            {activeThread?.id ? <MessagesInlineCallStatus threadId={activeThread.id} scope={localCallScope} authorized={Boolean(contextReady && !activeContext.switching && callThread?.id === activeThread.id && callThread.kind === "direct")} records={messages}/> : null}
            {process.env.NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE === "true" && !currentCallTarget ? <div ref={setVoiceInline}/> : null}
          </div>

          {composerDock}
          {process.env.NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE === "true" && !currentCallTarget && contextReady && !activeContext.switching &&
            callThread?.id === activeThread?.id && callThread?.kind === "direct" && localCallScope && token && voiceHeader && voiceInline
            ? <StandardThreadVoiceControls {...localCallScope} sessionToken={token} threadId={callThread.id} header={voiceHeader} inline={voiceInline} callbackTarget={voiceCallback}
              onHistory={() => { if (activeThread) void loadThreadMessages(activeThread); }}/>
            : null}
        </div>
      )}
    </div></ConsumerShell>
    {contextReady&&view==="list"?<OyiConversationWorkspace key={activeContext.contextKey+":messages"} embedded embeddedModule="messages"/>:null}</div>
    </PhysicalWorkspaceChrome>
  );
}
