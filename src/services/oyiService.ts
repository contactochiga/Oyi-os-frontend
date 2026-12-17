import API from "./api";
import { readConversationStream, type ConversationProgressEvent, type ConversationEnvelope } from "./conversationProgress";

export type OyiSurface = "consumer" | "facility" | "office" | "watch" | "edge";
export type OyiSeverity = "normal" | "info" | "attention" | "warning" | "critical";
export type OisContext = {
  actor_id: string;
  surface: OyiSurface;
  estate_id: string | null;
  home_id: string | null;
  module: string | null;
  role: string;
  permissions: string[];
  resolved_at: string;
};
export type OyiTarget = {
  target_type: "workflow" | "prediction" | "incident" | "maintenance" | "visitor" | "device" | "device_channel" | "camera" | "infrastructure" | "wallet" | "service" | "community" | "message" | "handover" | "none";
  target_id?: string | null;
  infrastructure_source?: "devices" | "cameras" | "edge" | "utilities" | "providers";
  open_as: "drawer" | "page" | "queue" | "attention" | "none";
  action?: "inspect" | "approve" | "assign" | "acknowledge" | "verify" | "resolve" | "escalate" | "control" | "pay" | "message";
  camera_scope?: "facility" | "home" | "office" | "unknown";
  home_id?: string | null;
};

export type OperationalObjectType =
  | "estate"
  | "building"
  | "floor"
  | "home"
  | "room"
  | "zone"
  | "device"
  | "device_channel"
  | "visitor"
  | "access_pass"
  | "maintenance_request"
  | "wallet"
  | "transaction"
  | "service_account"
  | "infrastructure_asset"
  | "provider"
  | "camera"
  | "meter"
  | "scene"
  | "automation"
  | "message_thread"
  | "community_post"
  | "notification"
  | "operational_incident"
  | "operational_event"
  | "twin_node";

export type TruthState =
  | "confirmed"
  | "observed"
  | "inferred"
  | "predicted"
  | "pending_confirmation"
  | "unavailable"
  | "unsupported"
  | "permission_restricted";

export type OperationalObject = {
  object_type: OperationalObjectType;
  canonical_id: string;
  label: string;
  estate_id: string | null;
  building_id: string | null;
  home_id: string | null;
  room_id: string | null;
  parent_id: string | null;
  source_module: string | null;
  capabilities: string[];
  current_state: string | null;
  health: string | null;
  permissions: string[];
  relationships: Record<string, any>;
  evidence_references: string[];
  metadata: Record<string, any>;
  freshness: string | null;
};

export type CanonicalTruth = {
  title: string;
  body: string;
  truth_state: TruthState;
  severity: OyiSeverity;
  source_event: string | null;
  confidence: number | null;
  object: OperationalObject | null;
  occurred_at: string | null;
  freshness: string | null;
  recommended_actions: Array<Record<string, any>>;
  active_execution: Record<string, any> | null;
  target: OyiTarget | null;
  technical_details: Record<string, any> | null;
};

export type OyiAwareness = {
  headline: string;
  summary?: string;
  body?: string;
  severity: OyiSeverity;
  recommended_action?: string;
  destination: string;
  cards?: Array<Record<string, any>>;
  sources?: Array<Record<string, any>>;
  suggested_actions?: Array<Record<string, any>>;
  awareness_score?: number;
  score?: number;
  generated_at?: string;
};

