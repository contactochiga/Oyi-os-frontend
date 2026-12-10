import type {AppearancePreference} from "@/services/systemPreferencesService";
// Appearance is a standard Consumer capability, independent of deployment flags.
export function resolveAppearance(preference:AppearancePreference|undefined, devicePrefersLight:boolean):"dark"|"light" {
  return preference==="light" || (preference==="system" && devicePrefersLight) ? "light":"dark";
}
