// src/services/aiService.ts
import API from "./api";
import type { ConversationProgressEvent } from "./conversationProgress";
import { oyiService, type OyiActiveWorkflow, type OyiAwareness } from "./oyiService";

export type AiAction =
  | {
      type: "device.command";
      deviceId: string;
      command: Record<string, any>;
    }
  | {
      type: "open.panel";
      panel: string;
      deviceId?: string;
    }
  | {
      type: "visitor.create";
      payload: {
        name?: string;
        phone?: string;
        purpose?: string;
        expires_hours?: number;
        navigation_mode?: "code" | "link";
      };
    };

export type AiChatResponse = {
  message?: string;
  reply: string;

  intent?: string;
  understood?: string;
  execution?: Record<string, any>;
  display_mode?: "conversation" | "list" | "detail" | "audit" | "report" | "awareness";
  confidence?: number;

  panel?: string | null;
  deviceId?: string;

  actions?: AiAction[];
  tools?: Array<Record<string, any>>;
  confirmations?: Array<Record<string, any>>;
  cards?: Array<Record<string, any>>;
  sources?: Array<Record<string, any>>;
  suggested_actions?: Array<Record<string, any>>;
  awareness?: OyiAwareness;
  context?: Record<string, any>;
  thread_id?: string;
  active_workflow?: OyiActiveWorkflow | null;
  warnings?: string[];
  persistence_saved?: boolean;
  resolved_turn?: Record<string, any>;
  presentation_policy?: Record<string, any>;
  safe_mode?: boolean;
  approvalRequired?: boolean;
  executionSummary?: string;
  executionHistory?: Array<Record<string, any>>;
  provider?: string | null;
  providerEventId?: string | null;
  trustScore?: number | null;
  initiatorType?: string | null;
  approvedBy?: string | null;

  automation_suggestion?: Record<string, any>;
  requiresConfirmation?: boolean;
};

function normalize(resp: any): AiChatResponse {
  return {
    message: String(resp?.message || resp?.reply || "").trim(),
    reply: String(resp?.reply || resp?.message || "").trim() || "No response received.",

    intent: resp?.intent || "info",
    understood: resp?.understood ? String(resp.understood) : undefined,
    execution: resp?.execution && typeof resp.execution === "object" ? resp.execution : undefined,
    display_mode: resp?.display_mode,
    confidence:
      typeof resp?.confidence === "number"
        ? Math.max(0, Math.min(1, resp.confidence))
        : 0.6,

    panel: resp?.panel ?? null,
    deviceId: resp?.deviceId,

    actions: Array.isArray(resp?.actions) ? resp.actions : [],

    tools: Array.isArray(resp?.tools) ? resp.tools : [],
    confirmations: Array.isArray(resp?.confirmations) ? resp.confirmations : [],
    cards: Array.isArray(resp?.cards) ? resp.cards : [],
    sources: Array.isArray(resp?.sources) ? resp.sources : [],
    suggested_actions: Array.isArray(resp?.suggested_actions) ? resp.suggested_actions : Array.isArray(resp?.suggestedActions) ? resp.suggestedActions : [],
    awareness: resp?.awareness || undefined,
    context: resp?.context && typeof resp.context === "object" ? resp.context : undefined,
    thread_id: resp?.thread_id ? String(resp.thread_id) : undefined,
    active_workflow: resp?.active_workflow || undefined,
    warnings: Array.isArray(resp?.warnings) ? resp.warnings.map(String) : [],
    persistence_saved: typeof resp?.persistence_saved === "boolean" ? resp.persistence_saved : undefined,
    resolved_turn: resp?.resolved_turn && typeof resp.resolved_turn === "object" ? resp.resolved_turn : undefined,
    presentation_policy: resp?.presentation_policy && typeof resp.presentation_policy === "object" ? resp.presentation_policy : undefined,
    safe_mode: Boolean(resp?.safe_mode),
    approvalRequired: Boolean(resp?.approvalRequired),
    executionSummary: typeof resp?.executionSummary === "string" ? resp.executionSummary : undefined,
    executionHistory: Array.isArray(resp?.executionHistory) ? resp.executionHistory : undefined,
    provider: typeof resp?.provider === "string" ? resp.provider : null,
    providerEventId: typeof resp?.providerEventId === "string" ? resp.providerEventId : null,
    trustScore: typeof resp?.trustScore === "number" ? resp.trustScore : null,
    initiatorType: typeof resp?.initiatorType === "string" ? resp.initiatorType : null,
    approvedBy: typeof resp?.approvedBy === "string" ? resp.approvedBy : null,

    automation_suggestion: resp?.metadata?.requires_review===true&&resp?.metadata?.proposal?.surface==="consumer" ? resp.metadata : undefined,
    requiresConfirmation: Boolean(resp?.requiresConfirmation || resp?.approvalRequired || (Array.isArray(resp?.confirmations) && resp.confirmations.length)),
  };
}

