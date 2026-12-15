"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import API from "@/services/api";
import useAuth from "@/hooks/useAuth";
import { useSessionStore } from "@/store/useSessionStore";

type EstateContext = {
  id: string;
  name: string;
};

type HomeContext = {
  id: string;
  name?: string | null;
  block?: string | null;
  unit?: string | null;
  electricity_meter?: string | null;
  water_meter?: string | null;
  internet_id?: string | null;
  gate_code?: string | null;
};

export type AvailableHomeContext = {
  estate_id: string;
  estate_name?: string | null;
  home_id: string;
  home_name?: string | null;
  block?: string | null;
  unit?: string | null;
  electricity_meter?: string | null;
  water_meter?: string | null;
  internet_id?: string | null;
  gate_code?: string | null;
  is_active?: boolean;
};

export type ActiveContextState = {
  estate: EstateContext | null;
  home: HomeContext | null;
  estate_id: string | null;
  home_id: string | null;
  available_contexts: AvailableHomeContext[];
};

type ResolvedContext = {
  estate_id?: string | null;
  home_id?: string | null;
  estate?: EstateContext | null;
  home?: HomeContext | null;
  available_estates?: EstateContext[];
  available_homes?: Array<{ id: string; name?: string | null; block?: string | null; unit?: string | null; estate_id: string; electricity_meter?: string | null; water_meter?: string | null; internet_id?: string | null; gate_code?: string | null }>;
};

function contextHomeName(ctx: AvailableHomeContext) {
  return (
    String(ctx.home_name || "").trim() ||
    [ctx.block, ctx.unit].map((part) => String(part || "").trim()).filter(Boolean).join(" / ") ||
    "Home"
  );
}

function rememberContext(ctx: AvailableHomeContext) {
  if (typeof window === "undefined") return;
  if (ctx.estate_id) {
    window.localStorage.setItem("oyi_estate_id", String(ctx.estate_id));
    window.localStorage.setItem("estate_id", String(ctx.estate_id));
    window.localStorage.setItem("ochiga_estate", String(ctx.estate_id));
  }
  if (ctx.home_id) {
    window.localStorage.setItem("oyi_home_id", String(ctx.home_id));
    window.localStorage.setItem("home_id", String(ctx.home_id));
    window.localStorage.setItem("ochiga_home", String(ctx.home_id));
  }
}

function applyRememberedContext(state: ActiveContextState): ActiveContextState {
  if (typeof window === "undefined" || !state.available_contexts.length) return state;
  const rememberedHome = window.localStorage.getItem("oyi_home_id") || window.localStorage.getItem("home_id") || window.localStorage.getItem("ochiga_home");
  const rememberedEstate = window.localStorage.getItem("oyi_estate_id") || window.localStorage.getItem("estate_id") || window.localStorage.getItem("ochiga_estate");
  const selected = state.available_contexts.find((ctx) => {
    const homeMatch = rememberedHome ? String(ctx.home_id) === String(rememberedHome) : true;
    const estateMatch = rememberedEstate ? String(ctx.estate_id) === String(rememberedEstate) : true;
    return homeMatch && estateMatch;
  });
  if (!selected) return state;
  return {
    ...state,
    estate: selected.estate_id ? { id: String(selected.estate_id), name: selected.estate_name || state.estate?.name || "Estate" } : state.estate,
    home: selected.home_id
      ? {
          id: String(selected.home_id),
          name: contextHomeName(selected),
          block: selected.block || null,
          unit: selected.unit || null,
          electricity_meter: selected.electricity_meter || null,
          water_meter: selected.water_meter || null,
          internet_id: selected.internet_id || null,
          gate_code: selected.gate_code || null,
        }
      : state.home,
    estate_id: selected.estate_id || state.estate_id,
    home_id: selected.home_id || state.home_id,
    available_contexts: state.available_contexts.map((ctx) => ({
      ...ctx,
      is_active: String(ctx.home_id) === String(selected.home_id) && String(ctx.estate_id) === String(selected.estate_id),
    })),
  };
}

