"use client";
import useAuth from "@/hooks/useAuth";
import {useSystemPreferences} from "@/store/useSystemPreferences";
import type {TemperatureUnit} from "@/lib/temperaturePresentation";
export function useTemperatureUnit(): TemperatureUnit {
  const {user}=useAuth();
  return useSystemPreferences(s=>s.owner===String(user?.id||"")&&s.status==="ready"&&s.preferences?.temperature_unit==="fahrenheit"?"fahrenheit":"celsius");
}
