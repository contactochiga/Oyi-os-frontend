import API from "./api";
export type AppearancePreference = "dark" | "light" | "system";
export type SystemPreferences = { appearance?: AppearancePreference; voice_enabled: boolean; language: "device" | "en"; measurement_units: "metric" | "imperial"; temperature_unit: "celsius" | "fahrenheit" };
export const systemPreferencesService = {
  async get(): Promise<SystemPreferences> { return (await API.get("/me/preferences")).data.preferences; },
  async update(patch: Partial<SystemPreferences>): Promise<SystemPreferences> { return (await API.patch("/me/preferences", patch)).data.preferences; },
};
