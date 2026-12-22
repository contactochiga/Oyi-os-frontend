type Hints = Readonly<{v: 1; installationId: string; nonce: string; publicKeySpki: string}>;
export type ProductionVoiceContext = Readonly<{actorId:string;estateId:string;homeId:string}>;
type Permit = Readonly<{permitId: string; permit: string; expiresAt: string}>;
type NativeApp = Window & {
  __oyiProductionVoicePermit?: (hint: unknown) => Promise<Permit | null>;
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  webkit?: { messageHandlers?: Record<string, { postMessage: (value: unknown) => void }> };
};
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const B64_32 = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const SPKI = /^[A-Za-z0-9_-]{121}[AQgw]$/;
const BASE = "https://oyi-os.onrender.com";

function nativeApp(): NativeApp | null {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT !== "true") return null;
  const app = window as NativeApp;
  return app.location.protocol === "capacitor:" && app.location.hostname === "localhost" && app.location.port === "" &&
    app.Capacitor?.isNativePlatform?.() &&
    app.Capacitor.getPlatform?.() === "ios" ? app : null;
}

function hints(raw: unknown): raw is Hints {
  if (!raw || typeof raw !== "object" || Object.keys(raw).sort().join(",") !== "installationId,nonce,publicKeySpki,v") return false;
  const row = raw as Record<string, unknown>;
  return row.v === 1 && typeof row.installationId === "string" && UUID.test(row.installationId) &&
    typeof row.nonce === "string" && B64_32.test(row.nonce) &&
    typeof row.publicKeySpki === "string" && SPKI.test(row.publicKeySpki);
}

/** This function returns only a short one-use permit to our native host.
 * The enrollment credential, SPKI signature and PushKit token never enter WK.
 */
export function bindProductionVoicePermit(currentBearer: () => string | null, scope: ProductionVoiceContext) {
  const app = nativeApp();
  if (!app || !app.webkit?.messageHandlers?.oyiProductionVoiceReady ||
      ![scope.actorId,scope.estateId,scope.homeId].every(value=>UUID.test(value))) return;
  let active = true;
  const release = new AbortController();
  const cancelScope = () => { active=false; release.abort(); };
  app.addEventListener("oyi:production-voice-invalidate",cancelScope);
  const handler = async (hint: unknown): Promise<Permit | null> => {
    const bearer = currentBearer();
    if (!active || !bearer || !hints(hint)) return null;
    const attempt = new AbortController();
    const cancel = () => attempt.abort();
    release.signal.addEventListener("abort", cancel, {once:true});
    const deadline = setTimeout(cancel, 5_000);
    try {
      const response = await fetch(BASE + "/auth/voice/production/permit", {
        method: "POST", redirect: "error", cache: "no-store", credentials: "omit", signal: attempt.signal,
        headers: {Authorization: `Bearer ${bearer}`, "Content-Type":"application/json",
          "X-Oyi-Estate-Id":scope.estateId,"X-Oyi-Home-Id":scope.homeId},
        body: JSON.stringify(hint),
      });
      if (!response.ok || !active || currentBearer() !== bearer) return null;
      const row = await response.json() as Partial<Permit>;
      if (!row || Object.keys(row).sort().join(",") !== "expiresAt,permit,permitId" ||
          typeof row.permitId !== "string" || !UUID.test(row.permitId) ||
          typeof row.permit !== "string" || !B64_32.test(row.permit) ||
          typeof row.expiresAt !== "string" || !row.expiresAt.endsWith("Z")) return null;
      const ttl = Date.parse(row.expiresAt) - Date.now();
      return ttl > 0 && ttl <= 60_000 && active && currentBearer() === bearer
        ? {permitId:row.permitId,permit:row.permit,expiresAt:row.expiresAt} : null;
    } catch { return null; }
    finally { clearTimeout(deadline); release.signal.removeEventListener("abort", cancel); }
  };
  app.__oyiProductionVoicePermit = handler;
  // Emit only after the callable hook has been installed; native also checks on
  // initial arming, so either ordering of auth hydration and native is safe.
  try { app.webkit.messageHandlers.oyiProductionVoiceReady.postMessage(scope); } catch {}
  return () => {
    cancelScope();
    app.removeEventListener("oyi:production-voice-invalidate",cancelScope);
    if (app.__oyiProductionVoicePermit === handler) delete app.__oyiProductionVoicePermit;
  };
}

export function invalidateProductionVoicePermit(discardSession = false) {
  const app=nativeApp();
  try { app?.dispatchEvent(new Event("oyi:production-voice-invalidate")); } catch {}
  try { app?.webkit?.messageHandlers?.oyiProductionVoiceInvalidate?.postMessage(discardSession ? "logout" : null); } catch {}
}

export function hasProductionVoiceHost() {
  return Boolean(nativeApp()?.webkit?.messageHandlers?.oyiProductionVoiceReady);
}

/** Explicit ordinary logout only. Stop native first, then attempt exact
 * durable generation revocation with the in-memory login. Never persist or
 * export a bearer, even if offline; only a future narrow receipt can retry.
 */
export function revokeProductionVoiceBeforeLogout(bearer: string): Promise<boolean> | null {
  if (!hasProductionVoiceHost() || !bearer) return null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout>;
  const budget = new Promise<false>(resolve => {
    timeout = setTimeout(() => { controller.abort(); resolve(false); }, 2_000);
  });
  const request = (async () => {
    const response = await fetch(BASE + "/auth/logout", {
      method:"POST", redirect:"error", cache:"no-store", credentials:"omit", signal:controller.signal,
      headers:{Authorization:`Bearer ${bearer}`,"Content-Type":"application/json"},body:"{}",
    });
    if (!response.ok) return false;
    const row = await response.json();
    return row?.ok === true && row?.voiceRevoked === true;
  })().catch(() => false);
  return Promise.race([request,budget]).finally(() => clearTimeout(timeout));
}
