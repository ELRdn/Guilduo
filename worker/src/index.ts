import { timePhase, withRequestTiming } from "./request-timing.ts";
import { PUBLIC_EVENT_NAMES, validPublicEvent } from "../../shared/public-measurement.ts";
import { productivityRoute } from "./productivity.ts";
import {projectView,projectCommand,checkProjectWrite,denyProject,limitedScopes,type ProjectCommand} from "./quest-projects.ts";
import { FOCUS_TOOLS, suggestionInput } from "../../shared/focus.ts";
import {companion,suggestAssignee} from "./focus-profile.ts";
import { focusWeb, focusTool } from "./focus-store.ts";
import { KNOWLEDGE_TOOLS } from "../../shared/knowledge.ts";
import { dispatchKnowledgeIndex, processKnowledgeIndex } from "./knowledge-index.ts";
import { authorizeKnowledge, captureKnowledge, searchKnowledge, knowledgeDb, knowledgeAvailable, getKnowledgeSettings, setKnowledgeSettings, knowledgeHistory, restoreKnowledge, deleteKnowledge, resolveKnowledgeConflict, knowledgeOperation, getNoteShare, changeNoteShare } from "./knowledge-store.ts";
import {
  DomainError,
  archiveQuests,
  assertScope,
  batchScoreQuests,
  batchUpdateQuests,
  battleCommand,
  buyReward,
  characterState,
  createQuest,
  getBattleSession,
  getQuest,
  getQuestTree,
  linkExternalRecord,
  listAgentHandoffs,
  listEvents,
  listQuestPage,
  listQuests,
  patchQuest,
  proposeQuestSlot,
  purgeManagedFocusLinks,
  scoreQuest,
  setOccurrence,
  finishParent,
  migrateState,
  todayText,
  transitionQuestHandoff,
} from "../../server/questforge-domain.ts";
import type { DomainInput, DomainRecord } from "../../server/questforge-domain.ts";
import { listHumanRequests, preserveRelayState, requestHumanReview, respondHumanReview, type RelayContext } from "../../server/human-requests.ts";
import { HUMAN_REQUEST_FORM_SCHEMA } from "../../shared/review-form.ts";
import { setQuestRelay, advanceQuestRelay } from "../../server/quest-relay.ts";
import { PRACTICAL_TOOLS, IMAGE_IDS_SCHEMA } from "./practical-tools.ts";
import { cleanupQuestImages, deleteOwnerQuestImages, exportOwnerQuestImages, listQuestImages, prepareQuestImage, uploadQuestImage, readQuestImage, removeQuestImage, validateImageReferences, questImageToolPayload, questImageToolResult } from "./quest-images.ts";
import { mutateState, prepareStateTransaction, readState, writeState } from "./appwrite-store.ts";
import { handleNotifications, onStateWritten, sendDueNotifications } from "./notifications.ts";
import { authenticateRequest } from "./security.ts";
import { MCP_PROTOCOL_VERSION, mcpPingResponse, negotiateMcpProtocolVersion, validateMcpEnvelope, validateMcpHttpRequest, validateMcpToolInput } from "./mcp-transport.ts";
import {
  approveAuthorization,
  authorizePage,
  deleteAuthorizedClient,
  getAuthorizedClient,
  logOAuthFailure,
  listAuthorizedClients,
  noteAuthorizedClientUse,
  oauthMetadata,
  oauthOperationForRequest,
  protectedResourceMetadata,
  registerClient,
  revokeAuthorizedClient,
  revokeToken,
  tokenEndpoint,
} from "./oauth.ts";
import { oauthStorageKind } from "./oauth-record-store.ts";
import {
  bumpAgentAvatarVersion,
  createAgent,
  deleteAgentConnection,
  getAgent,
  getAgentConnection,
  getAgentForClient,
  linkAgentConnection,
  listAllAgentConnections,
  listAgentConnections,
  listAgents,
  noteAgentConnectionUse,
  relinkAgentConnection,
  unlinkAgentConnection,
  updateAgent,
} from "./agent-store.ts";
import { deleteAgentAvatarAsset, getAgentAvatarObject, MAX_AVATAR_BYTES, putAgentAvatar } from "./agent-avatar-store.ts";
import { deleteProfileAvatarAsset, getProfileAvatarObject, putProfileAvatar } from "./profile-avatar-store.ts";
import { planAgentAvatarCleanup } from "./agent-avatar-cleanup.ts";
import {
  calendarSchedule,
  configureIntegration,
  convertCalendarEvent,
  exportQuestToGoogleTasks,
  listIntegrationResources,
  listIntegrations,
  resolveGoogleTaskConflict,
  syncIntegration,
} from "./integrations.ts";
import {
  applyTogglFocusAttribution,
  configureTogglFocus,
  connectTogglFocus,
  getTogglFocusEstimateInsights,
  getTogglFocusTracking,
  isTogglFocusAutoCreateEnabled,
  isTogglFocusService,
  listTogglFocusEntries,
  listTogglFocusResources,
  previewTogglFocusAttribution,
  purgeTogglFocus,
  startTogglFocusTracking,
  stopTogglFocusTracking,
  syncQuestToTogglFocus,
} from "./toggl-focus.ts";
import { listDueIntegrationAccounts } from "./integration-store.ts";
import { beginIntegrationConnect, disconnectIntegration, handleProviderCallback } from "./provider-oauth.ts";
import { handleMcpNext } from "./mcp-server.ts";
import { mcpOriginForRequest, primaryMcpOrigin, providerOAuthOriginForRequest } from "./mcp-origin.ts";
import {
  createWebhook,
  deletePlugin,
  deleteWebhook,
  deliverEvent,
  installPlugin,
  listPlugins,
  listWebhooks,
  retryDeliveries,
  validateManifest,
} from "./extensions.ts";
import type { WebhookEvent } from "./extensions.ts";
import {
  acceptFriendRequest,
  acceptPartyInvite,
  createParty,
  declineFriendRequest,
  findProfileByHandle,
  getOwnProfile,
  getOwnProfileAvatarState,
  getParty,
  inviteToParty,
  leaveParty,
  listFriendRequests,
  listFriends,
  removeFriend,
  removePartyMember,
  removeProfileAvatar,
  sendFriendRequest,
  upsertProfile,
  activateProfileAvatar,
} from "./social-store.ts";
import type { FocusInput } from "./toggl-focus.ts";
import type { AuthIdentity } from "./security.ts";
import type { AgentConnectionRecord, AgentRecord } from "./agent-store.ts";
import type { JsonRecord, R2ObjectLike, WorkerEnv, WorkerError } from "./worker-types.ts";
import { isQuest } from "../../types/questforge.ts";
import type { Quest, QuestForgeState } from "../../types/questforge.ts";
import { assertAgentAccess, getAgentAccessMap, listAgentPage } from "./agent-store.ts";
import { getBillingStatus, selectFreeAgents, listCreditLedger, getBillingAdminReport } from "./billing-store.ts";
import { createCheckout, createPortal, handleStripeWebhook, reconcileBilling, runBillingMaintenance } from "./stripe-billing.ts";
import { estimateDecision, executeDecision, getDecision, applyDecision, getDecisionReconciliationReport, reconcileDecisionSettlement } from "./jev.ts";
import { appendAnalyticsOutbox, flushAnalyticsOutbox, analyticsBackground, handleAnalyticsPublic, handleAnalyticsOwner, analyticsAdminReport, requireAnalyticsAdmin, deleteAnalyticsAccount, purgeLaunchAnalytics, recordAgentConnection, boundedAnalyticsBody } from "./launch-analytics.ts";

type WorkerIdentity = AuthIdentity & {
  agentConnection?: AgentConnectionRecord | null;
  restrictedShared?: boolean;
  projectCommand?: ProjectCommand;
  agent?: AgentRecord;
  connectionScopes?: string[];
  agentAllowedScopes?: string[];
  effectiveExecutionScopes?: string[];
};
type WorkerContext = { waitUntil(promise: Promise<unknown>): void };
type WorkerArgs = JsonRecord;
type McpArgs = JsonRecord & {
  questId?: string;
  agentId?: string;
  direction?: "up" | "down" | string;
  dryRun?: boolean;
  date?: string;
  includeCalendar?: boolean;
  period?: ReviewPeriod;
  anchorDate?: string;
  eventId?: string;
  calendarId?: string;
  overrides?: JsonRecord;
  expectedUpdatedAt?: string;
  expectedState?: string;
  handoffState?: string;
  note?: string;
  blockedReason?: string;
  artifactUrl?: string;
  handle?: string;
  receiverUid?: string;
  requestId?: string;
  decision?: "accept" | "decline" | string;
  friendUid?: string;
  memberUid?: string;
  service?: string;
  strategy?: string;
  command?: string;
  commandId?: string;
  expectedTurn?: number;
  postponeDays?: number;
  eventType?: string;
  cursor?: number | string;
  limit?: number;
};
type JsonHeaders = Record<string, string>;
type MutationResult = JsonRecord & { quest?: Quest; event?: JsonRecord; events?: JsonRecord[]; focus?: JsonRecord; external?: unknown };
type ReviewPeriod = "day" | "week";

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "");
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "internal_error";
}

function avatarActivationDefinitelyNotApplied(error: unknown): boolean {
  const code = errorCode(error);
  return code === "agent_conflict" || code === "agent_not_found" || code === "agent_archived";
}

function errorStatus(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : undefined;
}

async function requestRecord(request: Request): Promise<JsonRecord> {
  return asRecord(await request.json().catch(() => null));
}

function webhookEvent(value: JsonRecord): WebhookEvent {
  return { ...value, id: String(value.id || ""), type: String(value.type || "") };
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new DomainError(400, `${field}_required`, `${field} is required.`);
  return value;
}

function asDomainInput(value: JsonRecord): DomainInput {
  // The MCP/REST boundary has already been reduced to a plain record; domain validation owns field validation.
  return value as DomainInput;
}

function asFocusInput(value: JsonRecord): FocusInput {
  // Focus-specific validators perform the runtime checks after this boundary conversion.
  return value as FocusInput;
}

const QUEST_INPUT_PROPERTIES = {
  kind: { type: "string", enum: ["habit", "daily", "todo", "reward"] },
  title: { type: "string", maxLength: 80 }, notes: { type: "string", maxLength: 180 }, category: { type: "string", maxLength: 40 },
  planningState: { type: "string", enum: ["scheduled", "backlog"] }, lifecycleState: { type: "string", enum: ["active", "completed", "archived"] },
  planningMode: { type: "string", enum: ["on_date", "until_due"] }, scheduledDate: { type: "string", format: "date" },
  scheduledTime: { type: "string", pattern: "^(?:[01]\\d|2[0-3]):[0-5]\\d$" }, dueDate: { type: "string", format: "date" },
  repeat: { type: "string", enum: ["none", "daily", "weekdays", "weekly", "monthly"] },
  difficulty: { type: "string", enum: ["trivial", "easy", "medium", "hard"] }, tags: { type: "array", items: { type: "string" }, maxItems: 6 },
  estimatedMinutes: { type: "integer", minimum: 0 }, actualMinutes: { type: "integer", minimum: 0 },
  completionCriteria: { type: "string", maxLength: 300 }, nextAction: { type: "string", maxLength: 180 },
  impact: { type: "string", enum: ["low", "medium", "high"] }, isBlockingOthers: { type: "boolean" },
  dependencyIds: { type: "array", items: { type: "string" }, maxItems: 20 },
  parentQuestId: { type: "string", maxLength: 120 },
  reminders: { type: ["array", "null"], maxItems: 3, items: { type: "integer", minimum: 0, maximum: 1440 }, description: "Minutes before the scheduled time to remind the person (0 = at the start). null follows their notification settings; [] turns reminders off." },
  icon: { type: "string", maxLength: 16, description: "One emoji shown before the title; empty string removes it. An Agent cannot replace an emoji the person chose." },
  handoff: {
    type: "object",
    properties: {
      note: { type: "string", maxLength: 500 },
      blockedReason: { type: "string", maxLength: 500 },
      artifactUrl: { type: "string", format: "uri" },
      startedAt: { type: "string", format: "date-time" },
      reviewRequestedAt: { type: "string", format: "date-time" },
      reviewedAt: { type: "string", format: "date-time" },
      reviewedBy: { type: "string", maxLength: 120 },
    },
  },
  assignee: {
    type: "object",
    required: ["type", "id", "label"],
    properties: {
      type: { type: "string", enum: ["self", "human", "agent"] },
      id: { type: "string", minLength: 1, maxLength: 120 },
      label: { type: "string", minLength: 1, maxLength: 80 },
      handoffState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"], default: "none" },
    },
  },
};

const LIST_QUEST_PROPERTIES = {
  view: { type: "string", enum: ["today", "week", "future", "backlog", "completed", "archive", "all"], default: "all" },
  date: { type: "string", format: "date" }, kind: QUEST_INPUT_PROPERTIES.kind, category: { type: "string" }, tag: { type: "string" },
  planningState: QUEST_INPUT_PROPERTIES.planningState, lifecycleState: QUEST_INPUT_PROPERTIES.lifecycleState,
  parentQuestId: QUEST_INPUT_PROPERTIES.parentQuestId, rootOnly: { type: "boolean", default: false },
  from: { type: "string", format: "date" }, to: { type: "string", format: "date" }, search: { type: "string" },
  limit: { type: "integer", minimum: 1, maximum: 200, default: 100 }, cursor: { type: "string" },
};

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// Modifying existing user data is destructive for connector review/confirmation purposes.
const WRITE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
const IDEMPOTENT_WRITE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const DESTRUCTIVE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
const DESTRUCTIVE_IDEMPOTENT_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const OPEN_WORLD_READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const OPEN_WORLD_WRITE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const OPEN_WORLD_IDEMPOTENT_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const TELEMETRY_EVENT_NAMES = new Set(["web_vitals", "js_error", "sync_success", "sync_failure", "first_quest_complete", "mcp_connection_success", "agent_assignment_success", ...PUBLIC_EVENT_NAMES]);

const QUEST_OBJECT = { type: "object" };
const HUMAN_REVIEW_INPUT = {
  questId: { type: "string", minLength: 1 }, requestKey: { type: "string", minLength: 1, maxLength: 120 },
  title: { type: "string", minLength: 1, maxLength: 80 }, reason: { type: "string", minLength: 1, maxLength: 1000 },
  checkTarget: { type: "string", minLength: 1, maxLength: 1000 }, completionCriteria: { type: "string", minLength: 1, maxLength: 300 },
  artifactUrl: { type: "string", maxLength: 500 }, attachmentIds: IMAGE_IDS_SCHEMA, form: HUMAN_REQUEST_FORM_SCHEMA, expectedUpdatedAt: { type: "string" }, dryRun: { type: "boolean", default: true },
};
const HUMAN_REVIEW_OUTPUT = { type: "object", properties: { dryRun: { type: "boolean" }, reused: { type: "boolean" }, quest: QUEST_OBJECT, events: { type: "array", items: QUEST_OBJECT } }, required: ["dryRun", "reused", "quest", "events"], additionalProperties: false };
const QUEST_LIST_PAGE_OUTPUT = {
  type: "object",
  properties: { quests: { type: "array", items: QUEST_OBJECT }, total: { type: "integer" }, limit: { type: "integer" }, nextCursor: { type: ["string", "null"] } },
  additionalProperties: false,
};
const QUEST_AND_EVENT_OUTPUT = {
  type: "object",
  properties: { quest: QUEST_OBJECT, event: QUEST_OBJECT, events: { type: "array", items: QUEST_OBJECT } },
  additionalProperties: false,
};
const AGENT_ASSIGNMENT_OUTPUT = {
  type: "object",
  properties: { dryRun: { type: "boolean" }, quest: QUEST_OBJECT, event: QUEST_OBJECT, events: { type: "array", items: QUEST_OBJECT } },
  additionalProperties: false,
};
const BATCH_OUTPUT = {
  type: "object",
  properties: { dryRun: { type: "boolean" }, count: { type: "integer" }, quests: { type: "array", items: QUEST_OBJECT }, events: { type: "array", items: QUEST_OBJECT } },
  additionalProperties: false,
};
const CHARACTER_OUTPUT = { type: "object", properties: { character: QUEST_OBJECT }, additionalProperties: false };
const SCORE_OUTPUT = {
  type: "object",
  properties: { quest: QUEST_OBJECT, reward: QUEST_OBJECT, rewardGranted: { type: "boolean" }, character: QUEST_OBJECT, battle: QUEST_OBJECT, event: QUEST_OBJECT },
  additionalProperties: false,
};
const BATCH_SCORE_OUTPUT = {
  type: "object",
  properties: {
    dryRun: { type: "boolean" }, count: { type: "integer" },
    quests: { type: "array", items: QUEST_OBJECT },
    rewards: { type: "array", items: QUEST_OBJECT },
    character: QUEST_OBJECT, battle: QUEST_OBJECT,
    events: { type: "array", items: QUEST_OBJECT },
  },
  additionalProperties: false,
};
const REWARD_OUTPUT = { type: "object", properties: { quest: QUEST_OBJECT, cost: { type: "integer" }, character: QUEST_OBJECT, event: QUEST_OBJECT }, additionalProperties: false };
const SYNC_OUTPUT = {
  type: "object",
  properties: {
    service: { type: "string" }, direction: { type: "string" }, dryRun: { type: "boolean" },
    created: { type: "integer" }, updated: { type: "integer" }, skipped: { type: "integer" }, conflicts: { type: "integer" },
    preview: { type: "array", items: QUEST_OBJECT },
  },
  additionalProperties: false,
};
const GENERIC_OBJECT_OUTPUT = { type: "object", additionalProperties: true };
const DAILY_BRIEF_OUTPUT = {
  type: "object",
  properties: { date: { type: "string" }, quests: QUEST_LIST_PAGE_OUTPUT, character: QUEST_OBJECT, calendar: GENERIC_OBJECT_OUTPUT },
  additionalProperties: false,
};
const REVIEW_SUMMARY_OUTPUT = {
  type: "object",
  properties: {
    period: { type: "string", enum: ["day", "week"] }, anchorDate: { type: "string" }, from: { type: "string" },
    questsCompleted: { type: "integer" }, questsCreated: { type: "integer" }, questsFailed: { type: "integer" },
    rewardsEarned: { type: "integer" }, eventsLogged: { type: "integer" }, focusMinutes: { type: "integer" },
    topTags: { type: "array", items: QUEST_OBJECT }, character: QUEST_OBJECT,
  },
  additionalProperties: false,
};
const PAGED_EVENTS_OUTPUT = {
  type: "object",
  properties: { events: { type: "array", items: QUEST_OBJECT }, total: { type: "integer" }, limit: { type: "integer" }, nextCursor: { type: ["string", "null"] } },
  additionalProperties: false,
};
const QUEST_TREE_OUTPUT = {
  type: "object",
  properties: {
    roots: { type: "array", items: QUEST_OBJECT },
    nodes: { type: "array", items: QUEST_OBJECT },
    total: { type: "integer" },
    summary: { type: "object", properties: { childrenTotal: { type: "integer" }, childrenCompleted: { type: "integer" }, progressPercent: { type: "integer" } }, additionalProperties: false },
  },
  additionalProperties: false,
};
const HANDOFF_OUTPUT = {
  type: "object",
  properties: { dryRun: { type: "boolean" }, quest: QUEST_OBJECT, event: QUEST_OBJECT, events: { type: "array", items: QUEST_OBJECT } },
  additionalProperties: false,
};
const AGENT_SCOPES = [
  "chat:read", "chat:write",
  "knowledge:read", "knowledge:write",
  "quests:read", "quests:write", "character:read", "rewards:write",
  "integrations:read", "integrations:sync", "events:read", "webhooks:manage", "plugins:manage", "profiles:read", "profiles:write",
  "friends:read", "friends:write", "parties:read", "parties:write",
  "battle:read", "battle:write", "agents:read",
];
const AGENT_PUBLIC_RESPONSE_SCHEMA = {
  type: "object",
  required: [
    "uid", "agentId", "displayName", "provider", "role", "instructions", "status", "allowedScopes",
    "defaultHandoffState", "reviewRequired", "dryRunDefault", "createdAt", "updatedAt", "avatarVersion", "hasCustomAvatar",
  ],
  properties: {
    uid: { type: "string" }, agentId: { type: "string" }, displayName: { type: "string" }, provider: { type: "string" },
    role: { type: "string" }, instructions: { type: "string" }, status: { type: "string", enum: ["active", "disabled", "archived"] },
    allowedScopes: { type: "array", items: { type: "string", enum: AGENT_SCOPES } },
    questProjects: { type:"array", items:{type:"string"} },
    defaultHandoffState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, reviewRequired: { type: "boolean" }, dryRunDefault: { type: "boolean" },
    createdAt: { type: "string" }, updatedAt: { type: "string" },
    avatarVersion: { type: "integer", minimum: 0 }, hasCustomAvatar: { type: "boolean" },
    planAllowed: { type: "boolean" }, restrictionReason: { type: ["string", "null"] },
  },
  additionalProperties: false,
};
const AGENT_LIST_OUTPUT = {
  type: "object",
  required: ["agents"],
  properties: { agents: { type: "array", items: AGENT_PUBLIC_RESPONSE_SCHEMA } },
  additionalProperties: false,
};
const AGENT_CONNECTION_OBJECT = {
  type: "object",
  required: ["clientId", "clientName", "scopes", "firstConnectedAt", "lastUsedAt", "revokedAt"],
  properties: {
    clientId: { type: "string" }, clientName: { type: "string" }, scopes: { type: "array", items: { type: "string" } },
    allowedAgentIds: { type: "array", items: { type: "string" }, maxItems: 20 },
    firstConnectedAt: { type: "string" }, lastUsedAt: { type: "string" }, revokedAt: { type: ["string", "null"] },
  },
  additionalProperties: false,
};
const AGENT_LINK_OUTPUT = {
  type: "object",
  required: ["linked", "stale", "agent", "connection"],
  properties: {
    linked: { type: "boolean" }, relinked: { type: "boolean" }, unlinked: { type: "boolean" }, stale: { type: "boolean" },
    agent: { anyOf: [AGENT_PUBLIC_RESPONSE_SCHEMA, { type: "null" }] },
    connection: { anyOf: [AGENT_CONNECTION_OBJECT, { type: "null" }] },
  },
  additionalProperties: false,
};
const AGENT_CONTEXT_OUTPUT = {
  type: "object",
  required: ["agent", "clientId", "connectionScopes", "agentAllowedScopes", "effectiveExecutionScopes", "effectiveScopes", "linked"],
  properties: {
    agent: { anyOf: [AGENT_PUBLIC_RESPONSE_SCHEMA, { type: "null" }] },
    clientId: { type: ["string", "null"] },
    allowedAgentIds: { type: "array", items: { type: "string" }, maxItems: 20 },
    requiresAgentSelection: { type: "boolean" },
    connectionScopes: { type: "array", items: { type: "string" } },
    agentAllowedScopes: { type: "array", items: { type: "string", enum: AGENT_SCOPES } },
    effectiveExecutionScopes: { type: "array", items: { type: "string" } },
    effectiveScopes: { type: "array", items: { type: "string" } },
    linked: { type: "boolean" },
  },
  additionalProperties: false,
};
const CALENDAR_OVERRIDE_PROPERTIES = {
  title: QUEST_INPUT_PROPERTIES.title, notes: QUEST_INPUT_PROPERTIES.notes, category: QUEST_INPUT_PROPERTIES.category,
  dueDate: QUEST_INPUT_PROPERTIES.dueDate, scheduledDate: QUEST_INPUT_PROPERTIES.scheduledDate,
  scheduledTime: QUEST_INPUT_PROPERTIES.scheduledTime, repeat: QUEST_INPUT_PROPERTIES.repeat,
  difficulty: QUEST_INPUT_PROPERTIES.difficulty, tags: QUEST_INPUT_PROPERTIES.tags,
  estimatedMinutes: QUEST_INPUT_PROPERTIES.estimatedMinutes, actualMinutes: QUEST_INPUT_PROPERTIES.actualMinutes,
  completionCriteria: QUEST_INPUT_PROPERTIES.completionCriteria, nextAction: QUEST_INPUT_PROPERTIES.nextAction,
  impact: QUEST_INPUT_PROPERTIES.impact, isBlockingOthers: QUEST_INPUT_PROPERTIES.isBlockingOthers,
};

