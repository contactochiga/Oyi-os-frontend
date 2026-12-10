"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Inbox } from "lucide-react";
import UnreadBadge from "./UnreadBadge";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import messagesService from "@/services/messagesService";

export default function MessagesInboxButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const { ready, token } = useAuth() as any;
  const activeContext = useActiveContext();
  const [unread, setUnread] = useState<number | null>(null);

  useEffect(() => {
    if (!ready || !token || !activeContext.ready || !activeContext.home_id) {
      setUnread(null);
      return;
    }
    const scope = { estate_id: activeContext.estate_id || null, home_id: activeContext.home_id || null };
    const contextKey = activeContext.contextKey;

    let alive = true;
    async function refresh() {
      try {
        const inbox = await messagesService.listInbox(scope);
        if (!alive || contextKey !== activeContext.contextKey) return;
        const total = (Array.isArray(inbox) ? inbox : []).reduce(
          (sum, thread: any) => sum + Number(thread?.unread_count || 0),
          0,
        );
        setUnread(total);
      } catch {
        if (alive) setUnread(null);
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [ready, token, activeContext.ready, activeContext.contextKey, activeContext.estate_id, activeContext.home_id]);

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
