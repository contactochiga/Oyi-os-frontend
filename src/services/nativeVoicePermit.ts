type NativeVoicePermit = Readonly<{ permit: string; expiresAt: string }>;
type PrivateVoiceWindow = Window & {
  __oyiPrivateVoicePermit?: (installationId: string, nativeOrigin: string) => Promise<NativeVoicePermit | null>;
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  webkit?: { messageHandlers?: { oyiPrivateVoiceInvalidate?: { postMessage: (value: null) => void } } };
};
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const permitPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

// Compare URL components: custom scheme Location.origin can serialize as
// "null". The exact bundled origin remains capacitor://localhost, not "null".
export function isBundledPrivateVoiceLocation(location: Pick<Location, "protocol" | "hostname" | "port">) {
  return location.hostname === "localhost" &&
    ((location.protocol === "capacitor:" && location.port === "") ||
     (location.protocol === "https:" && (location.port === "" || location.port === "443")));
}

export function bindPrivateVoicePermit(currentBearer: () => string | null) {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX !== "true") return;
  const app = window as PrivateVoiceWindow;
  const privateOrigin = process.env.NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX_ORIGIN || "";
  let endpoint: URL;
  try {
    endpoint = new URL(privateOrigin);
    if (endpoint.protocol !== "https:" || endpoint.origin !== privateOrigin || endpoint.hostname !== "oyi-os.onrender.com") return;
  } catch { return; }
  if (!isBundledPrivateVoiceLocation(app.location) || !app.Capacitor?.isNativePlatform?.() ||
      app.Capacitor.getPlatform?.() !== "ios") return;

  let live = true;
  const request = async (installationId: string, nativeOrigin: string): Promise<NativeVoicePermit | null> => {
    const session = currentBearer();
    if (!live || !session || nativeOrigin !== privateOrigin || !idPattern.test(installationId)) return null;
    try {
      const response = await fetch(new URL("/voice/native/permit", endpoint), {
        method: "POST", redirect: "error", cache: "no-store", credentials: "omit",
        headers: { "Authorization": `Bearer ${session}`, "Content-Type": "application/json",
          "X-Oyi-Native-Installation": installationId },
        body: JSON.stringify({ installationId }), signal: AbortSignal.timeout(5000),
      });
      if (!response.ok || !live || currentBearer() !== session) return null;
      const row: { permit?: unknown; expiresAt?: unknown } = await response.json();
      if (typeof row.permit !== "string" || !permitPattern.test(row.permit) ||
          typeof row.expiresAt !== "string" || !row.expiresAt.endsWith("Z")) return null;
      const ttl = Date.parse(row.expiresAt) - Date.now();
      if (!(ttl > 0 && ttl <= 60_000) || !live || currentBearer() !== session) return null;
      return { permit: row.permit, expiresAt: row.expiresAt };
    } catch { return null; }
  };
  app.__oyiPrivateVoicePermit = request;
  return () => {
    live = false;
    if (app.__oyiPrivateVoicePermit === request) delete app.__oyiPrivateVoicePermit;
  };
}

// This path can ONLY reduce native authority. It never carries identity or credentials.
export function invalidatePrivateNativeVoiceOnSignOut() {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX !== "true") return;
  const app = window as PrivateVoiceWindow;
  if (!isBundledPrivateVoiceLocation(app.location)) return;
  try { app.webkit?.messageHandlers?.oyiPrivateVoiceInvalidate?.postMessage(null); } catch {}
}
