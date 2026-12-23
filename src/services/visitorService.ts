// src/services/visitorService.ts
import API from "./api";
import {validateVisitorCreateDraft} from "@/lib/visitorPass";

export type VisitorStatus =
  | "active"
  | "approved"
  | "denied"
  | "entered"
  | "exited"
  | string;

export type VisitorAccess = {
  id: string;
  estate_id: string;
  home_id: string;
  created_by: string;
  resident_id?: string | null;

  visitor_name: string;
  visitor_phone: string;
  purpose?: string | null;

  access_code: string | null;
  status: VisitorStatus;

  navigation_mode?: string | null;
  expires_at?: string | null;
  created_at: string;

  // optional if you later add
  qr_s3_url?: string | null;
};

export type VisitorTimelineEvent = {at:string; type:"created"|"approved"|"verified"|"entered"|"exited"|"denied"|"expired"|"expires"; note?:string};
export type SecurityDeskContact={id:string;name:string;can_message:boolean;can_call:boolean};
export type VisitorDetail = {visitor:VisitorAccess;timeline?:VisitorTimelineEvent[];timeline_complete?:boolean;link?:string|null;security_contact?:SecurityDeskContact|null;security_contacts?:SecurityDeskContact[]};

export type CreateVisitorPayload = {
  estate_id?: string;
  home_id?: string;
  name: string;
  phone: string;
  purpose?: string;
  navigation_mode?: "code" | "link";
  expires_hours?: number; // optional
};

export type CreateVisitorResponse = {
  ok: boolean;
  visitor: VisitorAccess;
  link?: string | null;
  code?: string | null;
  qr?: string | null;
};

function pickError(err: any, fallback: string) {
  const status = Number(err?.response?.status || 0);
  const message = String(err?.response?.data?.error || err?.response?.data?.message || err?.message || "").trim();
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have access to this visitor operation.";
  if (status === 404) return "That visitor record is no longer available.";
  if (/supabase|postgres|database|relation|column|schema|jwt|sql/i.test(message)) return fallback;
  return message && message.length < 180 ? message : fallback;
}

export const visitorService = {
  /**
   * POST /visitors
   * backend expects: { name, phone, purpose?, navigation_mode?, expires_hours? }
   * estate/home context comes from req.user (token)
   */
  async create(payload: CreateVisitorPayload) {
    const draft=validateVisitorCreateDraft(payload);
    if(!draft.ok)return {error:draft.error} as any;
    try {
      const res = await API.post("/visitors", {estate_id:payload.estate_id,home_id:payload.home_id,...draft.payload});
      return res.data as CreateVisitorResponse;
    } catch (err: any) {
      return { error: pickError(err, "Failed to create visitor") } as any;
    }
  },

  /**
   * GET /visitors/info/:id
   */
  async openSecurityThread(id:string,contactId:string,scope:{estate_id:string;home_id:string}) {
    const res=await API.post(`/visitors/${encodeURIComponent(id)}/security-thread`,{...scope,contact_id:contactId});
    return res.data;
  },

  async getInfo(id: string, options: {signal?:AbortSignal; strict?:boolean; scope?:{estate_id:string;home_id:string}} = {}) {
    try {
      const res = await API.get(`/visitors/info/${encodeURIComponent(id)}`, {signal:options.signal, timeout:15000, params:options.scope});
      return res.data as VisitorDetail;
    } catch (err: any) {
      if(options.strict) throw Object.assign(new Error(pickError(err,"Failed to load visitor info")), {status:err?.response?.status});
      return { error: pickError(err, "Failed to load visitor info") } as any;
    }
  },

  /**
   * OPTIONAL (only if you add backend route later)
   * GET /visitors/mine
   */
  async listMine(options: { strict?: boolean; scope?:{estate_id:string;home_id:string} } = {}) {
    try {
      const res = await API.get("/visitors/mine",{params:options.scope});
      // accept either { items: [] } or raw []
      const rows = res.data?.items || res.data;
      if (!Array.isArray(rows)) { if (options.strict) throw new Error("Visitor records unavailable."); return []; }
      return rows as VisitorAccess[];
    } catch (error) {
      if (options.strict) throw new Error(pickError(error, "Visitor records unavailable."));
      // If route doesn't exist yet, don't break UI
      return [] as VisitorAccess[];
    }
  },
};

export default visitorService;