function readSwitchingFlag() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem("oyi_context_switching") === "1";
}

function setSwitchingFlag(value: boolean) {
  if (typeof window === "undefined") return;
  if (value) window.localStorage.setItem("oyi_context_switching", "1");
  else window.localStorage.removeItem("oyi_context_switching");
  window.dispatchEvent(new CustomEvent(value ? "oyi:context-switch-start" : "oyi:context-switch-end"));
}

function emptyState(): ActiveContextState {
  return {
    estate: null,
    home: null,
    estate_id: null,
    home_id: null,
    available_contexts: [],
  };
}

const CONTEXT_CACHE_TTL_MS = 15_000;
const CONTEXT_RETRY_BASE_MS = 1_500;
const CONTEXT_RETRY_MAX_MS = 30_000;

let sharedOwner = "";
let sharedGeneration = 0;
function sessionOwner() {
  const {token,user}=useSessionStore.getState();
  return token && user?.id ? JSON.stringify([user.id,token]) : "";
}
function resetSharedContext(owner: string) {
  sharedOwner=owner; sharedGeneration++;
  sharedContext=null; sharedContextLoadedAt=0; sharedContextRequest=null;
  sharedContextFailureCount=0; sharedContextRetryAfter=0;
}
function currentOwner(owner: string, generation: number) {
  return Boolean(owner && owner===sessionOwner() && owner===sharedOwner && generation===sharedGeneration);
}
function accessDenied(error: any) {
  return [401,403].includes(Number(error?.response?.status || 0));
}

let sharedContext: ActiveContextState | null = null;
let sharedContextLoadedAt = 0;
let sharedContextRequest: Promise<ActiveContextState> | null = null;
let sharedContextFailureCount = 0;
let sharedContextRetryAfter = 0;

function hasResolvedContext(state: ActiveContextState | null) {
  return Boolean(state?.estate_id && state?.home_id);
}

function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

async function fetchResolvedContextState(target?: AvailableHomeContext): Promise<ActiveContextState> {
  let resolved: ResolvedContext;
  try {
    const res = await API.get("/me/context/resolved", { params: { surface: "consumer", ...(target ? { estate_id: target.estate_id, home_id: target.home_id } : {}) } });
    const payload = (res as any)?.data?.data ?? (res as any)?.data ?? {};
    resolved = (payload?.context || payload) as ResolvedContext;
  } catch (error: any) {
    // Preserve compatibility only for genuinely older backends; do not turn network failures into a second request.
    if (target || Number(error?.response?.status || 0) !== 404) throw error;
    const legacy = await API.get("/me/context");
    const payload = (legacy as any)?.data?.data ?? (legacy as any)?.data ?? {};
    resolved = {
      estate: payload?.estate ?? null,
      home: payload?.home ?? null,
      estate_id: payload?.estate_id ?? payload?.estate?.id ?? null,
      home_id: payload?.home_id ?? payload?.home?.id ?? null,
      available_homes: Array.isArray(payload?.available_contexts) ? payload.available_contexts.map((home: any) => ({ id: home.home_id, name: home.home_name, block: home.block, unit: home.unit, estate_id: home.estate_id, electricity_meter: home.electricity_meter, water_meter: home.water_meter, internet_id: home.internet_id, gate_code: home.gate_code })) : [],
      available_estates: [],
    };
  }

  const state: ActiveContextState = {
    estate: resolved?.estate ?? null,
    home: resolved?.home ?? null,
    estate_id: resolved?.estate_id ?? resolved?.estate?.id ?? null,
    home_id: resolved?.home_id ?? resolved?.home?.id ?? null,
    available_contexts: Array.isArray(resolved?.available_homes) ? resolved.available_homes.map((home) => ({
      estate_id: home.estate_id,
      estate_name: resolved.available_estates?.find((estate) => estate.id === home.estate_id)?.name || null,
      home_id: home.id,
      home_name: home.name || null,
      block: home.block || null,
      unit: home.unit || null,
      electricity_meter: home.electricity_meter || null,
      water_meter: home.water_meter || null,
      internet_id: home.internet_id || null,
      gate_code: home.gate_code || null,
      is_active: home.id === resolved.home_id,
    })) : [],
  };
  return target ? state : applyRememberedContext(state);
}

