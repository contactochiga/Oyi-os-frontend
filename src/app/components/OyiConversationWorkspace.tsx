"use client";

import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Check, CircleDashed, Clock3, Copy, Menu, Plus, Search, ThumbsUp, Volume2, X, Home, Wallet, Bell, Building2, Activity, Lightbulb, ChevronDown, DoorOpen, Wrench, LayoutGrid, ShieldCheck, Users, Ellipsis, ChevronUp, Minimize2, Maximize2, AirVent, Fan, Tv, Plug, Lock, Cpu } from "lucide-react";

import useAuth from "@/hooks/useAuth";
import {MobileDrawer,MobileHeaderActions} from "./ConsumerMobileNavigation";
import {createResumeRevalidation,subscribeConsumerResume} from "@/lib/resumeRevalidation";
import { useSystemPreferences } from "@/store/useSystemPreferences";
import { suggestionExpiry, isSuggestionCurrent, isSuggestionInScope } from "@/lib/automationSuggestionReview";
import MessagesInboxButton from "@/app/components/MessagesInboxButton";
import UnreadBadge from "./UnreadBadge";
import OyiUserAvatar from "./OyiUserAvatar";
import OyiTaskExpression from "./OyiTaskExpression";
import OyiMobileReply from "./OyiMobileReply";
import ContextualDeviceCard, { contextualDeviceId } from "./ContextualDeviceCard";
import ConversationMaintenanceCard from "./ConversationMaintenanceCard";
import ConversationVisitorCard from "./ConversationVisitorCard";
import {readVisitorPassReference,conversationVisitorPresentation} from "@/lib/visitorPass";
import {readMaintenanceCard,readOperationalBlock,OyiOperationalBlock,OyiDetailLinkText} from "oyi-interaction";
import ConversationCommunityPost from "./community/ConversationCommunityPost";
import { canonicalProgressLabel } from "../../services/conversationProgress";
import { contextScopeKey, useNotificationStore } from "@/store/useNotificationStore";
import { ConsumerDesktopRail } from "./ConsumerDesktopRail";
import { consumerMoreModules } from "./ConsumerMoreMenu";
import useActiveContext, { type AvailableHomeContext } from "@/hooks/useActiveContext";
import { aiService, type AiChatResponse } from "@/services/aiService";
import { deriveConsumerOperationalObject, deriveConsumerTarget } from "@/services/operationalObjectContext";
import { isTerminalOyiWorkflowStatus, normalizeOyiActiveWorkflow, oyiService, type OyiActiveWorkflow, type OyiThread, type OyiThreadMessage } from "@/services/oyiService";
import { resolveConsumerOyiTarget } from "@/services/oyiTargetRegistry";
import { actionResultView, confirmationProposal, emptyResponseText, latestAssistantMessage, normalizeOyiThreads, orbStateForView, OYI_WORKING_TEXT, OyiActionResult, OyiConfirmation, OyiOrb, useOyiConnectivity, useOyiInteraction, useOyiLayout, useOyiReducedMotion, voiceSnapshotEvents, type OyiVoiceAdapter, OyiShell, OyiComposer, OyiCaption, OyiSuggestions, OyiHistory, OyiNotice, normalizeOyiSuggestions, oyiHistoryView } from "oyi-interaction";
import { OyiSpatialWorkspace, type OyiSpatialModel, type OyiWorkspaceAction } from "oyi-interaction";
import "oyi-interaction/styles.css";
import "./spatial-workspace-host.css";
import "../ai/oyi-reference.css";
import { createConsumerVoiceAdapter } from "@/oyi/consumerVoiceAdapter";
import { createConsumerSpeechOutput } from "@/oyi/consumerSpeechOutput";
import { createOyiLiveVoiceSession, OyiLiveVoiceHub, type OyiLiveVoiceSnapshot } from "oyi-interaction";
import { consumerMessageStateForAction, createConsumerSurfaceAdapter } from "@/oyi/consumerSurfaceAdapter";
import type { OyiTarget } from "@/services/oyiService";
import {
  operationalObjectFromActiveContext,
  clearPersistedActiveIntelligenceContext,
  readPersistedActiveIntelligenceContext,
  targetFromActiveContext,
  type ActiveIntelligenceContext,
  useActiveIntelligenceContextStore,
} from "@/store/useActiveIntelligenceContextStore";

type AiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  state?: "idle" | "preparing" | "informational" | "report_ready" | "recommendation" | "clarification_required" | "approval_required" | "executing" | "action_confirmed" | "action_failed" | "failed" | "denied" | "partial" | "unavailable";
  pending?: boolean;
  confirmations?: Array<Record<string, any>>;
  automation_suggestion?: Record<string, any>;
  cards?: Array<Record<string, any>>;
  sources?: Array<Record<string, any>>;
  suggested_actions?: Array<Record<string, any>>;
  warnings?: string[];
  persistence_saved?: boolean;
  resolved_turn?: Record<string, any>;
  presentation_policy?: Record<string, any>;
  navigation_route?: string | null;
  intent?: string;
  understood?: string;
  execution?: Record<string, any>;
  display_mode?: "conversation" | "list" | "detail" | "audit" | "report" | "awareness";
  executionSummary?: string;
  executionHistory?: Array<Record<string, any>>;
  approvalRequired?: boolean;
  trustScore?: number | null;
  initiatorType?: string | null;
  approvedBy?: string | null;
};

function routeForOyiDestination(destination?: Record<string, any> | null) {
  const key = String(destination?.key || "");
  const params = destination?.parameters && typeof destination.parameters === "object" ? destination.parameters as Record<string, any> : {};
  const routes: Record<string, string> = {
    "devices.module": "/devices",
    "visitors.module": "/visitors",
    "wallet.summary": "/wallet",
    "maintenance.module": "/maintenance",
    "scenes.module": "/scenes",
    "automations.module": "/scenes?tab=automations",
    "services.module": "/services",
    "community.module": "/community",
    "messages.module": "/messages",
    "rooms.module": "/rooms",
    "rooms.detail": "/room",
    "devices.detail": "/devices",
    "devices.channel": "/devices",
    "visitors.detail": "/visitors",
    "maintenance.detail": "/maintenance",
    "wallet.transaction": "/wallet",
    "scenes.detail": "/scenes",
    "automations.detail": "/scenes?tab=automations",
  };
  const route = routes[key];
  if (!route) return null;
  const entries = Object.entries(params).filter(([, value]) => value !== null && value !== undefined && String(value).trim());
  if (!entries.length) return route;
  const separator = route.includes("?") ? "&" : "?";
  return `${route}${separator}${entries.map(([paramKey, value]) => `${encodeURIComponent(paramKey)}=${encodeURIComponent(String(value))}`).join("&")}`;
}

function navigationRouteFromResponse(resp: AiChatResponse) {
  const policy = resp.presentation_policy && typeof resp.presentation_policy === "object" ? resp.presentation_policy : {};
  if (!policy.auto_navigation) return null;
  const turnDestination = resp.resolved_turn?.destination && typeof resp.resolved_turn.destination === "object"
    ? routeForOyiDestination(resp.resolved_turn.destination as Record<string, any>)
    : null;
  if (turnDestination && /^navigate_/.test(String(resp.resolved_turn?.operation || ""))) return turnDestination;
  return null;
}

type Suggestion = { device_kind?: string; target?: OyiTarget & {estate_id:string}; description?: string; domain?: string; urgency?: string; id?: string; expires_at?: string; label: string; prompt?: string; href?: string; tone?: "blue" | "green" | "amber" | "violet" };
type VoiceMode = "idle" | "recording" | "conversation";
type VoiceStatus = "Listening" | "Working" | "Speaking" | "Done" | "Failed";
type Conversation = {
  id: string;
  title: string;
  updatedAt: number;
  messages: AiMessage[];
  backendThreadId?: string | null;
  activeWorkflow?: OyiActiveWorkflow | null;
  preview?: string | null;
  messageCount?: number;
  scope?: string | null;
};
type ActiveConversationState = {
  threadId: string | null;
  status: "blank" | "loading_thread" | "active_thread" | "thread_error";
  source: "new" | "history" | "route" | "drawer";
  activeWorkflow?: OyiActiveWorkflow | null;
};
const SUPPORT_DISPLAY_MODES = new Set(["list", "detail", "audit", "report", "awareness"]);

function shouldRenderSupport(displayMode?: string) {
  return SUPPORT_DISPLAY_MODES.has(String(displayMode || "conversation"));
}


function contextualSuggestions(module: string, starter?: string | null): Suggestion[] {
  const first = starter ? [{ label: starter, prompt: starter, tone: "green" as const }] : [];
  if (module === "device") return [...first, { label: "Is this device working?", prompt: "Is this device working?", tone: "blue" }, { label: "What changed recently?", prompt: "What changed recently?", tone: "violet" }, { label: "Scenes or automations?", prompt: "Is it used by a scene or automation?", tone: "amber" }];
  if (module === "automations") return [...first, { label: "Why didn’t this run?", prompt: "Why didn’t this run?", tone: "amber" }, { label: "What happens next?", prompt: "What happens next?", tone: "blue" }, { label: "Show last run", prompt: "Show the last run.", tone: "green" }];
  if (module === "wallet") return [...first, { label: "Explain transaction", prompt: "Explain this transaction.", tone: "violet" }, { label: "Why did it fail?", prompt: "Why did it fail?", tone: "amber" }, { label: "Show receipt", prompt: "Show the receipt.", tone: "green" }];
  if (module === "maintenance") return [...first, { label: "What happened?", prompt: "What happened?", tone: "blue" }, { label: "Who owns this?", prompt: "Who owns this?", tone: "green" }, { label: "Is it overdue?", prompt: "Is it overdue?", tone: "amber" }];
  return first;
}