export type OyiChatRequest = {
  surface: OyiSurface;
  estate_id?: string | null;
  home_id?: string | null;
  module?: string | null;
  role?: string | null;
  message: string;
  thread_id?: string | null;
  workflow_id?: string | null;
  active_workflow?: OyiActiveWorkflow | null;
  context?: Partial<OisContext> | null;
  device_id?: string | null;
  device_name?: string | null;
  room_id?: string | null;
  room_name?: string | null;
  control_profile?: string | null;
  primary_state?: string | null;
  health_status?: string | null;
  supported_controls?: string[] | null;
  channel_definitions?: Array<Record<string, any>> | null;
  memory_summary?: Record<string, any> | null;
  relationships?: Record<string, any> | null;
  predictive_findings?: Array<Record<string, any>> | null;
  recent_executions?: Array<Record<string, any>> | null;
  active_scenes?: Array<Record<string, any>> | null;
  active_automations?: Array<Record<string, any>> | null;
  active_intelligence_context?: Record<string, any> | null;
  conversation_context?: Record<string, any> | null;
  operational_object?: Partial<OperationalObject> | null;
  target?: OyiTarget | null;
  page_launch_context?: Record<string, any> | null;
  selected_ui_object?: Record<string, any> | null;
  current_turn_hints?: Record<string, any> | null;
  authorised_scope?: Record<string, any> | null;
  intent_hint?: string | null;
  operation_class_hint?: "read" | "report" | "recommend" | "execute" | "mutation" | string | null;
  scope_mode_hint?: "exact_target" | "home_scope" | "room_scope" | "building_scope" | "explicit_broad_scope" | string | null;
};

export type OyiChatResponse = {
  ok?: boolean;
  message: string;
  reply?: string;
  intent?: string;
  understood?: string;
  execution?: Record<string, any>;
  display_mode?: "conversation" | "list" | "detail" | "audit" | "report" | "awareness";
  cards?: Array<Record<string, any>>;
  sources?: Array<Record<string, any>>;
  suggested_actions?: Array<Record<string, any>>;
  awareness?: OyiAwareness;
  thread_id?: string;
  active_workflow?: OyiActiveWorkflow | null;
  warnings?: string[];
  persistence_saved?: boolean;
  resolved_turn?: Record<string, any>;
  presentation_policy?: Record<string, any>;
  truth?: CanonicalTruth;
  operational_object?: OperationalObject | null;
  context?: {
    surface: OyiSurface;
    estate_id: string | null;
    home_id: string | null;
    module: string | null;
    context_source: string;
    warnings: string[];
  };
  confirmations?: Array<Record<string, any>>;
  approvalRequired?: boolean;
  requiresConfirmation?: boolean;
};

export type OyiThread = {
  id: string;
  surface: OyiSurface;
  estate_id?: string | null;
  home_id?: string | null;
  module?: string | null;
  title?: string | null;
  preview?: string | null;
  message_count?: number;
  started_at?: string;
  last_intent?: string | null;
  last_scope?: string | null;
  last_operational_object?: { type: string; id: string; label: string | null } | null;
  created_at?: string;
  updated_at?: string;
  active_workflow?: OyiActiveWorkflow | null;
  metadata?: Record<string, any>;
};

export type OyiThreadMessage = {
  id: string;
  thread_id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  cards?: Array<Record<string, any>>;
  sources?: Array<Record<string, any>>;
  suggested_actions?: Array<Record<string, any>>;
  metadata?: Record<string, any>;
  created_at?: string;
};

const threadListInFlight = new Map<string, Promise<{ ok?: boolean; threads?: OyiThread[] }>>();

export type OyiActiveWorkflow = {
  workflow_id: string;
  action_id?: string | null;
  status?: string | null;
  capability_key?: string | null;
  missing_input?: string | null;
  target_id?: string | null;
  target_label?: string | null;
  target_channel_code?: string | null;
  channel_label?: string | null;
  requested_state?: string | null;
};

const TERMINAL_OYI_WORKFLOW_STATUSES = new Set([
  "answered",
  "completed",
  "failed",
  "cancelled",
  "expired",
  "superseded",
  "empty",
  "unavailable",
  "unsupported",
  "permission_restricted",
]);

