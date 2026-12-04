// Server-issued timestamps only. Never renew a suggestion in the browser.
export function suggestionExpiry(value: unknown): number | null {
  const time = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}
export function isSuggestionCurrent(value: unknown, now = Date.now()): boolean {
  const expiry = suggestionExpiry(value);
  return expiry !== null && expiry > now;
}
export function isSuggestionInScope(draft: Record<string, unknown> | null | undefined, actorId: unknown, homeId: unknown, estateId: unknown): boolean {
  return Boolean(draft && actorId && homeId && estateId && draft.actor_id === actorId && draft.home_id === homeId && draft.estate_id === estateId);
}
