"use client";
import {useEffect} from "react";
import useAuth from "@/hooks/useAuth";
import {useSystemPreferences} from "@/store/useSystemPreferences";
import {appearancePreviewEnabled,resolveAppearance} from "@/lib/appearancePreference";
export default function AppearanceBridge(){
  const {user}=useAuth();
  const appearance=useSystemPreferences(s=>s.owner===String(user?.id||"")&&s.status==="ready"?s.preferences?.appearance:undefined);
  useEffect(()=>{
    const media=window.matchMedia("(prefers-color-scheme: light)");
    const root=document.documentElement;
    const apply=()=>{const theme=resolveAppearance(appearance,media.matches,appearancePreviewEnabled());root.dataset.oyiAppearance=theme;root.style.colorScheme=theme;};
    apply();
    media.addEventListener("change",apply);
    return ()=>{media.removeEventListener("change",apply);delete root.dataset.oyiAppearance;root.style.removeProperty("color-scheme");};
  },[appearance]);
  return null;
}