export function normalizeOyiActiveWorkflow(value: unknown): OyiActiveWorkflow | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, any>;
  const nested = source.workflow && typeof source.workflow === "object" ? source.workflow as Record<string, any> : null;
  const workflowId = String(source.workflow_id || source.workflowId || nested?.workflow_id || nested?.workflowId || "").trim();
  if (!workflowId) return null;
  return {
    workflow_id: workflowId,
    action_id: source.action_id || source.actionId || nested?.action_id || nested?.actionId || null,
    status: source.status || source.workflow_status || nested?.status || nested?.workflow_status || null,
    capability_key: source.capability_key || source.capabilityKey || nested?.capability_key || nested?.capabilityKey || null,
    missing_input: source.missing_input || source.missingInput || nested?.missing_input || nested?.missingInput || null,
    target_id: source.target_id || source.targetId || nested?.target_id || nested?.targetId || null,
    target_label: source.target_label || source.targetLabel || nested?.target_label || nested?.targetLabel || null,
    target_channel_code: source.target_channel_code || source.channel_code || source.channelCode || nested?.target_channel_code || nested?.channel_code || nested?.channelCode || null,
    channel_label: source.channel_label || source.channelLabel || nested?.channel_label || nested?.channelLabel || null,
    requested_state: source.requested_state || source.requestedState || nested?.requested_state || nested?.requestedState || null,
  };
}

export function isTerminalOyiWorkflowStatus(status?: string | null) {
  return TERMINAL_OYI_WORKFLOW_STATUSES.has(String(status || "").toLowerCase());
}

export function isActiveOyiWorkflow(value: unknown): value is OyiActiveWorkflow {
  const workflow = normalizeOyiActiveWorkflow(value);
  return Boolean(workflow && !isTerminalOyiWorkflowStatus(workflow.status));
}