const TOGGL_FOCUS_CONFIGURATION_PROPERTIES = {
  organizationId: { type: "string", pattern: "^\\d+$" },
  workspaceId: { type: "string", pattern: "^\\d+$" },
  projectId: { type: "string", pattern: "^\\d+$" },
  autoCreateTasks: { type: "boolean", default: false },
};
const TOGGL_FOCUS_ENTRY_PROPERTIES = {
  dateFrom: { type: "string", format: "date" },
  dateTo: { type: "string", format: "date" },
  days: { type: "integer", minimum: 1, maximum: 30, default: 30 },
  limit: { type: "integer", minimum: 1, maximum: 200, default: 100 },
  includeTaskless: { type: "boolean", default: false },
};

const MCP_TOOLS = [
  ...KNOWLEDGE_TOOLS,
  ...FOCUS_TOOLS,
  { name: "request_human_review", title: "Ask a Human", description: "Create a separate human confirmation Quest for Agent-assigned work. Optionally set a structured form (approval, single, multiple, text, or image with options and min/max). Preview first; execute with the source Quest expectedUpdatedAt. Reuse requestKey only for the same request. Never launches an Agent or completes original work.", inputSchema: { type: "object", required: ["questId", "requestKey", "title", "reason", "checkTarget", "completionCriteria"], properties: HUMAN_REVIEW_INPUT, additionalProperties: false }, outputSchema: HUMAN_REVIEW_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "list_human_requests", title: "Read Human Requests", description: "Read pending, deferred, or answered human confirmation Quests, including form, selectedIds, answerText, comment response, and outcome. Read answered requests before resuming Agent work. Never fabricate a human answer.", inputSchema: { type: "object", properties: { status: { type: "string", enum: ["pending", "deferred", "answered", "all"], default: "pending" }, sourceQuestId: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 50 }, cursor: { type: "string" } }, additionalProperties: false }, outputSchema: QUEST_LIST_PAGE_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "list_today_quests", title: "List Today's Quests", description: "List active scheduled Guilduo quests visible today, including overdue work.", inputSchema: { type: "object", properties: { date: { type: "string", format: "date" } }, additionalProperties: false }, outputSchema: QUEST_LIST_PAGE_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "list_quests", title: "List Quests", description: "List Guilduo quests by today, week, future, backlog, completed, archive, or all views.", inputSchema: { type: "object", properties: LIST_QUEST_PROPERTIES, additionalProperties: false }, outputSchema: QUEST_LIST_PAGE_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "create_quest", title: "Create Quest", description: "Create a Guilduo habit, daily, todo, or reward with planning and priority details.", inputSchema: { type: "object", required: ["kind", "title"], properties: QUEST_INPUT_PROPERTIES, additionalProperties: false }, outputSchema: QUEST_AND_EVENT_OUTPUT, annotations: WRITE_ANNOTATIONS },
  { name: "update_quest", title: "Update Quest", description: "Edit one Guilduo quest. Pass its latest expectedUpdatedAt to reject stale edits. Moving a scheduled date later increments rolloverCount.", inputSchema: { type: "object", required: ["questId"], properties: { questId: { type: "string" }, ...QUEST_INPUT_PROPERTIES, expectedUpdatedAt: { type: "string", format: "date-time", maxLength: 40 } }, additionalProperties: false }, outputSchema: QUEST_AND_EVENT_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "batch_update_quests", title: "Batch Update Quests", description: "Preview or atomically update up to 100 quests, including postponing or moving them to backlog.", inputSchema: { type: "object", required: ["questIds"], properties: { questIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 100 }, patch: { type: "object", properties: QUEST_INPUT_PROPERTIES }, postponeDays: { type: "integer", minimum: -365, maximum: 365 }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: BATCH_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "batch_score_quests", title: "Batch Score Quests", description: "Preview or atomically complete or reopen up to 100 quests. One-off todo quests become archived when completed.", inputSchema: { type: "object", required: ["questIds", "direction"], properties: { questIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 100 }, direction: { type: "string", enum: ["up", "down"] }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: BATCH_SCORE_OUTPUT, annotations: WRITE_ANNOTATIONS },
  { name: "archive_quests", title: "Archive Quests", description: "Preview or archive completed one-off todo quests. Archived quests are retained permanently.", inputSchema: { type: "object", properties: { questIds: { type: "array", items: { type: "string" }, maxItems: 100 }, throughDate: { type: "string", format: "date" }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: BATCH_OUTPUT, annotations: DESTRUCTIVE_IDEMPOTENT_ANNOTATIONS },
  { name: "link_external_record", title: "Link External Record", description: "Link a Google Calendar, Toggl, or other external record to a quest.", inputSchema: { type: "object", required: ["questId", "service", "externalId"], properties: { questId: { type: "string" }, service: { type: "string" }, externalId: { type: "string" }, type: { type: "string" }, url: { type: "string", format: "uri" }, projectId: { type: "string" }, durationMinutes: { type: "integer", minimum: 0 }, syncedAt: { type: "string" } }, additionalProperties: false }, outputSchema: { type: "object", properties: { quest: QUEST_OBJECT, link: QUEST_OBJECT, event: QUEST_OBJECT }, additionalProperties: false }, annotations: OPEN_WORLD_IDEMPOTENT_ANNOTATIONS },
  { name: "score_quest", title: "Score Quest", description: "Complete, reopen, or score a quest and apply its HP, XP, Gem, and MP effects. A completed one-off todo is archived automatically. Pass its latest expectedUpdatedAt to reject stale or repeated completion.", inputSchema: { type: "object", required: ["questId", "direction"], properties: { questId: { type: "string" }, direction: { type: "string", enum: ["up", "down"] }, expectedUpdatedAt: { type: "string", format: "date-time", maxLength: 40 } }, additionalProperties: false }, outputSchema: SCORE_OUTPUT, annotations: WRITE_ANNOTATIONS },
  { name: "get_character_state", title: "Get Character State", description: "Return the current character, MP, equipment, and boss state.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: CHARACTER_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "buy_reward", title: "Buy Reward", description: "Redeem a reward quest using Gems.", inputSchema: { type: "object", required: ["questId"], properties: { questId: { type: "string" } }, additionalProperties: false }, outputSchema: REWARD_OUTPUT, annotations: DESTRUCTIVE_ANNOTATIONS },
  { name: "list_integrations", title: "List Integrations", description: "List per-user integration connection, configuration, and reconnect status without exposing provider tokens.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { integrations: { type: "array", items: QUEST_OBJECT } }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "get_toggl_focus_status", title: "Get Toggl Focus Status", description: "Read the user's Toggl Focus connection configuration and current timer without exposing the personal API key.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "list_toggl_focus_entries", title: "List Toggl Focus Entries", description: "List up to 30 days of Toggl Focus time entries and their current Guilduo attribution state.", inputSchema: { type: "object", properties: TOGGL_FOCUS_ENTRY_PROPERTIES, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "sync_quest_to_toggl_focus", title: "Sync Quest to Toggl Focus", description: "Preview or create/update one active To Do or Daily as a Toggl Focus task. Tags may be created in Focus on execution.", inputSchema: { type: "object", required: ["questId"], properties: { questId: { type: "string" }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_IDEMPOTENT_ANNOTATIONS },
  { name: "get_toggl_focus_tracking", title: "Get Toggl Focus Tracking", description: "Read the current Toggl Focus timer and its linked Focus task when available.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "start_toggl_focus_tracking", title: "Start Toggl Focus Tracking", description: "Preview or start a Focus timer for a linked Quest. If another timer is running, confirm its exact entry ID first.", inputSchema: { type: "object", required: ["questId"], properties: { questId: { type: "string" }, expectedCurrentEntryId: { type: "string" }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_WRITE_ANNOTATIONS },
  { name: "stop_toggl_focus_tracking", title: "Stop Toggl Focus Tracking", description: "Preview or stop the exact currently running Toggl Focus timer. The expected entry ID prevents stopping a different device's timer.", inputSchema: { type: "object", properties: { expectedEntryId: { type: "string" }, end: { type: "string", format: "date-time" }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_WRITE_ANNOTATIONS },
  { name: "preview_toggl_attribution", title: "Preview Toggl Focus Attribution", description: "Preview direct Focus-task time entry attribution or manual candidate attribution without changing Guilduo.", inputSchema: { type: "object", properties: { ...TOGGL_FOCUS_ENTRY_PROPERTIES, questId: { type: "string" }, entryIds: { type: "array", items: { type: "string" }, maxItems: 100 } }, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "apply_toggl_attribution", title: "Apply Toggl Focus Attribution", description: "Preview or confirm one-to-one Focus time entry attribution. A Focus entry can belong to only one Quest.", inputSchema: { type: "object", properties: { ...TOGGL_FOCUS_ENTRY_PROPERTIES, questId: { type: "string" }, entryIds: { type: "array", items: { type: "string" }, maxItems: 100 }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_IDEMPOTENT_ANNOTATIONS },
  { name: "get_toggl_estimate_insights", title: "Get Toggl Estimate Insights", description: "Suggest future Quest estimates from completed Toggl Focus-linked work. Suggestions never change Quest data automatically.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: GENERIC_OBJECT_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "preview_external_sync", title: "Preview External Sync", description: "Preview connected Google Calendar, Google Tasks, or Notion changes without saving them.", inputSchema: { type: "object", required: ["service"], properties: { service: { type: "string", enum: ["google-calendar", "google-tasks", "notion"] }, direction: { type: "string", enum: ["import", "export", "bidirectional"] } }, additionalProperties: false }, outputSchema: SYNC_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "sync_external_service", title: "Sync External Service", description: "Run a configured external sync. dryRun defaults to true and provider writes require explicit execution.", inputSchema: { type: "object", required: ["service", "direction"], properties: { service: { type: "string", enum: ["google-calendar", "google-tasks", "notion"] }, direction: { type: "string", enum: ["import", "export", "bidirectional"] }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: SYNC_OUTPUT, annotations: OPEN_WORLD_WRITE_ANNOTATIONS },
  { name: "get_my_profile", title: "Get My Profile", description: "Get the authenticated user's Guilduo public profile settings.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { profile: QUEST_OBJECT }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "find_profile_by_handle", title: "Find Profile by Handle", description: "Find one Guilduo public profile by an exact @handle.", inputSchema: { type: "object", required: ["handle"], properties: { handle: { type: "string", minLength: 3, maxLength: 21 } }, additionalProperties: false }, outputSchema: { type: "object", properties: { profile: QUEST_OBJECT }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "update_profile", title: "Update Profile", description: "Create or update the authenticated user's public Guilduo profile metadata. Profile images are managed by the authenticated web avatar endpoint, not embedded in MCP JSON.", inputSchema: { type: "object", properties: { displayName: { type: "string", minLength: 1, maxLength: 60 }, handle: { type: "string", minLength: 3, maxLength: 20 }, bio: { type: "string", maxLength: 160 }, avatarRole: { type: "string", maxLength: 40 }, avatarVariant: { type: "string", maxLength: 40 }, level: { type: "integer", minimum: 1 } }, additionalProperties: false }, outputSchema: { type: "object", properties: { profile: QUEST_OBJECT }, additionalProperties: false }, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "list_friends", title: "List Friends", description: "List accepted friends using minimal public profile fields.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { friends: { type: "array", items: QUEST_OBJECT } }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "list_friend_requests", title: "List Friend Requests", description: "List pending incoming and outgoing friend requests.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { requests: { type: "array", items: QUEST_OBJECT } }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "send_friend_request", title: "Send Friend Request", description: "Send a friend request to a stable Guilduo user ID after exact-handle lookup.", inputSchema: { type: "object", required: ["receiverUid"], properties: { receiverUid: { type: "string" } }, additionalProperties: false }, outputSchema: { type: "object", properties: { request: QUEST_OBJECT }, additionalProperties: false }, annotations: WRITE_ANNOTATIONS },
  { name: "respond_friend_request", title: "Respond to Friend Request", description: "Accept or decline a pending incoming friend request.", inputSchema: { type: "object", required: ["requestId", "decision"], properties: { requestId: { type: "string" }, decision: { type: "string", enum: ["accept", "decline"] } }, additionalProperties: false }, outputSchema: QUEST_OBJECT, annotations: WRITE_ANNOTATIONS },
  { name: "remove_friend", title: "Remove Friend", description: "Remove an existing friendship for both users.", inputSchema: { type: "object", required: ["friendUid"], properties: { friendUid: { type: "string" } }, additionalProperties: false }, outputSchema: QUEST_OBJECT, annotations: DESTRUCTIVE_ANNOTATIONS },
  { name: "get_party", title: "Get Party", description: "Get the authenticated user's active party and minimal member profiles.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { party: { type: ["object", "null"] } }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "create_party", title: "Create Party", description: "Create a party with the authenticated user as owner. One active party per user, four members maximum.", inputSchema: { type: "object", required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 40 } }, additionalProperties: false }, outputSchema: { type: "object", properties: { party: QUEST_OBJECT }, additionalProperties: false }, annotations: WRITE_ANNOTATIONS },
  { name: "invite_party_member", title: "Invite Party Member", description: "Create a seven-day party invite. Only the party owner can use this tool.", inputSchema: { type: "object", properties: { inviteeUid: { type: "string" } }, additionalProperties: false }, outputSchema: QUEST_OBJECT, annotations: WRITE_ANNOTATIONS },
  { name: "accept_party_invite", title: "Accept Party Invite", description: "Accept a party invite using its one-time token or invite ID.", inputSchema: { type: "object", properties: { token: { type: "string" }, inviteId: { type: "string" } }, additionalProperties: false }, outputSchema: { type: "object", properties: { party: QUEST_OBJECT }, additionalProperties: false }, annotations: WRITE_ANNOTATIONS },
  { name: "leave_party", title: "Leave Party", description: "Leave the active party. Ownership transfers to the earliest remaining member.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: QUEST_OBJECT, annotations: DESTRUCTIVE_ANNOTATIONS },
  { name: "remove_party_member", title: "Remove Party Member", description: "Remove a party member. Only the owner can use this tool.", inputSchema: { type: "object", required: ["memberUid"], properties: { memberUid: { type: "string" } }, additionalProperties: false }, outputSchema: { type: "object", properties: { party: QUEST_OBJECT }, additionalProperties: false }, annotations: DESTRUCTIVE_ANNOTATIONS },
  { name: "get_battle_session", title: "Get Battle Session", description: "Get the current Guilduo command battle state, available commands, and MP-generating quests.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { session: QUEST_OBJECT }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "battle_command", title: "Battle Command", description: "Preview or execute one deterministic command battle turn. Execution requires the current turn and a unique commandId.", inputSchema: { type: "object", required: ["command"], properties: { command: { type: "string", enum: ["attack", "skill", "guard", "heal", "burst"] }, expectedTurn: { type: "integer", minimum: 1 }, commandId: { type: "string", maxLength: 120 }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: QUEST_OBJECT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "get_quest", title: "Get One Quest", description: "Read one Guilduo quest by ID, including child progress.", inputSchema: { type: "object", required: ["questId"], properties: { questId: { type: "string", minLength: 1 } }, additionalProperties: false }, outputSchema: { type: "object", properties: { quest: QUEST_OBJECT }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "get_quest_tree", title: "Get Quest Tree", description: "Read the parent Quest and nested child Quests with progress summaries.", inputSchema: { type: "object", properties: { rootQuestId: { type: "string" }, includeArchived: { type: "boolean", default: false }, maxDepth: { type: "integer", minimum: 1, maximum: 8, default: 8 } }, additionalProperties: false }, outputSchema: QUEST_TREE_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "get_daily_brief", title: "Get Daily Brief", description: "Return today's quests, character state, and an optional cached Calendar schedule.", inputSchema: { type: "object", properties: { date: { type: "string", format: "date" }, includeCalendar: { type: "boolean", default: false } }, additionalProperties: false }, outputSchema: DAILY_BRIEF_OUTPUT, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "get_review_summary", title: "Get Review Summary", description: "Summarize completed work and activity for one day or a rolling seven-day review window.", inputSchema: { type: "object", properties: { period: { type: "string", enum: ["day", "week"], default: "day" }, anchorDate: { type: "string", format: "date" } }, additionalProperties: false }, outputSchema: REVIEW_SUMMARY_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "list_agent_handoffs", title: "List Agent Handoffs", description: "List agent-assigned Guilduo handoffs by lifecycle state.", inputSchema: { type: "object", properties: { assigneeId: { type: "string", maxLength: 120 }, state: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted", "pending", "all"], default: "all" }, cursor: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } }, additionalProperties: false }, outputSchema: { type: "object", properties: { handoffs: { type: "array", items: QUEST_OBJECT }, total: { type: "integer" }, limit: { type: "integer" }, nextCursor: { type: ["string", "null"] } }, additionalProperties: false }, annotations: READ_ANNOTATIONS },
  { name: "list_registered_agents", title: "List Registered Agents", description: "List the authenticated user's private Guilduo Agent Registry profiles. Requires the agents:read OAuth scope.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: AGENT_LIST_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "get_current_agent_context", title: "Get Current Agent Context", description: "Return the registered Agent profile linked to the current OAuth MCP client, the original connection scopes, the Agent policy scopes, and the effective execution scopes. Requires the agents:read OAuth scope.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: AGENT_CONTEXT_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "get_agent_link", title: "Get Agent Link", description: "Check whether the current OAuth MCP connection is linked to a Guilduo Agent and return safe connection metadata. Requires the agents:read OAuth scope.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: AGENT_LINK_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "link_agent", title: "Link MCP Connection to Agent", description: "Link or intentionally relink the current OAuth MCP connection to one of the authenticated user's active Agents. Requires the agents:write OAuth scope; an agents:read-only grant must be re-authorized and is never escalated automatically.", inputSchema: { type: "object", required: ["agentId"], properties: { agentId: { type: "string", pattern: "^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$" } }, additionalProperties: false }, outputSchema: AGENT_LINK_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "unlink_agent", title: "Unlink MCP Connection", description: "Remove the Agent association from the current OAuth MCP connection without deleting the Agent or revoking the OAuth client grant. Requires the agents:write OAuth scope; an agents:read-only grant must be re-authorized and is never escalated automatically.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: AGENT_LINK_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "propose_quest_slot", title: "Propose Quest Slot", description: "Preview or propose a time for one Quest. The person sees it in the matching free slot and accepts or declines; nothing is scheduled until then. Requires a linked Agent. Execution requires the Quest's current updatedAt value.", inputSchema: { type: "object", required: ["questId", "date", "time", "minutes"], properties: { questId: { type: "string" }, date: { type: "string", format: "date" }, time: QUEST_INPUT_PROPERTIES.scheduledTime, minutes: { type: "integer", minimum: 5, maximum: 1440 }, note: { type: "string", maxLength: 180 }, expectedUpdatedAt: { type: "string" }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: AGENT_ASSIGNMENT_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "assign_quest_to_agent", title: "Assign Quest to Agent", description: "Preview or assign one Quest to a registered Agent. Execution requires the Quest's current updatedAt value.", inputSchema: { type: "object", required: ["questId", "agentId"], properties: { questId: { type: "string" }, agentId: { type: "string", pattern: "^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$" }, expectedUpdatedAt: { type: "string" }, handoffState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, note: { type: "string", maxLength: 500 }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: AGENT_ASSIGNMENT_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "transition_quest_handoff", title: "Transition Quest Handoff", description: "Preview or transition an agent-assigned Quest between none, ready, working, blocked, review_required, and accepted.", inputSchema: { type: "object", required: ["questId", "state"], properties: { questId: { type: "string" }, state: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, expectedState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, note: { type: "string", maxLength: 500 }, blockedReason: { type: "string", maxLength: 500 }, artifactUrl: { type: "string", format: "uri" }, dryRun: { type: "boolean", default: true } }, additionalProperties: false }, outputSchema: HANDOFF_OUTPUT, annotations: IDEMPOTENT_WRITE_ANNOTATIONS },
  { name: "list_activity_events", title: "List Activity Events", description: "Paginate Guilduo activity events, optionally filtering by event type.", inputSchema: { type: "object", properties: { eventType: { type: "string", maxLength: 60 }, cursor: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 250, default: 50 } }, additionalProperties: false }, outputSchema: PAGED_EVENTS_OUTPUT, annotations: READ_ANNOTATIONS },
  { name: "get_calendar_schedule", title: "Get Calendar Schedule", description: "Read the cached Google Calendar schedule for a date. Connect and sync Calendar first.", inputSchema: { type: "object", properties: { date: { type: "string", format: "date" } }, additionalProperties: false }, outputSchema: { type: "object", properties: { schedule: GENERIC_OBJECT_OUTPUT }, additionalProperties: false }, annotations: OPEN_WORLD_READ_ANNOTATIONS },
  { name: "convert_calendar_event_to_quest", title: "Convert Calendar Event to Quest", description: "Create a Guilduo quest from a cached Calendar event and optional safe task-field overrides.", inputSchema: { type: "object", required: ["eventId"], properties: { eventId: { type: "string", minLength: 1 }, calendarId: { type: "string", minLength: 1 }, overrides: { type: "object", properties: CALENDAR_OVERRIDE_PROPERTIES, additionalProperties: false } }, additionalProperties: false }, outputSchema: QUEST_AND_EVENT_OUTPUT, annotations: OPEN_WORLD_WRITE_ANNOTATIONS },
  ...PRACTICAL_TOOLS,
].map(tool => ({ ...tool, inputSchema: { ...tool.inputSchema, properties: {
  ...tool.inputSchema.properties,
  actingAgentId: { type:"string", maxLength:80, pattern:"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$", description:"Agent acting on this call. Required for a shared connection. Read get_current_agent_context for allowed IDs; this never changes another caller's Agent." },
} } }));

function json(value: unknown, status = 200, headers: JsonHeaders = {}): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}

function errorResponse(error: unknown): Response {
  const status = Number(errorStatus(error) || (error instanceof DomainError ? error.status : 500));
  const code = errorCode(error);
  const details = error && typeof error === "object" && "details" in error ? error.details : undefined;
  const message = errorMessage(error);
  return json({ error: { code, message: status >= 500 ? "Guilduo server error." : message, details } }, status);
}

function corsHeaders(request: Request, env: WorkerEnv): JsonHeaders {
  const origin = request.headers.get("origin");
  const allowed = String(env.ALLOWED_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173").split(",").map((item) => item.trim());
  const localDevelopmentOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || "");
  return origin && (allowed.includes(origin) || localDevelopmentOrigin)
    ? { "access-control-allow-origin": origin, vary: "Origin" }
    : {};
}

function isWebApiRequest(request: Request, env: WorkerEnv): boolean {
  if (env.WEB_API_ENABLED !== "true") return false;
  try {
    const url = new URL(request.url);
    return url.protocol === "https:" && url.origin === new URL(String(env.WEB_APP_URL || "")).origin
      && url.pathname.startsWith("/api/v1/");
  } catch { return false; }
}

function hasTrustedWebOrigin(request: Request, env: WorkerEnv): boolean {
  if (corsHeaders(request, env)["access-control-allow-origin"]) return true;
  // Browsers omit Origin on same-origin GETs. Fetch Metadata is browser-set;
  // never replace a supplied, untrusted Origin with this inferred origin.
  return !request.headers.has("origin") && request.headers.get("sec-fetch-site") === "same-origin" && isWebApiRequest(request, env);
}

function withCors(response: Response, request: Request, env: WorkerEnv): Response {
  const next = new Response(response.body, response);
  Object.entries(corsHeaders(request, env)).forEach(([key, value]) => next.headers.set(key, value));
  next.headers.set("access-control-allow-headers", "authorization,content-type,mcp-protocol-version");
  next.headers.set("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  if (request.method === "OPTIONS" && next.headers.has("access-control-allow-origin")) {
    next.headers.set("access-control-max-age", "600");
  }
  return next;
}

async function acceptTelemetry(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.method !== "POST") return json({ error: { code: "method_not_allowed", message: "POST is required." } }, 405);
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 20000) return json({ error: { code: "payload_too_large", message: "Telemetry payload is too large." } }, 413);
  const body = await boundedAnalyticsBody(request, 20000);
  const events = Array.isArray(body.events) ? body.events.slice(0, 20).filter((event): event is JsonRecord => Boolean(event && typeof event === "object" && !Array.isArray(event))) : [];
  if (body.schemaVersion !== 1 || !events.length) return json({ accepted: 0 }, 202);
  const safeEvents = events.map((event: JsonRecord) => {
    const name = String(event?.name || "");
    const surface = String(event?.surface || "unknown").slice(0, 24);
    if (!TELEMETRY_EVENT_NAMES.has(name) || !/^[a-z0-9_-]+$/.test(surface)) return null;
    if (PUBLIC_EVENT_NAMES.has(name) && !validPublicEvent(event)) return null;
    const metrics: JsonRecord = {};
    for (const key of ["lcp", "cls", "inp", "duration", "count"]) {
      if (Number.isFinite(Number(event?.[key]))) { const scale=key==="cls"?10000:100;metrics[key] = Math.round(Number(event[key]) * scale) / scale; }
    }
    for (const key of ["kind", "source", "status"]) {
      if (typeof event?.[key] === "string" && event[key].length <= 40 && /^[a-z0-9_-]+$/i.test(event[key])) metrics[key] = event[key];
    }
    return { name, surface, metrics };
  }).filter((event): event is { name: string; surface: string; metrics: JsonRecord } => Boolean(event));
  if (!safeEvents.length) return json({ accepted: 0 }, 202);
  const database = env.QUESTFORGE_DB;
  if (database) {
    const createdAt = new Date().toISOString();
    const minute=Math.floor(Date.now()/60000);
    const quota=await database.prepare("INSERT INTO launch_analytics_rate(bucket,count,expires_at) VALUES (?,?,?) ON CONFLICT(bucket) DO UPDATE SET count=count+excluded.count WHERE count+excluded.count<=1000")
      .bind(`telemetry:${minute}`,safeEvents.length,new Date((minute+2)*60000).toISOString()).run();
    if(quota.meta?.changes!==1)return json({error:{code:"telemetry_rate_limited",message:"Telemetry quota exceeded."}},429);
    await database.batch(safeEvents.map((event) => database.prepare(
      "INSERT INTO telemetry_events (event_id, name, surface, metrics_json, created_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), event.name, event.surface, JSON.stringify(event.metrics), createdAt)));
  }
  return json({ accepted: safeEvents.length }, 202);
}

function assertTogglFocusWebConnection(request: Request, env: WorkerEnv, identity: AuthIdentity): void {
  if (!identity || !["appwrite", "dev"].includes(identity.authType)) {
    throw new DomainError(403, "focus_web_connection_required", "Toggl Focus API keys can only be connected from the Guilduo web app.");
  }
  if (identity.authType === "appwrite" && !hasTrustedWebOrigin(request, env)) {
    throw new DomainError(403, "focus_web_origin_required", "Open Guilduo in an approved browser origin to connect Toggl Focus.");
  }
}

function assertAgentRegistryWebMutation(request: Request, env: WorkerEnv, identity: AuthIdentity): void {
  if (!identity || !["appwrite", "dev"].includes(identity.authType)) {
    throw new DomainError(403, "agent_registry_web_required", "Agent Registry settings can only be changed from the Guilduo web app.");
  }
  if (identity.authType === "appwrite" && !hasTrustedWebOrigin(request, env)) {
    throw new DomainError(403, "agent_registry_origin_required", "Open Guilduo in an approved browser origin to change Agent Registry settings.");
  }
}

function assertProfileAvatarWebMutation(request: Request, env: WorkerEnv, identity: AuthIdentity): void {
  if (!identity || !["appwrite", "dev"].includes(identity.authType)) {
    throw new DomainError(403, "profile_avatar_web_required", "Profile avatars can only be changed from the Guilduo web app.");
  }
  if (identity.authType === "appwrite" && !corsHeaders(request, env)["access-control-allow-origin"]) {
    throw new DomainError(403, "profile_avatar_origin_required", "Open Guilduo in an approved browser origin to change your profile avatar.");
  }
}

/**
 * Serves one Agent avatar image over the normal Bearer-authenticated path —
 * there is no pre-auth special case for this route. The client fetches this
 * with `fetch()` + an Authorization header and turns the response into a
 * Blob URL rather than using a plain `<img src>` (see relay-forge/shell.ts).
 * Scoping to `identity.uid` via `getAgent` also gives us the "someone else's
 * Agent -> 404" behaviour for free: a foreign agentId simply never resolves.
 */
/** A `v` query value that is safe to trust as an exact avatarVersion match: a positive integer, nothing else. */
const POSITIVE_INTEGER_PATTERN = /^[1-9][0-9]*$/;

async function serveAgentAvatar(request: Request, env: WorkerEnv, identity: WorkerIdentity, agentId: string): Promise<Response> {
  const agent = await getAgent(env, identity.uid, agentId, { includeArchived: true });
  if (!agent.avatarAssetId) return json({ error: { code: "avatar_not_found", message: "No avatar is stored for this Agent." } }, 404);
  // `v` is required and must be a real positive integer — missing, NaN, "0",
  // a negative number, a decimal, or anything else non-numeric all reject
  // rather than silently falling through to serve *some* image. That
  // matters beyond correctness: only a request that names an exact,
  // currently-current version is allowed to receive the `immutable`
  // Cache-Control below, so a malformed or version-less URL can never end up
  // cached for a year against content that can change.
  const rawVersion = new URL(request.url).searchParams.get("v");
  if (rawVersion === null || !POSITIVE_INTEGER_PATTERN.test(rawVersion)) {
    return json({ error: { code: "avatar_version_required", message: "A positive integer v (avatarVersion) query parameter is required." } }, 400);
  }
  const requestedVersion = Number(rawVersion);
  if (!Number.isSafeInteger(requestedVersion) || requestedVersion !== agent.avatarVersion) {
    return json({ error: { code: "avatar_version_stale", message: "This image link points at an older version." } }, 404);
  }
  const object = await getAgentAvatarObject(env, agent.avatarAssetId);
  if (object === null) return json({ error: { code: "avatar_not_found", message: "No avatar is stored for this Agent." } }, 404);

  return responseForAvatarObject(request, object);
}

function responseForAvatarObject(request: Request, object: R2ObjectLike): Response {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag ?? "");
  headers.set("x-content-type-options", "nosniff");
  headers.set("cache-control", "private, max-age=31536000, immutable");
  const ifNoneMatch = request.headers.get("if-none-match");
  if (object.httpEtag && ifNoneMatch === object.httpEtag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(object.body, { status: 200, headers });
}

async function serveProfileAvatar(request: Request, env: WorkerEnv, identity: WorkerIdentity): Promise<Response> {
  const state = await getOwnProfileAvatarState(env, identity.uid);
  if (!state?.assetId || state.version < 1) return json({ error: { code: "avatar_not_found", message: "No avatar is stored for this profile." } }, 404);
  const rawVersion = new URL(request.url).searchParams.get("v");
  if (rawVersion === null || !POSITIVE_INTEGER_PATTERN.test(rawVersion)) {
    return json({ error: { code: "avatar_version_required", message: "A positive integer v (avatarVersion) query parameter is required." } }, 400);
  }
  const requestedVersion = Number(rawVersion);
  if (!Number.isSafeInteger(requestedVersion) || requestedVersion !== state.version) {
    return json({ error: { code: "avatar_version_stale", message: "This image link points at an older version." } }, 404);
  }
  const object = await getProfileAvatarObject(env, state.assetId);
  if (object === null) return json({ error: { code: "avatar_not_found", message: "No avatar is stored for this profile." } }, 404);
  return responseForAvatarObject(request, object);
}

/** Strips internal-only fields (the R2 asset key, the CAS revision counter) from an Agent record before it reaches any API response. */
function toPublicAgent(agent: AgentRecord): Omit<AgentRecord, "avatarAssetId" | "revision"> {
  const { avatarAssetId, revision, ...rest } = agent;
  return rest;
}

function toPublicAgents(agents: AgentRecord[]): Array<Omit<AgentRecord, "avatarAssetId" | "revision">> {
  return agents.map(toPublicAgent);
}

async function publicAgentsWithAccess(env: WorkerEnv, uid: string, agents: AgentRecord[]) {
  if (env.BILLING_ENABLED !== "true") return toPublicAgents(agents);
  const access = await getAgentAccessMap(env, uid, agents);
  return agents.map(agent => ({ ...toPublicAgent(agent), ...access.get(agent.agentId) }));
}

/** Agent Registry reads and connection-link operations are control-plane
 * actions. Once an Agent is linked, `identity.scopes` is the execution-scope
 * intersection; these checks must use the original OAuth connection grant. */
function assertConnectionScope(identity: WorkerIdentity, requiredScope: string): void {
  assertScope(identity.connectionScopes || identity.scopes, requiredScope);
}

/** Connection metadata is safe to expose, but the owner uid and every token
 * remain server-side only.  MCP uses this shape for both linked and unlinked
 * current connections. */
function toPublicAgentConnection(connection: AgentConnectionRecord | null, client: JsonRecord | null = null): JsonRecord | null {
  if (!connection && !client) return null;
  const source = connection || client || {};
  const scopes = Array.isArray(source.scopes) ? source.scopes.filter((scope): scope is string => typeof scope === "string") : [];
  return {
    clientId: String(source.clientId || ""),
    clientName: String(source.clientName || "Guilduo MCP client"),
    allowedAgentIds: connection?.allowedAgentIds ?? (connection ? [connection.agentId] : []),
    scopes,
    firstConnectedAt: String(source.firstConnectedAt || ""),
    lastUsedAt: String(source.lastUsedAt || ""),
    revokedAt: connection?.revokedAt ?? (source.revokedAt ? String(source.revokedAt) : null),
  };
}

async function requireMcpConnection(env: WorkerEnv, identity: WorkerIdentity, requiredScope: string): Promise<JsonRecord> {
  if (identity.authType !== "oauth" || !identity.clientId) {
    throw new DomainError(403, "mcp_connection_required", "This Agent link action requires an authenticated OAuth MCP connection.");
  }
  const client = await getAuthorizedClient(env, identity.uid, identity.clientId);
  if (!client) {
    throw new DomainError(401, "mcp_connection_revoked", "The current OAuth MCP connection is no longer authorized.");
  }
  // Agent effective scopes are intentionally narrower than the original
  // OAuth grant. Link management is a connection-level control-plane action,
  // so it must use the unfiltered grant rather than the linked Agent policy.
  assertConnectionScope(identity, requiredScope);
  return client;
}

async function disconnectMcpConnection(env: WorkerEnv, uid: string, clientId: string): Promise<JsonRecord> {
  const authorizedClient = await revokeAuthorizedClient(env, uid, clientId);
  const relation = await getAgentConnection(env, uid, clientId);
  if (!authorizedClient && !relation) {
    throw new DomainError(404, "oauth_client_not_found", "An OAuth MCP connection was not found for the signed-in user.");
  }
  const connection = relation && !relation.revokedAt
    ? await unlinkAgentConnection(env, uid, clientId)
    : relation;
  return { authorizedClient, connection };
}

async function currentMcpAgentLink(env: WorkerEnv, identity: WorkerIdentity, client: JsonRecord): Promise<JsonRecord> {
  const connection = await getAgentConnection(env, identity.uid, String(client.clientId || identity.clientId || ""));
  let agent: AgentRecord | null = null;
  let stale = false;
  if (connection) {
    try {
      agent = await getAgent(env, identity.uid, connection.agentId, { includeArchived: true });
      stale = agent.status !== "active";
    } catch (error) {
      if (errorCode(error) !== "agent_not_found") throw error;
      stale = true;
    }
  }
  const linked = Boolean(connection && !connection.revokedAt && agent && agent.status === "active");
  return {
    linked,
    stale,
    agent: agent ? (await publicAgentsWithAccess(env, identity.uid, [agent]))[0] : null,
    connection: toPublicAgentConnection(connection, client),
  };
}

/**
 * Reads a request body up to `maxBytes`, cancelling the underlying stream the
 * instant the running total is exceeded. A declared `content-length` cannot
 * be trusted alone (chunked transfer can omit or lie about it), so this is
 * the actual enforcement point — not `request.arrayBuffer()`, which would
 * buffer an attacker-controlled amount before any check could run.
 */
async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new DomainError(413, "avatar_too_large", "Avatar must be 300 KB or smaller.");
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new DomainError(413, "avatar_too_large", "Avatar must be 300 KB or smaller.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function identityWithAgentContext(env: WorkerEnv, identity: AuthIdentity): Promise<WorkerIdentity> {
  if (identity?.authType !== "oauth" || !identity.clientId) return identity;
  const connectionScopes = [...(identity.scopes || [])];
  await noteAuthorizedClientUse(env, identity);
  const agentConnection = await getAgentConnection(env, identity.uid, identity.clientId);
  const agent = await getAgentForClient(env, identity.uid, identity.clientId);
  const linked=agentConnection?.allowedAgentIds??[];
  const restrictedShared=!!agentConnection && (!agent||linked.length>1) &&
    (await listAgents(env,identity.uid,{includeArchived:true})).some(a=>!!a.questProjects?.length&&(linked.includes(a.agentId)||a.agentId===agentConnection.agentId));
  if (!agent || agent.uid !== identity.uid) {
    return {
      ...identity,
      agentConnection, restrictedShared,
      connectionScopes,
      agentAllowedScopes: [],
      // Never-linked legacy clients retain their grant; a saved invalid link does not.
      effectiveExecutionScopes: agentConnection ? [] : connectionScopes,
      scopes: agentConnection ? [] : connectionScopes,
    };
  }
  await noteAgentConnectionUse(env, identity.uid, identity.clientId).catch(() => undefined);
  const agentAllowedScopes = [...(agent.allowedScopes || [])];
  const allowed = new Set(agentAllowedScopes);
  const effectiveExecutionScopes = (identity.scopes || []).filter((scope) => allowed.has(scope));
  return { ...identity, agentConnection, restrictedShared, connectionScopes, agentAllowedScopes, effectiveExecutionScopes, scopes: effectiveExecutionScopes, agent };
}

async function assignQuestToAgent(env: WorkerEnv, identity: WorkerIdentity, context: WorkerContext, input: WorkerArgs): Promise<JsonRecord> {
  assertScope(identity.scopes, "quests:write");
  const agent = await getAgent(env, identity.uid, String(input.agentId || ""));
  if (agent.status !== "active") throw new DomainError(409, "agent_inactive", "Only an active registered Agent can receive a Quest.");
  await assertAgentAccess(env, identity.uid, agent.agentId);
  const state = await stateFor(env, identity);
  const current = getQuest(state, String(input.questId || "")).quest;
  if (input.expectedUpdatedAt && input.expectedUpdatedAt !== current.updatedAt) {
    throw new DomainError(409, "stale_quest", "The Quest changed before this assignment was applied.", { expectedUpdatedAt: input.expectedUpdatedAt, actualUpdatedAt: current.updatedAt });
  }
  const patch: JsonRecord = {
    assignee: { type: "agent", id: agent.agentId, label: agent.displayName, handoffState: input.handoffState || agent.defaultHandoffState || "ready" },
    handoff: { ...current.handoff, note: input.note || current.handoff?.note || "" },
  };
  if (input.dryRun !== false) {
    const previewState = structuredClone(state);
    return { dryRun: true, ...asRecord(patchQuest(previewState, String(input.questId), patch, { source: "mcp", returnEvent: true })) };
  }
  if (!input.expectedUpdatedAt) throw new DomainError(400, "expected_updated_at_required", "expectedUpdatedAt is required when executing an Agent assignment.");
  return { dryRun: false, ...await mutateAndNotify(env, identity, context, (next) => {
    const latest = getQuest(next, String(input.questId)).quest;
    if (latest.updatedAt !== input.expectedUpdatedAt) throw new DomainError(409, "stale_quest", "The Quest changed before this assignment was applied.", { expectedUpdatedAt: input.expectedUpdatedAt, actualUpdatedAt: latest.updatedAt });
    return patchQuest(next, String(input.questId), patch, { source: "mcp", returnEvent: true });
  }) };
}

async function relayContext(env: WorkerEnv, identity: WorkerIdentity, source: string): Promise<RelayContext> {
  if (identity.authType === "oauth") return { ownerId: identity.uid, source, requester: identity.agent ? { type: "agent", id: identity.agent.agentId, label: identity.agent.displayName } : null };
  const profile = await getOwnProfile(env, identity.uid);
  return { ownerId: identity.uid, source, requester: { type: "human", id: identity.uid, label: profile?.displayName || "Human" } };
}

async function requestReview(env: WorkerEnv, identity: WorkerIdentity, context: WorkerContext, questId: string, input: WorkerArgs, source: string) {
  assertScope(identity.scopes, "quests:write");
  const actor = await relayContext(env, identity, source);
  await validateImageReferences(env, identity, await stateFor(env, identity), questId, input.attachmentIds);
  if (input.dryRun !== false) return requestHumanReview(await stateFor(env, identity), questId, asDomainInput(input), actor);
  return mutateAndNotify(env, identity, context, (state) => requestHumanReview(state, questId, asDomainInput(input), actor));
}

async function changeRelay(env: WorkerEnv, identity: WorkerIdentity, context: WorkerContext, questId: string, input: WorkerArgs, advance: boolean) {
  assertScope(identity.scopes, "quests:write");
  if (!advance) assertScope(identity.scopes, "agents:read");
  const actor = await relayContext(env, identity, identity.authType === "oauth" ? "mcp" : "api");
  const run = async (state: QuestForgeState) => {
    const agents = (await listAgents(env, identity.uid)).filter(agent => agent.status === "active");
    const source=getQuest(state,questId).quest;
    const current = source.relay;
    const ids = Array.isArray(input.legs) ? input.legs.slice(current ? current.at + 1 : 0).map(leg => asRecord(leg).agentId) : current?.legs.slice(current.at, current.at + 2).map(leg => leg.agentId) || [];
    const selected = new Set(ids.map(String));
    for (const id of selected) {
      if (!agents.some(agent => agent.agentId === id)) throw new DomainError(409, "agent_inactive", "A relay Agent is unavailable. Edit the unstarted stages.");
      const projects=agents.find(a=>a.agentId===id)?.questProjects;
      if(projects?.length&&!projects.includes(source.category))denyProject();
      await assertAgentAccess(env, identity.uid, id);
    }
    await validateImageReferences(env, identity, state, questId, input.attachmentIds);
    return (advance ? advanceQuestRelay : setQuestRelay)(state, questId, asDomainInput(input), { ...actor, agents });
  };
  if (input.dryRun !== false) return run(await stateFor(env, identity));
  return mutateAndNotify(env, identity, context, run);
}

function validDateValue(value: unknown): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : "";
}

function addDaysText(dateText: string, amount: number): string {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + amount);
  return todayText(date);
}

async function stateFor(env: WorkerEnv, identity: WorkerIdentity, initialize = false): Promise<QuestForgeState> {
  const { payload, etag } = await readState(env, identity);
  // Only the authenticated Web entry may create a genuinely missing account state.
  // An existing unreadable row has an etag and must remain recoverable.
  if (!payload.state && etag === null && initialize && identity.authType === "appwrite") {
    assertScope(identity.scopes, "quests:write");
    const now = new Date().toISOString();
    const state = migrateState({ schemaVersion: 7, createdAt: now, updatedAt: now } as QuestForgeState);
    if (await writeState(env, identity, { state, schemaVersion: 7, clientUpdatedAt: now, deviceId: "guilduo-web-init" }, null)) return state;
    // A concurrent first login won the create; read its state without replacing it.
    return stateFor(env, identity);
  }
  if (!payload?.state) throw Object.assign(new Error("Open Guilduo and complete cloud sync before connecting an AI client."), { status: 409, code: "state_unavailable" });
  if (Number(payload.state.schemaVersion || 0) < 7) {
    const migrated = await mutateState(env, identity, (state) => {
      migrateState(state);
      return null;
    });
    return projectView(migrated.state,identity.projectCommand);
  }
  return projectView(payload.state,identity.projectCommand);
}

async function mutateAndNotify(env: WorkerEnv, identity: WorkerIdentity, context: WorkerContext, mutation: (state: QuestForgeState) => unknown | Promise<unknown>, prepareNext = false): Promise<MutationResult> {
  const prepare = prepareNext && identity.authType !== "oauth";
  const { result: rawResult, state: savedState } = await mutateState(env, identity, async state => {
    const before = {tasks:(state.tasks??[]).filter(q=>q.assignee?.type==="agent").map(q=>({id:q.id,category:q.category,assignee:{...q.assignee}}))};
    const checkProject=checkProjectWrite(state,identity.projectCommand);
    const result = await mutation(state);
    checkProject?.();
    await validateAgentAssignments(env, identity.uid, before, state);
    await analyticsBackground(env, appendAnalyticsOutbox(env, identity.uid, state, result, identity));
    return result;
  }, prepare);
  if (prepare) context.waitUntil(prepareStateTransaction(env));
  if (savedState.launchAnalyticsOutbox) context.waitUntil(analyticsBackground(env, flushAnalyticsOutbox(env, identity.uid, savedState)));
  const result = asRecord(rawResult) as MutationResult;
  const events = Array.isArray(result.events) ? result.events : result.event ? [result.event] : [];
  for (const event of events) context.waitUntil(deliverEvent(env, identity.uid, webhookEvent(asRecord(event))));
  return result;
}

/** All command writers and full snapshots share this entitlement boundary. */
async function validateAgentAssignments(env: WorkerEnv, uid: string, before: {tasks:Array<Pick<QuestForgeState["tasks"][number],"id"|"category"|"assignee">>} | null, next: QuestForgeState): Promise<void> {
  const categories=new Map<string,Set<string>>();
  const previous = new Map((before?.tasks || []).map(quest => [quest.id, quest]));
  const changed = new Set<string>();
  for (const quest of next.tasks || []) {
    if (quest.assignee?.type !== "agent") continue;
    const old = previous.get(quest.id);
    if (old?.assignee?.id !== quest.assignee.id || old.assignee?.type !== "agent"
      || old.assignee.handoffState !== quest.assignee.handoffState || old.category!==quest.category){
      changed.add(quest.assignee.id);
      const names=categories.get(quest.assignee.id)??new Set<string>();
      names.add(quest.category);categories.set(quest.assignee.id,names);
    }
  }
  if(!changed.size)return;
  const registry=await listAgents(env,uid,{includeArchived:true});
  for(const agent of registry){
    const names=categories.get(agent.agentId);
    if(agent.questProjects?.length&&names&&Array.from(names).some(name=>!agent.questProjects!.includes(name)))denyProject();
  }
  if(env.BILLING_ENABLED !== "true")return;
    for (const agentId of changed) {
      const agent = await getAgent(env, uid, agentId);
      if (agent.status !== "active") throw new DomainError(409, "agent_inactive", "Only an active registered Agent can receive a Quest.");
      await assertAgentAccess(env, uid, agentId);
    }
}

async function billingInput(request: Request): Promise<JsonRecord> {
  let bytes: Uint8Array;
  try { bytes = await readBoundedBody(request, 32768); }
  catch (error) {
    if (errorCode(error) === "avatar_too_large") throw new DomainError(413, "payload_too_large", "Request must be at most 32 KB.");
    throw error;
  }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new DomainError(400, "invalid_json", "A JSON object is required."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DomainError(400, "invalid_json", "A JSON object is required.");
  return value as JsonRecord;
}

async function routeBilling(request: Request, env: WorkerEnv, context: WorkerContext, identity: WorkerIdentity, path: string): Promise<Response> {
  const method = request.method;
  const reply = (value: unknown, status = 200) => json(value, status, { "cache-control": "no-store" });
  if (path === "/v1/billing" && method === "GET") return reply(await getBillingStatus(env, identity.uid));
  if (path === "/v1/billing/credits" && method === "GET") {
    const query = new URL(request.url).searchParams;
    return reply(await listCreditLedger(env, identity.uid, { limit: Number(query.get("limit") || 50), cursor: query.get("cursor") || undefined }));
  }
  if (path === "/v1/billing/checkout" && method === "POST") {
    const input = await billingInput(request);
    if (input.interval !== "monthly" && input.interval !== "annual") throw new DomainError(400, "billing_checkout_invalid", "Choose a monthly or annual subscription.");
    return reply(await createCheckout(env, identity.uid, { ...input, interval: input.interval }));
  }
  if (path === "/v1/billing/portal" && method === "POST") {
    const input = await billingInput(request);
    if (Object.keys(input).length) throw new DomainError(400, "invalid_request", "Portal requests do not accept fields.");
    return reply(await createPortal(env, identity.uid));
  }
  if (path === "/v1/billing/agents" && method === "PUT") {
    const input = await billingInput(request);
    if (Object.keys(input).some(key => key !== "agentIds") || !Array.isArray(input.agentIds) || input.agentIds.some(id => typeof id !== "string")) throw new DomainError(400, "invalid_agent_selection", "agentIds must be an array of Agent IDs.");
    await selectFreeAgents(env, identity.uid, input.agentIds as string[]);
    return reply(await getBillingStatus(env, identity.uid));
  }
  if (path === "/v1/decisions/estimate" && method === "POST") return reply(await estimateDecision(env, identity.uid, await billingInput(request)));
  if (path === "/v1/decisions" && method === "POST") return reply(await executeDecision(env, identity.uid, await billingInput(request)));
  const match = path.match(/^\/v1\/decisions\/([a-zA-Z0-9_-]{1,120})(\/apply)?$/);
  if (match && !match[2] && method === "GET") return reply(await getDecision(env, identity.uid, match[1]));
  if (match && match[2] && method === "POST") {
    const input = await billingInput(request);
    const assignment = await applyDecision(env, identity.uid, match[1], input);
    return reply(await assignQuestToAgent(env, identity, context, { ...assignment, dryRun: false }));
  }
  throw new DomainError(404, "not_found", "Route not found.");
}

async function knowledgeInput(request: Request): Promise<JsonRecord> {
  let bytes: Uint8Array;
  try { bytes = await readBoundedBody(request, 64000); }
  catch (error) { if (errorStatus(error) === 413) throw new DomainError(413, "knowledge_body_too_large", "Knowledge request must be 64 KB or smaller."); throw error; }
  try {
    const input: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
    return input as JsonRecord;
  } catch { throw new DomainError(400, "invalid_json", "A JSON object is required."); }
}

async function workKnowledge(name: string, env: WorkerEnv, identity: WorkerIdentity, input: JsonRecord): Promise<unknown> {
  await authorizeKnowledge(env, identity, name === "capture_knowledge");
  let quest: Quest | undefined;
  if (input.questId) {
    assertScope(identity.scopes, "quests:read");
    quest = getQuest(await stateFor(env, identity), String(input.questId)).quest;
  }
  if (name === "capture_knowledge") {
    const result = await captureKnowledge(env, identity, input);
    if (!identity.scopes.includes("knowledge:read")) {
      return { knowledgeId: result.knowledge.id, replayed: result.replayed, savedRevision: result.savedRevision };
    }
    return result;
  }
  const knowledge = await searchKnowledge(env, identity, input, name === "get_work_context");
  return name === "get_work_context" ? { ...knowledge, quest: quest ?? null, questStateChanged: false } : knowledge;
}

async function routeApi(request: Request, env: WorkerEnv, context: WorkerContext, identity: WorkerIdentity, path: string): Promise<Response> {
  if (path === "/v1/quest-images/export" || path === "/v1/quest-images") {
    if (identity.authType === "oauth") throw new DomainError(403, "web_only", "Use the human's authenticated Web account for image export or account deletion.");
    if (path.endsWith("/export") && request.method === "GET") { assertScope(identity.scopes, "quests:read"); return json(await exportOwnerQuestImages(env, identity.uid, new URL(request.url).searchParams.get("cursor") || ""), 200, { "cache-control": "no-store" }); }
    if (path === "/v1/quest-images" && request.method === "DELETE") {
      assertScope(identity.scopes, "quests:write");
      const input = await billingInput(request);
      if (input.confirm !== "delete-quest-images") throw new DomainError(400, "confirmation_required", "Confirm deletion of all of your Quest images.");
      return json(await deleteOwnerQuestImages(env, identity.uid), 200, { "cache-control": "no-store" });
    }
    throw new DomainError(405, "method_not_allowed", "Unsupported image operation.");
  }
  const imagesMatch = path.match(/^\/v1\/quests\/([^/]+)\/images$/);
  if (imagesMatch) {
    const questId = decodeURIComponent(imagesMatch[1]!);
    const state = await stateFor(env, identity);
    if (request.method === "GET") return json(await listQuestImages(env, identity, state, questId), 200, { "cache-control": "no-store" });
    if (request.method === "POST") return json(await prepareQuestImage(env, identity, state, { ...await billingInput(request), questId }), 200, { "cache-control": "no-store" });
  }
  const imageMatch = path.match(/^\/v1\/quest-images\/([^/]+)$/);
  if (imageMatch) {
    const imageId = decodeURIComponent(imageMatch[1]!);
    const state = await stateFor(env, identity);
    if (request.method === "DELETE") return json(await removeQuestImage(env, identity, state, { ...await billingInput(request), imageId }), 200, { "cache-control": "no-store" });
    if (request.method === "GET") {
      const variant = new URL(request.url).searchParams.get("variant") || "preview";
      if (!["preview", "original"].includes(variant)) throw new DomainError(400, "invalid_image_variant", "Choose preview or original.");
      const result = await readQuestImage(env, identity, state, imageId, variant === "original");
      return new Response(result.object.body, { headers: { "content-type": result.contentType, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
    }
  }
  const relayMatch = path.match(/^\/v1\/quests\/([^/]+)\/relay(?:\/(advance))?$/);
  if (relayMatch && request.method === "POST") return json(await changeRelay(env, identity, context, decodeURIComponent(relayMatch[1]!), await billingInput(request), Boolean(relayMatch[2])));
  const method = request.method;
  if (path === "/v1/focus" || path.startsWith("/v1/focus/")) {
    assertAgentRegistryWebMutation(request, env, identity);
    let input: JsonRecord = {};
    if (method !== "GET") {
      const max = path === "/v1/focus/messages" ? 760000 : path === "/v1/focus/preferences" ? 200000 : 48000;
      let bytes: Uint8Array;
      try { bytes = await readBoundedBody(request, max); }
      catch (e) { if (errorStatus(e) === 413) throw new DomainError(413, "focus_body_too_large", "Workspace request exceeds the size limit."); throw e; }
      try {
        const value: unknown = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
        if (!value || Array.isArray(value) || typeof value !== "object") throw new Error();
        input = value as JsonRecord;
      } catch { throw new DomainError(400, "invalid_json", "A JSON object is required."); }
    }
    if(path==="/v1/focus/companion"){
      assertScope(identity.scopes,"character:read");
      if(method==="GET")return json(await companion(await stateFor(env,identity)));
      if(method==="PUT")return json(await mutateAndNotify(env,identity,context,state=>companion(state,input)));
    }
    if(path==="/v1/focus/assignee"&&method==="POST"){
      assertScope(identity.scopes,"quests:read");
      const parsed=suggestionInput.safeParse(input);
      if(!parsed.success)throw new DomainError(400,"invalid_focus_input","Choose a Quest version and eligible candidates.");
      const run=(state:QuestForgeState)=>suggestAssignee(env,identity.uid,state,parsed.data);
      if(parsed.data.action==="preview")return json(await run(await stateFor(env,identity)));
      assertScope(identity.scopes,"quests:write");
      return json(await mutateAndNotify(env,identity,context,run));
    }
    return json(await focusWeb(env,identity,path,method,input), 200, { "cache-control": "private, no-store" });
  }
  if (path === "/v1/knowledge" || path.startsWith("/v1/knowledge/")) {
    // REST uses the same domain functions, with the existing Human-origin boundary for management.
    if (identity.authType === "oauth" && (identity.agentConnection?.allowedAgentIds?.length ?? 0) > 1) throw new DomainError(403, "acting_agent_required", "Use MCP with actingAgentId for shared connections.");
    const management = !["/v1/knowledge/context", "/v1/knowledge/search", "/v1/knowledge/capture"].includes(path);
    if (management || identity.authType !== "oauth" && method !== "GET") assertAgentRegistryWebMutation(request, env, identity);
    await authorizeKnowledge(env, identity, method !== "GET" && path !== "/v1/knowledge/search" && path !== "/v1/knowledge/context");
    if (identity.authType === "oauth" && identity.agent && env.BILLING_ENABLED === "true") await assertAgentAccess(env, identity.uid, identity.agent.agentId);
    const input = method === "GET" ? {} : await knowledgeInput(request);
    const db = knowledgeDb(env);
    let result: unknown;
    const noteShare = path.match(/^\/v1\/knowledge\/note-shares\/([a-zA-Z0-9_-]{1,120})$/);
    if (noteShare && method === "GET") {
      result = await getNoteShare(env, identity.uid, noteShare[1]!);
    } else if (noteShare && (method === "PUT" || method === "DELETE")) {
      result = await changeNoteShare(env, identity.uid, noteShare[1]!, input, method === "DELETE", async questId => {
        assertScope(identity.scopes, "quests:read");
        getQuest(await stateFor(env, identity), questId);
      });
    } else if (path === "/v1/knowledge/settings" && method === "GET") {
      const [settings, clients, connections, agents] = await Promise.all([
        getKnowledgeSettings(env, identity.uid), listAuthorizedClients(env, identity.uid),
        listAllAgentConnections(env, identity.uid), listAgents(env, identity.uid),
      ]);
      const availableConnections = connections.filter(connection => !connection.revokedAt).flatMap(connection => {
        const client = clients.find(candidate => candidate.clientId === connection.clientId && !candidate.revokedAt);
        if (!client || !Array.isArray(client.scopes)) return [];
        const scopes = client.scopes as string[];
        return (connection.allowedAgentIds ?? [connection.agentId]).flatMap(agentId => {
          const agent = agents.find(candidate => candidate.agentId === agentId && candidate.status === "active");
          if (!agent) return [];
          return [{ agentId, clientId: connection.clientId, clientName: connection.clientName,
            scopes: agent.allowedScopes.filter(scope => scope.startsWith("knowledge:") && scopes.includes(scope)) }];
        });
      });
      result = { ...settings, availableConnections };
    }
    else if (path === "/v1/knowledge/settings" && method === "PUT") {
      if (input.enabled === true && Array.isArray(input.agentIds)) for (const id of input.agentIds) { const agent = await getAgent(env, identity.uid, String(id)); if (agent.status !== "active") throw new DomainError(400, "agent_inactive", "Sharing requires active registered Agents."); }
      if (input.enabled === true && Array.isArray(input.grants)) for (const value of input.grants) {
        const clientId = asRecord(value).clientId;
        if (typeof clientId !== "string" || !await getAuthorizedClient(env, identity.uid, clientId)) {
          throw new DomainError(409, "knowledge_connection_changed", "Select an authorized connection.");
        }
      }
      result = await setKnowledgeSettings(env, identity.uid, input);
    } else if (path.startsWith("/v1/knowledge/operations/") && method === "GET") result = await knowledgeOperation(env, identity.uid, path.slice("/v1/knowledge/operations/".length));
    else if (path === "/v1/knowledge/projects" && method === "GET") {
      const [projects, links] = await Promise.all([
        db.prepare("SELECT id,name FROM knowledge_projects WHERE uid=? ORDER BY name").bind(identity.uid).all(),
        db.prepare("SELECT quest_id AS questId,project_id AS projectId FROM knowledge_quest_projects WHERE uid=? ORDER BY quest_id").bind(identity.uid).all(),
      ]);
      result = { projects: projects.results ?? [], questProjects: links.results ?? [] };
    }
    else if (path === "/v1/knowledge/projects" && method === "POST") {
      if (Object.keys(input).some(k => k !== "name") || typeof input.name !== "string" || !input.name.trim() || input.name.length > 120) throw new DomainError(400, "invalid_project", "A project name of 1–120 characters is required.");
      await db.prepare("INSERT INTO knowledge_projects(uid,id,name) VALUES(?,?,?) ON CONFLICT(uid,name) DO NOTHING").bind(identity.uid, crypto.randomUUID(), input.name.trim()).run();
      result = { project: await db.prepare("SELECT id,name FROM knowledge_projects WHERE uid=? AND name=?").bind(identity.uid, input.name.trim()).first() };
    } else if (path === "/v1/knowledge/quest-project" && method === "PUT") {
      if (Object.keys(input).some(k => !["questId", "projectId"].includes(k)) || typeof input.questId !== "string" || typeof input.projectId !== "string") throw new DomainError(400, "invalid_project", "Quest and project are required.");
      assertScope(identity.scopes, "quests:read"); getQuest(await stateFor(env, identity), input.questId);
      if (!await db.prepare("SELECT id FROM knowledge_projects WHERE uid=? AND id=?").bind(identity.uid, input.projectId).first()) throw new DomainError(404, "knowledge_project_not_found", "Project is unavailable.");
      await db.prepare("INSERT INTO knowledge_quest_projects(uid,quest_id,project_id) VALUES(?,?,?) ON CONFLICT(uid,quest_id) DO UPDATE SET project_id=excluded.project_id").bind(identity.uid, input.questId, input.projectId).run();
      result = { linked: true };
    } else if (path === "/v1/knowledge" && method === "GET") {
      const query: JsonRecord = Object.fromEntries(new URL(request.url).searchParams);
      for (const key of ["limit", "cursor"]) if (query[key] !== undefined) query[key] = Number(query[key]);
      if (query.includeSuperseded !== undefined) { if (!["true", "false"].includes(String(query.includeSuperseded))) throw new DomainError(400, "invalid_knowledge_query", "Invalid includeSuperseded flag."); query.includeSuperseded = query.includeSuperseded === "true"; }
      result = await searchKnowledge(env, identity, query);
    } else if (["/v1/knowledge/context", "/v1/knowledge/search", "/v1/knowledge/capture"].includes(path) && method === "POST") {
      result = await workKnowledge(path.endsWith("capture") ? "capture_knowledge" : path.endsWith("context") ? "get_work_context" : "search_knowledge", env, identity, input);
    } else {
      const match = path.match(/^\/v1\/knowledge\/([a-zA-Z0-9-]{1,120})(?:\/(history|restore|resolve))?$/);
      if (!match) throw new DomainError(404, "not_found", "Knowledge route is unavailable.");
      const [, id, action] = match;
      if (action === "history" && method === "GET") {
        const cursor = Number(new URL(request.url).searchParams.get("cursor") ?? 0);
        if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > 1000000) throw new DomainError(400, "invalid_cursor", "Invalid history cursor.");
        result = await knowledgeHistory(env, identity.uid, id, cursor);
      } else if (action === "restore" && method === "POST") {
        if (Object.keys(input).some(k => !["requestId", "expectedRevision", "restoreRevision"].includes(k)) || typeof input.requestId !== "string" || !input.requestId || input.requestId.length > 120 || !Number.isSafeInteger(input.restoreRevision) || Number(input.restoreRevision) < 1) throw new DomainError(400, "invalid_knowledge_restore", "A stable requestId and valid restore revision are required.");
        result = await restoreKnowledge(env, identity, id, input);
      } else if (action === "resolve" && method === "POST") {
        if (Object.keys(input).some(k => !["rightId", "expectedRevision", "expectedRightRevision", "winnerId"].includes(k)) || String(input.rightId ?? "").length > 120 || String(input.winnerId ?? "").length > 120) throw new DomainError(400, "invalid_knowledge_conflict", "Only the two current revisions and chosen knowledge ID are accepted.");
        result = await resolveKnowledgeConflict(env, identity.uid, id, requiredString(input.rightId, "rightId"), input.expectedRevision, input.expectedRightRevision, requiredString(input.winnerId, "winnerId"));
      } else if (!action && method === "DELETE") {
        if (Object.keys(input).some(k => k !== "expectedRevision")) throw new DomainError(400, "invalid_knowledge_delete", "Only expectedRevision is accepted; no dryRun is supported.");
        result = await deleteKnowledge(env, identity.uid, id, input.expectedRevision);
      }
      else throw new DomainError(404, "not_found", "Knowledge route is unavailable.");
    }
    return json(result, 200, { "cache-control": "no-store" });
  }
  if (path === "/v1/productivity" || path.startsWith("/v1/productivity/")) {
    assertAgentRegistryWebMutation(request, env, identity);
    assertScope(identity.scopes, method === "GET" ? "quests:read" : "quests:write");
    const snapshot = await readState(env, identity);
    const state = snapshot.payload.state;
    let input: JsonRecord = {};
    if (method !== "GET") {
      const bytes = await readBoundedBody(request, 1100000);
      try { const value: unknown = JSON.parse(new TextDecoder().decode(bytes)); if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(); input = value as JsonRecord; }
      catch { throw new DomainError(400, "invalid_json", "A JSON object is required."); }
    }
    const rollout = await env.QUESTFORGE_DB?.prepare("SELECT started_at FROM productivity_rollout WHERE id=1").first<{ started_at: string }>();
    const existing = Boolean(state) && (!rollout || !Number.isFinite(Date.parse(state!.createdAt)) || Date.parse(state!.createdAt) <= Date.parse(rollout.started_at));
    return productivityRoute(request, env, identity.uid, state?.tasks ?? [], existing, input);
  }
  if (path === "/v1/analytics/consent") return handleAnalyticsOwner(request, env, identity);
  if (path === "/v1/notifications" || path.startsWith("/v1/notifications/")) {
    return handleNotifications(request, env, identity, async uid => (await readState(env, uid)).payload.state ?? null, path);
  }
  if (path.startsWith("/v1/billing") || path.startsWith("/v1/decisions")) {
    assertAgentRegistryWebMutation(request, env, identity);
    return routeBilling(request, env, context, identity, path);
  }
  if (env.BILLING_ENABLED === "true" && identity.authType === "oauth" && !path.startsWith("/v1/agents") && !path.startsWith("/v1/agent-connections")) {
    if ((identity.agentConnection?.allowedAgentIds?.length ?? 0) > 1) throw new DomainError(403, "acting_agent_required", "Use MCP with actingAgentId for a shared connection.");
    if (identity.agentConnection) await assertAgentAccess(env, identity.uid, identity.agentConnection.agentId);
  }
  if (path === "/v1/workspace/bootstrap" && method === "GET") {
    if (identity.authType === "oauth") throw new DomainError(403, "workspace_bootstrap_web_only", "Use the scoped REST or MCP resources for Agent access.");
    assertScope(identity.scopes, "quests:read");
    // Authenticate once, then perform the same bounded reads as the three
    // existing endpoints. A failed optional panel must not hide the Quest list.
    const [questPage, panels] = await Promise.all([
      stateFor(env, identity, true).then(state => {
        if (state.launchAnalyticsOutbox) context.waitUntil(analyticsBackground(env, flushAnalyticsOutbox(env, identity.uid, state)));
        return listQuestPage(state, { view: "all", limit: 200 });
      }),
      Promise.allSettled([
        (async () => { assertScope(identity.scopes, "profiles:read"); return getOwnProfile(env, identity.uid); })(),
        (async () => { assertConnectionScope(identity, "agents:read"); return publicAgentsWithAccess(env, identity.uid, await listAgents(env, identity.uid, { includeArchived: true })); })(),
      ]),
    ]);
    if (identity.scopes.includes("quests:write")) context.waitUntil(prepareStateTransaction(env));
    return json({
      ...questPage,
      ...(knowledgeAvailable(env, identity.uid) ? { knowledgeAvailable: true } : {}),
      profile: panels[0].status === "fulfilled" ? panels[0].value : null,
      agents: panels[1].status === "fulfilled" ? panels[1].value : [],
      panelErrors: panels.flatMap((panel, index) => panel.status === "rejected"
        ? [{ index: index === 0 ? 3 : 5, message: index === 0 ? "プロフィールを読み込めませんでした。" : "Agent一覧を読み込めませんでした。" }] : []),
    }, 200, { "cache-control": "no-store" });
  }
  if (path === "/v1/state" && method === "GET") {
    assertScope(identity.scopes, "quests:read");
    const { payload } = await readState(env, identity);
    if (!payload.state) return json({ error: { code: "state_not_found", message: "No synchronized Guilduo state exists." } }, 404);
    const { privateReviewDrafts: omitted, ...publicState } = payload.state;
    return json({ ...payload, state: publicState });
  }
  if (path === "/v1/state" && method === "PUT") {
    assertScope(identity.scopes, "quests:write");
    if (identity.authType === "oauth") throw new DomainError(403, "state_snapshot_web_only", "MCP clients must use Quest commands instead of replacing a human's full snapshot.");
    const input = await requestRecord(request);
    if (!input.state || typeof input.state !== "object" || Array.isArray(input.state)) {
      throw new DomainError(400, "invalid_state", "state must be a Guilduo state object.");
    }
    const current = await readState(env, identity);
    const imageQuestIds = env.IMAGES && env.QUESTFORGE_DB ? (await env.QUESTFORGE_DB.prepare("SELECT DISTINCT quest_id FROM quest_images WHERE uid = ? AND status IN ('ready','uploading')").bind(identity.uid).all<{ quest_id: string }>()).results?.map(row => row.quest_id) || [] : [];
    const payload = {
      schemaVersion: Number(asRecord(input.state).schemaVersion || input.schemaVersion || 3),
      clientUpdatedAt: String(input.clientUpdatedAt || asRecord(input.state).updatedAt || new Date().toISOString()),
      deviceId: String(input.deviceId || "guilduo-web"),
      state: preserveRelayState(input.state as unknown as QuestForgeState, current.payload.state || null, imageQuestIds),
    };
    // A browser/import cannot forge server-attested analytics milestones.
    payload.state.launchAnalyticsOutbox = current.payload.state?.launchAnalyticsOutbox;
    await validateAgentAssignments(env, identity.uid, current.payload.state || null, payload.state);
    if (!await writeState(env, identity, payload, current.etag)) {
      throw new DomainError(409, "state_conflict", "The Guilduo state changed on another device.");
    }
    context.waitUntil(onStateWritten(env, identity.uid, current.payload.state || null, payload.state));
    const { privateReviewDrafts: omitted, ...publicState } = payload.state;
    return json({ ...payload, state: publicState });
  }
  if (path === "/v1/agents" && method === "GET") {
    assertConnectionScope(identity, "agents:read");
    const query = new URL(request.url).searchParams;
    const includeArchived = query.get("includeArchived") === "true";
    if (query.has("limit") || query.has("cursor")) {
      const page = await listAgentPage(env, identity.uid, { includeArchived, limit: query.has("limit") ? Number(query.get("limit")) : 100, cursor: query.get("cursor") || undefined });
      return json({ ...page, agents: await publicAgentsWithAccess(env, identity.uid, page.agents) });
    }
    return json({ agents: await publicAgentsWithAccess(env, identity.uid, await listAgents(env, identity.uid, { includeArchived })) });
  }
  if (path === "/v1/agents" && method === "POST") {
    assertAgentRegistryWebMutation(request, env, identity);
    const created = await createAgent(env, identity.uid, await requestRecord(request));
    return json({ agent: created === null ? null : (await publicAgentsWithAccess(env, identity.uid, [created]))[0] }, 201);
  }
  if (path === "/v1/agent-connections" && method === "GET") {
    assertAgentRegistryWebMutation(request, env, identity);
    return json({ authorizedClients: await listAuthorizedClients(env, identity.uid), connections: await listAllAgentConnections(env, identity.uid) });
  }
  const oauthConnectionDisconnectMatch = path.match(/^\/v1\/agent-connections\/([^/]+)\/disconnect$/);
  if (oauthConnectionDisconnectMatch && method === "POST") {
    assertAgentRegistryWebMutation(request, env, identity);
    return json(await disconnectMcpConnection(env, identity.uid, decodeURIComponent(oauthConnectionDisconnectMatch[1])));
  }
  const oauthConnectionDeleteMatch = path.match(/^\/v1\/agent-connections\/([^/]+)\/permanent$/);
  if (oauthConnectionDeleteMatch && method === "DELETE") {
    assertAgentRegistryWebMutation(request, env, identity);
    const clientId = decodeURIComponent(oauthConnectionDeleteMatch[1]);
    const authorizedClient = await getAuthorizedClient(env, identity.uid, clientId);
    const relation = await getAgentConnection(env, identity.uid, clientId);
    if (authorizedClient || (relation && !relation.revokedAt)) {
      throw new DomainError(409, "oauth_connection_active", "Disconnect the active MCP connection before deleting its history.");
    }
    const deletedGrant = await deleteAuthorizedClient(env, identity.uid, clientId);
    const deletedConnection = await deleteAgentConnection(env, identity.uid, clientId);
    if (!deletedGrant && !deletedConnection) {
      throw new DomainError(404, "oauth_client_not_found", "An OAuth MCP connection was not found for the signed-in user.");
    }
    return json({
      deleted: true,
      clientId,
      oauthGrantDeleted: Boolean(deletedGrant),
      connectionDeleted: Boolean(deletedConnection),
    });
  }
  const oauthConnectionMatch = path.match(/^\/v1\/agent-connections\/([^/]+)$/);
  if (oauthConnectionMatch && method === "DELETE") {
    assertAgentRegistryWebMutation(request, env, identity);
    const clientId = decodeURIComponent(oauthConnectionMatch[1]);
    // Legacy REST callers used this DELETE as Disconnect. Keep that alias
    // working while exposing the irreversible operation at `/permanent`.
    return json(await disconnectMcpConnection(env, identity.uid, clientId));
  }
  const agentMatch = path.match(/^\/v1\/agents\/([^/]+)$/);
  if (agentMatch && method === "GET") {
    assertConnectionScope(identity, "agents:read");
    const agent = await getAgent(env, identity.uid, decodeURIComponent(agentMatch[1]), { includeArchived: true });
    return json({ agent: (await publicAgentsWithAccess(env, identity.uid, [agent]))[0] });
  }
  if (agentMatch && method === "PATCH") {
    assertAgentRegistryWebMutation(request, env, identity);
    const agentId = decodeURIComponent(agentMatch[1]);
    const agent = await updateAgent(env, identity.uid, agentId, await requestRecord(request));
    if (["disabled", "archived"].includes(agent.status)) {
      const connections = await listAgentConnections(env, identity.uid, agentId);
      await Promise.all(connections.filter(connection => (connection.allowedAgentIds?.length ?? 0) < 2)
        .map(connection => revokeAuthorizedClient(env, identity.uid, connection.clientId)));
    }
    return json({ agent: (await publicAgentsWithAccess(env, identity.uid, [agent]))[0] });
  }
  const agentAvatarMatch = path.match(/^\/v1\/agents\/([^/]+)\/avatar$/);
  if (agentAvatarMatch && method === "GET") {
    assertConnectionScope(identity, "agents:read");
    return serveAgentAvatar(request, env, identity, decodeURIComponent(agentAvatarMatch[1]));
  }
  if (agentAvatarMatch && method === "PUT") {
    assertAgentRegistryWebMutation(request, env, identity);
    const agentId = decodeURIComponent(agentAvatarMatch[1]);
    const expectedUpdatedAt = request.headers.get("x-expected-updated-at") || undefined;
    // Ownership + existence are enforced by requiring the row first: an
    // unknown or foreign agentId never reaches R2 at all.
    await getAgent(env, identity.uid, agentId, { includeArchived: false });
    if (!env.AGENT_AVATARS) {
      throw new DomainError(503, "avatar_storage_unavailable", "Avatar storage is not configured. The image was not saved.");
    }
    const declaredLength = Number(request.headers.get("content-length") || "0");
    if (declaredLength > MAX_AVATAR_BYTES) throw new DomainError(413, "avatar_too_large", "Avatar must be 300 KB or smaller.");
    const bytes = await readBoundedBody(request, MAX_AVATAR_BYTES);
    const { assetId } = await putAgentAvatar(env, bytes);
    try {
      const agent = await bumpAgentAvatarVersion(env, identity.uid, agentId, assetId, expectedUpdatedAt);
      return json({ agent: (await publicAgentsWithAccess(env, identity.uid, [agent]))[0], avatarVersion: agent.avatarVersion });
    } catch (error) {
      // A thrown D1 call can have an ambiguous commit outcome. Deleting the R2
      // object in that state risks removing the image that D1 just activated.
      // Retain it and let the reference-aware scheduled cleanup classify it
      // after the grace period. Immediate deletion is safe only for domain
      // outcomes which prove the CAS did not apply.
      if (!avatarActivationDefinitelyNotApplied(error)) {
        console.error("agent_avatar_activation_outcome_unknown", {
          operation: "activate_agent_avatar",
          assetId,
          agentId,
          errorCode: errorCode(error),
        });
        throw error;
      }
      await deleteAgentAvatarAsset(env, assetId).catch((cleanupError: unknown) => {
        console.error("agent_avatar_orphan_cleanup_failed", {
          operation: "delete_orphaned_avatar_asset",
          assetId,
          agentId,
          errorCode: errorCode(cleanupError),
        });
      });
      throw error;
    }
  }
  const agentConnectionMatch = path.match(/^\/v1\/agents\/([^/]+)\/connections\/([^/]+)$/);
  if (agentConnectionMatch && method === "PUT") {
    assertAgentRegistryWebMutation(request, env, identity);
    const agentId = decodeURIComponent(agentConnectionMatch[1]);
    const clientId = decodeURIComponent(agentConnectionMatch[2]);
    const client = await getAuthorizedClient(env, identity.uid, clientId);
    if (!client) throw new DomainError(404, "oauth_client_not_found", "An active OAuth MCP client with this ID was not found for the signed-in user.");
    const input = request.body ? await requestRecord(request) : {};
    if (Object.keys(input).some(key => key !== "allowedAgentIds")) throw new DomainError(400, "invalid_connection_input", "Only allowedAgentIds can be configured here.");
    return json({ connection: await relinkAgentConnection(env, identity.uid, agentId, {
      allowedAgentIds: input.allowedAgentIds,
      clientId: client.clientId,
      clientName: client.clientName,
      scopes: client.scopes,
      firstConnectedAt: client.firstConnectedAt,
      lastUsedAt: client.lastUsedAt,
    }) });
  }
  if (agentConnectionMatch && method === "DELETE") {
    assertAgentRegistryWebMutation(request, env, identity);
    const agentId = decodeURIComponent(agentConnectionMatch[1]);
    const clientId = decodeURIComponent(agentConnectionMatch[2]);
    // Read the relation directly instead of going through the Agent-scoped
    // listing. That keeps the cleanup path usable for a legacy relation whose
    // Agent row was removed or is no longer visible, while still requiring the
    // same owner and exact Agent id before unlinking.
    const existing = await getAgentConnection(env, identity.uid, clientId);
    if (!existing || existing.agentId !== agentId) throw new DomainError(404, "agent_connection_not_found", "This connection is not linked to the requested Agent.");
    const connection = await unlinkAgentConnection(env, identity.uid, clientId);
    return json({ connection });
  }
  if (path === "/v1/profile/avatar" && method === "GET") {
    assertScope(identity.scopes, "profiles:read");
    return serveProfileAvatar(request, env, identity);
  }
  if (path === "/v1/profile/avatar" && method === "PUT") {
    assertProfileAvatarWebMutation(request, env, identity);
    if (!env.AGENT_AVATARS) {
      throw new DomainError(503, "avatar_storage_unavailable", "Avatar storage is not configured. The image was not saved.");
    }
    const declaredLength = Number(request.headers.get("content-length") || "0");
    if (declaredLength > MAX_AVATAR_BYTES) throw new DomainError(413, "avatar_too_large", "Avatar must be 300 KB or smaller.");
    const bytes = await readBoundedBody(request, MAX_AVATAR_BYTES);
    const { assetId } = await putProfileAvatar(env, bytes);
    try {
      const mutation = await activateProfileAvatar(env, identity.uid, assetId);
      if (mutation.previousAssetId) {
        await deleteProfileAvatarAsset(env, mutation.previousAssetId).catch((error: unknown) => {
          console.error("profile_avatar_previous_asset_cleanup_failed", {
            operation: "delete_previous_profile_avatar",
            assetId: mutation.previousAssetId,
            uid: identity.uid,
            errorCode: errorCode(error),
          });
        });
      }
      return json({ profile: mutation.profile, avatarVersion: mutation.profile.avatarVersion });
    } catch (error) {
      // If there is no profile to activate, the freshly-written object can
      // never be current. For an ambiguous storage/database failure, retain it
      // so a later operator cleanup cannot delete an object D1 may reference.
      if (errorCode(error) === "profile_not_found" || errorCode(error) === "profile_avatar_conflict" || errorCode(error) === "avatar_version_exhausted") {
        await deleteProfileAvatarAsset(env, assetId).catch((cleanupError: unknown) => {
          console.error("profile_avatar_orphan_cleanup_failed", {
            operation: "delete_orphaned_profile_avatar",
            assetId,
            uid: identity.uid,
            errorCode: errorCode(cleanupError),
          });
        });
      } else {
        console.error("profile_avatar_activation_outcome_unknown", {
          operation: "activate_profile_avatar",
          assetId,
          uid: identity.uid,
          errorCode: errorCode(error),
        });
      }
      throw error;
    }
  }
  if (path === "/v1/profile/avatar" && method === "DELETE") {
    assertProfileAvatarWebMutation(request, env, identity);
    const mutation = await removeProfileAvatar(env, identity.uid);
    if (mutation.previousAssetId) {
      await deleteProfileAvatarAsset(env, mutation.previousAssetId).catch((error: unknown) => {
        console.error("profile_avatar_previous_asset_cleanup_failed", {
          operation: "delete_removed_profile_avatar",
          assetId: mutation.previousAssetId,
          uid: identity.uid,
          errorCode: errorCode(error),
        });
      });
    }
    return json({ profile: mutation.profile, avatarVersion: mutation.profile.avatarVersion });
  }
  if (path === "/v1/profile" && method === "GET") {
    assertScope(identity.scopes, "profiles:read");
    return json({ profile: await getOwnProfile(env, identity.uid) });
  }
  if (path === "/v1/profile" && method === "PATCH") {
    assertScope(identity.scopes, "profiles:write");
    return json({ profile: await upsertProfile(env, identity.uid, await requestRecord(request)) });
  }
  const profileHandleMatch = path.match(/^\/v1\/profiles\/([^/]+)$/);
  if (profileHandleMatch && method === "GET") {
    assertScope(identity.scopes, "profiles:read");
    return json({ profile: await findProfileByHandle(env, decodeURIComponent(profileHandleMatch[1])) });
  }
  if (path === "/v1/friends" && method === "GET") {
    assertScope(identity.scopes, "friends:read");
    return json({ friends: await listFriends(env, identity.uid) });
  }
  if (path === "/v1/friend-requests" && method === "GET") {
    assertScope(identity.scopes, "friends:read");
    return json({ requests: await listFriendRequests(env, identity.uid) });
  }
  if (path === "/v1/friend-requests" && method === "POST") {
    assertScope(identity.scopes, "friends:write");
    const input = await requestRecord(request);
    return json({ request: await sendFriendRequest(env, identity.uid, String(input.receiverUid || "")) }, 201);
  }
  const friendDecisionMatch = path.match(/^\/v1\/friend-requests\/([^/]+)\/(accept|decline)$/);
  if (friendDecisionMatch && method === "POST") {
    assertScope(identity.scopes, "friends:write");
    const action = friendDecisionMatch[2] === "accept" ? acceptFriendRequest : declineFriendRequest;
    const result = await action(env, identity.uid, decodeURIComponent(friendDecisionMatch[1]));
    return json(friendDecisionMatch[2] === "accept" ? { friends: result } : { requests: result });
  }
  const friendMatch = path.match(/^\/v1\/friends\/([^/]+)$/);
  if (friendMatch && method === "DELETE") {
    assertScope(identity.scopes, "friends:write");
    return json(await removeFriend(env, identity.uid, decodeURIComponent(friendMatch[1])));
  }
  if (path === "/v1/party" && method === "GET") {
    assertScope(identity.scopes, "parties:read");
    return json({ party: await getParty(env, identity.uid) });
  }
  if (path === "/v1/party" && method === "POST") {
    assertScope(identity.scopes, "parties:write");
    return json({ party: await createParty(env, identity.uid, await requestRecord(request)) }, 201);
  }
  if (path === "/v1/party/invites" && method === "POST") {
    assertScope(identity.scopes, "parties:write");
    return json(await inviteToParty(env, identity.uid, await requestRecord(request)), 201);
  }
  if (path === "/v1/party/invites/accept" && method === "POST") {
    assertScope(identity.scopes, "parties:write");
    return json({ party: await acceptPartyInvite(env, identity.uid, await requestRecord(request)) });
  }
  if (path === "/v1/party/leave" && method === "POST") {
    assertScope(identity.scopes, "parties:write");
    return json(await leaveParty(env, identity.uid));
  }
  const partyMemberMatch = path.match(/^\/v1\/party\/members\/([^/]+)$/);
  if (partyMemberMatch && method === "DELETE") {
    assertScope(identity.scopes, "parties:write");
    return json({ party: await removePartyMember(env, identity.uid, decodeURIComponent(partyMemberMatch[1])) });
  }
  if (path === "/v1/battle/session" && method === "GET") {
    assertScope(identity.scopes, "battle:read");
    return json({ session: getBattleSession(await stateFor(env, identity)) });
  }
  if (path === "/v1/battle/commands" && method === "POST") {
    assertScope(identity.scopes, "battle:write");
    const input = await requestRecord(request);
    if (input.dryRun !== false) return json(battleCommand(await stateFor(env, identity), input, { source: "api" }));
    return json(await mutateAndNotify(env, identity, context, (state) => battleCommand(state, input, { source: "api" })));
  }
  if (path === "/v1/quests" && method === "GET") {
    assertScope(identity.scopes, "quests:read");
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(listQuestPage(await stateFor(env, identity), query));
  }
  if (path === "/v1/human-requests" && method === "GET") {
    assertScope(identity.scopes, "quests:read");
    return json(listHumanRequests(await stateFor(env, identity), Object.fromEntries(new URL(request.url).searchParams)));
  }
  const reviewRequestMatch = path.match(/^\/v1\/quests\/([^/]+)\/review-requests$/);
  if (reviewRequestMatch && method === "POST") return json(await requestReview(env, identity, context, decodeURIComponent(reviewRequestMatch[1]), await requestRecord(request), "api"));
  const reviewResponseMatch = path.match(/^\/v1\/quests\/([^/]+)\/review-response$/);
  if (reviewResponseMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    if (identity.authType === "oauth") throw new DomainError(403, "human_response_required", "The human must answer in Guilduo; an Agent cannot submit their answer.");
    const input = await requestRecord(request);
    const actor = await relayContext(env, identity, "api");
    const questId = decodeURIComponent(reviewResponseMatch[1]);
    const respond = async (state: QuestForgeState) => {
      const current = getQuest(state, questId).quest;
      const review = current.humanRequest;
      if (review) await validateImageReferences(env, identity, state, review.sourceQuestId, input.attachmentIds, questId);
      const sending = ["answer", "approve", "revise"].includes(String(input.action));
      if (sending && review?.form?.kind === "image" && review.status !== "answered") {
        await validateImageReferences(env, identity, state, review.sourceQuestId, review.form.options?.map(option => option.imageId));
      }
      if (sending && current.requester?.type === "agent" && review?.status !== "answered") {
        const id = current.requester.id;
        const links = await listAgentConnections(env, identity.uid, id);
        const agent = await getAgent(env, identity.uid, id);
        if (agent.status !== "active" || !(await Promise.all(links.filter(link => !link.revokedAt)
          .map(link => getAuthorizedClient(env, identity.uid, link.clientId)))).some(Boolean))
          throw new DomainError(409, "requester_disconnected", "Reconnect the original requester before answering.");
      }
      const result = respondHumanReview(state, questId, asDomainInput(input), actor);
      if (!review || input.dryRun !== false) return result;
      const drafts = state.privateReviewDrafts ??= {};
      if (input.action === "defer" && input.privateDraft) {
        const value = asRecord(input.privateDraft);
        const strings = (items: unknown, limit: number) => {
          if (!Array.isArray(items) || items.length > limit || !items.every(v => typeof v === "string" && v.length <= 120))
            throw new DomainError(400, "invalid_review_draft", "Invalid choices or attachments.");
          return items as string[];
        };
        const comment = String(value.comment ?? ""), answerText = String(value.answerText ?? "");
        if (comment.length > 2000 || answerText.length > 4000) throw new DomainError(400, "invalid_review_draft", "Draft is too long.");
        const attachmentIds = strings(value.attachmentIds ?? [], 10);
        await validateImageReferences(env, identity, state, review.sourceQuestId, attachmentIds, questId);
        drafts[questId] = { requestKey: review.requestKey, draft: {
          mode: value.mode === "revise" || value.mode === "approve" ? value.mode : "", comment, answerText,
          selectedIds: strings(value.selectedIds ?? [], 50), attachmentIds,
        } };
      }
      if (input.action === "resume" && drafts[questId]?.requestKey === review.requestKey) {
        const draft = drafts[questId]!.draft;
        delete drafts[questId];
        return { ...result, privateDraft: draft };
      }
      if (sending) delete drafts[questId];
      return result;
    };
    if (input.dryRun !== false) return json(await respond(await stateFor(env, identity)));
    return json(await mutateAndNotify(env, identity, context, respond));
  }
  if (path === "/v1/quests" && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    const actor = await relayContext(env, identity, "api");
    const created = await mutateAndNotify(env, identity, context, (state) => createQuest(state, input, { ...actor, returnEvent: true }), true);
    const createdQuest = created.quest;
    if (createdQuest && !identity.projectCommand && await isTogglFocusAutoCreateEnabled(env, identity)) {
      try {
        const synced = await mutateAndNotify(env, identity, context, (state) => syncQuestToTogglFocus(env, identity, state, createdQuest.id, { dryRun: false }));
        created.focus = { queued: false, synced: true, external: synced.external };
      } catch (error) {
        created.focus = { queued: false, synced: false, error: errorCode(error) || "focus_sync_failed" };
      }
    }
    return json(created, 201);
  }
  if (path === "/v1/quests/tree" && method === "GET") {
    assertScope(identity.scopes, "quests:read");
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(getQuestTree(await stateFor(env, identity), query));
  }
  if (path === "/v1/agent-handoffs" && method === "GET") {
    assertScope(identity.scopes, "quests:read");
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(listAgentHandoffs(await stateFor(env, identity), query));
  }
  if (path === "/v1/quests/batch-update" && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    if (input.dryRun !== false) return json(batchUpdateQuests(await stateFor(env, identity), input, { source: "api" }));
    return json(await mutateAndNotify(env, identity, context, (state) => batchUpdateQuests(state, input, { source: "api" })));
  }
  if (path === "/v1/quests/batch-score" && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    if (input.dryRun !== false) return json(batchScoreQuests(await stateFor(env, identity), input, { source: "api" }));
    return json(await mutateAndNotify(env, identity, context, (state) => batchScoreQuests(state, input, { source: "api" })));
  }
  if (path === "/v1/quests/archive" && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    if (input.dryRun !== false) return json(archiveQuests(await stateFor(env, identity), input, { source: "api" }));
    return json(await mutateAndNotify(env, identity, context, (state) => archiveQuests(state, input, { source: "api" })));
  }
  const externalLinkMatch = path.match(/^\/v1\/quests\/([^/]+)\/external-links$/);
  if (externalLinkMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    return json(await mutateAndNotify(env, identity, context, (state) => linkExternalRecord(state, decodeURIComponent(externalLinkMatch[1]), input, { source: "api" })), 201);
  }
  const togglFocusTaskMatch = path.match(/^\/v1\/quests\/([^/]+)\/toggl-focus-task$/);
  if (togglFocusTaskMatch && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    const input = await requestRecord(request);
    const questId = decodeURIComponent(togglFocusTaskMatch[1]);
    if (input.dryRun !== false) return json(await syncQuestToTogglFocus(env, identity, await stateFor(env, identity), questId, input));
    return json(await mutateAndNotify(env, identity, context, (state) => syncQuestToTogglFocus(env, identity, state, questId, input)), 201);
  }
  const questMatch = path.match(/^\/v1\/quests\/([^/]+)$/);
  if (questMatch && method === "GET") {
    assertScope(identity.scopes, "quests:read");
    const state = await stateFor(env, identity);
    const result = getQuest(state, decodeURIComponent(questMatch[1]));
    if (env.QUESTFORGE_DB && env.AGENT_AVATARS) result.quest.images = (await listQuestImages(env, identity, state, result.quest.id)).images;
    return json(result);
  }
  if (questMatch && method === "PATCH") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    return json(await mutateAndNotify(env, identity, context, (state) => patchQuest(state, decodeURIComponent(questMatch[1]), input, { source: "api", returnEvent: true }), true));
  }
  const handoffMatch = path.match(/^\/v1\/quests\/([^/]+)\/handoff$/);
  if (handoffMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    const questId = decodeURIComponent(handoffMatch[1]);
    const contextWithReviewer = { source: "api", reviewedBy: identity.uid };
    if (input.dryRun !== false) return json(transitionQuestHandoff(await stateFor(env, identity), questId, input, contextWithReviewer));
    return json(await mutateAndNotify(env, identity, context, (state) => transitionQuestHandoff(state, questId, input, contextWithReviewer)));
  }
  const parentMatch = path.match(/^\/v1\/quests\/([^/]+)\/finish-parent$/);
  if (parentMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    if (!["appwrite", "dev"].includes(identity.authType) || (identity.authType === "appwrite" && !hasTrustedWebOrigin(request, env)))
      throw new DomainError(403, "web_only", "Use the authenticated web app.");
    const input = await requestRecord(request);
    return json(await mutateAndNotify(env, identity, context, state => finishParent(state, decodeURIComponent(parentMatch[1]), input), true));
  }
  const occurrenceMatch = path.match(/^\/v1\/quests\/([^/]+)\/occurrence$/);
  if (occurrenceMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    if (!["appwrite", "dev"].includes(identity.authType) || (identity.authType === "appwrite" && !hasTrustedWebOrigin(request, env)))
      throw new DomainError(403, "web_only", "Use the authenticated web app.");
    const input = await requestRecord(request);
    return json(await mutateAndNotify(env, identity, context, state => setOccurrence(state, decodeURIComponent(occurrenceMatch[1]), input), true));
  }
  const scoreMatch = path.match(/^\/v1\/quests\/([^/]+)\/score$/);
  if (scoreMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    const input = await requestRecord(request);
    const direction = input.direction === "down" ? "down" : "up";
    return json(await mutateAndNotify(env, identity, context, (state) => scoreQuest(state, decodeURIComponent(scoreMatch[1]), direction, { source: "api", expectedUpdatedAt: input.expectedUpdatedAt }), true));
  }
  if (path === "/v1/character" && method === "GET") {
    assertScope(identity.scopes, "character:read");
    return json({ character: characterState(await stateFor(env, identity)) });
  }
  if (path === "/v1/integrations" && method === "GET") {
    assertScope(identity.scopes, "integrations:read");
    return json({ integrations: await listIntegrations(env, identity) });
  }
  const connectMatch = path.match(/^\/v1\/integrations\/([^/]+)\/connect$/);
  if (connectMatch && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    if (isTogglFocusService(decodeURIComponent(connectMatch[1]))) {
      assertTogglFocusWebConnection(request, env, identity);
      return json(await connectTogglFocus(env, identity, await requestRecord(request)));
    }
    return json(await beginIntegrationConnect(env, identity, decodeURIComponent(connectMatch[1])));
  }
  if (path === "/v1/integrations/toggl-focus/tracking" && method === "GET") {
    assertScope(identity.scopes, "integrations:read");
    return json(await getTogglFocusTracking(env, identity));
  }
  if (path === "/v1/integrations/toggl-focus/tracking/start" && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    const input = await requestRecord(request);
    return json(await startTogglFocusTracking(env, identity, await stateFor(env, identity), input));
  }
  if (path === "/v1/integrations/toggl-focus/tracking/stop" && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    return json(await stopTogglFocusTracking(env, identity, await requestRecord(request)));
  }
  if (path === "/v1/integrations/toggl-focus/time-entries" && method === "GET") {
    assertScope(identity.scopes, "integrations:read");
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(await listTogglFocusEntries(env, identity, query));
  }
  if (path === "/v1/integrations/toggl-focus/attributions" && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    const input = await requestRecord(request);
    if (input.dryRun !== false) return json(await previewTogglFocusAttribution(env, identity, await stateFor(env, identity), input));
    return json(await mutateAndNotify(env, identity, context, (state) => applyTogglFocusAttribution(env, identity, state, input)));
  }
  if (path === "/v1/integrations/toggl-focus/purge" && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    const input = await requestRecord(request);
    if (input.dryRun !== false) return json(purgeManagedFocusLinks(await stateFor(env, identity), input, { source: "toggl-focus" }));
    return json(await mutateAndNotify(env, identity, context, (state) => purgeTogglFocus(env, identity, state, input)));
  }
  const resourcesMatch = path.match(/^\/v1\/integrations\/([^/]+)\/resources$/);
  if (resourcesMatch && method === "GET") {
    assertScope(identity.scopes, "integrations:read");
    if (isTogglFocusService(decodeURIComponent(resourcesMatch[1]))) return json(await listTogglFocusResources(env, identity));
    return json(await listIntegrationResources(env, identity, decodeURIComponent(resourcesMatch[1])));
  }
  const disconnectMatch = path.match(/^\/v1\/integrations\/([^/]+)\/disconnect$/);
  if (disconnectMatch && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    return json(await disconnectIntegration(env, identity.uid, decodeURIComponent(disconnectMatch[1])));
  }
  const integrationMatch = path.match(/^\/v1\/integrations\/([^/]+)$/);
  if (integrationMatch && method === "PATCH") {
    assertScope(identity.scopes, "integrations:sync");
    if (isTogglFocusService(decodeURIComponent(integrationMatch[1]))) return json(await configureTogglFocus(env, identity, await requestRecord(request)));
    return json(await configureIntegration(env, identity, decodeURIComponent(integrationMatch[1]), await requestRecord(request)));
  }
  if (path === "/v1/calendar/schedule" && method === "GET") {
    assertScope(identity.scopes, "integrations:read");
    return json(await calendarSchedule(env, identity, new URL(request.url).searchParams.get("date")));
  }
  const calendarConvertMatch = path.match(/^\/v1\/calendar\/events\/([^/]+)\/convert$/);
  if (calendarConvertMatch && method === "POST") {
    assertScope(identity.scopes, "quests:write");
    return json(await mutateAndNotify(env, identity, context, (state) => convertCalendarEvent(env, identity, state, decodeURIComponent(calendarConvertMatch[1]))), 201);
  }
  const taskExportMatch = path.match(/^\/v1\/quests\/([^/]+)\/google-tasks$/);
  if (taskExportMatch && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    return json(await mutateAndNotify(env, identity, context, (state) => exportQuestToGoogleTasks(env, identity, state, decodeURIComponent(taskExportMatch[1]))), 201);
  }
  const taskConflictMatch = path.match(/^\/v1\/quests\/([^/]+)\/google-tasks\/resolve$/);
  if (taskConflictMatch && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    const input = await requestRecord(request);
    return json(await mutateAndNotify(env, identity, context, (state) => resolveGoogleTaskConflict(env, identity, state, decodeURIComponent(taskConflictMatch[1]), String(input.strategy || ""))));
  }
  const syncMatch = path.match(/^\/v1\/integrations\/([^/]+)\/sync$/);
  if (syncMatch && method === "POST") {
    assertScope(identity.scopes, "integrations:sync");
    const input = await requestRecord(request);
    const dryRun = input.dryRun !== false;
    const direction = String(input.direction || "import");
    if (dryRun) return json(await syncIntegration(env, identity, await stateFor(env, identity), decodeURIComponent(syncMatch[1]), direction, true));
    const result = await mutateAndNotify(env, identity, context, (state) => syncIntegration(env, identity, state, decodeURIComponent(syncMatch[1]), direction, false));
    return json(result);
  }
  if (path === "/v1/sync-events" && method === "GET") {
    assertScope(identity.scopes, "events:read");
    return json({ events: (await stateFor(env, identity)).syncEvents || [] });
  }
  if (path === "/v1/events" && method === "GET") {
    assertScope(identity.scopes, "events:read");
    return json({ events: listEvents(await stateFor(env, identity), Number(new URL(request.url).searchParams.get("limit") || 50)) });
  }
  if (path === "/v1/webhooks" && method === "GET") { assertScope(identity.scopes, "webhooks:manage"); return json({ webhooks: await listWebhooks(env, identity.uid) }); }
  if (path === "/v1/webhooks" && method === "POST") { assertScope(identity.scopes, "webhooks:manage"); return json({ webhook: await createWebhook(env, identity.uid, await requestRecord(request)) }, 201); }
  const webhookMatch = path.match(/^\/v1\/webhooks\/([^/]+)$/);
  if (webhookMatch && method === "DELETE") { assertScope(identity.scopes, "webhooks:manage"); await deleteWebhook(env, identity.uid, decodeURIComponent(webhookMatch[1])); return new Response(null, { status: 204 }); }
  if (path === "/v1/plugins/validate" && method === "POST") { assertScope(identity.scopes, "plugins:manage"); return json(validateManifest(await requestRecord(request))); }
  if (path === "/v1/plugins" && method === "GET") { assertScope(identity.scopes, "plugins:manage"); return json({ plugins: await listPlugins(env, identity.uid) }); }
  if (path === "/v1/plugins" && method === "POST") { assertScope(identity.scopes, "plugins:manage"); return json({ plugin: await installPlugin(env, identity.uid, await requestRecord(request)) }, 201); }
  const pluginMatch = path.match(/^\/v1\/plugins\/([a-z0-9][a-z0-9.-]{2,63})$/);
  if (pluginMatch && method === "DELETE") {
    assertScope(identity.scopes, "plugins:manage");
    if (identity.authType !== "dev" && (identity.authType !== "appwrite" || !hasTrustedWebOrigin(request, env)))
      throw new DomainError(403, "plugin_web_required", "Remove plugins from the Guilduo web app.");
    await deletePlugin(env, identity.uid, pluginMatch[1]!);
    return new Response(null, { status: 204 });
  }
  return json({ error: { code: "not_found", message: "Endpoint not found." } }, 404);
}

const SAFE_QUEST_OVERRIDE_KEYS = new Set([
  "title", "notes", "category", "dueDate", "scheduledDate", "scheduledTime", "repeat", "difficulty", "tags",
  "estimatedMinutes", "actualMinutes", "completionCriteria", "nextAction", "impact", "isBlockingOthers",
]);

function safeQuestOverrides(input: unknown): JsonRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const source = input as JsonRecord;
  const safe: JsonRecord = {};
  for (const key of Object.keys(input)) {
    if (SAFE_QUEST_OVERRIDE_KEYS.has(key) && source[key] !== undefined) safe[key] = source[key];
  }
  return safe;
}

function reviewSummary(state: QuestForgeState, period: ReviewPeriod, anchorDate: string): JsonRecord {
  const from = period === "week" ? addDaysText(anchorDate, -6) : anchorDate;
  const inRange = (text: unknown): boolean => {
    const day = String(text || "").slice(0, 10);
    return day >= from && day <= anchorDate;
  };
  const events = state.taskEvents || [];
  const completed = (state.tasks || []).filter((task) => inRange(task.completedAt) || inRange(task.lastCompletedDate));
  const created = (state.tasks || []).filter((task) => inRange(task.createdAt));
  const scored = events.filter((event) => inRange(event.at) && event.type === "quest.scored" && asRecord(event.details).rewardGranted === true);
  const failed = events.filter((event) => inRange(event.at) && event.type === "quest.failed");
  const focusMinutes = completed.reduce((sum, task) => sum + Number(task.actualMinutes || 0), 0);
  const tagCounts: Record<string, number> = {};
  for (const task of completed) for (const tag of task.tags || []) tagCounts[tag] = (tagCounts[tag] || 0) + 1;
  return {
    period,
    anchorDate,
    from,
    questsCompleted: completed.length,
    questsCreated: created.length,
    questsFailed: failed.length,
    rewardsEarned: scored.length,
    eventsLogged: events.filter((event) => inRange(event.at)).length,
    focusMinutes,
    topTags: Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([tag, count]) => ({ tag, count })),
    character: { level: Number(state.character?.level || 1), xp: Number(state.character?.xp || 0), gems: Number(state.character?.gems || 0) },
  };
}

async function calendarBrief(env: WorkerEnv, identity: WorkerIdentity, date: string): Promise<JsonRecord> {
  try {
    assertScope(identity.scopes, "integrations:read");
    return { requested: true, available: true, schedule: await calendarSchedule(env, identity, date) };
  } catch (error) {
    const code = errorCode(error);
    const missingScope = code === "insufficient_scope";
    return {
      requested: true,
      available: false,
      code: code || "integration_unavailable",
      reason: missingScope ? "missing_scope" : "integration_unavailable",
      action: missingScope
        ? "Connect with the integrations:read scope to include your Calendar schedule."
        : "Connect Google Calendar in Guilduo settings, run a calendar sync, then try again.",
    };
  }
}

async function convertCalendarEventWithOverrides(env: WorkerEnv, identity: WorkerIdentity, state: QuestForgeState, args: WorkerArgs): Promise<JsonRecord> {
  if (args.calendarId) {
    const schedule = await calendarSchedule(env, identity, todayText());
    const event = schedule.events.find((item) => item.externalId === String(args.eventId || "") && item.calendarId === String(args.calendarId || ""));
    if (!event) throw new DomainError(404, "calendar_event_not_found", "Calendar event is not available in today's schedule cache for the requested calendar.");
  }
  const overrides = safeQuestOverrides(args.overrides);
  const converted = asRecord(await convertCalendarEvent(env, identity, state, String(args.eventId || "")));
  const convertedQuest = converted.quest;
  if (!isQuest(convertedQuest)) throw new DomainError(500, "calendar_conversion_invalid", "Calendar conversion returned an invalid Quest.");
  const events: JsonRecord[] = [asRecord(converted.event)];
  if (Object.keys(overrides).length) {
    const patched = patchQuest(state, convertedQuest.id, overrides, { source: "mcp", countRollover: false, returnEvent: false });
    converted.quest = isQuest(patched) ? patched : convertedQuest;
    const event = state.taskEvents[0];
    if (event) events.push(event);
  }
  return { ...converted, events };
}

async function callMcpTool(name: string, args: McpArgs, env: WorkerEnv, context: WorkerContext, identity: WorkerIdentity): Promise<unknown> {
  const tool = MCP_TOOLS.find(tool => tool.name === name);
  if (!tool) throw new DomainError(400, "unknown_tool", "Unknown MCP tool.");
  if (!validateMcpToolInput(tool.inputSchema, args).valid) throw new DomainError(400, "invalid_tool_arguments", "Arguments do not match the declared tool input schema.");
  const allowedAgentIds = identity.agentConnection?.allowedAgentIds ?? (identity.agentConnection ? [identity.agentConnection.agentId] : []);
  if (Object.prototype.hasOwnProperty.call(args, "actingAgentId")) {
    const { actingAgentId, ...input } = args;
    if (typeof actingAgentId !== "string" || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(actingAgentId) || actingAgentId.length > 80) throw new DomainError(400, "invalid_acting_agent", "actingAgentId must be a registered Agent ID.");
    if (identity.authType !== "oauth" || !identity.clientId || !identity.agentConnection || identity.agentConnection.revokedAt || !allowedAgentIds.includes(actingAgentId)) throw new DomainError(403, "agent_not_allowed", "This Agent is not allowed on the current MCP connection. Configure the connection in Settings first.");
    const agent = await getAgent(env, identity.uid, actingAgentId);
    if (agent.status !== "active") throw new DomainError(403, "agent_inactive", "This Agent is not active.");
    const connectionScopes = identity.connectionScopes || identity.scopes;
    const effectiveExecutionScopes = connectionScopes.filter(scope => agent.allowedScopes.includes(scope));
    identity = { ...identity, agent, agentAllowedScopes:agent.allowedScopes, scopes:effectiveExecutionScopes, effectiveExecutionScopes };
    args = input;
  } else if (allowedAgentIds.length > 1 && !["get_current_agent_context", "get_agent_link", "list_registered_agents", "link_agent", "unlink_agent"].includes(name)) {
    throw new DomainError(400, "acting_agent_required", "This MCP connection is shared. Pass actingAgentId on every tool call; read get_current_agent_context for allowed IDs. Do not change the shared link to switch callers.");
  }
  if (identity.authType === "oauth" && identity.agentConnection && !identity.agent && !["get_current_agent_context", "get_agent_link", "list_registered_agents", "link_agent", "unlink_agent"].includes(name)) {
    throw new DomainError(403, "agent_not_allowed", "The linked Agent is unavailable or this link was revoked. Restore the connection explicitly before execution.");
  }
  if (env.BILLING_ENABLED === "true" && identity.authType === "oauth" && !["get_current_agent_context", "get_agent_link", "list_registered_agents", "link_agent", "unlink_agent"].includes(name)) {
    const agentId = identity.agent?.agentId || identity.agentConnection?.agentId;
    if (agentId) await assertAgentAccess(env, identity.uid, agentId);
  }
  if (identity.authType === "oauth" && identity.agent?.status === "active" && env.ANALYTICS_ENABLED === "true") {
    context.waitUntil(analyticsBackground(env, recordAgentConnection(env, identity.uid, identity.agent.agentId)));
  }
  if(identity.authType==="oauth"){
    if(identity.restrictedShared && name!=="get_current_agent_context")return denyProject();
    if(identity.agent?.questProjects?.length||identity.restrictedShared){
      const limited=identity.restrictedShared?[]:identity.scopes.filter(s=>limitedScopes.has(s));
      identity={...identity,scopes:limited,effectiveExecutionScopes:limited,
        projectCommand:identity.agent?projectCommand(identity.agent,name,args):undefined};
    }
  }
  if (name === "prepare_quest_image_upload") return prepareQuestImage(env, identity, await stateFor(env, identity), args);
  if (name === "list_quest_images") return listQuestImages(env, identity, await stateFor(env, identity), requiredString(args.questId, "questId"));
  if (name === "read_quest_image") return questImageToolPayload(await readQuestImage(env, identity, await stateFor(env, identity), requiredString(args.imageId, "imageId"), args.variant === "original"));
  if (name === "remove_quest_image") return removeQuestImage(env, identity, await stateFor(env, identity), args);
  if (name === "set_quest_relay" || name === "advance_quest_relay") return changeRelay(env, identity, context, requiredString(args.questId, "questId"), args, name === "advance_quest_relay");
  if (FOCUS_TOOLS.some(tool => tool.name === name)) return focusTool(env, identity, name, args);
  if (KNOWLEDGE_TOOLS.some(tool => tool.name === name)) return workKnowledge(name, env, identity, args);
  if (name === "list_registered_agents") {
    assertConnectionScope(identity, "agents:read");
    return { agents: await publicAgentsWithAccess(env, identity.uid, identity.projectCommand&&identity.agent?[identity.agent]:await listAgents(env, identity.uid)) };
  }
  if (name === "get_current_agent_context") {
    assertConnectionScope(identity, "agents:read");
    const connectionScopes = identity.connectionScopes || identity.scopes || [];
    const agentAllowedScopes = identity.agentAllowedScopes || identity.agent?.allowedScopes || [];
    const effectiveExecutionScopes = identity.effectiveExecutionScopes || identity.scopes || [];
    return {
      agent: identity.agent ? (await publicAgentsWithAccess(env, identity.uid, [identity.agent]))[0] : null,
      clientId: identity.clientId || null,
      allowedAgentIds,
      requiresAgentSelection: allowedAgentIds.length > 1,
      connectionScopes,
      agentAllowedScopes,
      effectiveExecutionScopes,
      // Compatibility alias retained for clients that already consume this
      // field. It continues to describe execution, not the OAuth grant.
      effectiveScopes: effectiveExecutionScopes,
      linked: Boolean(identity.agent),
    };
  }
  if (name === "get_agent_link") {
    const client = await requireMcpConnection(env, identity, "agents:read");
    return currentMcpAgentLink(env, identity, client);
  }
  if (name === "link_agent") {
    const client = await requireMcpConnection(env, identity, "agents:write");
    if (allowedAgentIds.length > 1) throw new DomainError(409, "shared_connection_managed", "This connection is shared. Use actingAgentId on each call; change allowed Agents in Settings instead of relinking every caller.");
    const agentId = requiredString(args.agentId, "agentId");
    const previous = await getAgentConnection(env, identity.uid, identity.clientId || "");
    await relinkAgentConnection(env, identity.uid, agentId, {
      clientId: client.clientId,
      clientName: client.clientName,
      scopes: client.scopes,
      firstConnectedAt: client.firstConnectedAt,
      lastUsedAt: client.lastUsedAt,
    });
    return {
      ...(await currentMcpAgentLink(env, identity, client)),
      relinked: Boolean(previous && (previous.agentId !== agentId || previous.revokedAt)),
    };
  }
  if (name === "unlink_agent") {
    const client = await requireMcpConnection(env, identity, "agents:write");
    const previous = await getAgentConnection(env, identity.uid, identity.clientId || "");
    if (previous && !previous.revokedAt) await unlinkAgentConnection(env, identity.uid, identity.clientId || "");
    return {
      ...(await currentMcpAgentLink(env, identity, client)),
      linked: false,
      unlinked: Boolean(previous && !previous.revokedAt),
    };
  }
  if (name === "propose_quest_slot") {
    assertScope(identity.scopes, "quests:write");
    if (!identity.agent) throw new DomainError(403, "agent_required", "Link this client to a registered Agent before proposing a time.");
    const agent = { id: identity.agent.agentId, label: identity.agent.displayName };
    const questId = requiredString(args.questId, "questId");
    if (args.dryRun !== false) return { dryRun: true, ...asRecord(proposeQuestSlot(structuredClone(await stateFor(env, identity)), questId, asDomainInput(args), { source: "mcp", agent })) };
    if (!args.expectedUpdatedAt) throw new DomainError(400, "expected_updated_at_required", "expectedUpdatedAt is required when executing a proposal.");
    return { dryRun: false, ...await mutateAndNotify(env, identity, context, (state) => proposeQuestSlot(state, questId, asDomainInput(args), { source: "mcp", agent })) };
  }
  if (name === "assign_quest_to_agent") {
    assertScope(identity.scopes, "agents:read");
    return assignQuestToAgent(env, identity, context, args);
  }
  if (name === "get_my_profile") { assertScope(identity.scopes, "profiles:read"); return { profile: await getOwnProfile(env, identity.uid) }; }
  if (name === "find_profile_by_handle") { assertScope(identity.scopes, "profiles:read"); return { profile: await findProfileByHandle(env, requiredString(args.handle, "handle")) }; }
  if (name === "update_profile") { assertScope(identity.scopes, "profiles:write"); return { profile: await upsertProfile(env, identity.uid, args) }; }
  if (name === "list_friends") { assertScope(identity.scopes, "friends:read"); return { friends: await listFriends(env, identity.uid) }; }
  if (name === "list_friend_requests") { assertScope(identity.scopes, "friends:read"); return { requests: await listFriendRequests(env, identity.uid) }; }
  if (name === "send_friend_request") { assertScope(identity.scopes, "friends:write"); return { request: await sendFriendRequest(env, identity.uid, requiredString(args.receiverUid, "receiverUid")) }; }
  if (name === "respond_friend_request") {
    assertScope(identity.scopes, "friends:write");
    const result = args.decision === "accept"
      ? await acceptFriendRequest(env, identity.uid, requiredString(args.requestId, "requestId"))
      : await declineFriendRequest(env, identity.uid, requiredString(args.requestId, "requestId"));
    return args.decision === "accept" ? { friends: result } : { requests: result };
  }
  if (name === "remove_friend") { assertScope(identity.scopes, "friends:write"); return removeFriend(env, identity.uid, requiredString(args.friendUid, "friendUid")); }
  if (name === "get_party") { assertScope(identity.scopes, "parties:read"); return { party: await getParty(env, identity.uid) }; }
  if (name === "create_party") { assertScope(identity.scopes, "parties:write"); return { party: await createParty(env, identity.uid, args) }; }
  if (name === "invite_party_member") { assertScope(identity.scopes, "parties:write"); return inviteToParty(env, identity.uid, args); }
  if (name === "accept_party_invite") { assertScope(identity.scopes, "parties:write"); return { party: await acceptPartyInvite(env, identity.uid, args) }; }
  if (name === "leave_party") { assertScope(identity.scopes, "parties:write"); return leaveParty(env, identity.uid); }
  if (name === "remove_party_member") { assertScope(identity.scopes, "parties:write"); return { party: await removePartyMember(env, identity.uid, requiredString(args.memberUid, "memberUid")) }; }
  if (name === "get_battle_session") { assertScope(identity.scopes, "battle:read"); return { session: getBattleSession(await stateFor(env, identity)) }; }
  if (name === "battle_command") {
    assertScope(identity.scopes, "battle:write");
    if (args.dryRun !== false) return battleCommand(await stateFor(env, identity), asDomainInput(args), { source: "mcp" });
    return mutateAndNotify(env, identity, context, (state) => battleCommand(state, asDomainInput(args), { source: "mcp" }));
  }
  if (name === "list_today_quests") { assertScope(identity.scopes, "quests:read"); return listQuestPage(await stateFor(env, identity), { view: "today", date: args.date }); }
  if (name === "request_human_review") return requestReview(env, identity, context, requiredString(args.questId, "questId"), args, "mcp");
  if (name === "list_human_requests") { assertScope(identity.scopes, "quests:read"); return listHumanRequests(await stateFor(env, identity), asDomainInput(args)); }
  if (name === "list_quests") { assertScope(identity.scopes, "quests:read"); return listQuestPage(await stateFor(env, identity), asDomainInput(args)); }
  if (name === "create_quest") {
    assertScope(identity.scopes, "quests:write");
    const actor = await relayContext(env, identity, "mcp");
    const created = await mutateAndNotify(env, identity, context, (state) => createQuest(state, asDomainInput(args), { ...actor, returnEvent: true }));
    const createdQuest = created.quest;
    if (createdQuest && !identity.projectCommand && await isTogglFocusAutoCreateEnabled(env, identity)) {
      try {
        const synced = await mutateAndNotify(env, identity, context, (state) => syncQuestToTogglFocus(env, identity, state, createdQuest.id, { dryRun: false }));
        created.focus = { queued: false, synced: true, external: synced.external };
      } catch (error) {
        created.focus = { queued: false, synced: false, error: errorCode(error) || "focus_sync_failed" };
      }
    }
    return created;
  }
  if (name === "update_quest") {
    assertScope(identity.scopes, "quests:write");
    const { questId, ...patch } = args;
    return mutateAndNotify(env, identity, context, (state) => patchQuest(state, requiredString(questId, "questId"), asDomainInput(patch), { source: "mcp", returnEvent: true }));
  }
  if (name === "batch_update_quests") {
    assertScope(identity.scopes, "quests:write");
    if (args.dryRun !== false) return batchUpdateQuests(await stateFor(env, identity), asDomainInput(args), { source: "mcp" });
    return mutateAndNotify(env, identity, context, (state) => batchUpdateQuests(state, asDomainInput(args), { source: "mcp" }));
  }
  if (name === "batch_score_quests") {
    assertScope(identity.scopes, "quests:write");
    if (args.dryRun !== false) return batchScoreQuests(await stateFor(env, identity), asDomainInput(args), { source: "mcp" });
    return mutateAndNotify(env, identity, context, (state) => batchScoreQuests(state, asDomainInput(args), { source: "mcp" }));
  }
  if (name === "archive_quests") {
    assertScope(identity.scopes, "quests:write");
    if (args.dryRun !== false) return archiveQuests(await stateFor(env, identity), asDomainInput(args), { source: "mcp" });
    return mutateAndNotify(env, identity, context, (state) => archiveQuests(state, asDomainInput(args), { source: "mcp" }));
  }
  if (name === "link_external_record") {
    assertScope(identity.scopes, "quests:write");
    const { questId, ...link } = args;
    return mutateAndNotify(env, identity, context, (state) => linkExternalRecord(state, requiredString(questId, "questId"), link as DomainRecord, { source: "mcp" }));
  }
  if (name === "score_quest") { assertScope(identity.scopes, "quests:write"); return mutateAndNotify(env, identity, context, (state) => scoreQuest(state, requiredString(args.questId, "questId"), args.direction === "down" ? "down" : "up", { source: "mcp", expectedUpdatedAt: args.expectedUpdatedAt })); }
  if (name === "get_character_state") { assertScope(identity.scopes, "character:read"); return { character: characterState(await stateFor(env, identity)) }; }
  if (name === "buy_reward") { assertScope(identity.scopes, "rewards:write"); return mutateAndNotify(env, identity, context, (state) => buyReward(state, requiredString(args.questId, "questId"), { source: "mcp" })); }
  if (name === "list_integrations") { assertScope(identity.scopes, "integrations:read"); return { integrations: await listIntegrations(env, identity) }; }
  if (name === "get_toggl_focus_status") {
    assertScope(identity.scopes, "integrations:read");
    return getTogglFocusTracking(env, identity);
  }
  if (name === "list_toggl_focus_entries") {
    assertScope(identity.scopes, "integrations:read");
    return listTogglFocusEntries(env, identity, asFocusInput(args));
  }
  if (name === "sync_quest_to_toggl_focus") {
    assertScope(identity.scopes, "integrations:sync");
    const questId = requiredString(args.questId, "questId");
    if (args.dryRun !== false) return syncQuestToTogglFocus(env, identity, await stateFor(env, identity), questId, asFocusInput(args));
    return mutateAndNotify(env, identity, context, (state) => syncQuestToTogglFocus(env, identity, state, questId, asFocusInput(args)));
  }
  if (name === "get_toggl_focus_tracking") {
    assertScope(identity.scopes, "integrations:read");
    return getTogglFocusTracking(env, identity);
  }
  if (name === "start_toggl_focus_tracking") {
    assertScope(identity.scopes, "integrations:sync");
    return startTogglFocusTracking(env, identity, await stateFor(env, identity), asFocusInput(args));
  }
  if (name === "stop_toggl_focus_tracking") {
    assertScope(identity.scopes, "integrations:sync");
    return stopTogglFocusTracking(env, identity, asFocusInput(args));
  }
  if (name === "preview_toggl_attribution") {
    assertScope(identity.scopes, "integrations:read");
    return previewTogglFocusAttribution(env, identity, await stateFor(env, identity), asFocusInput(args));
  }
  if (name === "apply_toggl_attribution") {
    assertScope(identity.scopes, "integrations:sync");
    if (args.dryRun !== false) return previewTogglFocusAttribution(env, identity, await stateFor(env, identity), asFocusInput(args));
    return mutateAndNotify(env, identity, context, (state) => applyTogglFocusAttribution(env, identity, state, asFocusInput(args)));
  }
  if (name === "get_toggl_estimate_insights") {
    assertScope(identity.scopes, "integrations:read");
    return getTogglFocusEstimateInsights(env, identity, await stateFor(env, identity));
  }
  if (name === "preview_external_sync") { assertScope(identity.scopes, "integrations:read"); return syncIntegration(env, identity, await stateFor(env, identity), requiredString(args.service, "service"), String(args.direction || "import"), true); }
  if (name === "sync_external_service") {
    assertScope(identity.scopes, "integrations:sync");
    const service = requiredString(args.service, "service");
    const direction = String(args.direction || "import");
    if (args.dryRun !== false) return syncIntegration(env, identity, await stateFor(env, identity), service, direction, true);
    return mutateAndNotify(env, identity, context, (state) => syncIntegration(env, identity, state, service, direction, false));
  }
  if (name === "get_quest") {
    assertScope(identity.scopes, "quests:read");
    const state = await stateFor(env, identity);
    const result = getQuest(state, requiredString(args.questId, "questId"));
    if (env.QUESTFORGE_DB && env.AGENT_AVATARS) result.quest.images = (await listQuestImages(env, identity, state, result.quest.id)).images;
    return result;
  }
  if (name === "get_quest_tree") {
    assertScope(identity.scopes, "quests:read");
    return getQuestTree(await stateFor(env, identity), asDomainInput(args));
  }
  if (name === "get_daily_brief") {
    assertScope(identity.scopes, "quests:read");
    assertScope(identity.scopes, "character:read");
    const date = validDateValue(args.date) || todayText();
    const state = await stateFor(env, identity);
    const brief: JsonRecord = {
      date,
      quests: listQuestPage(state, { view: "today", date }),
      character: characterState(state),
    };
    brief.calendar = args.includeCalendar
      ? await calendarBrief(env, identity, date)
      : { requested: false, available: false, reason: "not_requested", action: "Call get_calendar_schedule or pass includeCalendar to include your Calendar schedule." };
    return brief;
  }
  if (name === "get_review_summary") {
    assertScope(identity.scopes, "quests:read");
    assertScope(identity.scopes, "events:read");
    const period = args.period === "week" ? "week" : "day";
    const anchorDate = validDateValue(args.anchorDate) || todayText();
    return reviewSummary(await stateFor(env, identity), period, anchorDate);
  }
  if (name === "list_agent_handoffs") {
    assertScope(identity.scopes, "quests:read");
    return listAgentHandoffs(await stateFor(env, identity), asDomainInput(args));
  }
  if (name === "transition_quest_handoff") {
    assertScope(identity.scopes, "quests:write");
    const input = { ...args, reviewedBy: identity.uid };
    const questId = requiredString(args.questId, "questId");
    if (args.dryRun !== false) return transitionQuestHandoff(await stateFor(env, identity), questId, asDomainInput(input), { source: "mcp", reviewedBy: identity.uid });
    return mutateAndNotify(env, identity, context, (state) => transitionQuestHandoff(state, questId, asDomainInput(input), { source: "mcp", reviewedBy: identity.uid }));
  }
  if (name === "list_activity_events") {
    assertScope(identity.scopes, "events:read");
    const state = await stateFor(env, identity);
    let events = state.taskEvents || [];
    if (args.eventType) events = events.filter((event) => event.type === args.eventType);
    const total = events.length;
    const limit = Math.max(1, Math.min(250, Number(args.limit) || 50));
    const offset = Math.max(0, Number(args.cursor) || 0);
    return { events: events.slice(offset, offset + limit), total, limit, nextCursor: offset + limit < total ? String(offset + limit) : null };
  }
  if (name === "get_calendar_schedule") {
    assertScope(identity.scopes, "integrations:read");
    return { schedule: await calendarSchedule(env, identity, validDateValue(args.date) || undefined) };
  }
  if (name === "convert_calendar_event_to_quest") {
    assertScope(identity.scopes, "quests:write");
    assertScope(identity.scopes, "integrations:sync");
    return mutateAndNotify(env, identity, context, (state) => convertCalendarEventWithOverrides(env, identity, state, args));
  }
  throw new DomainError(404, "tool_not_found", `Unknown MCP tool: ${name}`);
}

async function handleMcp(request: Request, env: WorkerEnv, context: WorkerContext, identity: WorkerIdentity): Promise<Response> {
  const rejected = validateMcpHttpRequest(request, env.ALLOWED_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173");
  if (rejected) return rejected;
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  const envelope = validateMcpEnvelope(body);
  if (envelope.kind === "error") return json({ jsonrpc: "2.0", id: envelope.id, error: envelope.error }, 400);
  if (envelope.kind === "notification") return new Response(null, { status: 202 });
  const { message } = envelope;
  const { params } = message;
  const protocol = message.method === "initialize" ? negotiateMcpProtocolVersion(params.protocolVersion) : request.headers.get("mcp-protocol-version") || MCP_PROTOCOL_VERSION;
  if (message.method === "ping") return json(mcpPingResponse(message.id), 200, { "mcp-protocol-version": protocol });
  let result: unknown;
  if (message.method === "initialize") result = { protocolVersion: protocol, capabilities: { tools: {} }, serverInfo: { name: "questforge-mcp", version: "2.7.0" }, instructions: "Use Guilduo to organize quests, Quest Trees, registered Agents, daily plans, reviews, agent handoffs, profiles, friends, parties, command battles, and Toggl Focus. Read before writing. Preview Agent assignments, batch updates, batch scoring, archives, handoff transitions, battle commands, Focus tasks, timers, and time attribution before execution. Never request or accept API keys through MCP. Ask for confirmation before destructive actions. Quest deletion is not supported." };
  else if (message.method === "tools/list") result = { tools: MCP_TOOLS };
  else if (message.method === "tools/call") {
    try {
      const value = await callMcpTool(String(params.name || ""), asRecord(params.arguments), env, context, identity);
      result = questImageToolResult(value) || { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value, isError: false };
    } catch (error) {
      if (["invalid_tool_arguments", "unknown_tool"].includes(errorCode(error))) return json({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: errorMessage(error) } }, 400);
      result = {
        content: [{ type: "text", text: errorMessage(error) || "Guilduo tool failed." }],
        structuredContent: { error: { code: errorCode(error) || "tool_error", message: errorMessage(error) } },
        isError: true,
      };
    }
  } else return json({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32601, message: "Method not found" } });
  return json({ jsonrpc: "2.0", id: message.id, result }, 200, { "mcp-protocol-version": protocol });
}

async function handleRequest(request: Request, env: WorkerEnv, context: WorkerContext): Promise<Response> {
  const url = new URL(request.url); let path = url.pathname;
  if (path === "/.well-known/openai-apps-challenge") {
    const headers = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { ...headers, allow: "GET" } });
    const token = env.OPENAI_APPS_CHALLENGE_TOKEN;
    if (typeof token !== "string" || !token.trim() || /[\u0000-\u001f\u007f-\u009f]/.test(token)) {
      return new Response("Not found", { status: 404, headers });
    }
    return new Response(token, { headers });
  }
  if (path.startsWith("/api/")) {
    if (!isWebApiRequest(request, env)) {
      return json({ error: { code: "not_found", message: "Route not found." } }, 404);
    }
    // Only dispatch the REST prefix locally. Keep the original request body,
    // headers and origin for the existing authentication/mutation checks.
    // No proxy fetch, redirect, OAuth/MCP alias, or static-file catch-all.
    path = path.slice(4);
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/analytics/acquisition") return handleAnalyticsPublic(request, env);
  if (path === "/v1/analytics/admin/report" && request.method === "GET") {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    return json(await analyticsAdminReport(env, token), 200, { "cache-control": "no-store" });
  }
  if (path === "/v1/analytics/admin/delete-account" && request.method === "POST") {
    const token=request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]||"";
    requireAnalyticsAdmin(env,token);
    const input=await boundedAnalyticsBody(request);
    if(Object.keys(input).length!==1 || typeof input.uid!=="string" || !input.uid.trim() || input.uid.length>240)throw new DomainError(400,"invalid_request","One exact owner ID is required.");
    return json(await deleteAnalyticsAccount(env,input.uid),200,{"cache-control":"no-store"});
  }
  if (path === "/v1/billing/webhook" && request.method === "POST") return handleStripeWebhook(request, env);
  if (path.startsWith("/v1/billing/admin/")) {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    const report = await getBillingAdminReport(env, token);
    if (path === "/v1/billing/admin/report" && request.method === "GET") return json(report, 200, { "cache-control": "no-store" });
    if (path === "/v1/billing/admin/decisions" && request.method === "GET") return json(await getDecisionReconciliationReport(env), 200, { "cache-control": "no-store" });
    if (path === "/v1/billing/admin/decisions/reconcile" && request.method === "POST") {
      const input = await billingInput(request);
      if (Object.keys(input).some(key => !["uid", "requestId"].includes(key))) throw new DomainError(400, "invalid_request", "Only uid and requestId are accepted.");
      const result = await reconcileDecisionSettlement(env, requiredString(input.uid, "uid"), requiredString(input.requestId, "requestId"));
      return json({ reconciled: true, status: result.status }, 200, { "cache-control": "no-store" });
    }
    if (path === "/v1/billing/admin/reconcile" && request.method === "POST") {
      const input = await billingInput(request);
      if (Object.keys(input).some(key => key !== "uid")) throw new DomainError(400, "invalid_request", "Only uid is accepted.");
      await reconcileBilling(env, requiredString(input.uid, "uid"));
      return json({ reconciled: true }, 200, { "cache-control": "no-store" });
    }
    return json({ error: { code: "not_found", message: "Route not found." } }, 404);
  }
  if (path === "/health") return json({ ok: true, service: "questforge-gateway", version: "2.7.0", schemaVersion: 7, mcp: { stable: "/mcp", preview: "/mcp-next", tools: MCP_TOOLS.length }, oauthStorage: oauthStorageKind(env), integrationStorage: env.QUESTFORGE_DB ? "d1" : "ephemeral", socialStorage: env.QUESTFORGE_DB ? "d1" : "ephemeral", agentStorage: env.QUESTFORGE_DB ? "d1" : "ephemeral" });
  const mcpOrigin = mcpOriginForRequest(request, env);
  const rejectUntrustedMcpHost = () => json({ error: { code: "mcp_host_not_allowed", message: "MCP host is not configured." } }, 421, { "cache-control": "no-store" });
  if (path === "/.well-known/oauth-authorization-server") return mcpOrigin ? json(oauthMetadata(request, env)) : rejectUntrustedMcpHost();
  if (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp") return mcpOrigin ? json(protectedResourceMetadata(request, env)) : rejectUntrustedMcpHost();
  const isMcpOAuthEndpoint = path === "/oauth/register" || path === "/oauth/authorize" || path === "/oauth/approve" || path === "/oauth/token" || path === "/oauth/revoke";
  if (isMcpOAuthEndpoint && !mcpOrigin) return rejectUntrustedMcpHost();
  if (path === "/oauth/register" && request.method === "POST") return registerClient(request, env);
  if (path === "/oauth/authorize" && request.method === "GET") return authorizePage(request, env);
  if (path === "/oauth/approve" && request.method === "POST") return approveAuthorization(request, env);
  if (path === "/oauth/token" && request.method === "POST") return tokenEndpoint(request, env);
  if (path === "/oauth/revoke" && request.method === "POST") return revokeToken(request, env);
  if (path === "/telemetry") return acceptTelemetry(request, env);
  const providerCallbackMatch = path.match(/^\/oauth\/callback\/(google|notion)$/);
  if (providerCallbackMatch && request.method === "GET") return providerOAuthOriginForRequest(request, env) ? handleProviderCallback(request, env, providerCallbackMatch[1]) : rejectUntrustedMcpHost();
  if (path === "/openapi.json") return fetch(new URL("/api/openapi.json", env.WEB_APP_URL || "http://localhost:5173"));

  if ((path === "/mcp" || path === "/mcp-next") && !mcpOrigin) return rejectUntrustedMcpHost();
  if (path === "/mcp") {
    const rejected = validateMcpHttpRequest(request, env.ALLOWED_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173");
    if (rejected) return rejected;
  }
  const imageUploadMatch = path.match(/^\/v1\/quest-images\/uploads\/([^/]+)$/);
  if (imageUploadMatch) return json(await uploadQuestImage(request, env, decodeURIComponent(imageUploadMatch[1]!), async uid => {
    const state = (await readState(env, uid)).payload.state;
    if (!state) throw new DomainError(409, "state_unavailable", "The Quest workspace is unavailable.");
    return state;
  }), 200, { "cache-control": "no-store" });
  const authenticated = await timePhase("auth", () => authenticateRequest(request, env));
  if (!authenticated) return json({ error: { code: "unauthorized", message: "A valid OAuth or Appwrite bearer token is required." } }, 401, { "www-authenticate": `Bearer resource_metadata="${mcpOrigin || primaryMcpOrigin(env)}/.well-known/oauth-protected-resource/mcp"` });
  const identity = await timePhase("agent_context", () => identityWithAgentContext(env, authenticated));
  if (path === "/mcp") return timePhase("route", () => handleMcp(request, env, context, identity));
  if (path === "/mcp-next") return timePhase("route", () => handleMcpNext(request, env, context, identity));
  if(path.startsWith("/v1/") && identity.authType==="oauth" && (identity.agent?.questProjects?.length||identity.restrictedShared))return denyProject();
  if (path.startsWith("/v1/")) return timePhase("route", () => routeApi(request, env, context, identity, path));
  return json({ error: { code: "not_found", message: "Route not found." } }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv, context: WorkerContext): Promise<Response> {
    const response = await withRequestTiming(request, async () => {
      try { return withCors(await handleRequest(request, env, context), request, env); }
      catch (error) {
        const operation = oauthOperationForRequest(request);
        if (operation) await logOAuthFailure(operation, request, error);
        else console.error(error);
        return withCors(errorResponse(error), request, env);
      }
    });
    const path = new URL(request.url).pathname;
    if (path === "/v1/character" || /^\/v1\/(?:agents|quests)(?:\/[^/]+)?$/.test(path)) response.headers.set("cache-control", "private, no-store");
    if (path === "/mcp" || path === "/mcp-next" || path === "/v1/focus" || path.startsWith("/v1/focus/") || path.includes("/quest-images") || /\/quests\/[^/]+\/images$/.test(path)) response.headers.set("cache-control", "private, no-store");
    if (path.startsWith("/api/v1/") || path.startsWith("/v1/knowledge") || path.startsWith("/v1/billing") || path.startsWith("/v1/decisions") || path.includes("/analytics/")) response.headers.set("cache-control", "no-store");
    if (/^\/v1\/(?:webhooks|plugins)(?:\/|$)/.test(path)) response.headers.set("cache-control", "private, no-store");
    return response;
  },
  async scheduled(controller: { cron?: string } | undefined, env: WorkerEnv, context: WorkerContext): Promise<void> {
    // The per-minute trigger only sends notifications; everything else keeps its 15-minute pace.
    if (controller?.cron === "* * * * *") {
      context.waitUntil(sendDueNotifications(env, async uid => (await readState(env, uid)).payload.state ?? null)
        .catch(error => console.error("notifications_cron_failed", { message: error instanceof Error ? error.message : String(error) })));
      return;
    }
    context.waitUntil(dispatchKnowledgeIndex(env));
    context.waitUntil(retryDeliveries(env));
    context.waitUntil(runScheduledIntegrations(env));
    context.waitUntil(purgeTelemetry(env));
    context.waitUntil(analyticsBackground(env, purgeLaunchAnalytics(env)));
    context.waitUntil(runAgentAvatarCleanup(env));
    context.waitUntil(cleanupQuestImages(env).catch(() => console.error("quest_image_cleanup_failed")));
    context.waitUntil(runBillingMaintenance(env).then(result => {
      if (result.failed.length) console.error("billing_maintenance_failed", { failed: result.failed, nextCursor: result.nextCursor });
    }));
  },
  async queue(batch: { messages: { body: unknown; ack(): void; retry(): void }[] }, env: WorkerEnv): Promise<void> {
    for (const message of batch.messages) {
      const body = asRecord(message.body);
      if (typeof body.uid !== "string" || typeof body.knowledgeId !== "string" || body.uid.length > 240 || body.knowledgeId.length > 120) { message.ack(); continue; }
      try { await processKnowledgeIndex(env, { uid: body.uid, knowledgeId: body.knowledgeId }); message.ack(); }
      catch { console.error("knowledge_index_failed", { failed: 1 }); message.retry(); }
    }
  },
};

async function purgeTelemetry(env: WorkerEnv): Promise<void> {
  if (!env.QUESTFORGE_DB) return;
  await env.QUESTFORGE_DB.prepare("DELETE FROM telemetry_events WHERE created_at < datetime('now', '-90 days')").run();
}

/**
 * Report-only unless `AGENT_AVATAR_CLEANUP_EXECUTE` is set to exactly
 * "true" — which nothing in this repo's release config sets, so a fresh
 * deploy always starts in dry-run/inventory mode (P2-5). The log line is
 * the operator-visible inventory: candidate keys, sizes, ages, and R2
 * checksums, never a token/secret or a full uid.
 */
async function runAgentAvatarCleanup(env: WorkerEnv): Promise<void> {
  const report = await planAgentAvatarCleanup(env, { execute: env.AGENT_AVATAR_CLEANUP_EXECUTE === "true" });
  if (report.status === "blocked") {
    console.error("agent_avatar_cleanup_blocked", {
      operation: "cleanup_orphaned_avatar_assets",
      mode: report.mode,
      reason: report.blockedReason,
      errorCode: report.blockedErrorCode,
    });
    return;
  }
  if (report.candidates.length === 0 && report.mode === "dry-run") return; // Nothing to report; avoid log noise every 15 minutes.
  console.log("agent_avatar_cleanup_report", {
    mode: report.mode,
    scannedObjects: report.scannedObjects,
    activeReferences: report.activeReferences,
    candidateCount: report.candidates.length,
    deletedCount: report.deleted.length,
    deletionErrorCount: report.deletionErrors.length,
    referenceCheckErrorCount: report.referenceCheckErrors.length,
    candidates: report.candidates.map((candidate) => ({ key: candidate.key, sizeBytes: candidate.sizeBytes, ageHours: candidate.ageHours, checksum: candidate.checksum })),
  });
  for (const failure of report.deletionErrors) {
    console.error("agent_avatar_cleanup_delete_failed", { operation: "cleanup_delete_orphaned_avatar_asset", key: failure.key, errorCode: failure.errorCode });
  }
  for (const failure of report.referenceCheckErrors) {
    console.error("agent_avatar_cleanup_reference_check_failed", { operation: "cleanup_recheck_avatar_reference", key: failure.key, errorCode: failure.errorCode });
  }
}

async function runScheduledIntegrations(env: WorkerEnv): Promise<void> {
  const accounts = await listDueIntegrationAccounts(env, 20);
  for (const account of accounts) {
    try {
      const direction = account.service === "notion" ? "export" : account.service === "google-tasks" ? "bidirectional" : "import";
      await mutateState(env, { uid: account.uid }, (state) => syncIntegration(env, { uid: account.uid }, state, account.service, direction, false));
    } catch (error) {
      console.error("Scheduled integration sync failed", { uid: account.uid, service: account.service, code: errorCode(error) || "sync_failed" });
    }
  }
}

export { MCP_TOOLS, callMcpTool, handleMcp, routeApi };
