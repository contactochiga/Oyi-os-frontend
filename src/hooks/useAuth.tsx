"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteCookie } from "@/lib/auth";
import { useSessionStore, type SessionUser } from "@/store/useSessionStore";
import { useSystemPreferences } from "@/store/useSystemPreferences";
import API, { setApiAuthToken } from "@/services/api";
import { clearOyiWatchSession, syncOyiWatchSession } from "@/services/watchSyncService";
import { clearLocalCallFailures } from "@/oyi/pilotCallPresentation";
import { clearOnboardingTourTemporaryState } from "@/services/onboardingTour";

import { bindPrivateVoicePermit, invalidatePrivateNativeVoiceOnSignOut } from "@/services/nativeVoicePermit";

type AuthContextType = {
  user: SessionUser | null;
  token: string | null;
  setSession: (token: string, user?: SessionUser | null) => void;
  logout: () => void;
  ready: boolean;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function pickUserFromContext(payload: any) {
  return (
    payload?.user ||
    payload?.profile ||
    payload?.me ||
    payload?.resident ||
    payload?.account ||
    null
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { token, user, setSession, hydrate, clear } = useSessionStore();
  const [ready, setReady] = useState(false);

  // hydrate once
  useEffect(() => {
    (async () => {
      try {
        await hydrate();
      } finally {
        setReady(true);
      }
    })();
  }, [hydrate]);

  useEffect(() => {
    if (ready && (!token || !user?.id)) {
      try { clearLocalCallFailures(window.localStorage); } catch {}
    }
  }, [ready, token, user?.id]);

  // ✅ ALWAYS attach auth header in one place
  useEffect(() => {
    setApiAuthToken(token);
  }, [token]);

  useEffect(() => {
    if (!token || !user) return;
    void syncOyiWatchSession(token, user).catch(() => {
      // Watch sync is opportunistic; login/session restore must never fail because a watch is absent.
    });
  }, [token, user]);

  useEffect(() => {
    const owner = ready && token && user?.id ? String(user.id) : null;
    void useSystemPreferences.getState().load(owner);
    return () => { void useSystemPreferences.getState().load(null); };
  }, [ready, token, user?.id]);

  // ✅ refresh context on boot (fix iOS “no estate linked / no home selected”)
  useEffect(() => {
    if (!token) return;

    let cancelled = false;

    (async () => {
      try {
        const res = await API.get("/me/context");
        const payload = (res as any)?.data?.data ?? (res as any)?.data ?? null;
        if (cancelled || !payload) return;

        const estate = payload?.estate ?? null;
        const home = payload?.home ?? null;

        const u = pickUserFromContext(payload);

        const mergedUser = {
          ...(user || {}),
          ...(u || {}),
          id: (u as any)?.id ?? user?.id,
          email: (u as any)?.email ?? user?.email,
          full_name: (u as any)?.full_name ?? (user as any)?.full_name,
          username: (u as any)?.username ?? (u as any)?.full_name ?? (user as any)?.username ?? user?.full_name,
          phone: (u as any)?.phone ?? (user as any)?.phone,
          avatar_url: (u as any)?.avatar_url ?? (user as any)?.avatar_url,
          profile_image_url: (u as any)?.profile_image_url ?? (user as any)?.profile_image_url,
          estate_id: (u as any)?.estate_id ?? estate?.id ?? payload?.estate_id ?? user?.estate_id,
          estate_name: (u as any)?.estate_name ?? estate?.name ?? user?.estate_name,
          home_id: (u as any)?.home_id ?? home?.id ?? payload?.home_id ?? user?.home_id,
          unit_id: (u as any)?.unit_id ?? payload?.unit_id ?? user?.unit_id,
          unit_name: (u as any)?.unit_name ?? home?.name ?? payload?.unit_name ?? user?.unit_name,
          onboarding_complete:
            payload?.onboarding_complete === true ||
            (u as any)?.onboarding_complete === true ||
            user?.onboarding_complete === true,
        };

        setSession(token, mergedUser as any);

        // keep legacy keys too
        if (typeof window !== "undefined") {
          if (estate?.id) localStorage.setItem("ochiga_estate", String(estate.id));
          if (home?.id) localStorage.setItem("ochiga_home", String(home.id));
        }
      } catch {
        // ignore
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!ready || !token || !user?.id) return;
    const unbind = bindPrivateVoicePermit(() => useSessionStore.getState().token);
    return () => {
      unbind?.();
      if (useSessionStore.getState().user?.id !== user.id) invalidatePrivateNativeVoiceOnSignOut();
    };
  }, [ready, token, user?.id]);

  function logout() {
    invalidatePrivateNativeVoiceOnSignOut();
    try { clearLocalCallFailures(window.localStorage); } catch {}
    void clearOyiWatchSession().catch(() => {
      // Watch session clearing is best-effort; local logout must still complete.
    });
    deleteCookie("oyi_consumer_token");
    setApiAuthToken(null);
    clear();
    clearOnboardingTourTemporaryState();
    if (typeof window !== "undefined") {
      [
        "oyi_estate_id",
        "estate_id",
        "ochiga_estate",
        "oyi_home_id",
        "home_id",
        "ochiga_home",
        // Defensive cleanup for any browser that still has these from a
        // since-removed, never-current code path -- api.ts no longer
        // reads them, but clearing them here removes the garbage outright
        // rather than leaving it to linger indefinitely.
        "oyi_active_estate_id",
        "oyi_active_home_id",
        "oyi_active_context_key",
      ].forEach((key) => window.localStorage.removeItem(key));
    }
    router.replace("/");
  }

  const value = useMemo<AuthContextType>(
    () => ({ user, token, setSession, logout, ready }),
    [user, token, setSession, ready]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
