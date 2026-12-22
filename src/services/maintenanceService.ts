// src/services/maintenanceService.ts
import API from "./api";

export type MaintenanceStatus = "open" | "in_progress" | "resolved" | "assigned" | "accepted" | "completed" | "verified" | "closed" | "cancelled" | "blocked" | "overdue";

export type MaintenanceTicket = {
  id: string;
  title: string;
  description?: string | null;
  category?: string | null;
  priority?: string | null;
  status: MaintenanceStatus;
  created_at?: string;
  updated_at?: string;
  scheduled_at?: string|null;
  scheduled_end_at?: string|null;
  appointment_status?: string|null;
  home_id?: string | null;
  estate_id?: string;
  room_id?: string | null;
};

export type MaintenanceDetail = { communication?: unknown; request: MaintenanceTicket & { communication?: unknown; room?: {id:string;name:string}|null; assigned: boolean; technician?: {id:string;display_name:string|null;avatar_url:string|null;role:string;specialization:string|null;verified:boolean}|null; accepted_at?: string|null; completed_at?: string|null; verified_at?: string|null; closed_at?: string|null; cancelled_at?: string|null; completion_summary?: string|null; evidence_count: number; verified_by_resident: boolean; resident_rating?:number|null; resident_feedback?:string|null }; items: Array<{id:string;action:string;from_status:string|null;to_status:string|null;created_at:string}> };

function pickError(err: any, fallback: string) {
  const status = Number(err?.response?.status || 0);
  const message = String(err?.response?.data?.error || err?.response?.data?.message || err?.message || "").trim();
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have access to this maintenance operation.";
  if (status === 404) return "That maintenance request is no longer available.";
  if (/supabase|postgres|database|relation|column|schema|jwt|sql/i.test(message)) return fallback;
  return message && message.length < 180 ? message : fallback;
}

export const maintenanceService = {
  async openCommunicationThread(id:string, scope:{home_id:string;estate_id:string},signal:AbortSignal):Promise<unknown> {
    const res=await API.post(`/maintenance/${encodeURIComponent(id)}/communication/thread`,undefined,{params:scope,signal});
    return res.data;
  },
  async respondAppointment(id:string,scope:{home_id:string;estate_id?:string|null},payload:{decision:"confirm"|"reschedule";scheduled_at:string;scheduled_end_at:string;expected_updated_at:string;reason?:string}):Promise<{ok?:boolean;error?:string;timeline_recorded?:boolean}>{
    try {const res=await API.post(`/maintenance/${encodeURIComponent(id)}/appointment`,payload,{params:scope});return res.data;}
    catch(err:any){return {error:pickError(err,"Unable to save appointment response")};}
  },
  async uploadMedia(id:string,scope:{home_id:string;estate_id?:string|null},file:File):Promise<{id:string}|{error:string}> {
    try {
      if(file.size>5*1024*1024 || !["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type))return {error:"Choose a JPEG, PNG, WebP or PDF up to 5 MB."};
      const content=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]||"");reader.onerror=()=>reject(new Error("Unable to read file"));reader.readAsDataURL(file);});
      const res=await API.post(`/maintenance/${encodeURIComponent(id)}/media`,{mime_type:file.type,content_base64:content},{params:scope});
      return typeof res.data?.id==="string"?{id:res.data.id}:{error:"Upload confirmation unavailable."};
    }catch(err:any){return {error:pickError(err,"Unable to upload attachment")};}
  },
  async listMedia(id:string,scope:{home_id:string;estate_id?:string|null}):Promise<{items:Array<{id:string;kind:string;url:string;expires_in:number}>}|{error:string}> {
    try {const res=await API.get(`/maintenance/${encodeURIComponent(id)}/media`,{params:scope});return {items:Array.isArray(res.data?.items)?res.data.items:[]};}catch(err:any){return {error:pickError(err,"Unable to retrieve evidence")};}
  },

  async review(id:string,scope:{home_id:string;estate_id?:string|null},payload:{decision:"resolved"|"unresolved";rating?:number;feedback?:string}):Promise<{ok?:boolean;status?:MaintenanceStatus;timeline_recorded?:boolean;error?:string}>{
    try {const res=await API.post(`/maintenance/${encodeURIComponent(id)}/review`,payload,{params:scope});return res.data;}catch(err:any){return {error:pickError(err,"Unable to save maintenance review")};}
  },
  async detail(id:string, scope:{home_id:string;estate_id?:string|null}):Promise<MaintenanceDetail|{error:string}> {
    try { const res=await API.get(`/maintenance/${encodeURIComponent(id)}`,{params:scope}); return res.data as MaintenanceDetail; }
    catch(err:any){return {error:pickError(err,"Unable to load request details")};}
  },
  /**
   * GET /maintenance?status=open
   * backend returns: { requests: [...] }
   */
  async listMyTickets(params?: { status?: string; homeId?: string; estate_id?: string | null }) {
    try {
      const res = await API.get("/maintenance", {
        params: {
          ...(params?.status ? { status: params.status } : {}),
          ...(params?.homeId ? { home_id: params.homeId } : {}),
          ...(params?.estate_id ? { estate_id: params.estate_id } : {}),
        },
      });
      return (res.data?.requests || []) as MaintenanceTicket[];
    } catch (err: any) {
      return { error: pickError(err, "Failed to load maintenance") } as any;
    }
  },

  /**
   * POST /maintenance
   * backend returns: { request: {...} }
   */
  async createTicket(payload: {
    home_id?: string;
    room_id?: string;
    title: string;
    description?: string;
    category?: string;
    priority?: string;
  }) {
    try {
      const res = await API.post("/maintenance", payload);
      return res.data?.request as MaintenanceTicket;
    } catch (err: any) {
      return { error: pickError(err, "Failed to create request") } as any;
    }
  },

  // aliases (optional)
  listMyMaintenance(params?: { status?: string; homeId?: string; estate_id?: string | null }) {
    return this.listMyTickets(params);
  },

  createMaintenance(payload: {
    home_id?: string;
    room_id?: string;
    title: string;
    description?: string;
    category?: string;
    priority?: string;
  }) {
    return this.createTicket(payload);
  },
};

export default maintenanceService;