async function loadSharedContext(owner: string, force = false): Promise<ActiveContextState> {
  if (!owner || owner!==sessionOwner()) throw new Error("context_session_changed");
  if (sharedOwner!==owner) resetSharedContext(owner);
  const generation=sharedGeneration;
  const now = Date.now();
  if (!force && sharedContext && now - sharedContextLoadedAt < CONTEXT_CACHE_TTL_MS) {
    return sharedContext;
  }
  if (!force && isOffline()) {
    if (sharedContext) return sharedContext;
    throw new Error("offline");
  }
  if (!force && sharedContextRetryAfter > now) {
    if (sharedContext) return sharedContext;
    throw new Error("context_retry_suppressed");
  }
  if (!sharedContextRequest) {
    sharedContextRequest = fetchResolvedContextState()
      .then((state) => {
        if (!currentOwner(owner,generation)) throw new Error("context_session_changed");
        sharedContext = state;
        sharedContextLoadedAt = Date.now();
        sharedContextFailureCount = 0;
        sharedContextRetryAfter = 0;
        return state;
      })
      .catch((error) => {
        if (!currentOwner(owner,generation)) throw error;
        if (accessDenied(error)) { sharedContext=null; sharedContextLoadedAt=0; }
        sharedContextFailureCount += 1;
        sharedContextRetryAfter = Date.now() + Math.min(CONTEXT_RETRY_MAX_MS, CONTEXT_RETRY_BASE_MS * 2 ** Math.min(sharedContextFailureCount, 6));
        throw error;
      })
      .finally(() => {
        if (currentOwner(owner,generation)) sharedContextRequest = null;
      });
  }
  return sharedContextRequest;
}

