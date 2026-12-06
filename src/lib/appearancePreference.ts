import type {AppearancePreference} from "@/services/systemPreferencesService";
// Feature gate remains off for public releases until light-theme acceptance.
export function appearancePreviewEnabled():boolean {
  return process.env.NEXT_PUBLIC_OYI_APPEARANCE_PREVIEW === "1";
}
export function resolveAppearance(preference:AppearancePreference|undefined, devicePrefersLight:boolean, enabled:boolean):"dark"|"light" {
  return enabled && (preference==="light" || (preference==="system" && devicePrefersLight)) ? "light":"dark";
}
