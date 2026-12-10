"use client";
import useAuth from "@/hooks/useAuth";
import {useSystemPreferences} from "@/store/useSystemPreferences";
import type {MeasurementUnit} from "@/lib/measurementPresentation";
export function useMeasurementUnit():MeasurementUnit {
 const {user}=useAuth();
 return useSystemPreferences(s=>s.owner===String(user?.id||"")&&s.status==="ready"&&s.preferences?.measurement_units==="imperial"?"imperial":"metric");
}