const USAGE_KEY = "oyi_ai_shortcut_usage_v1";
const CONVERSATIONS_KEY = "oyi_ai_conversations_v1";
const FEEDBACK_KEY = "oyi_ai_helpful_feedback_v1";

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isBroadHomeReadPrompt(message: string) {
  const lower = message.toLowerCase();
  if (/\b(this|selected|current)\b[\s\S]{0,20}\b(device|channel|switch|tv|remote|light|socket|plug)\b/i.test(lower)) return false;
  if (/\b(channel|gang|switch)\s*[123]\b/i.test(lower)) return false;
  if (/\b(show|list|which|what|check|find)\b[\s\S]{0,40}\b(offline|unavailable|down|failed)\b[\s\S]{0,30}\bdevices?\b/i.test(lower)) return true;
  if (/\bwhat(?:'s| is) happening\b[\s\S]{0,24}\b(home|house|apartment|unit)\b/i.test(lower)) return true;
  if (/\bwhat changed recently\b/i.test(lower)) return true;
  if (/\bwhat needs attention\b/i.test(lower)) return true;
  if (/\bis everything okay\b/i.test(lower)) return true;
  if (/\b(home|house|apartment|unit)\b[\s\S]{0,24}\b(report|summary|recent|changed|changes|offline|unavailable)\b/i.test(lower)) return true;
  return false;
}

function broadIntentHint(message: string) {
  const lower = message.toLowerCase();
  if (/offline|unavailable|down|failed/.test(lower) && /devices?/.test(lower)) return "device_availability_inventory";
  if (/what(?:'s| is) happening|needs attention/.test(lower) && /home|house|apartment|unit/.test(lower)) return "home_operational_summary";
  if (/changed|recent|activity|history/.test(lower)) return "recent_changes";
  if (/report|summary/.test(lower)) return "report";
  return "current_state";
}

function turnScopedAiContext(command: string, context: Record<string, any>) {
  if (!isBroadHomeReadPrompt(command)) return context;
  const conversationContext = { ...(context.conversation_context || {}) };
  return {
    ...context,
    module: context.module === "device" ? "dashboard" : context.module,
    room_id: null,
    device_id: null,
    operational_object: null,
    target: null,
    active_intelligence_context: null,
    intent_hint: broadIntentHint(command),
    operation_class_hint: "read",
    scope_mode_hint: "home_scope",
    page_launch_context: context.active_intelligence_context || null,
    selected_ui_object: null,
    current_turn_hints: {
      intent_hint: broadIntentHint(command),
      operation_class_hint: "read",
      scope_mode_hint: "home_scope",
      inherited_target_cleared: true,
    },
    authorised_scope: {
      estate_id: context.estate_id || null,
      home_id: context.home_id || null,
      surface: context.surface || "consumer",
    },
    conversation_context: {
      ...conversationContext,
      active_context: null,
      context_id: null,
      context_version: null,
      selected_subobject: null,
      visible_state: null,
      target_override_reason: "explicit_broad_home_read",
      intent_hint: broadIntentHint(command),
      operation_class_hint: "read",
      scope_mode_hint: "home_scope",
    },
  };
}

function activeWorkflowFromUnknown(value: unknown) {
  const workflow = normalizeOyiActiveWorkflow(value);
  if (!workflow || isTerminalOyiWorkflowStatus(workflow.status)) return null;
  return workflow;
}

function activeWorkflowFromThread(thread?: OyiThread | null) {
  const metadata = thread?.metadata && typeof thread.metadata === "object" ? thread.metadata as Record<string, any> : {};
  const conversationState = metadata.conversation_state && typeof metadata.conversation_state === "object" ? metadata.conversation_state as Record<string, any> : {};
  return activeWorkflowFromUnknown(thread?.active_workflow || metadata.active_workflow || conversationState.active_workflow || metadata.workflow);
}

function workflowFromChatResponse(resp: AiChatResponse) {
  const candidates: unknown[] = [
    resp.active_workflow,
    resp.execution?.workflow,
    resp.execution,
    ...(Array.isArray(resp.confirmations) ? resp.confirmations : []),
  ];
  for (const candidate of candidates) {
    const workflow = normalizeOyiActiveWorkflow(candidate);
    if (workflow) return workflow;
  }
  return null;
}

function isTerminalWorkflowIntent(command: string) {
  const lower = command.trim().toLowerCase();
  return /^(cancel|cancel it|never mind|don't do it|do not do it|no|nope)$/i.test(lower);
}

function replyFromResponse(resp: AiChatResponse) {
  const base = resp.message || resp.reply;
  return base || "";
}

function responseState(resp: AiChatResponse): AiMessage["state"] {
  const intent = String(resp.intent || "").toLowerCase();
  const operationClass = String((resp.context as any)?.request_contract?.operation_class || (resp.context as any)?.canonical_request_contract?.operation_class || "").toLowerCase();
  if (resp.confirmations?.length || resp.requiresConfirmation) return "approval_required";
  // Canonical action truth (execution.action) decides first: only a
  // verified ("confirmed") action is ever action_confirmed.
  const actionState = consumerMessageStateForAction(actionResultView(resp));
  if (actionState) return actionState;
  const results = Array.isArray(resp.execution?.results) ? resp.execution.results : [];
  if (results.some((result) => result?.status === "pending_confirmation")) return "approval_required";
  if (results.some((result) => result?.status === "denied")) return "denied";
  if (results.some((result) => result?.status === "failed")) return "action_failed";
  if ((resp.tools || []).some((tool) => tool.status === "denied")) return "denied";
  if ((resp.tools || []).some((tool) => tool.status === "failed")) return "action_failed";
  const executionStatus = String(resp.execution?.status || resp.execution?.final_status || "").toLowerCase();
  if (/failed|rejected|timed_out|mismatch/.test(executionStatus)) return "action_failed";
  if (/state_confirmed|action_confirmed/.test(executionStatus) && !/read_only/.test(executionStatus)) return "action_confirmed";
  // A legacy "executed" status means the command was dispatched, not that
  // the result was verified.
  if (/executed/.test(executionStatus)) return "partial";
  if (resp.display_mode === "report" || intent === "report") return "report_ready";
  if (/recommend/.test(intent)) return "recommendation";
  if (/clarification/.test(intent)) return "clarification_required";
  if (operationClass === "read" || operationClass === "report" || operationClass === "recommend" || executionStatus === "read_only") return "informational";
  return "informational";
}

function normalizedUiCopy(value: unknown) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function containsInternalConversationText(value: unknown) {
  return /\b(?:proximity\.(?:awareness\.checked|awareness_evaluated)|audit\.recorded|ai\.[a-z0-9_.-]+|oyi\.[a-z0-9_.-]+|tool\.(?:requested|executed)|response\.generated|command\.received)\b/i.test(String(value ?? ""));
}

function sanitizeVisitorReferenceCards(cards: Array<Record<string, any>>) {
  return cards.flatMap(card=>{
    if(card?.type!=="visitor_pass")return [card];
    const reference=readVisitorPassReference(card);
    // Keep only the opaque pass identity and selected scope, never a code or phone
    // in the local/restored conversation card state.
    return reference?[{type:"visitor_pass",version:1,...reference}]:[];
  });
}
function awarenessCards(resp: AiChatResponse) {
  const referenceOnly = sanitizeVisitorReferenceCards((Array.isArray(resp.cards) ? resp.cards : []).filter(card=>card?.type==="visitor_pass"));
  if (!["list", "detail", "audit", "report", "awareness"].includes(String(resp.display_mode || "conversation"))) return referenceOnly;
  const policy = (resp as any).presentation_policy && typeof (resp as any).presentation_policy === "object" ? (resp as any).presentation_policy : {};
  const suppressAwareness = Boolean(policy.suppress_equivalent_awareness) && String(policy.primary || "") === "table";
  const answerText = normalizedUiCopy(resp.message || resp.reply || "");
  const cards = sanitizeVisitorReferenceCards(Array.isArray(resp.cards) ? resp.cards : []).filter((card) => {
    if (containsInternalConversationText(JSON.stringify(card))) return false;
    const cardText = normalizedUiCopy(`${card?.title || ""} ${card?.summary || ""}`);
    return !cardText || !answerText || cardText !== answerText;
  });
  const awareness = resp.awareness;
  if (suppressAwareness) return cards;
  if (!awareness?.headline) return cards;
  const awarenessText = normalizedUiCopy(`${awareness.headline || ""} ${awareness.summary || awareness.body || ""}`);
  if (awarenessText && answerText && (awarenessText === answerText || answerText.includes(awarenessText))) return cards;
  const primaryCard = {
    type: awareness.severity === "normal" ? "normal" : "attention",
    title: awareness.headline,
    summary: awareness.summary || awareness.body || awareness.recommended_action || "Oyi ranked this as the current home state.",
    items: awareness.recommended_action
      ? [{ title: "Recommended action", status: awareness.recommended_action }]
      : [],
    score: awareness.awareness_score ?? awareness.score,
  };
  const remaining = cards.filter((card) => String(card?.title || "") !== awareness.headline);
  return [primaryCard, ...remaining];
}

function loadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    return JSON.parse(window.localStorage.getItem(key) || "") || fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function toTimestamp(value?: string | null) {
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) && time > 0 ? time : Date.now();
}

function restoredExecution(row: OyiThreadMessage): Record<string, any> | undefined {
  const metadata = row.metadata || {};
  if (metadata.execution && typeof metadata.execution === "object") return metadata.execution as Record<string, any>;
  // Persistence stores the canonical action/workflow beside the message
  // rather than as an execution object; rebuild the same shape the live
  // response used so restored truth matches the live turn.
  if (row.role !== "user" && metadata.action && typeof metadata.action === "object" && Object.keys(metadata.action).length) {
    return { action: metadata.action, workflow: metadata.workflow && typeof metadata.workflow === "object" && Object.keys(metadata.workflow).length ? metadata.workflow : null };
  }
  return undefined;
}

function messageFromThread(row: OyiThreadMessage): AiMessage {
  const metadata = row.metadata || {};
  const execution = restoredExecution(row);
  const cards = sanitizeVisitorReferenceCards(row.cards || []).filter((card) => !containsInternalConversationText(JSON.stringify(card)));
  const sources = (row.sources || []).filter((source) => !containsInternalConversationText(JSON.stringify(source)));
  return {
    id: row.id,
    role: row.role === "user" ? "user" : "assistant",
    content: row.content || "",
    state: row.role === "user" ? undefined : (consumerMessageStateForAction(actionResultView({ execution })) || (metadata.display_mode === "report" ? "report_ready" : "informational")),
    cards,
    sources,
    confirmations: row.role!=="user"&&Array.isArray(metadata.confirmations)?metadata.confirmations.filter((c:any)=>c&&typeof c.workflow_id==="string"&&typeof c.action_id==="string"):[],
    suggested_actions: row.suggested_actions || [],
    intent: typeof metadata.intent === "string" ? metadata.intent : undefined,
    understood: typeof metadata.understood === "string" ? metadata.understood : undefined,
    execution,
    display_mode: typeof metadata.display_mode === "string" ? metadata.display_mode as AiMessage["display_mode"] : "conversation",
    warnings: Array.isArray(metadata.warnings) ? metadata.warnings.map(String) : [],
    persistence_saved: typeof metadata.persistence_saved === "boolean" ? metadata.persistence_saved : undefined,
    resolved_turn: metadata.resolved_turn && typeof metadata.resolved_turn === "object" ? metadata.resolved_turn as Record<string, any> : undefined,
    presentation_policy: metadata.presentation_policy && typeof metadata.presentation_policy === "object" ? metadata.presentation_policy as Record<string, any> : undefined,
    navigation_route: metadata.resolved_turn && typeof metadata.resolved_turn === "object" && /^navigate_/.test(String((metadata.resolved_turn as Record<string, any>).operation || ""))
      ? routeForOyiDestination((metadata.resolved_turn as Record<string, any>).destination as Record<string, any>)
      : null,
  };
}

// Restore labels only from the immediately preceding assistant's exact
// clarification choice. Never infer names from arbitrary IDs or other turns.
function restoreChoiceLabels(messages: AiMessage[]): AiMessage[] {
  return messages.map((message,index)=>{
    if(message.role!=="user"||index===0)return message;
    const previous=messages[index-1];
    if(previous.role!=="assistant")return message;
    const matches=(previous.suggested_actions||[]).filter(choice=>
      (choice.action_type||choice.type)==="clarification_choice" &&
      typeof choice.value==="string" && choice.value===message.content.trim() &&
      typeof choice.label==="string" && choice.label.trim() &&
      !containsInternalConversationText(choice.label));
    if(matches.length!==1)return message;
    return {...message,content:matches[0].label.trim()};
  });
}

function formatSnapshotTime(timestamp: number) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Time unavailable";
  const date = new Date(timestamp);
  const now = new Date();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 24 * 60 * 60 * 1000;
  if (timestamp >= startToday) return `Today, ${time}`;
  if (timestamp >= startYesterday) return `Yesterday, ${time}`;
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return date.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function ConversationTable({ card }: { card: Record<string, any> }) {
  const columns = Array.isArray(card.columns) ? card.columns.filter((column) => column?.key && column?.label) : [];
  const rows = Array.isArray(card.rows) ? card.rows : [];
  const snapshot = card.snapshot && typeof card.snapshot === "object" ? card.snapshot : null;
  const snapshotLabel = snapshot?.snapshot_generated_at
    ? `Snapshot from ${formatSnapshotTime(Date.parse(String(snapshot.snapshot_generated_at)))}`
    : null;
  if (!columns.length || !rows.length) return null;
  return (
    <div className="mt-2 overflow-x-auto rounded-2xl border border-[var(--ois-line-60)]">
      {card.title || snapshotLabel ? (
        <div className="border-b border-[var(--ois-line-60)] bg-[var(--ois-wash-35)] px-3 py-2">
          {card.title ? <div className="text-xs font-semibold text-[color:var(--ois-ink-700)]">{card.title}</div> : null}
          {snapshotLabel ? <div className="mt-0.5 text-[10px] text-[color:var(--ois-ink-380)]">{snapshotLabel}</div> : null}
        </div>
      ) : null}
      <table className="min-w-full border-separate border-spacing-0 text-left text-[11px] leading-4">
        <thead className="bg-[var(--ois-wash-45)] text-[color:var(--ois-ink-450)]">
          <tr>
            {columns.map((column: any) => (
              <th key={String(column.key)} className="whitespace-nowrap px-3 py-2 font-medium">{String(column.label)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 20).map((row: any, rowIndex: number) => (
            <tr key={row.event_id || row.device_id || rowIndex} className="border-t border-[var(--ois-line-50)]">
              {columns.map((column: any) => (
                <td key={`${rowIndex}-${String(column.key)}`} className="max-w-[220px] border-t border-[var(--ois-line-45)] px-3 py-2 align-top text-[color:var(--ois-ink-680)]">
                  <span className="break-words">{row?.[column.key] === null || row?.[column.key] === undefined || row?.[column.key] === "" ? "—" : String(row[column.key])}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StructuredCards({ cards, onTarget, estateId,homeId,live,ready }: { cards?: Array<Record<string, any>>; onTarget: (target: OyiTarget | null | undefined) => boolean; estateId: string | null;homeId:string|null;live:boolean;ready:boolean }) {
  const visibleCards = (cards || []).filter((card) => !["capability", "capability_registry"].includes(String(card?.type || "")));
  if (!visibleCards.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {visibleCards.slice(0, 3).map((card, index) => {
        if(card.type === "visitor_pass"){const reference=readVisitorPassReference(card);return reference?<ConversationVisitorCard key={reference.visitor_id+":"+index} reference={reference} estateId={estateId} homeId={homeId} ready={ready}/>:null;}
        if(card.type === "maintenance_request"){const parsed=readMaintenanceCard(card);return parsed?<ConversationMaintenanceCard key={parsed.request_id+":"+index} card={parsed} estateId={estateId} homeId={homeId} live={live} ready={ready}/>:null;}
        const block=readOperationalBlock(card);if(block)return <OyiOperationalBlock key={card.type+":"+index} block={block}/>;
        if(card.type === "community_post") return <ConversationCommunityPost key={`${estateId}:${card.post_id}:${index}`} card={card} estateId={estateId}/>;
        const items = Array.isArray(card.items) ? card.items : [];
        const isTable = String(card.type || "") === "table";
        return (
          <div key={`${card.type || card.title || "card"}-${index}`} className={isTable ? "min-w-0 w-full" : "rounded-[18px] border border-[var(--ois-line-70)] bg-black/18 p-3"}>
            {!isTable ? <div className="text-[11px] uppercase tracking-[0.16em] text-sky-100/46">{card.type ? String(card.type).replace(/_/g, " ") : "Summary"}</div> : null}
            {!isTable ? <div className="mt-1 text-[13px] font-semibold text-[color:var(--ois-ink-900)]">{card.title || "Home update"}</div> : null}
            {!isTable && card.summary ? <div className="mt-1 text-xs leading-5 text-[color:var(--ois-ink-520)]">{String(card.summary)}</div> : null}
            {isTable ? <ConversationTable card={card} /> : null}
            {!isTable && items.length ? (
              <div className="mt-2 grid gap-1.5">
                {items.slice(0, 6).map((item: any, itemIndex: number) => (
                  <button key={itemIndex} type="button" onClick={() => onTarget(item.target || card.target)} className="flex w-full items-start justify-between gap-3 rounded-xl bg-[var(--ois-wash-35)] px-2.5 py-2 text-left text-xs">
                    <span className="min-w-0 break-words text-[color:var(--ois-ink-580)]">{item.title || item.label || item.subtitle || "Item"}</span>
                    <span className="max-w-[48%] shrink-0 break-words text-right text-[color:var(--ois-ink-820)]">{item.value !== undefined ? String(item.value) : item.status || item.subtitle || ""}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function OperatingStatus({ execution }: { intent?: string; understood?: string; execution?: Record<string, any> }) {
  // The canonical action card owns action truth when it is present.
  if (actionResultView({ execution })) return null;
  const results = Array.isArray(execution?.results) ? execution.results : [];
  const first = results[0] || {};
  const rawStatus = String(first.status || "").replace(/_/g, " ");
  if (!rawStatus) return null;
  const status = /denied/.test(rawStatus)
    ? "Action not available"
    : /failed|error/.test(rawStatus)
      ? "Action could not be completed"
      : /confirmation|pending/.test(rawStatus)
        ? "Confirmation needed"
        : /executed|success/.test(rawStatus)
          ? "Command sent · not verified"
          : "Action update";
  const tone =
    /denied|failed|error/.test(status)
      ? "border-rose-300/15 bg-rose-400/[0.055] text-rose-50/80"
      : /confirmation|pending/.test(status)
        ? "border-amber-300/16 bg-amber-400/[0.06] text-amber-50/82"
        : "border-sky-300/14 bg-sky-400/[0.055] text-sky-50/82";
  return (
    <div className={`mt-3 rounded-[18px] border p-3 ${tone}`}>
      <div className="text-[10px] font-medium uppercase tracking-[0.16em] opacity-75">
        {status}
      </div>
      {first.summary || first.error ? <div className="mt-1 text-xs leading-5 opacity-90">{String(first.summary || first.error)}</div> : null}
    </div>
  );
}

function terminalActionStatus(status: string) {
  return /confirmed|failed|cancelled|unobservable|timed_out|provider_rejected|superseded/.test(status);
}

function ReviewCard({ workflow }: { workflow?: Record<string, any> | null }) {
  if (!workflow || typeof workflow !== "object") return null;
  const status = String(workflow.status || "");
  if (!["collecting_inputs", "ready_for_review", "awaiting_approval"].includes(status)) return null;
  const proposed = workflow.proposed_action && typeof workflow.proposed_action === "object" ? workflow.proposed_action as Record<string, any> : {};
  const target = workflow.target && typeof workflow.target === "object" ? workflow.target as Record<string, any> : {};
  const unresolved = Array.isArray(workflow.unresolved_inputs) ? workflow.unresolved_inputs : [];
  return (
    <div className="mt-3 rounded-[20px] border border-cyan-200/12 bg-cyan-300/[0.055] p-3.5">
      <div className="text-[11px] uppercase tracking-[0.18em] text-cyan-100/58">Review</div>
      <div className="mt-1.5 text-sm font-semibold text-[color:var(--ois-foreground)]">{target.label && !containsInternalConversationText(target.label) && target.label !== workflow.capability_key ? target.label : "Review this request"}</div>
      {proposed.command || proposed.desired_state !== undefined ? (
        <div className="mt-2 text-xs leading-5 text-[color:var(--ois-ink-600)]">
          {proposed.command ? <div>Action: {String(proposed.command).replace(/_/g, " ")}</div> : null}
          {proposed.desired_state !== undefined ? <div>Requested result: {String(proposed.desired_state)}</div> : null}
        </div>
      ) : null}
      {unresolved.length ? <div className="mt-2 text-xs leading-5 text-cyan-50/68">Oyi still needs: {unresolved.map((item) => String(item).replace(/_/g, " ")).join(", ")}.</div> : null}
    </div>
  );
}

function ActionLifecycleCard({ execution, hasConfirmationPrompt = false }: { execution?: Record<string, any>; hasConfirmationPrompt?: boolean }) {
  // Canonical action truth (execution.action) through the shared
  // interaction foundation: only "confirmed" is verified.
  const truthView = actionResultView({ execution });
  // A pending approval is presented once, by the ConfirmationCard.
  if (truthView?.awaiting_user && hasConfirmationPrompt) return null;
  if (truthView) {
    const canonicalAction = execution?.action;
    const operation = String(canonicalAction?.requested_operation || execution?.workflow?.operation || "");
    const deviceOperation=/^device[s]?\./.test(operation);
    if(truthView.verified && !deviceOperation && !/^automation\.|^maintenance\./.test(operation))return null;
    if (/^automation\.(create|edit|pause|resume|delete)$/.test(operation)) {
      const headline = ({ "automation.create": "Automation activated", "automation.edit": "Automation updated", "automation.pause": "Automation paused", "automation.resume": "Automation resumed", "automation.delete": "Automation deleted" } as Record<string,string>)[operation];
      const view = truthView.verified ? { ...truthView, headline, detail: "Oyi verified the saved automation record." } : canonicalAction?.status === "unobservable" ? { ...truthView, headline: "Automation outcome not verified", detail: "Check My automations before retrying. No immediate physical device state is expected." } : truthView;
      return <div className="mt-3"><OyiActionResult view={view} showTerminalNote /></div>;
    }
    const verifiedLabel = ({ "maintenance.request.create": "Maintenance request submitted", "maintenance.appointment.confirm": "Appointment confirmed", "maintenance.appointment.reschedule": "Rescheduling requested", "maintenance.review.verify": "Resolution confirmed", "maintenance.review.reopen": "Maintenance request reopened" } as Record<string, string>)[operation];
    return <div className="mt-3">{canonicalAction?.status === "confirmed" && verifiedLabel ? <p className="mb-2 flex items-center gap-2 text-sm font-medium text-emerald-200"><Check className="h-4 w-4" />{verifiedLabel}</p> : null}<OyiActionResult view={verifiedLabel && truthView.verified ? { ...truthView, headline: verifiedLabel, detail: "Oyi verified the updated maintenance record." } : !deviceOperation ? {...truthView,detail:truthView.verified?"Oyi verified the requested operation.":"The requested outcome has not been verified."} : truthView} showTerminalNote /></div>;
  }
  const action = execution?.action && typeof execution.action === "object" ? execution.action as Record<string, any> : null;
  const workflow = execution?.workflow && typeof execution.workflow === "object" ? execution.workflow as Record<string, any> : null;
  if (!action && !workflow) return null;
  const operation = String(action?.requested_operation || workflow?.operation || "");
  const hasActionLifecycle = Boolean(
    action ||
      workflow?.proposed_action ||
      Array.isArray(workflow?.unresolved_inputs) && workflow.unresolved_inputs.length > 0 ||
      ["propose_mutation", "approve", "execute", "execute_mutation"].includes(operation),
  );
  if (!hasActionLifecycle) return null;
  const status = String(action?.status || workflow?.status || "");
  const target = action?.target && typeof action.target === "object" ? action.target as Record<string, any> : workflow?.target && typeof workflow.target === "object" ? workflow.target as Record<string, any> : {};
  const terminal = terminalActionStatus(status);
  const verified = status === "confirmed";
  const tone = terminal
    ? /failed|rejected|timed_out/.test(status)
      ? "border-rose-300/16 bg-rose-400/[0.06] text-rose-50/82"
      : verified
        ? "border-emerald-300/16 bg-emerald-400/[0.06] text-emerald-50/82"
        : "border-[var(--ois-line-80)] bg-[var(--ois-wash-35)] text-[color:var(--ois-ink-700)]"
    : "border-amber-300/16 bg-amber-400/[0.06] text-amber-50/82";
  return (
    <div className={`mt-3 rounded-[20px] border p-3.5 ${tone}`} data-terminal-action={terminal ? "true" : "false"}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] opacity-70">{terminal ? (verified ? "Verified" : "Action ended · not verified") : "Action pending"}</div>
          <div className="mt-1 text-sm font-semibold text-[color:var(--ois-ink-900)]">{target.label && !containsInternalConversationText(target.label) && target.label !== workflow?.capability_key ? target.label : "Requested action"}</div>
        </div>
        <div className="grid h-8 w-8 place-items-center rounded-full bg-[var(--ois-wash-80)]">
          {terminal && /failed|rejected|timed_out/.test(status) ? <X className="h-4 w-4" /> : terminal && verified ? <Check className="h-4 w-4" /> : terminal ? <CircleDashed className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
        </div>
      </div>
      <div className="mt-2 text-xs leading-5 opacity-82">Status: {status ? status.replace(/_/g, " ") : "waiting"}</div>
      {terminal ? <div className="mt-2 text-[11px] leading-5 opacity-70">This historical action is terminal. Confirm and Cancel controls are not reusable.</div> : null}
    </div>
  );
}

function ExecutionAccountability({
  executionSummary,
  executionHistory,
  approvalRequired,
  trustScore,
  initiatorType,
  approvedBy,
}: {
  executionSummary?: string;
  executionHistory?: Array<Record<string, any>>;
  approvalRequired?: boolean;
  trustScore?: number | null;
  initiatorType?: string | null;
  approvedBy?: string | null;
}) {
  const latest = Array.isArray(executionHistory) ? executionHistory[0] : null;
  const rows = [
    executionSummary,
    latest?.origin ? `Origin: ${latest.origin}` : null,
    initiatorType || latest?.initiatorType ? `Initiator: ${initiatorType || latest?.initiatorType}` : null,
    approvalRequired ? `Approval: ${approvedBy ? `approved by ${approvedBy}` : "required"}` : approvedBy ? `Approval: approved by ${approvedBy}` : null,
    typeof trustScore === "number" ? `Trust score ${Math.round(trustScore * 100)}%` : null,
  ].filter(Boolean);
  if (!rows.length) return null;
  return (
    <div className="mt-3 rounded-[18px] border border-[var(--ois-line-70)] bg-[var(--ois-wash-35)] p-3 text-xs leading-5 text-[color:var(--ois-ink-580)]">
      {rows.slice(0, 4).map((row) => <div key={String(row)}>{String(row)}</div>)}
    </div>
  );
}

function SourceLabels({ sources }: { sources?: Array<Record<string, any>> }) {
  const visibleSources = (sources || []).filter((source) => !/ai_tool|execution_ledger|capability registry/i.test(String(source?.label || source?.table || "")) && !containsInternalConversationText(JSON.stringify(source)));
  if (!visibleSources.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {visibleSources.slice(0, 3).map((source, index) => (
        <span key={`${source.label || "source"}-${index}`} className="rounded-full border border-[var(--ois-line-60)] bg-[var(--ois-wash-35)] px-2 py-1 text-[10px] text-[color:var(--ois-ink-380)]">
          {/^community evidence$/i.test(String(source.label || "").trim()) ? "Community" : source.label || "Source"}
        </span>
      ))}
    </div>
  );
}

function isNavigationSuggestion(action: Record<string, any>) {
  return action?.type === "navigation" || action?.type === "open_module" || action?.operation_class === "navigate";
}

function ConversationalChoices({ actions, disabled, onChoose }: { actions?: Array<Record<string, any>>; disabled: boolean; onChoose: (value:string,label?:string)=>void }) {
  const [selected,setSelected]=useState<string[]>([]);
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[]);
  const choices=(actions||[]).filter(a=>(a.action_type||a.type)==="clarification_choice"&&typeof a.label==="string"&&typeof a.value==="string"&&a.value.trim());
  if(!choices.length)return null;
  const multi=choices.every(a=>a.selection_mode==="multiple");
  const rows=multi?choices.filter(a=>!a.select_all):choices;
  const expired=choices.some(a=>a.expires_at&&(!Number.isFinite(Date.parse(a.expires_at))||Date.parse(a.expires_at)<=now));
  const locked=disabled||expired;
  const values=rows.filter(a=>selected.includes(a.value)).map(a=>String(a.value));
  return <div className="oyi-clarification-options mt-3 grid gap-2" aria-label="Clarification options">
    {multi?<p className="text-xs text-[color:var(--ois-ink-600)]">Select only the channels that control the intended lights.</p>:null}
    {rows.map((choice,index)=>multi?<label key={index} className="flex items-center gap-3 rounded-xl border border-[var(--ois-line-150)] bg-[var(--ois-wash-45)] px-3 py-3 text-sm text-[color:var(--ois-ink-900)]"><input type="checkbox" disabled={locked} checked={selected.includes(choice.value)} onChange={e=>setSelected(old=>e.target.checked?[...old,choice.value]:old.filter(v=>v!==choice.value))} className="h-4 w-4 accent-sky-400"/><span>{String(choice.label).replace(/^(Channel \d+)\s*·\s*\1$/i,"$1")}</span></label>:<button key={index} type="button" disabled={locked} onClick={()=>onChoose(choice.value,choice.label)} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--ois-line-150)] bg-[var(--ois-wash-45)] px-3 py-3 text-left text-sm text-[color:var(--ois-ink-900)] transition hover:bg-[var(--ois-wash-90)] disabled:opacity-40"><span>{choice.label}</span><span aria-hidden="true">›</span></button>)}
    {multi?<button type="button" disabled={locked||!values.length} onClick={()=>onChoose(values.map(value=>/^switch_\d+$/.test(value)?"Channel "+value.slice(7):value).join(", "))} className="rounded-full bg-sky-100 px-4 py-2.5 text-sm font-semibold text-slate-900 disabled:opacity-40">Continue with {values.length} selected</button>:null}
    {expired?<p className="text-xs text-[color:var(--ois-semantic-warning)]">This selection has expired. Start a new request.</p>:disabled?<p className="text-xs text-[color:var(--ois-ink-650)]">Previous options · no longer active</p>:null}
  </div>;
}
function SuggestedActions({ actions, onOpen, onTarget }: { actions?: Array<Record<string, any>>; onOpen: (route: string) => void; onTarget: (target: OyiTarget | null | undefined) => boolean }) {
  const rows = (actions || []).filter((action) => action?.label && (action?.route || (action?.target && action.target.target_type !== "none")));
  if (!rows.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {rows.slice(0, 4).map((action, index) => {
        const navigation = isNavigationSuggestion(action);
        return (
        <button
          key={`${action.route || action.label}-${index}`}
          type="button"
          data-action-kind={navigation ? "navigation" : "contextual"}
          onClick={() => { if (!onTarget(action.target) && action.route) onOpen(String(action.route)); }}
          className={navigation
            ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-200/16 bg-emerald-300/[0.075] px-3 py-1.5 text-[11px] font-semibold text-emerald-50/88 transition active:scale-95"
            : "rounded-full border border-sky-200/15 bg-sky-400/[0.07] px-3 py-1.5 text-[11px] font-medium text-sky-100/84 transition active:scale-95"}
        >
          <span>{action.label}</span>
          {navigation ? <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-emerald-50/42">open</span> : null}
        </button>
      );})}
    </div>
  );
}

function NavigationTransition({ route, onStay, onContinue }: { route?: string | null; onStay: () => void; onContinue: (route: string) => void }) {
  if (!route) return null;
  return (
    <div className="mt-3 rounded-[20px] border border-emerald-200/14 bg-emerald-300/[0.07] p-3">
      <div className="text-xs font-semibold text-emerald-50/86">Opening another workspace…</div>
      <div className="mt-1 text-[11px] leading-5 text-emerald-50/58">Your conversation will remain available here.</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onStay} className="rounded-full border border-[var(--ois-line-100)] px-3 py-1.5 text-[11px] text-[color:var(--ois-ink-700)] transition active:scale-95">Stay in chat</button>
        <button type="button" onClick={() => onContinue(route)} className="rounded-full bg-emerald-200 px-3 py-1.5 text-[11px] font-semibold text-emerald-950 transition active:scale-95">Continue</button>
      </div>
    </div>
  );
}

function ConfirmationCard({ confirmation, onDecision, disabled }: { confirmation: Record<string, any>; onDecision: (confirmation: Record<string, any>, decision: "confirm" | "cancel") => void; disabled: boolean }) {
  const referenceId = String(confirmation?.workflow_id || confirmation?.action_id || confirmation?.ledger_id || confirmation?.id || confirmation?.command_id || "");
  // Shared proposal primitive: approval, never verification.
  const { proposal, targetLabel } = confirmationProposal(confirmation);
  const safeLabel = (value: unknown, fallback: string) => typeof value === "string" && value.trim() && value.length <= 80 && !containsInternalConversationText(value) ? value.trim() : fallback;
  const confirmLabel = safeLabel(confirmation.confirm_label, "Confirm");
  const cancelLabel = safeLabel(confirmation.cancel_label, "Cancel");
  const title = safeLabel(confirmation.title, "");
  const operationProposal = title && title !== proposal ? title + " — " + proposal : proposal;
  const review=confirmation.review;
  const structured=confirmation.command==="automation.create"&&review?.kind==="scheduled_automation"&&typeof review.schedule==="string"&&Array.isArray(review.actions)&&review.actions.length>0&&review.actions.every((a:any)=>typeof a.device==="string"&&typeof a.channel==="string"&&["Turn on","Turn off"].includes(a.action));
  if(structured)return <div className="mt-3 rounded-2xl border border-sky-200/15 bg-sky-400/[0.06] p-4">
    <div className="flex items-center gap-3"><Clock3 className="h-5 w-5 text-sky-200"/><div><p className="text-xs text-[color:var(--ois-ink-500)]">Scheduled automation</p><p className="text-sm font-semibold text-[color:var(--ois-foreground)]">{targetLabel||"New automation"}</p></div></div>
    <div className="mt-3 border-t border-[var(--ois-line-100)] pt-3"><p className="text-xs text-[color:var(--ois-ink-500)]">When</p><p className="mt-1 text-sm text-[color:var(--ois-ink-900)]">{review.schedule}</p></div>
    <div className="mt-3 border-t border-[var(--ois-line-100)] pt-3"><p className="mb-2 text-xs text-[color:var(--ois-ink-500)]">Actions</p>{review.actions.map((a:any,i:number)=><div key={i} className="flex items-center gap-2 py-1.5 text-sm"><Lightbulb className="h-4 w-4 shrink-0 text-sky-200"/><div className="min-w-0 flex-1"><div className="text-[color:var(--ois-ink-900)]">{a.device}</div><div className="text-xs text-[color:var(--ois-ink-550)]">{a.channel}</div></div><span className="shrink-0 text-[color:var(--ois-ink-900)]">{a.action}</span></div>)}</div>
    <p className="mt-3 border-t border-[var(--ois-line-100)] pt-3 text-xs leading-5 text-[color:var(--ois-ink-600)]">This activates future scheduled runs only. No device will be operated now.</p>
    <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" disabled={disabled||!referenceId} onClick={()=>onDecision(confirmation,"cancel")} className="rounded-full border border-[var(--ois-line-150)] py-2.5 text-sm text-[color:var(--ois-foreground)] disabled:opacity-40">{cancelLabel}</button><button type="button" disabled={disabled||!referenceId} onClick={()=>onDecision(confirmation,"confirm")} className="rounded-full bg-sky-100 py-2.5 text-sm font-semibold text-slate-900 disabled:opacity-40">{confirmLabel}</button></div>
  </div>;
  return (
    <div className="mt-3">
      <OyiConfirmation proposal={operationProposal} confirmLabel={confirmLabel} cancelLabel={cancelLabel} targetLabel={targetLabel} disabled={disabled || !referenceId} onConfirm={() => onDecision(confirmation, "confirm")} onCancel={() => onDecision(confirmation, "cancel")} />
    </div>
  );
}

// Supplied by a future authenticated model loader only; never from URL or local storage.
export type ConsumerSpatialSession = { actorId: string; contextKey: string; model: OyiSpatialModel; canvas: ReactNode; plan: ReactNode; header: ReactNode; activeKey?: string; onNavigate: (action: OyiWorkspaceAction) => void };
type WorkspaceProps = { spatialSession?: ConsumerSpatialSession; settingsCategory?: string; embedded?: boolean; selectedDeviceId?: string | null; selectedVisitorId?: string | null; selectedCameraId?: string | null; selectedPostId?: string | null; selectedTransactionId?: string | null; selectedServiceId?: string | null; selectedMaintenanceId?: string | null; embeddedModule?: "security" | "visitors" | "cameras" | "community" | "wallet" | "maintenance" | "scenes" | "automations" | "integrations" | "messages" | "notifications" | "ai" };
function OyiAiCommandCenterContent({ embedded = false, selectedDeviceId = null, selectedVisitorId = null, selectedCameraId = null, selectedPostId = null, selectedTransactionId = null, selectedServiceId = null, selectedMaintenanceId = null, embeddedModule = "security", settingsCategory, spatialSession }: WorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const routeSearchParams = useSearchParams();
  const searchParams = useMemo(() => { if (!embedded) return routeSearchParams; const params = new URLSearchParams(); if (selectedDeviceId) params.set("deviceId", selectedDeviceId); else if (embeddedModule === "maintenance" && selectedMaintenanceId) params.set("ticketId", selectedMaintenanceId); else if (embeddedModule === "wallet" && selectedServiceId) params.set("serviceId", selectedServiceId); else if (embeddedModule === "wallet" && selectedTransactionId) params.set("transactionId", selectedTransactionId); else if (embeddedModule === "community" && selectedPostId) params.set("postId", selectedPostId); else if (embeddedModule === "cameras" && selectedCameraId) params.set("cameraId", selectedCameraId); else if (embeddedModule === "visitors" && selectedVisitorId) params.set("visitorId", selectedVisitorId); return params; }, [embedded, selectedDeviceId, selectedVisitorId, selectedCameraId, selectedPostId, selectedTransactionId, selectedServiceId, selectedMaintenanceId, embeddedModule, routeSearchParams]);
  const { user, token, ready: authReady } = useAuth();
  const voiceAllowed = useSystemPreferences(s => s.owner === String(user?.id || "") && s.status === "ready" && s.preferences?.voice_enabled === true);
  const activeContext = useActiveContext();
  const [spatialChat,setSpatialChat] = useState(false);
  useEffect(() => { setSpatialChat(false); }, [activeContext.contextKey, spatialSession?.model.modelId]);
  const resumeScope=activeContext.ready&&user?.id&&token?JSON.stringify([user.id,token,activeContext.contextKey]):"";
  const scopeEpoch=useRef({key:resumeScope,id:0});
  if(scopeEpoch.current.key!==resumeScope)scopeEpoch.current={key:resumeScope,id:scopeEpoch.current.id+1};
  const notificationScope = contextScopeKey({ userId: user?.id || null, estateId: activeContext.estate_id, homeId: activeContext.home_id });
  const unreadNotifications = useNotificationStore((state) => state.scopeKey === notificationScope ? state.unreadCount : 0);
  const scopedNotifications=useNotificationStore(state=>state.scopeKey===notificationScope?state.items:null);
  const usageScopeKey=user?.id&&activeContext.home_id&&activeContext.estate_id?`${USAGE_KEY}:${notificationScope}`:null;
  const clearActiveIntelligenceContext = useActiveIntelligenceContextStore((state) => state.clearContext);
  const [input, setInput] = useState("");
  const [conversationExpanded,setConversationExpanded]=useState(false);
  const embeddedRepliesId = useId();
  const moduleDockRef = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState(createId);
  const [backendThreadId, setBackendThreadId] = useState<string | null>(null);
  const [activeConversation, setActiveConversation] = useState<ActiveConversationState>({ threadId: null, status: "blank", source: "new" });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const mobileNavigationTrigger = useRef<HTMLButtonElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [homeSwitchError, setHomeSwitchError] = useState<string | null>(null);
  const [homeSwitchBusy, setHomeSwitchBusy] = useState(false);
  const [homeSwitchBlocked, setHomeSwitchBlocked] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyReload, setHistoryReload] = useState(0);
  const layout = useOyiLayout();
  const reducedMotion = useOyiReducedMotion();
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [restoringThreadId, setRestoringThreadId] = useState<string | null>(null);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("idle");
  const [, setVoiceStatus] = useState<VoiceStatus>("Listening");
  // Shared Oyi interaction state: local facts (voice, connectivity, turn in
  // flight) + canonical truth of the current turn. The orb renders it.
  const [interaction, dispatchInteraction] = useOyiInteraction();
  useOyiConnectivity(dispatchInteraction);
  const [voiceError, setVoiceError] = useState("");
  const [liveVoice, setLiveVoice] = useState<OyiLiveVoiceSnapshot>({ phase: "closed", caption: "", requestPending: false });
  const liveSessionRef = useRef<ReturnType<typeof createOyiLiveVoiceSession> | null>(null);
  const liveSubmitRef = useRef<(text: string) => Promise<string>>(async () => { throw new Error("Conversation not ready"); });
  const turnSendingRef = useRef(false);
  const liveOpen = liveVoice.phase !== "closed";
  const [helpfulResponses, setHelpfulResponses] = useState<Record<string, boolean>>({});
  const [readingReplyId, setReadingReplyId] = useState<string | null>(null);
  const manualReplySpeech = useRef<SpeechSynthesisUtterance | null>(null);
  const stopReplyReading = useCallback(() => {
    const current = manualReplySpeech.current;
    manualReplySpeech.current = null;
    setReadingReplyId(null);
    if (current) window.speechSynthesis?.cancel();
  }, []);
  useEffect(() => stopReplyReading, [notificationScope, backendThreadId, activeConversation.threadId, stopReplyReading]);
  const [transcript, setTranscript] = useState("");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const voiceAdapterRef = useRef<OyiVoiceAdapter | null>(null);
  const voiceDraftRef = useRef("");
  const voiceFinishIntentRef = useRef<"review" | "send" | null>(null);
  const voiceSubmitRef = useRef<(text: string) => void>(() => undefined);
  const [voiceStopping, setVoiceStopping] = useState(false);
  const [voiceStarting, setVoiceStarting] = useState(false);
  const timerRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioMeterEpoch = useRef(0);
  const meterRafRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const followLatestRef = useRef(true);
  const [awayFromLatest,setAwayFromLatest] = useState(false);
  useEffect(()=>{
    const end=bottomRef.current;
    if(!end)return;
    let root:HTMLElement|null=end.parentElement;
    while(root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY))root=root.parentElement;
    if(!root)return;
    const scroller=root;
    const measure=()=>{const away=scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight>96;followLatestRef.current=!away;setAwayFromLatest(away);};
    scroller.addEventListener("scroll",measure,{passive:true});
    measure();
    return ()=>scroller.removeEventListener("scroll",measure);
  },[embedded,conversationExpanded,messages.length>0]);
  const jumpLatest=()=>{followLatestRef.current=true;setAwayFromLatest(false);bottomRef.current?.scrollIntoView({block:"end",behavior:reducedMotion?"auto":"smooth"});};
  const routeThreadRestoreRef = useRef<string | null>(null);
  const restoreSequenceRef = useRef(0);
  const cancelledNavigationRef = useRef<Set<string>>(new Set());
  const [audioLevels, setAudioLevels] = useState<number[]>([]);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const moduleContext = embedded ? (selectedDeviceId ? "devices" : embeddedModule) : searchParams.get("module") || "ai";
  const [registeredContext, setRegisteredContext] = useState<ActiveIntelligenceContext | null>(() => readPersistedActiveIntelligenceContext());

  useEffect(() => {
    if (embedded) { setRegisteredContext(null); return; }
    const context = readPersistedActiveIntelligenceContext();
    const expectedRef = searchParams.get("contextRef");
    if (context && (!expectedRef || context.context_id === expectedRef)) setRegisteredContext(context);
    else setRegisteredContext(null);
  }, [searchParams, embedded]);

  const latestRegisteredContext = useCallback(() => {
    if (embedded) return null;
    const persisted = readPersistedActiveIntelligenceContext();
    const expectedRef = searchParams.get("contextRef");
    if (persisted && (!expectedRef || persisted.context_id === expectedRef)) return persisted;
    return registeredContext;
  }, [registeredContext, searchParams, embedded]);

  function openTarget(target: OyiTarget | null | undefined) {
    const result = resolveConsumerOyiTarget(target, router, { homeId: activeContext.home_id || (user as any)?.home_id || null });
    if (!result.handled && result.error) setTargetError(result.error);
    return result.handled;
  }

  const setThreadRoute = useCallback((threadId: string | null) => {
    if (embedded) return;
    const params = new URLSearchParams(searchParams.toString());
    if (threadId) params.set("threadId", threadId);
    else {
      params.delete("threadId");
      params.delete("contextRef");
      params.delete("deviceId");
      params.delete("roomId");
      params.delete("channel");
      params.delete("prompt");
    }
    const next = params.toString();
    router.replace(next ? `${pathname || "/ai"}?${next}` : pathname || "/ai", { scroll: false });
  }, [pathname, router, searchParams, embedded]);

  const context = useMemo(
    () => {
      const routeContext = {
        module: moduleContext,
        pathname: pathname || "/ai",
        estate_id: activeContext.estate_id || (user as any)?.estate_id || null,
        home_id: activeContext.home_id || (user as any)?.home_id || null,
        searchParams,
      };
      const currentRegisteredContext = embedded && (embeddedModule === "community" || embeddedModule === "wallet" || embeddedModule === "maintenance" || embeddedModule === "scenes" || embeddedModule === "automations" || embeddedModule === "integrations" || embeddedModule === "messages" || embeddedModule === "notifications" || embeddedModule === "ai") ? null : latestRegisteredContext();
      const registeredObject = operationalObjectFromActiveContext(currentRegisteredContext);
      const registeredTarget = targetFromActiveContext(currentRegisteredContext);
      const selectedUiObject = currentRegisteredContext?.selected_subobject || currentRegisteredContext?.primary_object || null;
      return {
        surface: "consumer",
        scope: "home",
        module: currentRegisteredContext?.module || moduleContext,
        route: pathname || "/ai",
        page: pathname || "/ai",
        estate_id: routeContext.estate_id,
        home_id: routeContext.home_id,
        room_id: currentRegisteredContext?.scope.room_id || searchParams.get("roomId") || null,
        device_id: currentRegisteredContext?.primary_object?.object_type === "device" ? currentRegisteredContext.primary_object.canonical_id : searchParams.get("deviceId") || null,
        visitor_id: searchParams.get("visitorId") || null,
        wallet_reference: searchParams.get("transactionId") || null,
        maintenance_id: searchParams.get("ticketId") || null,
        notification_id: searchParams.get("notificationId") || null,
        conversation_id: searchParams.get("threadId") || null,
        operational_object: registeredObject || deriveConsumerOperationalObject(routeContext),
        target: registeredTarget || deriveConsumerTarget(routeContext),
        active_intelligence_context: currentRegisteredContext,
        page_launch_context: currentRegisteredContext,
        selected_ui_object: selectedUiObject,
        current_turn_hints: settingsCategory ? { settings_category: settingsCategory, workspace: "settings", context_only: true } : null,
        authorised_scope: {
          estate_id: routeContext.estate_id,
          home_id: routeContext.home_id,
          surface: "consumer",
        },
        conversation_context: {
          active_context: currentRegisteredContext,
          context_id: currentRegisteredContext?.context_id || null,
          context_version: currentRegisteredContext?.context_version || null,
          selected_subobject: currentRegisteredContext?.selected_subobject || null,
          visible_state: currentRegisteredContext?.visible_state || null,
          settings_workspace: settingsCategory ? { category: settingsCategory, route: pathname || "/settings", authority: "context_only" } : null,
        },
      };
    },
    [activeContext.estate_id, activeContext.home_id, latestRegisteredContext, moduleContext, pathname, searchParams, user, embedded, embeddedModule, settingsCategory],
  );

  // Consumer surface adapter: context, permission-filtered navigation,
  // starter seeds, operational object, history policy. No authority.
  const surfaceAdapter = useMemo(() => createConsumerSurfaceAdapter({
    user: user as any,
    estateId: context.estate_id,
    homeId: context.home_id,
    homeLabel: activeContext.home?.name || null,
    operationalObject: (context.operational_object as Record<string, unknown> | null) || null,
    voiceEntry: true,
  }), [activeContext.home?.name, context.estate_id, context.home_id, context.operational_object, user]);

  const homeSuggestionScope = !embedded && ["ai","home"].includes(moduleContext) && activeContext.ready && !activeContext.switching && user?.id && activeContext.estate_id && activeContext.home_id
    ? JSON.stringify([user.id,activeContext.estate_id,activeContext.home_id]) : "";
  const homeSuggestionScopeRef = useRef(homeSuggestionScope);
  homeSuggestionScopeRef.current = homeSuggestionScope;
  const [homeSuggestions,setHomeSuggestions] = useState<{scope:string;items:Array<Suggestion & {id:string;expires_at:string}>}>({scope:"",items:[]});
  const [suggestionClock,setSuggestionClock] = useState(()=>Date.now());
  useEffect(()=>{
    if(!homeSuggestionScope)return;
    let cancelled=false;
    const [actorId,estateId,homeId]=JSON.parse(homeSuggestionScope) as string[];
    const gate=createResumeRevalidation(async()=>{
      if(cancelled)return;
      try{
        const result=await oyiService.homeSuggestions({estate_id:estateId,home_id:homeId});
        if(cancelled||homeSuggestionScopeRef.current!==homeSuggestionScope)return;
        const valid=result.ok&&result.scope?.actor_id===actorId&&result.scope.estate_id===estateId&&result.scope.home_id===homeId;
        setHomeSuggestions({scope:homeSuggestionScope,items:valid?(result.suggestions||[]).filter(item=>typeof item.id==="string"&&typeof item.label==="string"&&typeof item.prompt==="string"&&Date.parse(item.expires_at)>Date.now()).slice(0,3).map(item=>({id:item.id,domain:item.domain,device_kind:item.device_kind,urgency:item.urgency,label:item.label,target:item.target?.target_type==="device"&&item.target.home_id===homeId&&item.target.estate_id===estateId&&typeof item.target.target_id==="string"&&/^[0-9a-f-]{36}$/i.test(item.target.target_id)?item.target:undefined,description:typeof item.description==="string"?item.description.trim().slice(0,200):undefined,prompt:item.prompt,expires_at:item.expires_at,tone:item.urgency==="urgent"||item.urgency==="act"?"amber":"blue"})):[]});
      }catch{
        // Retain only same-scope, unexpired suggestions during transient refresh failures.
      }
    },30_000,()=>document.visibilityState==="visible"&&navigator.onLine!==false);
    const refresh=()=>{void gate.refresh();};
    void refresh();
    const timer=window.setInterval(refresh,30_000);
    const clock=window.setInterval(()=>setSuggestionClock(Date.now()),1_000);
    const unsubscribe=subscribeConsumerResume(refresh);
    return()=>{cancelled=true;gate.dispose();unsubscribe();window.clearInterval(timer);window.clearInterval(clock)};
  },[homeSuggestionScope]);
  const currentHomeSuggestions=homeSuggestionScope&&homeSuggestions.scope===homeSuggestionScope?homeSuggestions.items.filter(item=>Date.parse(item.expires_at)>suggestionClock):[];
  const suggestions = useMemo(() => {
    const seeds = surfaceAdapter.starterSeeds() as Suggestion[];
    const byLabel = new Map(seeds.map((item) => [item.label, item]));
    const ranked = Object.entries(usage)
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => byLabel.get(label))
      .filter(Boolean) as Suggestion[];
    const contextual = contextualSuggestions(moduleContext, searchParams.get("starter"));
    const activity:Suggestion[]=[];
    if(activeContext.ready&&!activeContext.switching&&user?.id&&activeContext.home_id&&activeContext.estate_id){
      const unread=(scopedNotifications||[]).filter(n=>String(n.status)!=="read");
      const kinds=unread.map(n=>String(n.type||"").toLowerCase()).join(" ");
      if(/maintenance/.test(kinds))activity.push({label:"Check maintenance updates",prompt:"Show my current maintenance requests",tone:"amber"});
      if(/automation|scene/.test(kinds))activity.push({label:"Review recent automation activity",prompt:"Show recent automation activity",tone:"blue"});
      if(/visitor|access/.test(kinds))activity.push({label:"Review visitor activity",prompt:"Show my recent visitor activity",tone:"green"});
      if(/community|announcement/.test(kinds))activity.push({label:"Read community updates",prompt:"Show the latest community posts",tone:"green"});
      if(/wallet|payment/.test(kinds))activity.push({label:"Review wallet activity",prompt:"Show recent wallet transactions",tone:"violet"});
      if(unread.length)activity.push({label:"Review unread updates",prompt:"What notifications need my attention?",tone:"blue"});
    }
    const candidates = homeSuggestionScope ? (currentHomeSuggestions.length ? currentHomeSuggestions : [...contextual,...ranked,...seeds].slice(0,2)) : [...contextual,...activity,...ranked,...seeds];
    const seenLabels=new Set<string>(),seenPrompts=new Set<string>();
    const filled=candidates.filter(item=>{const label=item.label.trim().toLowerCase(),prompt=(item.prompt||item.href||item.label).trim().toLowerCase();if(seenLabels.has(label)||seenPrompts.has(prompt))return false;seenLabels.add(label);seenPrompts.add(prompt);return true;});
    return filled.slice(0, 5);
  }, [moduleContext, searchParams, surfaceAdapter, usage, scopedNotifications, activeContext.ready, activeContext.switching, activeContext.home_id, activeContext.estate_id, user?.id, homeSuggestionScope, currentHomeSuggestions]);

  const chatMode = messages.length > 0;
  const canonicalActiveThreadId = activeConversation.threadId || backendThreadId || searchParams.get("threadId");
  const recording = voiceMode === "recording";
  const orbState = orbStateForView(interaction);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    messages.filter((message) => message.role === "assistant" && !message.pending).forEach((message) => {
      const support = shouldRenderSupport(message.display_mode);
      console.debug("[oyi-chat-render]", {
        display_mode: message.display_mode || "conversation",
        cards_rendered: support && Boolean(message.cards?.length),
        support_panels_rendered: support,
      });
    });
  }, [messages]);

  useEffect(() => {
    setUsage(usageScopeKey?loadJson<Record<string, number>>(usageScopeKey, {}):{});
    setHelpfulResponses(loadJson<Record<string, boolean>>(FEEDBACK_KEY, {}));
  }, [usageScopeKey]);

  useEffect(() => {
    let cancelled = false;
    async function loadConversations() {
      setHistoryLoading(true);
      setHistoryError(null);
      const localFallback:Conversation[] = user?.id ? [] : loadJson<Conversation[]>(CONVERSATIONS_KEY, []);
      if (!(user as any)?.id || !resumeScope) {
        setConversations([]);
        setHistoryLoading(false);
        return;
      }
      try {
        const res = await oyiService.listThreads({
          surface: "consumer",
          estate_id: context.estate_id,
          home_id: context.home_id,
          limit: 24,
        });
        if (cancelled) return;
        // Shape canonical GET /oyi/threads rows through the shared history
        // normalizer (dedupe, ordering, safe titles) before presentation.
        const normalized = new Set(normalizeOyiThreads(res.threads || []).map((thread) => thread.id));
        const rows = (res.threads || []).filter((thread) => normalized.has(String(thread.id)));
        setConversations(rows.map((thread) => ({
          id: `backend:${thread.id}`,
          backendThreadId: thread.id,
          title: thread.title || "Oyi conversation",
          preview: thread.preview || null,
          messageCount: thread.message_count || 0,
          scope: thread.last_scope || null,
          updatedAt: toTimestamp(thread.updated_at || thread.created_at),
          messages: [],
        })));
      } catch {
        if (!cancelled) {
          setConversations(localFallback);
          setHistoryError("Saved history is unavailable. Any conversations shown below are cached on this device.");
        }
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    }
    void loadConversations();
    return () => { cancelled = true; };
  }, [resumeScope, context.estate_id, context.home_id, historyReload]);

  useEffect(() => {
    if (embedded || typeof window === "undefined") return;
    const prompt = new URLSearchParams(window.location.search).get("prompt") || "";
    if (prompt.trim()) void handleSend(prompt.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if(followLatestRef.current)bottomRef.current?.scrollIntoView({ block: "end", behavior: reducedMotion ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, reducedMotion]);

  useEffect(() => {
    // Use the latest committed conversation/scope, without restarting capture.
    liveSubmitRef.current = async (text) => {
      if (!navigator.onLine || busy || restoringThreadId) throw new Error("Conversation unavailable");
      const reply = await handleSend(text, { preserveDraft: true });
      if (!reply) throw new Error("No conversation response");
      return reply;
    };
    voiceSubmitRef.current = (text) => {
      if (!navigator.onLine || busy || restoringThreadId) {
        setVoiceError("Your voice draft is ready, but could not be sent. Review it and retry when connected.");
        return;
      }
      void handleSend(text);
    };
  });

  useEffect(() => {
    const session = createOyiLiveVoiceSession({
      input: createConsumerVoiceAdapter(window, { singleUtterance: true }),
      output: createConsumerSpeechOutput(window),
      submit: (text) => liveSubmitRef.current(text),
    });
    liveSessionRef.current = session;
    const unsubscribe = session.subscribe((state) => {
      setLiveVoice(state);
    });
    const hidden = () => { if (document.hidden) session.mute("Live Voice paused while the app is hidden. Resume when ready."); };
    const offline = () => session.mute("You’re offline. Reconnect, then resume Live Voice.");
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("offline", offline);
    return () => { unsubscribe(); session.dispose(); liveSessionRef.current = null; stopAudioMeter(); document.removeEventListener("visibilitychange", hidden); window.removeEventListener("offline", offline); };
    // Stable transport lifetime; latest scope/request is supplied via liveSubmitRef.
  }, []);

  useEffect(() => {
    // A session must not carry speech across a changed authority/object scope.
    liveSessionRef.current?.end();
  }, [context.home_id, context.estate_id, context.room_id, moduleContext, registeredContext?.context_id, user?.id]);

  useEffect(() => {
    const adapter = createConsumerVoiceAdapter(window);
    voiceAdapterRef.current = adapter;
    setVoiceAvailable(adapter.getSnapshot().available);
    let previous = adapter.getSnapshot();
    const unsubscribe = adapter.subscribe((next) => {
      for (const event of voiceSnapshotEvents(previous, next)) dispatchInteraction(event);
      const starting = next.permissionState === "prompt" && next.status === "idle";
      setVoiceStarting(starting);
      setVoiceStopping(next.status === "transcribing");
      setVoiceMode(starting || next.status === "listening" || next.status === "transcribing" ? "recording" : "idle");
      setTranscript(next.interimTranscript || next.finalTranscript);
      setVoiceError(next.error || "");
      if (next.status === "listening" && previous.status !== "listening") { startTimer(); void startAudioMeter(); }
      if (next.status !== "listening") {
        if (timerRef.current) window.clearInterval(timerRef.current);
        timerRef.current = null;
        stopAudioMeter();
      }
      if (next.status === "idle" && next.finalTranscript && (previous.status === "listening" || previous.status === "transcribing")) {
        const text = [voiceDraftRef.current, next.finalTranscript].filter(Boolean).join(voiceDraftRef.current && !/\s$/.test(voiceDraftRef.current) ? " " : "");
        const shouldSend = voiceFinishIntentRef.current === "send";
        voiceFinishIntentRef.current = null;
        setInput(text);
        if (shouldSend) voiceSubmitRef.current(text);
      } else if (next.status === "error") {
        voiceFinishIntentRef.current = null;
        // Recover recognized words for manual review, not automatic submission.
        if (next.finalTranscript || next.interimTranscript) setInput([voiceDraftRef.current, next.finalTranscript, next.interimTranscript].filter(Boolean).join(" "));
      }
      previous = next;
    });
    return () => { unsubscribe(); voiceFinishIntentRef.current = null; adapter.cancelListening(); voiceAdapterRef.current = null; if (timerRef.current) window.clearInterval(timerRef.current); stopAudioMeter(); };
    // Meter/timer helpers read only stable refs/setters. Resubscribing per render
    // would cancel a recording when an interim transcript updates the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatchInteraction]);

  function persistConversation(nextMessages: AiMessage[], threadId = backendThreadId, activeWorkflow = activeConversation.activeWorkflow || null) {
    const firstUser = nextMessages.find((item) => item.role === "user")?.content || "Oyi conversation";
    const latestMessage = nextMessages[nextMessages.length - 1];
    const item: Conversation = { id: threadId ? `backend:${threadId}` : conversationId, backendThreadId: threadId || undefined, activeWorkflow, title: firstUser.slice(0, 84), updatedAt: Date.now(), messages: nextMessages, preview: latestMessage?.content || firstUser, messageCount: nextMessages.length };
    setConversations((current) => {
      const next = [item, ...current.filter((entry) => entry.id !== item.id && entry.id !== conversationId)].slice(0, 24);
      if (!(user as any)?.id || !threadId) saveJson(CONVERSATIONS_KEY, next);
      return next;
    });
  }

  function remember(label?: string) {
    if (!label) return;
    setUsage((current) => {
      const next = { ...current, [label]: (current[label] || 0) + 1 };
      if(usageScopeKey)saveJson(usageScopeKey, next);
      return next;
    });
  }

  async function handleSend(text?: string, options?: { usageLabel?: string; fromVoice?: boolean; preserveDraft?: boolean; workflowOverride?: OyiActiveWorkflow | null; threadIdOverride?: string | null; displayLabel?: string }) {
    const command = (text ?? input).trim();
    const epoch=scopeEpoch.current.id;
    const current=()=>scopeEpoch.current.id===epoch&&Boolean(scopeEpoch.current.key);
    if (!current() || !command || busy || turnSendingRef.current || (embedded && (!user?.id || !activeContext.ready || activeContext.switching || !activeContext.home_id || !activeContext.estate_id))) return;
    followLatestRef.current=true;
    turnSendingRef.current = true;
    if(embedded)setConversationExpanded(true);
    if (!options?.preserveDraft) liveSessionRef.current?.mute("Microphone muted while you use the message composer.");

    const pendingId = createId();
    const userMessage: AiMessage = { id: createId(), role: "user", content: options?.displayLabel || command };
    const pendingMessage: AiMessage = { id: pendingId, role: "assistant", content: OYI_WORKING_TEXT, state: "executing", pending: true };
    const baseMessages = [...messages, userMessage, pendingMessage];

    const turnId = pendingId;
    dispatchInteraction({ type: "turn.submitted", turnId });
    setBusy(true);
    if (!options?.preserveDraft) setInput("");
    setTranscript("");
    if (options?.fromVoice) setVoiceStatus("Working");
    setMessages(baseMessages);

    try {
      const turnContext = turnScopedAiContext(command, context as Record<string, any>);
      const workflowForTurn = activeWorkflowFromUnknown(options?.workflowOverride || activeConversation.activeWorkflow);
      const turnThreadId = options?.threadIdOverride || canonicalActiveThreadId || undefined;
      const conversationContext = workflowForTurn
        ? { ...(turnContext.conversation_context || {}), active_workflow: workflowForTurn }
        : turnContext.conversation_context;
      const resp = await aiService.chat(command, {
        ...turnContext,
        thread_id: turnThreadId,
        workflow_id: workflowForTurn?.workflow_id || undefined,
        active_workflow: workflowForTurn || undefined,
        conversation_context: conversationContext,
      }, (event) => {
        if(!current())return;
        dispatchInteraction({ type: "turn.stage", turnId, stage: event.stage, sequence: event.sequence });
        setMessages(current => current.map(item => item.id === pendingId && item.pending ? { ...item, content: canonicalProgressLabel(event.stage) } : item));
      });
      if(!current())return;
      const nextThreadId = resp.thread_id || turnThreadId || null;
      const responseWorkflow = workflowFromChatResponse(resp);
      const nextActiveWorkflow = responseWorkflow && !isTerminalOyiWorkflowStatus(responseWorkflow.status)
        ? responseWorkflow
        : responseWorkflow || isTerminalWorkflowIntent(command)
          ? null
          : workflowForTurn;
      if (nextThreadId) {
        setBackendThreadId(nextThreadId);
        setActiveConversation({ threadId: nextThreadId, status: "active_thread", source: activeConversation.status === "blank" ? "new" : activeConversation.source, activeWorkflow: nextActiveWorkflow });
        setConversationId(`backend:${nextThreadId}`);
        setThreadRoute(nextThreadId);
      }
      dispatchInteraction({ type: "turn.response", turnId, response: resp });
      const content = replyFromResponse(resp) || emptyResponseText(resp);
      const state = responseState(resp);
      const verifiedAutomation = resp.execution?.action;
      const refreshScope=verifiedAutomation?.target;
      if (["confirmed","unobservable"].includes(String(verifiedAutomation?.status||"")) && /^automation\.(create|edit|pause|resume|delete|test)$/.test(String(verifiedAutomation?.requested_operation || "")) && refreshScope?.home_id === activeContext.home_id && refreshScope?.estate_id === activeContext.estate_id && activeContext.home_id && activeContext.estate_id) {
        window.dispatchEvent(new CustomEvent("oyi:automation-verified", { detail: { home_id: activeContext.home_id, estate_id: activeContext.estate_id } }));
      }
      if (["informational", "report_ready", "recommendation", "action_confirmed"].includes(String(state))) remember(options?.usageLabel || command);
      const navigationRoute = embedded ? null : navigationRouteFromResponse(resp);
      const nextMessages = baseMessages.map((item) => item.id === pendingId ? { ...item, pending: false, content, state, confirmations: resp.confirmations || [], automation_suggestion: resp.automation_suggestion, cards: awarenessCards(resp), sources: resp.sources || [], suggested_actions: resp.suggested_actions || [], warnings: resp.warnings || [], persistence_saved: resp.persistence_saved, resolved_turn: resp.resolved_turn, presentation_policy: resp.presentation_policy, navigation_route: navigationRoute, intent: resp.intent, understood: resp.understood, execution: resp.execution, display_mode: resp.display_mode || "conversation", executionSummary: resp.executionSummary, executionHistory: resp.executionHistory, approvalRequired: resp.approvalRequired, trustScore: resp.trustScore, initiatorType: resp.initiatorType, approvedBy: resp.approvedBy } : item);
      setMessages(nextMessages);
      persistConversation(nextMessages, nextThreadId || undefined, nextActiveWorkflow);
      if (navigationRoute && !resp.approvalRequired && !resp.requiresConfirmation) {
        window.setTimeout(() => {
          if (current()&&!cancelledNavigationRef.current.has(pendingId)) router.push(navigationRoute);
        }, 1400);
      }
      let speaking = false;
      if (options?.fromVoice) {
        setVoiceStatus(state === "failed" || state === "action_failed" || state === "denied" ? "Failed" : "Speaking");
        if (state !== "failed" && state !== "action_failed" && state !== "denied") speaking = speakResponse(content, true, () => dispatchInteraction({ type: "turn.presented", turnId }));
      }
      // Responding lasts only while the reply is actually being spoken.
      if (!speaking) dispatchInteraction({ type: "turn.presented", turnId });
      return content;
    } catch {
      if(!current())return;
      dispatchInteraction({ type: "turn.failed", turnId, reason: typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "network" });
      const nextMessages = baseMessages.map((item) => item.id === pendingId ? { ...item, pending: false, state: "failed" as const, content: "I couldn’t confirm the outcome of this request. Check the conversation or relevant service before retrying." } : item);
      setMessages(nextMessages);
      persistConversation(nextMessages);
      if (options?.fromVoice) setVoiceStatus("Failed");
    } finally {
      if(current()){turnSendingRef.current = false;
      setBusy(false);
      if (options?.fromVoice) window.setTimeout(() => {if(current())setVoiceMode("idle");}, 900);}
    }
  }

  async function copyResponse(text: string) {
    if (!text || typeof navigator === "undefined") return;
    await navigator.clipboard?.writeText(text);
  }

  function speakResponse(text: string, fromVoiceConversation = false, onDone?: () => void, replyId?: string) {
    if (!text || typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    liveSessionRef.current?.mute("Live microphone paused for response playback.");
    stopReplyReading();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    if (fromVoiceConversation) {
      utterance.onend = () => { setVoiceStatus("Done"); onDone?.(); };
      utterance.onerror = () => { setVoiceStatus("Done"); onDone?.(); };
    }
    if (replyId) {
      manualReplySpeech.current = utterance;
      setReadingReplyId(replyId);
      const finishReply = () => {
        if (manualReplySpeech.current !== utterance) return;
        manualReplySpeech.current = null;
        setReadingReplyId(null);
      };
      utterance.onend = finishReply;
      utterance.onerror = finishReply;
    }
    try {
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      stopReplyReading();
      return false;
    }
  }

  function markHelpful(message: AiMessage) {
    setHelpfulResponses((current) => {
      const next = { ...current, [message.id]: !current[message.id] };
      saveJson(FEEDBACK_KEY, next);
      return next;
    });
  }

  function submitSuggestion(item: Suggestion) {
    if(item.id&&item.expires_at){
      const candidate=homeSuggestions.items.find(x=>x.id===item.id&&x.prompt===item.prompt);
      if(!candidate||!homeSuggestionScopeRef.current||homeSuggestions.scope!==homeSuggestionScopeRef.current||!(Date.parse(item.expires_at)>Date.now())||!(Date.parse(candidate.expires_at)>Date.now()))return;
      if(candidate.id?.startsWith("usage:")&&candidate.domain==="device"){
        const target=candidate.target;
        if(!target||target.home_id!==activeContext.home_id||target.estate_id!==activeContext.estate_id||!activeContext.ready||activeContext.switching||controlsBusy||!interaction.online)return;
        openTarget({...target,open_as:"page"});return;
      }
    }
    remember(item.label);
    if (item.href) {
      router.push(item.href);
      return;
    }
    void handleSend(item.prompt || item.label, { usageLabel: item.label });
  }

  function startTimer() {
    setRecordingSeconds(0);
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => setRecordingSeconds((value) => value + 1), 1000);
  }

  function stopAudioMeter() {
    audioMeterEpoch.current += 1;
    if (meterRafRef.current) window.cancelAnimationFrame(meterRafRef.current);
    meterRafRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    void audioContextRef.current?.close?.().catch(() => undefined);
    audioContextRef.current = null;
  }

  async function startAudioMeter() {
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    const epoch = ++audioMeterEpoch.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (epoch !== audioMeterEpoch.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      mediaStreamRef.current = stream;
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) { stopAudioMeter(); return; }
      const ctx = new Ctx();
      audioContextRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastSample = -Infinity;
      const tick = (now = performance.now()) => {
        if (epoch !== audioMeterEpoch.current) return;
        if (now - lastSample < 80) { meterRafRef.current = window.requestAnimationFrame(tick); return; }
        lastSample = now;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) {
          const centered = (value - 128) / 128;
          sum += centered * centered;
        }
        const rms = Math.min(1, Math.sqrt(sum / data.length) * 4);
        setAudioLevels((current) => [...current.slice(-27), rms]);
        meterRafRef.current = window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Speech recognition may still work even when amplitude metering is unavailable.
    }
  }

  function stopVoiceCapture() {
    voiceFinishIntentRef.current = null;
    voiceAdapterRef.current?.cancelListening();
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    stopAudioMeter();
  }

  useEffect(() => {
    if (!voiceAllowed) { liveSessionRef.current?.end(); stopVoiceCapture(); }
  }, [voiceAllowed]);

  function stopRecordingForReview() {
    finishVoiceCapture("review");
  }

  function finishVoiceCapture(intent: "review" | "send") {
    const adapter = voiceAdapterRef.current;
    // Synchronous first-wins latch also covers rapid clicks before React renders.
    if (!adapter || adapter.getSnapshot().status !== "listening" || voiceFinishIntentRef.current) return;
    voiceFinishIntentRef.current = intent;
    void adapter.stopListening();
  }

  function startVoiceCapture() {
    if (!voiceAllowed) return;
    if (liveSessionRef.current?.getSnapshot().phase !== "closed") return;
    if (busy || typeof window === "undefined" || recording) return;
    voiceDraftRef.current = input;
    voiceFinishIntentRef.current = null;
    setRecordingSeconds(0);
    setAudioLevels([]);
    void voiceAdapterRef.current?.startListening();
  }

  async function decideConfirmation(confirmation: Record<string, any>, decision: "confirm" | "cancel") {
    if (busy || activeContext.switching || !activeContext.ready) return;
    if(confirmation?.workflow_id && (!canonicalActiveThreadId || confirmation.workflow_id!==activeConversation.activeWorkflow?.workflow_id || confirmation.action_id!==activeConversation.activeWorkflow?.action_id || !Number.isFinite(Date.parse(String(confirmation.expires_at||""))) || Date.parse(String(confirmation.expires_at))<=Date.now())){setTargetError("This approval is no longer current. Refresh the conversation before deciding.");return;}
    const workflow = activeWorkflowFromUnknown(confirmation) || activeWorkflowFromUnknown(activeConversation.activeWorkflow);
    const workflowId = workflow?.workflow_id || String(confirmation?.workflow_id || "").trim();
    if (workflowId) {
      const nextWorkflow = workflow || {
        workflow_id: workflowId,
        action_id: confirmation?.action_id || confirmation?.id || null,
        status: "awaiting_confirmation",
        capability_key: confirmation?.capability_key || null,
      };
      await handleSend(decision === "confirm" ? "Confirm" : "Cancel", {
        usageLabel: decision === "confirm" ? "Confirm action" : "Cancel action",
        workflowOverride: nextWorkflow,
        threadIdOverride: canonicalActiveThreadId || undefined,
      });
      return;
    }

    const ledgerId = String(confirmation?.ledger_id || confirmation?.id || confirmation?.command_id || "").trim();
    if (!ledgerId) return;
    const pendingId = createId();
    const pendingMessage: AiMessage = { id: pendingId, role: "assistant", content: decision === "confirm" ? "Sending your approval…" : "Cancelling…", state: "executing", pending: true };
    const baseMessages = [...messages, pendingMessage];
    setBusy(true);
    setMessages(baseMessages);
    try {
      const result = decision === "confirm" ? await aiService.confirm(ledgerId) : await aiService.cancel(ledgerId);
      // The legacy confirmation ledger reports dispatch (execution_status),
      // never a verified physical result -- so approval is never presented
      // as a completed or verified action.
      const ledgerStatus = String(result?.record?.execution_status || "").toLowerCase();
      const ledgerFailed = decision === "confirm" && (result?.ok === false || /failed|denied|rejected|error/.test(ledgerStatus));
      const nextMessages = baseMessages.map((item) => item.id === pendingId
        ? {
            ...item,
            pending: false,
            state: decision === "cancel" ? "denied" as const : ledgerFailed ? "action_failed" as const : "partial" as const,
            content: decision === "cancel"
              ? "Cancelled. Nothing was sent."
              : ledgerFailed
                ? "That action could not be completed. Nothing is confirmed as changed."
                : `${result?.record?.result_summary ? `${String(result.record.result_summary).trim().replace(/\.?$/, ".")} ` : ""}Approved and sent. Oyi has not verified the result.`,
          }
        : item);
      setMessages(nextMessages);
      persistConversation(nextMessages);
    } catch {
      const nextMessages = baseMessages.map((item) => item.id === pendingId ? { ...item, pending: false, state: "failed" as const, content: "That confirmation could not be completed safely." } : item);
      setMessages(nextMessages);
      persistConversation(nextMessages);
    } finally {
      setBusy(false);
    }
  }

  async function restoreThreadById(threadId: string, source: "history" | "route") {
    liveSessionRef.current?.end();
    const requestedThreadId = String(threadId || "").trim();
    if (!requestedThreadId) return false;
    const restoreSeq = restoreSequenceRef.current + 1;
    restoreSequenceRef.current = restoreSeq;
    routeThreadRestoreRef.current = requestedThreadId;
    setActiveConversation({ threadId: requestedThreadId, status: "loading_thread", source, activeWorkflow: null });
    setRestoringThreadId(requestedThreadId);
    setHistoryError(null);
    setTargetError(null);
    setRegisteredContext(null);
    clearActiveIntelligenceContext();
    clearPersistedActiveIntelligenceContext();
    try {
      const res = await oyiService.getThreadMessages(requestedThreadId);
      if (restoreSequenceRef.current !== restoreSeq) return false;
      if (res.ok === false) throw new Error("thread_restore_rejected");
      if (res.thread?.id && String(res.thread.id) !== requestedThreadId) throw new Error("thread_restore_mismatch");
      const scopedThread=res.thread as Record<string,any>|undefined;
      if(!scopedThread||scopedThread.home_id!==activeContext.home_id||scopedThread.estate_id!==activeContext.estate_id||scopedThread.surface!=="consumer")throw new Error("thread_scope_mismatch");
      if (!res.messages?.length) throw new Error("thread_empty");
      const rows = (res.messages || []).slice().sort((a, b) => {
        const at = toTimestamp(a.created_at);
        const bt = toTimestamp(b.created_at);
        if (at !== bt) return at - bt;
        return String(a.id || "").localeCompare(String(b.id || ""));
      });
      if (Number(res.thread?.message_count || 0) > 0 && rows.length === 0) throw new Error("thread_message_count_mismatch");
      const nextMessages = restoreChoiceLabels(rows.map(messageFromThread));
      const restoredWorkflow = activeWorkflowFromThread(res.thread);
      for(const message of nextMessages){message.confirmations=(message.confirmations||[]).filter(c=>c.workflow_id===restoredWorkflow?.workflow_id&&c.action_id===restoredWorkflow?.action_id&&Number.isFinite(Date.parse(String(c.expires_at||"")))&&Date.parse(String(c.expires_at))>Date.now()&&!isTerminalOyiWorkflowStatus(restoredWorkflow?.status));}
      dispatchInteraction({ type: "thread.restored", latestAssistant: latestAssistantMessage(rows) });
      setMessages(nextMessages);
      setBackendThreadId(requestedThreadId);
      setConversationId(`backend:${requestedThreadId}`);
      setActiveConversation({ threadId: requestedThreadId, status: "active_thread", source, activeWorkflow: restoredWorkflow });
      setConversations((current) => current.map((item) => item.backendThreadId === requestedThreadId ? {
        ...item,
        title: res.thread?.title || item.title,
        preview: res.thread?.preview || item.preview,
        messageCount: Number(res.thread?.message_count || nextMessages.length || item.messageCount || 0),
        updatedAt: res.thread?.updated_at ? toTimestamp(res.thread.updated_at) : item.updatedAt,
        messages: nextMessages,
        activeWorkflow: restoredWorkflow,
      } : item));
      setThreadRoute(requestedThreadId);
      setHistoryOpen(false);
      setSidebarOpen(false);
      window.requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: "end", behavior: reducedMotion ? "auto" : "smooth" }));
      return true;
    } catch (error) {
      if (restoreSequenceRef.current !== restoreSeq) return false;
      const emptyThread = error instanceof Error && error.message === "thread_empty";
      setHistoryError(emptyThread ? "This conversation has no saved messages." : "This conversation could not be loaded. Try again.");
      setActiveConversation({ threadId: requestedThreadId, status: "thread_error", source, activeWorkflow: null });
      setMessages((current) => current.length ? current : emptyThread ? [] : [{ id: createId(), role: "assistant", content: "This conversation could not be loaded right now.", state: "unavailable" }]);
      return false;
    } finally {
      if (restoreSequenceRef.current === restoreSeq) setRestoringThreadId(null);
    }
  }

  async function restoreConversation(conversation: Conversation) {
    liveSessionRef.current?.end();
    const threadId = conversation.backendThreadId || null;
    if (threadId) {
      setThreadRoute(threadId);
      await restoreThreadById(threadId, "history");
      return;
    }
    setConversationId(conversation.id);
    setBackendThreadId(null);
    setActiveConversation({ threadId: null, status: "blank", source: "history", activeWorkflow: conversation.activeWorkflow || null });
    setMessages(restoreChoiceLabels(conversation.messages || []));
    dispatchInteraction({ type: "thread.restored", latestAssistant: [...(conversation.messages || [])].reverse().find((message) => message.role === "assistant") || null });
    setThreadRoute(null);
    setSidebarOpen(false);
    setHistoryOpen(false);
  }

  function startNewConversation() {
    liveSessionRef.current?.end();
    if (activeConversation.status === "loading_thread" || activeConversation.status === "active_thread") {
      console.debug("conversation_blank_state_suppressed_for_active_thread", {
        thread_id: activeConversation.threadId,
        status: activeConversation.status,
        source: activeConversation.source,
        reason: "explicit_new_conversation_reset",
      });
    }
    restoreSequenceRef.current += 1;
    dispatchInteraction({ type: "conversation.reset" });
    setConversationId(createId());
    setBackendThreadId(null);
    setActiveConversation({ threadId: null, status: "blank", source: "new", activeWorkflow: null });
    setMessages([]);
    setConversationExpanded(false);
    stopVoiceCapture();
    setVoiceMode("idle");
    setSidebarOpen(false);
    setHistoryOpen(false);
    setHistoryError(null);
    setRestoringThreadId(null);
    setInput("");
    setTranscript("");
    setTargetError(null);
    setRegisteredContext(null);
    clearActiveIntelligenceContext();
    clearPersistedActiveIntelligenceContext();
    setThreadRoute(null);
  }

  const lastVerifiedScope=useRef("");
  useEffect(()=>{
    if(lastVerifiedScope.current && lastVerifiedScope.current!==resumeScope){
      startNewConversation();
      turnSendingRef.current=false;setBusy(false);setConversations([]);
      routeThreadRestoreRef.current=null;
    }
    lastVerifiedScope.current=resumeScope;
  },[resumeScope]);

  useEffect(() => {
    if (embedded) return;
    const routeThreadId = searchParams.get("threadId");
    if (!(user as any)?.id || !routeThreadId) return;
    if (routeThreadId === activeConversation.threadId && activeConversation.status === "active_thread") return;
    if (routeThreadId === activeConversation.threadId && activeConversation.status === "loading_thread") return;
    if (routeThreadRestoreRef.current === routeThreadId && activeConversation.status !== "thread_error") return;
    void restoreThreadById(routeThreadId, "route");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversation.status, activeConversation.threadId, searchParams, user]);

  const filteredConversations = useMemo(() => {
    const query = historyQuery.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter((item) => `${item.title || ""} ${item.preview || ""}`.toLowerCase().includes(query));
  }, [conversations, historyQuery]);

  const historyThreads = filteredConversations.flatMap((conversation) => normalizeOyiThreads([{
    id: conversation.backendThreadId || conversation.id,
    title: conversation.title,
    preview: conversation.preview,
    updatedAt: conversation.updatedAt,
    messageCount: conversation.messageCount || conversation.messages.length,
  }], { activeThreadId: canonicalActiveThreadId || conversationId, source: conversation.backendThreadId ? "backend" : "local" }));
  const navigation = surfaceAdapter.navigation();
  const moduleLink = (key: string) => navigation.find((item) => item.key === key)?.href;
  const desktop = layout === "desktop";
  const mobileHomeNeedsContext = !desktop && !embedded && !resumeScope;
  const isHomeWelcome = !embedded && ["ai","home"].includes(moduleContext) && !chatMode && !recording && !liveOpen && !restoringThreadId;
  const greetingHour = new Date(suggestionClock).getHours();
  const greetingName = String(user?.full_name || "").trim().split(/\s+/)[0];
  const greeting = `${greetingHour < 12 ? "Good morning" : greetingHour < 18 ? "Good afternoon" : "Good evening"}${greetingName ? ", "+greetingName : ""}`;
  const historyView = oyiHistoryView({ threads: historyThreads, loading: historyLoading, error: historyError, activeThreadId: canonicalActiveThreadId });
  const controlsBusy = busy || Boolean(restoringThreadId) || homeSwitchBusy || homeSwitchBlocked || activeContext.switching;
  async function switchConversationHome(home: AvailableHomeContext) {
    if (controlsBusy || recording || liveOpen || interaction.action?.awaiting_user || interaction.canonical?.kind === "confirmation" || !interaction.online) return;
    if (home.home_id === activeContext.home_id && home.estate_id === activeContext.estate_id) return;
    setHomeSwitchBusy(true);
    setHomeSwitchError(null);
    try {
      const result = await activeContext.selectContext(home, { requireBackendConfirmation: true });
      if (!result.ok) {
        setHomeSwitchBlocked(true);
        setHomeSwitchError("Home switching could not be verified. Reload before continuing.");
        return;
      }
      // Never carry a previous home’s thread, pending actions or draft into the next home.
      startNewConversation();
      window.location.replace("/ai?module=home");
    } catch {
      setHomeSwitchBlocked(true);
      setHomeSwitchError("Home switching could not be verified. Reload before continuing.");
    } finally { setHomeSwitchBusy(false); }
  }
  useEffect(() => {
    const dock = moduleDockRef.current;
    const workspace = dock?.closest<HTMLElement>(".oyi-physical-workspace");
    if (!embedded || desktop || !dock || !workspace || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const height = Math.ceil(dock.getBoundingClientRect().height);
      if (height === 0) {
        workspace.style.removeProperty("--oyi-module-dock-inset");
        workspace.style.removeProperty("--oyi-module-content-padding");
        return;
      }
      const inset = `calc(${height}px + var(--kb,0px))`;
      if (workspace.style.getPropertyValue("--oyi-module-dock-inset") !== inset) {
        workspace.style.setProperty("--oyi-module-dock-inset", inset);
        workspace.style.setProperty("--oyi-module-content-padding", "12px");
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    measure();
    return () => {
      observer.disconnect();
      workspace.style.removeProperty("--oyi-module-dock-inset");
      workspace.style.removeProperty("--oyi-module-content-padding");
    };
  }, [desktop, embedded]);
  const welcomeLayout = desktop && !chatMode && !liveOpen && !recording && !restoringThreadId;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const week = new Date(today); week.setDate(week.getDate() - 6);
  const historyGroups = [
    { label: "Today", threads: historyThreads.filter((thread) => thread.updatedAt && new Date(thread.updatedAt) >= today) },
    { label: "Previous 7 days", threads: historyThreads.filter((thread) => thread.updatedAt && new Date(thread.updatedAt) >= week && new Date(thread.updatedAt) < today) },
    { label: "Earlier", threads: historyThreads.filter((thread) => !thread.updatedAt || new Date(thread.updatedAt) < week) },
  ];
  const selectHistory = (thread: (typeof historyThreads)[number]) => {
    const conversation = conversations.find((item) => (item.backendThreadId || item.id) === thread.id);
    if (conversation && !controlsBusy) void restoreConversation(conversation);
  };
  const endLiveVoice = () => {
    liveSessionRef.current?.end();
    window.requestAnimationFrame(() => (document.querySelector('.oyi-composer textarea') as HTMLTextAreaElement | null)?.focus());
  };
  const closeDrawers = () => { setSidebarOpen(false); setHistoryOpen(false); };
  const newConversation = () => { if (!controlsBusy) startNewConversation(); };
  const historyContent = (
    <div className="oyi-reference-history">
      <div className="oyi-reference-section-heading">
        <h2>Conversations</h2>
        <button type="button" className="oyi-icon-button oyi-reference-mobile-only" aria-label="Close history" onClick={closeDrawers}><X size={18} /></button>
      </div>
      {!desktop ? <button type="button" className="oyi-history-new oyi-mobile-history-new" disabled={controlsBusy} onClick={newConversation}><Plus size={18}/>New conversation</button> : null}
      <label className="oyi-reference-search"><Search size={16} aria-hidden="true" /><input aria-label="Search conversations" placeholder="Search conversations" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} /></label>
      {historyQuery && !historyThreads.length && !historyLoading && !historyError ? <p className="oyi-reference-hint">No matching conversations.</p> : null}
      <div inert={controlsBusy}>
        {historyView.status === "ready" ? <div className="oyi-desktop-history-groups">{historyGroups.filter((group) => group.threads.length).map((group) => <section key={group.label} aria-label={group.label}><h3>{group.label}</h3><OyiHistory view={{ ...historyView, threads: group.threads }} restoringThreadId={restoringThreadId} onSelect={selectHistory} /></section>)}</div> : <OyiHistory view={historyView} restoringThreadId={restoringThreadId} onRetry={() => setHistoryReload((value) => value + 1)} onSelect={selectHistory} />}
      </div>
    </div>
  );
  function reviewAutomationSuggestion(message:AiMessage){
    const draft=message.automation_suggestion;
    const expiry=suggestionExpiry(draft?.expires_at);
    if(!isSuggestionCurrent(expiry)){setTargetError("This suggestion has expired. Ask Oyi to generate a new one.");return;}
    if(!draft||!user?.id||!isSuggestionInScope(draft,user.id,activeContext.home_id,activeContext.estate_id)||activeContext.switching)return;
    try{sessionStorage.setItem("oyi:automation-review",JSON.stringify({actor_id:user.id,home_id:draft.home_id,estate_id:draft.estate_id,expires_at:expiry,proposal:draft.proposal}));window.location.assign("/automation?review=1");}catch{setTargetError("Could not open the suggestion review. Nothing was saved.");}
  }
  const renderMessage = (message: AiMessage) => {
    const deviceScope = activeContext.ready && !activeContext.switching && activeContext.home_id && activeContext.estate_id ? {homeId:activeContext.home_id,estateId:activeContext.estate_id}:null;
    const contextualId = deviceScope && message.role==="assistant" && !message.pending && message===messages[messages.length-1] && !message.confirmations?.length && !activeWorkflowFromUnknown(activeConversation.activeWorkflow) ? contextualDeviceId(message,deviceScope):null;
    const structuredReview=message.role==="assistant"&&message.confirmations?.some(c=>c.command==="automation.create"&&c.review?.kind==="scheduled_automation"&&Array.isArray(c.review.actions)&&c.review.actions.length>0);
                  const channelChoices=message.role==="assistant"&&message.suggested_actions?.some(a=>a.selection_mode==="multiple"&&(a.action_type||a.type)==="clarification_choice");
                  const communityCards = (message.cards || []).filter(card => card.type === "community_post");
                  const communityPresentation = message.role === "assistant" && shouldRenderSupport(message.display_mode) && communityCards.length > 0;
                  const communityIntro = communityPresentation && /^(?:Community post:|Official update:|Here are \d+ (?:official updates|community posts))/i.test(message.content.trim())
                    ? communityCards.length === 1
                      ? (communityCards[0].official ? "Here is the official announcement." : "Here is the community post.")
                      : (communityCards.every(card => card.official) ? "Here are the official announcements." : "Here are the community posts.")
                    : null;
                  const rawDisplayContent = communityIntro ?? (structuredReview ? "Review your automation before activating it." : channelChoices ? "Which channels control your lights? Your schedule is retained." : message.role === "assistant" && desktop && /^I understand the request, but Oyi does not have an enabled governed capability for it on this surface yet\.?$/i.test(message.content.trim()) ? "I can’t help with that request just yet." : message.content);
                  const visitorPresentation = message.role==="assistant" && !message.pending && deviceScope && user?.id
                    ? conversationVisitorPresentation(rawDisplayContent,message.cards||[],{estate_id:deviceScope.estateId,home_id:deviceScope.homeId}) : null;
                  const displayContent = visitorPresentation ? `${visitorPresentation.text} ${visitorPresentation.linkText}.` : rawDisplayContent;
                  const visitorCaption = visitorPresentation ? <div className="oyi-caption" aria-live={message===messages[messages.length-1]?"polite":undefined}><div className="oyi-caption-entry" data-kind="oyi_response"><p className="oyi-caption-line" data-kind="oyi_response"><span className="oyi-visually-hidden">Oyi: </span>{visitorPresentation.text} <Link prefetch={false} href={visitorPresentation.href} className="oyi-inline-detail-link"><OyiDetailLinkText>{visitorPresentation.linkText}</OyiDetailLinkText></Link></p></div></div> : null;
                  const support = shouldRenderSupport(message.display_mode);
                  const maintenanceCards = support && message.role==="assistant" && !message.pending && !visitorPresentation
                    ? (message.cards||[]).filter(card=>card.type==="maintenance_request") : [];
                  const exactMaintenance = maintenanceCards.length===1 ? readMaintenanceCard(maintenanceCards[0]) : null;
                  const inlineModuleActions = message.role==="assistant" && !message.pending && deviceScope && user?.id && !exactMaintenance && !visitorPresentation && !message.confirmations?.length ? (message.suggested_actions||[]).filter(action=>(action.action_type||action.type)==="navigation" && !action.target && typeof action.label==="string" && action.label.trim() && ["/maintenance","/security","/visitors","/utilities","/wallet","/community","/devices","/messages","/scenes","/automation","/services","/rooms","/notifications"].includes(action.route)) : [];
                  const moduleLinks = inlineModuleActions.length ? <>{inlineModuleActions.map((action,i)=><span key={action.route+":"+i}>{i?" · ":""}<Link prefetch={false} href={action.route} className="oyi-inline-detail-link"><OyiDetailLinkText>{action.label}</OyiDetailLinkText></Link></span>)}</>:null;
                  const remainingCards = exactMaintenance ? (message.cards||[]).filter(card=>card!==maintenanceCards[0]) : message.cards;
                  const renderCaption = (link?: React.ReactNode) => {
                    const inlineLink=link||moduleLinks;
                    const caption = inlineLink ? <div className="oyi-caption" aria-live={message===messages[messages.length-1]?"polite":undefined}><div className="oyi-caption-entry" data-kind="oyi_response"><p className="oyi-caption-line" data-kind="oyi_response"><span className="oyi-visually-hidden">Oyi: </span>{displayContent}{" "}{inlineLink}</p></div></div> : visitorCaption || <OyiCaption key={message.id} live={message === messages[messages.length - 1]} collapseAfter={900} entries={[{kind:message.role==="user"?"user_final":message.state==="clarification_required"?"clarification":"oyi_response",text:displayContent}]}/>;
                    return !desktop && message.role==="assistant" ? <OyiMobileReply text={displayContent} helpful={Boolean(helpfulResponses[message.id])} reading={readingReplyId===message.id} onListen={()=>speakResponse(displayContent,false,undefined,message.id)} onStopReading={stopReplyReading} onHelpful={()=>markHelpful(message)}>{caption}</OyiMobileReply>:caption;
                  };
                  return (
                  <article key={message.id} className="oyi-reference-message" data-role={message.role}>
                    <div className="oyi-reference-message-body">
                      {message.role==="assistant" ? <OyiTaskExpression evidence={message}/> : null}
                      {!message.pending ? exactMaintenance ? <ConversationMaintenanceCard key={exactMaintenance.request_id} card={exactMaintenance} estateId={activeContext.estate_id||null} homeId={activeContext.home_id||null} live={message===messages[messages.length-1]} ready={activeContext.ready&&!activeContext.switching} renderCaption={renderCaption}/> : renderCaption() : null}
                      {!message.pending && message.role === "assistant" && (message.persistence_saved === false || message.warnings?.some((warning) => /not saved|history/i.test(warning))) ? (
                        <OyiNotice tone="warning">This response could not be saved to History.</OyiNotice>
                      ) : null}
                      {!message.pending && message.role === "assistant" ? (
                        <>
                          {shouldRenderSupport(message.display_mode) ? <>
                            <StructuredCards cards={remainingCards} onTarget={openTarget} estateId={activeContext.estate_id || null} homeId={activeContext.home_id||null} live={message===messages[messages.length-1]} ready={activeContext.ready&&!activeContext.switching} />
                            <OperatingStatus execution={message.execution} />
                            {!message.confirmations?.length ? <ReviewCard workflow={message.execution?.workflow as Record<string, any> | undefined} /> : null}
                            <ActionLifecycleCard execution={message.execution} hasConfirmationPrompt={Boolean(message.confirmations?.length)} />
                            <ExecutionAccountability
                              executionSummary={message.executionSummary}
                              executionHistory={message.executionHistory}
                              approvalRequired={message.confirmations?.length ? false : message.approvalRequired}
                              trustScore={message.trustScore}
                              initiatorType={message.initiatorType}
                              approvedBy={message.approvedBy}
                            />
                            <NavigationTransition
                              route={message.navigation_route}
                              onStay={() => cancelledNavigationRef.current.add(message.id)}
                              onContinue={(route) => router.push(route)}
                            />
                            <SourceLabels sources={message.sources} />
                            <SuggestedActions actions={(message.suggested_actions||[]).filter(action=>!inlineModuleActions.includes(action))} onOpen={(route) => router.push(route)} onTarget={openTarget} />
                          </> : (message.presentation_policy?.primary === "execution" || Boolean(actionResultView({ execution: message.execution })?.terminal)) ? (
                            // An action outcome turn: the canonical action truth is its status.
                            <ActionLifecycleCard execution={message.execution} hasConfirmationPrompt={Boolean(message.confirmations?.length)} />
                          ) : null}
                          {!shouldRenderSupport(message.display_mode) ? <StructuredCards cards={(message.cards||[]).filter(card=>card.type==="visitor_pass")} onTarget={openTarget} estateId={activeContext.estate_id||null} homeId={activeContext.home_id||null} live={message===messages[messages.length-1]} ready={activeContext.ready&&!activeContext.switching}/> : null}
                        </>
                      ) : null}
                      {contextualId&&deviceScope?<ContextualDeviceCard key={String(user?.id||"")+":"+deviceScope.estateId+":"+deviceScope.homeId+":"+contextualId} deviceId={contextualId} {...deviceScope} disabled={controlsBusy||!interaction.online} onOpen={()=>openTarget({target_type:"device",target_id:contextualId,home_id:deviceScope.homeId,open_as:"page"})} onRequest={text=>void handleSend(text)}/>:null}
                      {message.role==="assistant"&&!message.pending?<ConversationalChoices key={message.id} actions={message.suggested_actions} disabled={controlsBusy||message!==messages[messages.length-1]} onChoose={(value,label)=>void handleSend(value,{displayLabel:label})}/>:null}
                      {message.role==="assistant"&&!message.pending&&message.automation_suggestion?.home_id===activeContext.home_id&&message.automation_suggestion?.estate_id===activeContext.estate_id&&message.automation_suggestion?.proposal?.enabled===false?<button type="button" disabled={controlsBusy} onClick={()=>reviewAutomationSuggestion(message)} className="mt-2 rounded-lg border border-[var(--ois-line-150)] px-3 py-2 text-sm text-sky-100 disabled:opacity-40">Review automation suggestion</button>:null}
                      {shouldRenderSupport(message.display_mode) && message.confirmations?.length ? message.confirmations.filter(confirmation => !messages.some(later => { const action = later.execution?.action; return Boolean(confirmation.action_id && action?.action_id === confirmation.action_id && terminalActionStatus(String(action.status || ""))); })).map((confirmation, index) => <ConfirmationCard key={String(confirmation?.ledger_id || confirmation?.id || index)} confirmation={confirmation} disabled={controlsBusy || message !== messages[messages.length - 1]} onDecision={decideConfirmation} />) : null}
                      {desktop && message.role === "assistant" && !message.pending ? (
                        <div className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--ois-line-55)] pt-2">
                          <button type="button" onClick={() => void copyResponse(displayContent)} className="grid h-7 w-7 place-items-center rounded-full text-[color:var(--ois-ink-300)] transition hover:bg-[var(--ois-wash-55)] hover:text-[color:var(--ois-ink-720)] active:scale-95" aria-label="Copy Oyi response"><Copy className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => speakResponse(displayContent)} className="grid h-7 w-7 place-items-center rounded-full text-[color:var(--ois-ink-300)] transition hover:bg-[var(--ois-wash-55)] hover:text-[color:var(--ois-ink-720)] active:scale-95" aria-label="Listen to Oyi response"><Volume2 className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => markHelpful(message)} className={`grid h-7 w-7 place-items-center rounded-full transition hover:bg-[var(--ois-wash-55)] active:scale-95 ${helpfulResponses[message.id] ? "text-sky-200" : "text-[color:var(--ois-ink-300)] hover:text-[color:var(--ois-ink-720)]"}`} aria-label="Mark Oyi response helpful"><ThumbsUp className={`h-3.5 w-3.5 ${helpfulResponses[message.id] ? "fill-current" : ""}`} /></button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                  );
                };

  const sharedComposer = (<div className="oyi-latest-dock">{mobileHomeNeedsContext ? <div className="oyi-mobile-session-status" role="status">
    {!authReady ? "Restoring your session…" : !user?.id || !token ? <Link href="/auth/login?next=%2Fai">Sign in to message Oyi</Link> : activeContext.loading || activeContext.switching ? "Loading your home…" : <Link href="/settings">Connect or select a home in Settings to message Oyi</Link>}
  </div> : null}{awayFromLatest&&messages.length>0?<button type="button" className="oyi-jump-latest" aria-label="Scroll to latest message" onClick={jumpLatest}><ChevronDown size={19}/></button>:null}<OyiComposer
          controlsLayout="expanded"
          capabilitySlot={<span title="Attachments are not supported in Oyi conversations yet."><button type="button" className="oyi-icon-button" disabled aria-label="Attachments unavailable" aria-describedby="oyi-attachment-help"><Plus size={20} /></button><span id="oyi-attachment-help" className="oyi-visually-hidden">Files and images cannot be attached to Oyi conversations yet. No file will be selected or uploaded.</span></span>}
          value={input} onChange={setInput} onSubmit={(value) => { void handleSend(value); }}
          turnInFlight={busy} disabled={mobileHomeNeedsContext || !interaction.online || Boolean(restoringThreadId) || homeSwitchBusy || homeSwitchBlocked || activeContext.switching}
          confirmationPending={Boolean(interaction.action?.awaiting_user) || interaction.canonical?.kind === "confirmation"}
          voiceAvailable={voiceAllowed && voiceAvailable} voiceActive={recording} voiceInterim={transcript} voiceLevels={audioLevels}
          voiceStatusLabel={voiceStarting ? "Allow microphone…" : voiceStopping ? "Finalizing…" : "Recording"}
          voiceElapsedSeconds={recordingSeconds} voiceStopping={voiceStarting || voiceStopping}
          onStartVoice={!voiceAllowed || liveOpen ? undefined : startVoiceCapture}
          liveVoiceActive={liveOpen}
          onEndLiveVoice={endLiveVoice}
          onStartLiveVoice={voiceAllowed ? () => {
            if (controlsBusy || recording || !interaction.online) return;
            const capture = voiceAdapterRef.current?.getSnapshot();
            if (capture?.status === "listening" || capture?.status === "transcribing" || capture?.permissionState === "prompt") return;
            stopReplyReading();
            window.speechSynthesis?.cancel();
            liveSessionRef.current?.start();
          } : undefined}
          onStopVoice={stopRecordingForReview}
          onSendVoice={() => finishVoiceCapture("send")}
          onCancelVoice={() => { stopVoiceCapture(); setTranscript(""); setAudioLevels([]); }}
        /></div>);
  const showEmbeddedToggle = desktop || messages.length > 0;
  const showEmbeddedReplies = showEmbeddedToggle && conversationExpanded;
  const embeddedNotice = !interaction.online || voiceError || targetError ? <>
    {!interaction.online ? <OyiNotice tone="offline">Reconnect to send a message.</OyiNotice> : null}
    {voiceError ? <OyiNotice tone="warning">{voiceError}</OyiNotice> : null}
    {targetError ? <OyiNotice tone="warning">{targetError}</OyiNotice> : null}
  </> : null;
  const embeddedThread = <>
    {showEmbeddedToggle ? <div className="oyi-embedded-toggle-row flex justify-end px-2"><button type="button" aria-expanded={showEmbeddedReplies} aria-controls={embeddedRepliesId} aria-label={showEmbeddedReplies?"Minimize Oyi conversation":"Expand Oyi conversation"} onClick={()=>setConversationExpanded(v=>!v)} className="oyi-embedded-toggle inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[color:var(--ois-ink-550)]">{desktop ? <>{showEmbeddedReplies?"Minimize":"Expand"}{showEmbeddedReplies?<ChevronDown size={14}/>:<ChevronUp size={14}/>}</> : showEmbeddedReplies ? <Minimize2 size={17} aria-hidden="true"/> : <Maximize2 size={17} aria-hidden="true"/>}</button></div> : null}
    <div id={embeddedRepliesId} className="oyi-embedded-replies" aria-live="polite" hidden={!showEmbeddedReplies || !(messages.length || embeddedNotice)}>{showEmbeddedReplies ? <>{embeddedNotice}{messages.map(renderMessage)}<div ref={bottomRef}/></> : null}</div>
  </>;
  if (embedded) return <section ref={moduleDockRef} className="oyi-embedded-conversation" aria-label="Oyi contextual conversation" data-expanded={showEmbeddedReplies}>
    {!desktop && !showEmbeddedReplies && embeddedNotice ? <div className="oyi-embedded-notice" role="status">{embeddedNotice}</div> : null}
    {desktop ? embeddedThread : showEmbeddedToggle ? <div className="oyi-embedded-thread" data-expanded={showEmbeddedReplies}>{embeddedThread}</div> : null}
    {liveOpen ? <OyiLiveVoiceHub state={liveVoice} onEnd={endLiveVoice} onResume={() => { if (navigator.onLine && !controlsBusy) liveSessionRef.current?.resume(); }} /> : null}
    {sharedComposer}
  </section>;
  const conversationOnly = (
    <div className="oyi-reference" data-has-conversation={chatMode} data-consumer-desktop={desktop} data-welcome-layout={welcomeLayout}>
      {desktop ? <ConsumerDesktopRail active="Home" collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(value => !value)} toggleLabel="Toggle conversations"/> : null}
      {!desktop?<MobileDrawer open={sidebarOpen} onClose={() => { closeDrawers(); mobileNavigationTrigger.current?.focus(); }} blocked={controlsBusy} onNew={newConversation} onThread={id=>{void restoreThreadById(id,"history");}}/>:null}
      <OyiShell
        label="Oyi conversation"
        sidebarOpen={desktop&&sidebarOpen}
        sidebarCollapsed={sidebarCollapsed}
        historyOpen={desktop&&historyOpen}
        onDismissSidebar={() => setSidebarOpen(false)}
        onDismissHistory={() => setHistoryOpen(false)}
        contextSelector={desktop && surfaceAdapter.context().scopeLabel ? <details className="oyi-home-switcher" onKeyDown={(event) => { if (event.key === "Escape" && !homeSwitchBusy) { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}><summary className="oyi-desktop-home-context" aria-label="Switch home">{surfaceAdapter.context().scopeLabel}<ChevronDown size={14} /></summary><div className="oyi-home-switcher-menu"><h3>Choose your home</h3>{activeContext.loading ? <p>Loading linked homes…</p> : activeContext.available_contexts.length ? activeContext.available_contexts.map((home) => { const selected = home.home_id === activeContext.home_id && home.estate_id === activeContext.estate_id; return <button type="button" key={`${home.estate_id}:${home.home_id}`} disabled={controlsBusy || recording || liveOpen || Boolean(interaction.action?.awaiting_user) || interaction.canonical?.kind === "confirmation" || !interaction.online || selected} onClick={() => void switchConversationHome(home)}><Building2 size={17} /><span><strong>{home.home_name || [home.block, home.unit].filter(Boolean).join(" / ") || "Home"}</strong><small>{home.estate_name || "Estate"}</small></span>{selected ? <Check size={15} /> : null}</button>; }) : <p>No linked homes available.</p>}{homeSwitchBusy ? <p role="status">Switching home…</p> : null}{homeSwitchError ? <p role="alert">{homeSwitchError} <button type="button" onClick={() => window.location.replace("/ai?module=home")}>Reload</button></p> : null}</div></details> : null}
        topRail={!desktop ? <>
          <button ref={mobileNavigationTrigger} type="button" className="oyi-icon-button" aria-label="Open navigation" aria-expanded={sidebarOpen} onClick={() => {
            setHistoryOpen(false);
            setSidebarOpen((value) => !value);
          }}><Menu size={20} /></button>
          <span className="oyi-mobile-title">Oyi</span>
        </> : null}
        topRailEnd={!desktop?<MobileHeaderActions/>:<div className="oyi-desktop-header-actions">
          {moduleLink("messages") ? <div className="oyi-desktop-global"><MessagesInboxButton /></div> : null}
          {moduleLink("activity") ? <a className="oyi-desktop-global" href="/notifications" title="Notifications and activity" aria-label="Notifications and activity"><Bell size={19} /><UnreadBadge count={unreadNotifications} kind="notifications"/></a> : null}
          {sidebarCollapsed ? <button type="button" className="oyi-icon-button" aria-label="New conversation" disabled={controlsBusy} onClick={newConversation}><Plus size={20} /></button> : null}
        </div>}
        surfaceNavigation={null}
        sidebar={desktop ? <div className="oyi-desktop-history"><button type="button" className="oyi-history-new" disabled={controlsBusy} onClick={newConversation}><Plus size={18} />New conversation</button>{historyContent}{surfaceAdapter.context().scopeLabel ? <p className="oyi-desktop-context">{surfaceAdapter.context().scopeLabel}</p> : null}</div> : null}
        history={desktop?historyContent:null}
        mainCanvas={!chatMode && !liveOpen ? <>
          <span className="oyi-visually-hidden" role="status" aria-live="polite">{interaction.label}</span>
          {isHomeWelcome ? <section className="oyi-home-welcome" aria-label="Oyi Home"><div className="oyi-home-greeting"><h1>{greeting}</h1><p>What would you like to do?</p></div>{homeSuggestionScope ? <div className="oyi-home-matters" data-live-matters={currentHomeSuggestions.length>0} aria-label={currentHomeSuggestions.length ? "Relevant household matters" : "Conversation starters"}>{suggestions.slice(0, 3).map((item,index)=>{const domain=String(item.domain||item.label).toLowerCase();const deviceIcons:Record<string,typeof Lightbulb>={climate:AirVent,fan:Fan,media:Tv,lock:Lock,light:Lightbulb,switch:Plug,device:Cpu};const namedClimate=/\b(ac|air conditioner|thermostat)\b/i.test(item.label);const Icon=domain==="device"?(item.device_kind==="climate"||namedClimate?AirVent:deviceIcons[item.device_kind||"device"]||Cpu):/automation|scene|activity/.test(domain)?Activity:/wallet|pay|balance|utilit/.test(domain)?Wallet:/visitor|guest|access|security/.test(domain)?DoorOpen:/maintenance|repair/.test(domain)?Wrench:/message|notification|community/.test(domain)?Bell:Building2;return <button key={item.id||item.label} type="button" data-priority={item.urgency==="urgent"||item.urgency==="act"?"attention":"normal"} data-leading={index===0} disabled={controlsBusy||!interaction.online} onClick={()=>submitSuggestion(item)}><span className="oyi-home-matter-icon"><Icon size={17}/></span><span className="oyi-home-matter-copy"><strong>{item.label}</strong>{item.id&&item.description?<small>{item.description}</small>:null}</span><ChevronDown className="oyi-home-matter-arrow" size={15}/></button>})}</div>:null}</section> : <OyiOrb size="large" state={orbState} />}
        </> : null}
        caption={<>
          {recording ? <OyiCaption entries={[{ kind: "truth_note", text: voiceStarting ? "Waiting for microphone permission…" : voiceStopping ? "Finalizing transcription…" : transcript || "I'm listening…" }]} /> : null}
          {!interaction.online ? <OyiNotice tone="offline">You’re offline. Reconnect to send a message.</OyiNotice> : null}
          {targetError ? <OyiNotice tone="warning">{targetError}</OyiNotice> : null}
          {voiceError ? <OyiNotice tone="warning">{voiceError}</OyiNotice> : null}
          {restoringThreadId ? <span className="oyi-history-loading" role="status"><span className="oyi-turn-progress-dot" aria-hidden="true"/>Loading conversation…</span> : null}
          <div className="oyi-reference-replies">
            {messages.map(renderMessage)}
            <div ref={bottomRef} aria-hidden="true" />
          </div>
        </>}
        suggestions={!isHomeWelcome && !chatMode && !recording && !liveOpen && !restoringThreadId ? <OyiSuggestions items={normalizeOyiSuggestions(suggestions.slice(0, 3), { source: "seed" })} renderIcon={desktop ? (item) => { const label = item.label.toLowerCase(); const Icon = /device|light|climate|tv|switch/.test(label) ? Lightbulb : /happening|status|activity/.test(label) ? Activity : /wallet|pay|balance/.test(label) ? Wallet : /visitor|guest|access/.test(label) ? DoorOpen : /maintenance|repair/.test(label) ? Wrench : Building2; return <Icon size={16} />; } : undefined} onSelect={(item) => { if (!controlsBusy && interaction.online) { const original=suggestions.slice(0,3).find(x=>x.label===item.label&&x.prompt===(item.prompt||undefined)); if(original)submitSuggestion(original); } }} /> : null}
        voiceHub={liveOpen ? <OyiLiveVoiceHub state={liveVoice} onEnd={endLiveVoice} onResume={() => { if (navigator.onLine && !controlsBusy) liveSessionRef.current?.resume(); }} /> : null}
        composer={sharedComposer}
      />
    </div>
  );
  // Match the current authenticated home before mounting the model. The
  // ordinary conversation and its controller stay unchanged without a grant.
  const spatial = activeContext.ready && !activeContext.switching && user?.id && token &&
    spatialSession?.actorId === user.id && spatialSession.contextKey === activeContext.contextKey
    ? spatialSession : null;
  if (!spatial) return conversationOnly;
  return <div style={{ height: "var(--vvh, 100dvh)" }}><OyiSpatialWorkspace adapter={surfaceAdapter} model={spatial.model}
    conversationOnly={conversationOnly} spatialCanvas={spatial.canvas} header={spatial.header}
    activeKey={spatial.activeKey} panelKind={spatialChat ? "conversation" : "plan"}
    onNavigate={action => action.kind === "module" ? router.push(action.module.href) : spatial.onNavigate(action)}
    contextPanel={<div className="oyi-host-spatial-card">
      <div hidden={spatialChat}>{spatial.plan}<button className="oyi-host-spatial-ask" type="button" onClick={() => setSpatialChat(true)}>Ask Oyi about your home</button></div>
      <div className="oyi-host-spatial-chat" hidden={!spatialChat}>
        <button type="button" className="oyi-host-spatial-ask" onClick={() => setSpatialChat(false)}>‹ Floor plan</button>
        <div className="oyi-host-spatial-replies" aria-live="polite">{embeddedNotice}{messages.map(renderMessage)}<div ref={bottomRef}/></div>
        {liveOpen ? <OyiLiveVoiceHub state={liveVoice} onEnd={endLiveVoice} onResume={() => { if (navigator.onLine && !controlsBusy) liveSessionRef.current?.resume(); }} /> : null}
        {sharedComposer}
      </div>
    </div>} /></div>;
}

export default function OyiAiCommandCenter({ embedded = false, selectedDeviceId = null, selectedVisitorId = null, selectedCameraId = null, selectedPostId = null, selectedTransactionId = null, selectedServiceId = null, selectedMaintenanceId = null, embeddedModule = "security", settingsCategory, spatialSession }: WorkspaceProps) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#02060b]" />}>
      <OyiAiCommandCenterContent embedded={embedded} selectedDeviceId={selectedDeviceId} selectedVisitorId={selectedVisitorId} selectedCameraId={selectedCameraId} selectedPostId={selectedPostId} selectedTransactionId={selectedTransactionId} selectedServiceId={selectedServiceId} selectedMaintenanceId={selectedMaintenanceId} embeddedModule={embeddedModule} settingsCategory={settingsCategory} spatialSession={spatialSession} />
    </Suspense>
  );
}
