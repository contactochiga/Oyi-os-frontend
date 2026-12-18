"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Inbox } from "lucide-react";
import UnreadBadge from "./UnreadBadge";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import messagesService, { subscribeInboxRead } from "@/services/messagesService";
import { conversationUnread } from "@/lib/conversationUnread";

export default function MessagesInboxButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const { ready, token, user } = useAuth();
  const activeContext = useActiveContext();
  const [badge, setBadge] = useState<{ key: string; unread: number } | null>(null);
  const displayKey = `${user?.id || ""}:${activeContext.contextKey}`;
  const unread = badge?.key === displayKey && user?.id && activeContext.ready && !activeContext.switching ? badge.unread : null;

  useEffect(() => {
    if (!ready || !token || !user?.id || !activeContext.ready || !activeContext.home_id) {
      setBadge(null);
      return;
    }
    const scope = { estate_id: activeContext.estate_id || null, home_id: activeContext.home_id || null };
    const contextKey = activeContext.contextKey;

    let alive = true;
    async function refresh() {
      try {
        const inbox = await messagesService.listInbox(scope);
        if (!alive || contextKey !== activeContext.contextKey) return;
        if (!Array.isArray(inbox)) { setBadge(null); return; }
        const unread = inbox.reduce((sum, thread) => sum + conversationUnread(thread).total,0);
        setBadge({key:displayKey,unread});
      } catch {
        if (alive) setBadge(null);
      }
    }

    void refresh();
    const unsubscribe = subscribeInboxRead(readScope => {
      if (readScope?.estate_id === scope.estate_id && readScope?.home_id === scope.home_id) void refresh();
    });
    const timer = window.setInterval(refresh, 30000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [ready, token, activeContext.ready, activeContext.contextKey, activeContext.estate_id, activeContext.home_id, user?.id, displayKey]);

  return (
    <button
      type="button"
      onClick={() => router.push("/messages")}
      aria-label="Open messages"
      title="Messages"
      className={`oyi-header-message-button relative grid h-full w-full place-items-center rounded-full transition active:scale-[0.98] ${className}`}
    >
      <Inbox className="h-5 w-5" />
      <UnreadBadge count={unread} kind="messages" />
    </button>
  );
}
