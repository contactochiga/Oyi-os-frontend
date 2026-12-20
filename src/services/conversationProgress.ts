/** Wire-only progress: a stage can never authorize or confirm an action. */
export const conversationProgressLabels = {
  understanding_request: "Understanding your request…",
  request_understood: "Understanding your request…",
  checking_context: "Checking your context…",
  target_resolved: "Checking the requested target…",
  authority_checked: "Checking permissions…",
  checking_evidence: "Checking available information…",
  evidence_loaded: "Reviewing the information…",
  executing_action: "Carrying out your approved request…",
  verification_completed: "Reviewing the outcome…",
  response_prepared: "Preparing your response…",
} as const;
export type ConversationProgressStage = keyof typeof conversationProgressLabels;

// Keep the presentation adapter independent of package barrel resolution.
// Unknown or older runtime stages may never imply an action outcome.
export function canonicalProgressLabel(stage: string | null | undefined): string {
  return stage && Object.prototype.hasOwnProperty.call(conversationProgressLabels, stage)
    ? conversationProgressLabels[stage as ConversationProgressStage]
    : "Working on your request…";
}
export type ConversationProgressEvent = { stage: ConversationProgressStage; sequence: number };
export type ConversationEnvelope = { ok: boolean; response: Record<string, any> };

export async function readConversationStream(stream: ReadableStream<Uint8Array>, onProgress: (event: ConversationProgressEvent) => void): Promise<ConversationEnvelope> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "", last = 0;
  let result: ConversationEnvelope | undefined;
  function consume(line: string) {
    if (!line.trim()) return;
    const frame = JSON.parse(line);
    if (result) throw new Error("Unexpected frame after conversation response");
    if (frame.type === "stage") {
      if (!Number.isSafeInteger(frame.sequence) || frame.sequence <= last || frame.sequence > 64 || !Object.prototype.hasOwnProperty.call(conversationProgressLabels, frame.stage)) return;
      last = frame.sequence;
      try { onProgress({ stage: frame.stage, sequence: last }); } catch { /* progress is observational only */ }
    } else if (frame.type === "response" && frame.ok === true && frame.response && typeof frame.response === "object" && !Array.isArray(frame.response)) {
      result = { ok: true, response: frame.response };
    } else if (frame.type === "error") {
      throw new Error("Conversation outcome unavailable");
    }
  }
  try {
    while (true) {
      const {value, done} = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, {stream:true});
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        consume(buffer.slice(0,newline));
        buffer = buffer.slice(newline+1);
      }
      if (buffer.length > 4 * 1024 * 1024) throw new Error("Conversation frame exceeds limit");
      if (done) break;
    }
    consume(buffer);
    if (!result) throw new Error("Conversation ended without a final response");
    return result;
  } finally {
    try { await reader.cancel(); } catch { /* stream may already be closed */ }
    reader.releaseLock();
  }
}

/** Choose the transport before sending; never replay a conversation POST.
 * Capacitor's bundled WebView need not implement the fetch stream adapter the
 * same way as a browser, even when its ReadableStream global exists.
 */
export function canStreamConversation(
  runtime: {
    location?: { protocol?: string };
    Capacitor?: { isNativePlatform?: () => boolean };
  } | undefined,
): boolean {
  if (!runtime) return false;
  const protocol = runtime.location?.protocol;
  if (protocol !== "https:" && protocol !== "http:") return false;
  if (runtime.Capacitor?.isNativePlatform?.()) return false;
  return typeof fetch === "function" &&
    typeof ReadableStream !== "undefined" &&
    typeof TextDecoder !== "undefined";
}