export default function useActiveContext() {
  const { token, user } = useAuth();
  const owner=token && user?.id ? JSON.stringify([user.id,token]) : "";
  const [snapshot,setSnapshot]=useState<{owner:string;state:ActiveContextState}>({owner:"",state:emptyState()});
  const context=snapshot.owner===owner&&owner?snapshot.state:emptyState();
  const [loading, setLoading] = useState(false);
  const [revalidating,setRevalidating]=useState(false);
  const [selecting, setSelecting] = useState(false);
  const [externalSwitching, setExternalSwitching] = useState(false);
  const snapshotRef=useRef(snapshot);
  snapshotRef.current=snapshot;
  const sequence=useRef(0);

  const refresh = useCallback(async () => {
    if(owner && owner===sessionOwner() && sharedOwner===owner && sharedContext && snapshotRef.current.owner===owner && snapshotRef.current.state===sharedContext && Date.now()-sharedContextLoadedAt<CONTEXT_CACHE_TTL_MS && !readSwitchingFlag())return;
    const request=++sequence.current;
    if (sharedOwner!==owner && owner===sessionOwner()) resetSharedContext(owner);
    if (!owner || owner!==sessionOwner()) {
      setSnapshot({owner:"",state:emptyState()});setLoading(false);setRevalidating(false);
      return;
    }
    if (readSwitchingFlag()) {setLoading(false);setRevalidating(false);return;}
    const background=snapshotRef.current.owner===owner && hasResolvedContext(snapshotRef.current.state);
    setLoading(!background);setRevalidating(background);
    const generation=sharedGeneration;
    try {
      const nextState = await loadSharedContext(owner);
      if(request===sequence.current&&currentOwner(owner,generation))setSnapshot({owner,state:nextState});
    } catch (error) {
      if(request===sequence.current&&currentOwner(owner,generation)){
        setSnapshot({owner,state:!accessDenied(error)&&hasResolvedContext(sharedContext)?sharedContext as ActiveContextState:emptyState()});
      }
    } finally {
      if(request===sequence.current){setLoading(false);setRevalidating(false);}
    }
  }, [owner]);

  useEffect(() => {
    void refresh();
  }, [refresh, user?.estate_id, user?.home_id]);

  const selectContext = useCallback(
    async (next: AvailableHomeContext, _options?: { requireBackendConfirmation?: boolean }) => {
      if (!owner || owner!==sessionOwner()) return {ok:false,error:"context_session_changed"};
      if (!next?.home_id || !next.estate_id) return { ok: false, error: "home_context_missing" };
      if (readSwitchingFlag()) return { ok: false, error: "context_switch_in_progress" };
      ++sequence.current;
      setSelecting(true);
      setSwitchingFlag(true);
      try {
        // Drain the previous read before issuing the selection; never reuse it as confirmation.
        if (sharedContextRequest) await sharedContextRequest.catch(() => undefined);
        if(owner!==sessionOwner())throw new Error("context_session_changed");
        const response = await API.post("/me/context/select", { home_id: next.home_id, estate_id: next.estate_id });
        const selected = response.data?.data ?? response.data;
        if (selected?.ok !== true || selected.home_id !== next.home_id || selected.estate_id !== next.estate_id) throw new Error("context_selection_mismatch");
        const verified = await fetchResolvedContextState(next);
        if (verified.home_id !== next.home_id || verified.estate_id !== next.estate_id) throw new Error("context_verification_mismatch");
        if(owner!==sessionOwner())throw new Error("context_session_changed");
        resetSharedContext(owner);
        rememberContext(next);
        sharedContext = verified;
        sharedContextLoadedAt = Date.now();
        sharedContextFailureCount = 0;
        sharedContextRetryAfter = 0;
        setSnapshot({owner,state:verified});
        if (typeof window !== "undefined") window.dispatchEvent(new Event("oyi:context-changed"));
        return { ok: true };
      } catch (err: any) {
        if(owner===sessionOwner()){resetSharedContext(owner);setSnapshot({owner,state:emptyState()});}
        return { ok: false, error: err?.response?.data?.error || err?.message || "context_select_failed" };
      } finally {
        setSelecting(false);
        setSwitchingFlag(false);
      }
    },
    [owner],
  );

  useEffect(() => {
    const handler = () => {
      setExternalSwitching(readSwitchingFlag());
      void refresh();
    };
    const switchStart = () => {++sequence.current;setExternalSwitching(true);setSnapshot({owner,state:emptyState()});setLoading(false);setRevalidating(false);};
    const switchEnd = () => {setExternalSwitching(false);void refresh();};
    const visible=()=>{if(document.visibilityState==="visible"&&!isOffline())handler();};

    if (typeof window !== "undefined") {
      window.addEventListener("oyi:context-changed", handler);
      window.addEventListener("oyi:context-switch-start", switchStart);
      window.addEventListener("oyi:context-switch-end", switchEnd);
      window.addEventListener("focus", visible);
      window.addEventListener("online", visible);
      document.addEventListener("visibilitychange",visible);
    }

    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("oyi:context-changed", handler);
        window.removeEventListener("oyi:context-switch-start", switchStart);
        window.removeEventListener("oyi:context-switch-end", switchEnd);
        window.removeEventListener("focus", visible);
        window.removeEventListener("online", visible);
        document.removeEventListener("visibilitychange",visible);
      }
    };
  }, [refresh,owner]);

  const switching = selecting || externalSwitching || readSwitchingFlag();
  const contextKey = useMemo(() => `${context.estate_id || ""}:${context.home_id || ""}`, [context.estate_id, context.home_id]);
  const ready = Boolean(token && context.estate_id && context.home_id && !loading && !switching);

  return {
    ...context,
    loading,
    revalidating,
    selecting,
    switching,
    ready,
    contextKey,
    refresh,
    selectContext,
  };
}
