"use client";

import {useEffect, useRef, useState} from "react";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import {useSessionStore} from "@/store/useSessionStore";
import {bindProductionVoicePermit, hasProductionVoiceHost, invalidateProductionVoicePermit} from "@/services/nativeProductionVoicePermit";

export default function ProductionVoiceContextBridge() {
  if (process.env.NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT !== "true") return null;
  return <NativeScope/>;
}

function NativeScope() {
  const {ready,token,user}=useAuth();
  const context=useActiveContext();
  const [nativeEpoch,setNativeEpoch]=useState(0);
  const scopeToken=useRef<{token:string;key:string;paused:boolean}|null>(null);

  useEffect(() => {
    const pause = () => {
      if (scopeToken.current) scopeToken.current.paused=true;
      invalidateProductionVoicePermit();
    };
    const attach = () => setNativeEpoch(count=>count+1);
    window.addEventListener("oyi:context-switch-start",pause);
    window.addEventListener("oyi:production-voice-host-ready",attach);
    return () => {
      window.removeEventListener("oyi:context-switch-start",pause);
      window.removeEventListener("oyi:production-voice-host-ready",attach);
    };
  }, []);

  useEffect(() => {
    if (!hasProductionVoiceHost()) return;
    if (scopeToken.current && scopeToken.current.token!==token) {
      invalidateProductionVoicePermit();
      scopeToken.current=null;
    }
    if (!ready || !token || !user?.id || !context.ready || !context.estate_id || !context.home_id) {
      if (scopeToken.current) invalidateProductionVoicePermit();
      return;
    }
    const {estate_id:estateId,home_id:homeId}=context;
    const key=JSON.stringify([user.id,estateId,homeId]);
    if (scopeToken.current?.key !== undefined && scopeToken.current.key!==key) {
      scopeToken.current.paused=true;
      invalidateProductionVoicePermit();
      return;
    }
    if (scopeToken.current?.paused) return;
    scopeToken.current={token,key,paused:false};
    return bindProductionVoicePermit(() => useSessionStore.getState().token,
      {actorId:String(user.id),estateId,homeId});
  }, [ready,token,user?.id,context.ready,context.estate_id,context.home_id,nativeEpoch]);
  return null;
}
