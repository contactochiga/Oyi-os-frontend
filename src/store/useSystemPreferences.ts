import { create } from "zustand";
import { systemPreferencesService, type SystemPreferences } from "@/services/systemPreferencesService";
type State = { owner: string | null; preferences: SystemPreferences | null; status: "idle" | "loading" | "ready" | "error"; saving: boolean; error: string; load: (owner: string | null) => Promise<void>; updateVoice: (owner: string, enabled: boolean) => Promise<void>; updateTemperature: (owner: string, unit: SystemPreferences["temperature_unit"]) => Promise<void>; updateMeasurement: (owner: string, unit: SystemPreferences["measurement_units"]) => Promise<void>; updateAppearance: (owner: string, appearance: NonNullable<SystemPreferences["appearance"]>) => Promise<void> };
let epoch = 0;
export const useSystemPreferences = create<State>((set,get) => ({
  owner: null, preferences: null, status: "idle", saving: false, error: "",
  async load(owner) {
    const id = ++epoch;
    set({owner, preferences:null,status:owner?"loading":"idle",saving:false,error:""});
    if (!owner) return;
    try { const preferences=await systemPreferencesService.get(); if(id===epoch) { if(typeof preferences?.voice_enabled!=="boolean") throw new Error("Invalid preferences response"); set({preferences,status:"ready"}); } }
    catch { if(id===epoch) set({status:"error",error:"System preferences unavailable. Try again."}); }
  },
  async updateAppearance(owner, appearance) {
    if(get().owner!==owner || get().status!=="ready" || get().saving) return;
    const id=epoch; set({saving:true,error:""});
    try { const preferences=await systemPreferencesService.update({appearance}); if(id===epoch) { if(preferences?.appearance!==appearance || typeof preferences.voice_enabled!=="boolean") throw new Error("Preference not confirmed"); set({preferences}); } }
    catch { if(id===epoch) set({error:"Appearance preference could not be confirmed. Reload preferences before retrying.",status:"error",preferences:null}); }
    finally { if(id===epoch) set({saving:false}); }
  },
  async updateMeasurement(owner, unit) {
    if(get().owner!==owner || get().status!=="ready" || get().saving) return;
    const id=epoch; set({saving:true,error:""});
    try { const preferences=await systemPreferencesService.update({measurement_units:unit}); if(id===epoch) { if(preferences?.measurement_units!==unit || typeof preferences.voice_enabled!=="boolean") throw new Error("Preference not confirmed"); set({preferences}); } }
    catch { if(id===epoch) set({error:"Measurement preference could not be confirmed. Reload preferences before retrying.",status:"error",preferences:null}); }
    finally { if(id===epoch) set({saving:false}); }
  },
  async updateTemperature(owner, unit) {
    if(get().owner!==owner || get().status!=="ready" || get().saving) return;
    const id=epoch; set({saving:true,error:""});
    try { const preferences=await systemPreferencesService.update({temperature_unit:unit}); if(id===epoch) { if(preferences?.temperature_unit!==unit || typeof preferences.voice_enabled!=="boolean") throw new Error("Preference not confirmed"); set({preferences}); } }
    catch { if(id===epoch) set({error:"Temperature preference could not be confirmed. Reload preferences before retrying.",status:"error",preferences:null}); }
    finally { if(id===epoch) set({saving:false}); }
  },
  async updateVoice(owner, enabled) {
    if(get().owner!==owner || get().status!=="ready" || get().saving) return;
    const id=epoch; set({saving:true,error:""});
    try { const preferences=await systemPreferencesService.update({voice_enabled:enabled}); if(id===epoch) { if(preferences?.voice_enabled!==enabled) throw new Error("Preference not confirmed"); set({preferences}); } }
    catch { if(id===epoch) set({error:"Voice preference could not be confirmed. Reload preferences before retrying.",status:"error",preferences:null}); }
    finally { if(id===epoch) set({saving:false}); }
  },
}));