export const oyiService = {
  async homeSuggestions(input: {estate_id:string;home_id:string}) {
    const res=await API.get("/oyi/home/suggestions",{params:{surface:"consumer",...input}});
    return res.data as {ok:boolean;scope?:{actor_id:string;estate_id:string;home_id:string};status?:"available"|"partial"|"unavailable";suggestions?:Array<{id:string;domain:string;label:string;description?:string;device_kind?:string;target?:OyiTarget & {estate_id:string};prompt:string;urgency:string;expires_at:string}>};
  },
  async awareness(input: { surface?: OyiSurface; estate_id?: string | null; home_id?: string | null; context?: OisContext | null }) {
    const res = await API.get("/oyi/awareness", { params: { surface: input.surface, estate_id: input.context?.estate_id || input.estate_id, home_id: input.context?.home_id || input.home_id } });
    return res.data as OyiAwareness & { ok?: boolean };
  },

  async chat(input: OyiChatRequest, onProgress?: (event: ConversationProgressEvent) => void) {
    const payload = {
      message: input.message,
      surface: input.surface,
      estate_id: input.context?.estate_id || input.estate_id || null,
      home_id: input.context?.home_id || input.home_id || null,
      module: input.module || input.context?.module || null,
      role: input.role || null,
      thread_id: input.thread_id || null,
      workflow_id: input.workflow_id || input.active_workflow?.workflow_id || null,
      context: input.context || null,
      device_id: input.device_id || null,
      device_name: input.device_name || null,
      room_id: input.room_id || null,
      room_name: input.room_name || null,
      control_profile: input.control_profile || null,
      primary_state: input.primary_state || null,
      health_status: input.health_status || null,
      supported_controls: input.supported_controls || null,
      channel_definitions: input.channel_definitions || null,
      memory_summary: input.memory_summary || null,
      relationships: input.relationships || null,
      predictive_findings: input.predictive_findings || null,
      recent_executions: input.recent_executions || null,
      active_scenes: input.active_scenes || null,
      active_automations: input.active_automations || null,
      active_intelligence_context: input.active_intelligence_context || (input.context as any)?.active_intelligence_context || null,
      conversation_context: input.active_workflow
        ? { ...(input.conversation_context || {}), active_workflow: input.active_workflow }
        : input.conversation_context || null,
      operational_object: input.operational_object || null,
      target: input.target || null,
      page_launch_context: input.page_launch_context || null,
      selected_ui_object: input.selected_ui_object || null,
      current_turn_hints: input.current_turn_hints || null,
      authorised_scope: input.authorised_scope || null,
      intent_hint: input.intent_hint || null,
      operation_class_hint: input.operation_class_hint || null,
      scope_mode_hint: input.scope_mode_hint || null,
    };
    let envelope: ConversationEnvelope;
    // Diagnostic preview only: choose the transport before dispatch. Never retry a turn.
    const compareStream = typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("oyi_chat_transport") === "stream";
    if (compareStream && onProgress && typeof ReadableStream !== "undefined" && typeof TextDecoder !== "undefined" && typeof fetch === "function") {
      // Axios fetch adapter preserves existing auth, scope and request interceptors.
      // Never retry a POST after dispatch, including on a disconnected stream.
      const res = await API.post("/oyi/runtime/conversation", payload, {
        adapter: "fetch", responseType: "stream", headers: { Accept: "application/x-ndjson" },
      });
      if (!res.data || typeof res.data.getReader !== "function") throw new Error("Conversation response unavailable");
      if (String(res.headers["content-type"] || "").includes("application/x-ndjson")) {
        envelope = await readConversationStream(res.data, onProgress);
      } else {
        // Compatibility with deployed backends returning JSON to this same request.
        envelope = await new Response(res.data).json();
      }
    } else {
      const res = await API.post("/oyi/runtime/conversation", payload);
      envelope = res.data;
    }
    if (!envelope?.ok || !envelope.response) throw new Error("Conversation response unavailable");
    const runtime = envelope.response;
    const activeWorkflow = normalizeOyiActiveWorkflow(runtime.active_workflow || runtime.execution?.workflow || runtime.execution);
    return {
      ok: Boolean(envelope.ok),
      message: runtime.message || runtime.reply || "",
      reply: runtime.reply || runtime.message || "",
      intent: runtime.intent,
      understood: runtime.understood,
      execution: runtime.execution,
      display_mode: runtime.display_mode,
      cards: Array.isArray(runtime.cards) ? runtime.cards : [],
      sources: Array.isArray(runtime.sources) ? runtime.sources : [],
      suggested_actions: Array.isArray(runtime.suggested_actions) ? runtime.suggested_actions : [],
      awareness: runtime.awareness,
      thread_id: runtime.thread_id,
      active_workflow: activeWorkflow,
      warnings: Array.isArray(runtime.warnings) ? runtime.warnings : [],
      persistence_saved: typeof runtime.persistence_saved === "boolean" ? runtime.persistence_saved : undefined,
      resolved_turn: runtime.resolved_turn && typeof runtime.resolved_turn === "object" ? runtime.resolved_turn : undefined,
      presentation_policy: runtime.presentation_policy && typeof runtime.presentation_policy === "object" ? runtime.presentation_policy : undefined,
      truth: runtime.truth || undefined,
      operational_object: runtime.operational_object || null,
      context: runtime.context || undefined,
      confirmations: Array.isArray(runtime.confirmations) ? runtime.confirmations : [],
      approvalRequired: Boolean(runtime.approvalRequired),
      requiresConfirmation: Boolean(runtime.requiresConfirmation),
    } as OyiChatResponse;
  },

  async listThreads(input: { surface?: OyiSurface; estate_id?: string | null; home_id?: string | null; limit?: number; context?: OisContext | null }) {
    const estateId = input.context?.estate_id || input.estate_id || "";
    const homeId = input.context?.home_id || input.home_id || "";
    const key = `${input.surface || "default"}:${estateId || "account"}:${homeId || "all"}:${input.limit || "default"}`;
    const existing = threadListInFlight.get(key);
    if (existing) return existing;
    const request = API.get("/oyi/threads", {
      params: { surface: input.surface, estate_id: estateId, home_id: homeId, limit: input.limit },
    })
      .then((res) => res.data as { ok?: boolean; threads?: OyiThread[] })
      .finally(() => {
        threadListInFlight.delete(key);
      });
    threadListInFlight.set(key, request);
    return request;
  },

  async getThreadMessages(threadId: string) {
    const res = await API.get(`/oyi/threads/${encodeURIComponent(threadId)}/messages`);
    return res.data as { ok?: boolean; thread?: OyiThread; messages?: OyiThreadMessage[] };
  },
};
