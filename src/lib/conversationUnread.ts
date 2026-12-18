type Counts = { unread_count?: number | null; unread_missed_call_count?: number | null };

function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/** Two disjoint server projections. Never use a socket invite, local failed call or notification here. */
export function conversationUnread(value: Counts) {
  const text = count(value.unread_count);
  const missedCalls = count(value.unread_missed_call_count);
  return { text, missedCalls, total: Math.min(Number.MAX_SAFE_INTEGER, text + missedCalls) };
}