export const aiService = {
  async chat(message: string, context?: Record<string, any>, onProgress?: (event: ConversationProgressEvent) => void): Promise<AiChatResponse> {
    try {
      const unified = await oyiService.chat({
        surface: (context?.surface as any) || "consumer",
        estate_id: context?.estate_id || context?.estateId || null,
        home_id: context?.home_id || context?.homeId || null,
        module: context?.module || null,
        role: context?.role || null,
        thread_id: context?.thread_id || context?.threadId || null,
        workflow_id: context?.workflow_id || context?.workflowId || context?.active_workflow?.workflow_id || null,
        active_workflow: context?.active_workflow || null,
        ...(context?.device_id ? { device_id: context.device_id } : {}),
        ...(context?.device_name ? { device_name: context.device_name } : {}),
        ...(context?.room_id ? { room_id: context.room_id } : {}),
        ...(context?.room_name ? { room_name: context.room_name } : {}),
        ...(context?.control_profile ? { control_profile: context.control_profile } : {}),
        ...(context?.primary_state ? { primary_state: context.primary_state } : {}),
        ...(context?.health_status ? { health_status: context.health_status } : {}),
        ...(context?.supported_controls ? { supported_controls: context.supported_controls } : {}),
        ...(context?.channel_definitions ? { channel_definitions: context.channel_definitions } : {}),
        ...(context?.memory_summary ? { memory_summary: context.memory_summary } : {}),
        ...(context?.relationships ? { relationships: context.relationships } : {}),
        ...(context?.predictive_findings ? { predictive_findings: context.predictive_findings } : {}),
        ...(context?.recent_executions ? { recent_executions: context.recent_executions } : {}),
        ...(context?.active_scenes ? { active_scenes: context.active_scenes } : {}),
        ...(context?.active_automations ? { active_automations: context.active_automations } : {}),
        ...(context?.active_intelligence_context ? { active_intelligence_context: context.active_intelligence_context } : {}),
        ...(context?.conversation_context ? { conversation_context: context.conversation_context } : {}),
        ...(context?.operational_object ? { operational_object: context.operational_object } : {}),
        ...(context?.target ? { target: context.target } : {}),
        ...(context?.page_launch_context ? { page_launch_context: context.page_launch_context } : {}),
        ...(context?.selected_ui_object ? { selected_ui_object: context.selected_ui_object } : {}),
        ...(context?.current_turn_hints ? { current_turn_hints: context.current_turn_hints } : {}),
        ...(context?.authorised_scope ? { authorised_scope: context.authorised_scope } : {}),
        ...(context?.intent_hint ? { intent_hint: context.intent_hint } : {}),
        ...(context?.operation_class_hint ? { operation_class_hint: context.operation_class_hint } : {}),
        ...(context?.scope_mode_hint ? { scope_mode_hint: context.scope_mode_hint } : {}),
        context: { ...(context?.ois_context || context || {}), timezone: context?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || null },
        message,
      }, onProgress);
      return normalize({ ...unified, reply: unified.reply || unified.message });
    } catch (err) {
      console.warn("aiService.chat error:", err);
      if (onProgress) throw err;
      return {
        reply: "I couldn't reach Oyi right now.",
        intent: "error",
        confidence: 0,
      };
    }
  },

  async confirm(ledgerId: string) {
    const res = await API.post(`/ai/confirmations/${ledgerId}/confirm`);
    return res.data;
  },

  async cancel(ledgerId: string) {
    const res = await API.post(`/ai/confirmations/${ledgerId}/cancel`);
    return res.data;
  },
};
