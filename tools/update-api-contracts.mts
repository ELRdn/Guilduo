import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { z } from "zod";
import {introductionInput,companionInput,suggestionInput,preferencesInput,channelInput,changeInput,postInput,readInput,searchInput,mentionInput,reactInput,removeFileInput,memoryRefInput,setupInput} from "../shared/focus.ts";
import { MCP_TOOLS } from "../worker/src/index.ts";
import { IMAGE_IDS_SCHEMA, PRACTICAL_TOOLS } from "../worker/src/practical-tools.ts";
import { KNOWLEDGE_CAPTURE_SCHEMA, KNOWLEDGE_QUERY_SCHEMA, NOTE_SHARE_PUBLISH_SCHEMA, NOTE_SHARE_REVOKE_SCHEMA } from "../shared/knowledge.ts";
import { HUMAN_REQUEST_FORM_SCHEMA } from "../shared/review-form.ts";
import { webhookEvents } from "../shared/extensions.ts";

interface OpenApiSchema {
  type?: string | string[];
  properties?: Record<string, OpenApiSchema>;
  allOf?: OpenApiSchema[];
  [key: string]: unknown;
}

interface OpenApiOperation extends OpenApiSchema {
  parameters?: OpenApiSchema[];
}

interface OpenApiPath extends OpenApiSchema {
  get?: OpenApiOperation;
  post?: OpenApiOperation;
  patch?: OpenApiOperation;
  put?: OpenApiOperation;
  delete?: OpenApiOperation;
}

interface OpenApiDocument extends OpenApiSchema {
  paths: Record<string, OpenApiPath>;
  components: { securitySchemes: OpenApiSchema; schemas: Record<string, OpenApiSchema> };
}

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const apiDirectory = join(root, "api");
const openApiPath = join(apiDirectory, "openapi.json");
const openapi = JSON.parse(await readFile(openApiPath, "utf8")) as OpenApiDocument;
const legacyComponents = (openapi.paths as OpenApiSchema).components as OpenApiDocument["components"] | undefined;
openapi.components ||= legacyComponents || { securitySchemes: {}, schemas: {} };
const pathContainer = openapi.paths as unknown as Record<string, unknown>;
if (pathContainer.components) delete pathContainer.components;

const jsonContent = (schema: OpenApiSchema): OpenApiSchema => ({ content: { "application/json": { schema } } });
const ok = (description: string, schema: OpenApiSchema = { type: "object" }): OpenApiSchema => ({ "200": { description, ...jsonContent(schema) } });
const body = (schema: OpenApiSchema): OpenApiSchema => ({ required: true, ...jsonContent(schema) });
const parameter = (name: string): OpenApiSchema => ({ name, in: "path", required: true, schema: { type: "string" } });

// These are sibling routes. Older output nested the plugin paths under /v1/webhooks.
openapi.paths["/v1/webhooks"] = {
  get: { summary: "List signed webhook subscriptions without signing secrets", responses: ok("Webhook list") },
  post: {
    summary: "Create a signed webhook subscription",
    requestBody: body({ type: "object", required: ["url", "events"], properties: {
      url: { type: "string", format: "uri", description: "Public HTTPS service URL", maxLength: 2048 },
      events: { type: "array", minItems: 1, items: { type: "string", enum: Object.keys(webhookEvents) } },
    } }),
    responses: { "201": { description: "Webhook and one-time signing secret" } },
  },
};
openapi.paths["/v1/webhooks/{webhookId}"] = {
  delete: { summary: "Delete a webhook subscription", parameters: [parameter("webhookId")], responses: { "204": { description: "Deleted" } } },
};
openapi.paths["/v1/plugins"] = {
  get: { summary: "List registered plugin manifests", responses: ok("Plugin list") },
  post: { summary: "Validate and register a plugin manifest", requestBody: body({ type: "object" }), responses: { "201": { description: "Registered plugin" } } },
};
openapi.paths["/v1/plugins/validate"] = {
  post: { summary: "Validate a plugin manifest without registering it", requestBody: body({ type: "object" }), responses: ok("Validation result") },
};
openapi.paths["/v1/plugins/{pluginId}"] = {
  delete: { summary: "Remove a plugin manifest from the owner's Web workspace", parameters: [parameter("pluginId")], responses: { "204": { description: "Removed" }, "403": { description: "Owner web session required" } } },
};

const analyticsConsent = { type: "object", additionalProperties: false, required: ["consent", "policyVersion"], properties: {
  consent: { type: "string", enum: ["granted", "denied"] }, policyVersion: { type: "string", const: "2026-10-04" },
  acquisitionToken: { type: "string", pattern: "^[a-f0-9]{64}$" },
} };
const analyticsErrors = { "400": { description: "Invalid consent or fields" }, "403": { description: "Owner/origin/admin capability required" }, "413": { description: "Actual body exceeds 4096 bytes" }, "429": { description: "Collector quota exceeded" }, "503": { description: "Optional measurement not approved or unavailable" } };
openapi.paths["/v1/analytics/consent"] = {
  get: { operationId: "getAnalyticsConsent", summary: "Read the authenticated Human's optional pseudonymous measurement consent", responses: { ...ok("Own consent state"), ...analyticsErrors } },
  put: { operationId: "setAnalyticsConsent", summary: "Explicitly consent or withdraw and delete optional linked measurement; never available through MCP", requestBody: body(analyticsConsent), responses: { ...ok("Own consent state"), ...analyticsErrors } },
};
openapi.paths["/analytics/acquisition"] = {
  post: { operationId: "recordConsentingLandingVisit", summary: "Consent-gated LP visit or CTA and a 15-minute single-claim acquisition capability", security: [],
    requestBody: body({ type: "object", additionalProperties: false, required: ["consent", "policyVersion"], properties: { policyVersion: analyticsConsent.properties.policyVersion,
      consent: { type: "string", const: "granted" }, action: { type: "string", enum: ["visit", "click", "withdraw"] }, token: { type: "string", pattern: "^[a-f0-9]{64}$" },
      campaign: { type: "object", additionalProperties: false, properties: Object.fromEntries(["source", "medium", "campaign"].map(k=>[k,{type:"string",maxLength:48}])) },
    } }), responses: { "201": { description: "Random expiring acquisition capability" }, ...ok("CTA or withdrawal recorded"), ...analyticsErrors } },
};
openapi.components.securitySchemes.analyticsAdmin = { type: "http", scheme: "bearer", description: "Separate optional-measurement administrator credential; Human JWT and billing administrator tokens are refused." };
openapi.paths["/v1/analytics/admin/report"] = {
  get: { security: [{ analyticsAdmin: [] }], operationId: "getLaunchAnalyticsReport", summary: "Aggregate report using a separate measurement administrator capability; no owner-level data", responses: { ...ok("Mature cohorts, consent coverage, attribution and reconciled cash; unknown costs stay null"), ...analyticsErrors } },
};
openapi.paths["/v1/analytics/admin/delete-account"] = {
  post: { operationId:"deleteOptionalMeasurementAccount",security:[{analyticsAdmin:[]}],summary:"Operator-only scoped deletion of optional measurement and consent preference; pending private-snapshot cleanup is explicit",
    requestBody:body({type:"object",additionalProperties:false,required:["uid"],properties:{uid:{type:"string",minLength:1,maxLength:240}}}),responses:{...ok("D1 deletion result and private snapshot cleanup pending status"),...analyticsErrors}},
};

openapi.paths["/v1/workspace/bootstrap"] = {
  get: {
    operationId: "getWorkspaceBootstrap",
    summary: "Load the signed-in Web workspace with one authenticated request",
    description: "Web bearer authentication only; OAuth Agent clients use the existing scoped resources. Returns the same all-view Quest page (limit 200), own profile, and public Agent records including archived Agents. Optional profile/Agent failures are explicit panelErrors. Responses are never cached.",
    responses: {
      ...ok("Initial workspace data", { type: "object", required: ["quests", "total", "profile", "agents", "panelErrors"], properties: {
        quests: { type: "array", items: { $ref: "#/components/schemas/Quest" }, maxItems: 200 },
        total: { type: "integer", minimum: 0 }, profile: { type: ["object", "null"] },
        agents: { type: "array", items: { type: "object" } },
        knowledgeAvailable: { type: "boolean", description: "Present when Relay Memory is available to this signed-in owner." },
        panelErrors: { type: "array", items: { type: "object", required: ["index", "message"], properties: {
          index: { type: "integer", enum: [3, 5] }, message: { type: "string" },
        } } },
      } }),
      "401": { description: "Authentication required" }, "403": { description: "Web access or required scope denied" },
      "409": { description: "Workspace is not synchronized" },
    },
  },
};

const questListPath = openapi.paths["/v1/quests"];
if (questListPath?.get) {
  questListPath.get.parameters ||= [];
  const existingParameters = new Set(questListPath.get.parameters.map((item: OpenApiSchema) => String(item.name || "")));
  for (const item of [
    { name: "parentQuestId", in: "query", schema: { type: "string", maxLength: 120 } },
    { name: "rootOnly", in: "query", schema: { type: "boolean", default: false } },
  ]) {
    if (!existingParameters.has(item.name)) questListPath.get.parameters.push(item);
  }
}

openapi.info = {
  title: "Guilduo API",
  version: "2.7.0",
  description: "Guilduo REST API for quests, Quest Trees, agent handoffs, work-management reviews, profiles, friends, parties, command battles, Toggl Focus, integrations, plugins, and signed webhooks.",
};
openapi.servers = [
  { url: "https://mcp.guilduo.com", description: "Guilduo Worker REST / MCP gateway" },
  { url: "http://127.0.0.1:8787", description: "Local Wrangler" },
];

Object.assign(openapi.paths, {
  "/v1/human-requests": {
    get: { summary: "List human confirmation Quests", parameters: [{ name: "status", in: "query", schema: { type: "string", enum: ["pending", "deferred", "answered", "all"], default: "pending" } }, { name: "sourceQuestId", in: "query", schema: { type: "string" } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } }, { name: "cursor", in: "query", schema: { type: "string" } }], responses: ok("Human request page", { $ref: "#/components/schemas/HumanRequestPage" }) },
  },
  "/v1/quests/{questId}/review-requests": {
    post: { summary: "Preview or request a human confirmation of Agent work", description: "The assigned registered Agent or authenticated web user may create an independent confirmation Quest with an optional structured form (approval, single, multiple, text, or image). Image option imageId values must reference attachmentIds. Reusing the same requestKey and content returns the existing Quest; changed content including form conflicts. No external artifact is fetched or embedded.", parameters: [parameter("questId")], requestBody: body({ $ref: "#/components/schemas/HumanReviewInput" }), responses: { ...ok("Human confirmation request", { $ref: "#/components/schemas/HumanReviewResult" }), "403": { description: "Agent missing or not the assignee" }, "409": { description: "Stale Quest, conflicting requestKey, or an unanswered request already exists" } } },
  },
  "/v1/quests/{questId}/review-response": {
    post: { summary: "Read, defer, resume, or answer a human confirmation", description: "Authenticated web user only; OAuth/MCP Agents cannot answer. approve/revise require confirmed and apply only when approval is required; answer applies only when approval is not required. revise requires a response comment. Structured answers persist in selectedIds and answerText, while response is comment-only. Answering completes only this confirmation Quest, once; replaying the same answer is idempotent and a changed replay returns 409. Original work and Handoff remain unchanged.", parameters: [parameter("questId")], requestBody: body({ $ref: "#/components/schemas/HumanReviewResponse" }), responses: { ...ok("Human response", { $ref: "#/components/schemas/HumanReviewResult" }), "403": { description: "Only the intended authenticated human may respond" }, "409": { description: "Stale or already answered request" } } },
  },
  "/v1/agents": {
    get: { summary: "List the signed-in user's private Agent Registry", parameters: [{ name: "includeArchived", in: "query", schema: { type: "boolean", default: false } }], responses: ok("Agent list", { type: "object", properties: { agents: { type: "array", items: { $ref: "#/components/schemas/RegisteredAgent" } } } }) },
    post: { summary: "Register an Agent from the Appwrite-authenticated web app", requestBody: body({ $ref: "#/components/schemas/RegisteredAgentInput" }), responses: { "201": { description: "Agent registered" } } },
  },
  "/v1/agents/{agentId}": {
    get: { summary: "Get one registered Agent", parameters: [parameter("agentId")], responses: ok("Registered Agent", { type: "object", properties: { agent: { $ref: "#/components/schemas/RegisteredAgent" } } }) },
    patch: { summary: "Update, disable, or archive an Agent from the Appwrite-authenticated web app", parameters: [parameter("agentId")], requestBody: body({ $ref: "#/components/schemas/RegisteredAgentPatch" }), responses: ok("Updated Agent") },
  },
  "/v1/agents/{agentId}/avatar": {
    put: { summary: "Upload one Agent's avatar image from the Appwrite-authenticated web app", description: "Body is the raw image (PNG/JPEG/WebP, max 300 KB); the server independently validates format and size regardless of Content-Type, streaming the body and rejecting mid-transfer once the cap is exceeded. Bumps avatarVersion and, optionally, checks X-Expected-Updated-At against the Agent's current updatedAt, returning 409 agent_conflict on a mismatch.", parameters: [parameter("agentId")], requestBody: { required: true, content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } }, responses: { ...ok("Avatar stored", { type: "object", properties: { agent: { $ref: "#/components/schemas/RegisteredAgent" }, avatarVersion: { type: "integer" } } }), "409": { description: "Agent changed since it was last read (agent_conflict)" }, "413": { description: "Image exceeds 300 KB (avatar_too_large)" }, "415": { description: "Body is not a real PNG/JPEG/WebP image (avatar_format_invalid)" }, "503": { description: "Avatar storage is not configured; nothing was saved (avatar_storage_unavailable)" } } },
    get: { summary: "Fetch one Agent's avatar image", description: "Bearer-authenticated like every other Agent route. Clients fetch this with `fetch()` and an Authorization header and convert the response into a Blob URL, since a plain <img src> cannot carry the header. Supports conditional GET via If-None-Match / ETag. `v` is required and must be a positive integer matching the Agent's current avatarVersion exactly — only that exact match gets the year-long `immutable` Cache-Control; anything else (missing, zero, negative, decimal, or a non-matching version) never does.", parameters: [parameter("agentId"), { name: "v", in: "query", required: true, schema: { type: "integer", minimum: 1 }, description: "The exact current avatarVersion. Required; a missing or malformed value is 400, a non-matching one is 404 — neither is ever served with an immutable cache header." }], responses: { "200": { description: "Image bytes, with a one-year immutable Cache-Control" }, "304": { description: "Not modified" }, "400": { description: "v is missing or not a positive integer (avatar_version_required)" }, "401": { description: "Missing or invalid Bearer token" }, "404": { description: "No avatar stored for this Agent, foreign agentId, or v does not match the current version (avatar_version_stale)" } } },
  },
  "/v1/agent-connections": {
    get: { summary: "List OAuth MCP clients and Agent links for the signed-in web user", responses: ok("Agent connections") },
  },
  "/v1/agent-connections/{clientId}": {
    delete: { summary: "Revoke one OAuth MCP client grant for the signed-in web user", description: "Revokes the OAuth grant and its refresh session without deleting the linked Agent. A later OAuth authorization creates a new grant.", parameters: [parameter("clientId")], responses: ok("OAuth connection revoked") },
  },
  "/v1/agents/{agentId}/connections/{clientId}": {
    put: { summary: "Configure the Agents allowed on an OAuth MCP connection", description:"The path Agent remains the legacy single-Agent default. When allowedAgentIds contains more than one Agent, MCP executions require actingAgentId on every call. Only owned active Agents can be allowed. Omission retains the legacy single-Agent configuration.", parameters: [parameter("agentId"), parameter("clientId")], requestBody: { ...body({ type:"object", properties:{ allowedAgentIds:{ type:"array", maxItems:20, items:{ type:"string", maxLength:80, pattern:"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$" } } }, additionalProperties:false }), required:false }, responses: ok("Linked connection") },
    delete: { summary: "Unlink an OAuth MCP client from an Agent without revoking its OAuth grant", parameters: [parameter("agentId"), parameter("clientId")], responses: ok("Unlinked connection") },
  },
  "/v1/profile": {
    get: { summary: "Get the authenticated user's profile", responses: ok("Own profile", { type: "object", properties: { profile: { anyOf: [{ $ref: "#/components/schemas/OwnProfile" }, { type: "null" }] } } }) },
    patch: { summary: "Create or update the authenticated user's profile", requestBody: body({ $ref: "#/components/schemas/ProfileInput" }), responses: ok("Updated profile", { type: "object", properties: { profile: { $ref: "#/components/schemas/OwnProfile" } } }) },
  },
  "/v1/profile/avatar": {
    put: { summary: "Upload the authenticated user's private profile avatar", description: "Body is the raw image (PNG/JPEG/WebP, max 300 KB). The server validates the real image signature and size, stores the bytes in private R2 storage, and advances avatarVersion. This route is for the authenticated Guilduo web app.", requestBody: { required: true, content: {
      "image/png": { schema: { type: "string", format: "binary" } },
      "image/jpeg": { schema: { type: "string", format: "binary" } },
      "image/webp": { schema: { type: "string", format: "binary" } },
      "application/octet-stream": { schema: { type: "string", format: "binary" } },
    } }, responses: { ...ok("Profile avatar stored", { type: "object", properties: { profile: { $ref: "#/components/schemas/OwnProfile" }, avatarVersion: { type: "integer" } } }), "401": { description: "Missing or invalid Bearer token" }, "413": { description: "Image exceeds 300 KB (avatar_too_large)" }, "415": { description: "Body is not a real PNG/JPEG/WebP image (avatar_format_invalid)" }, "503": { description: "Avatar storage is not configured; nothing was saved (avatar_storage_unavailable)" } } },
    get: { summary: "Fetch the authenticated user's private profile avatar", description: "Bearer-authenticated image response. Clients fetch with Authorization and convert the response into a Blob URL. The required v query must exactly match the current avatarVersion; stale or missing versions are not served.", parameters: [{ name: "v", in: "query", required: true, schema: { type: "integer", minimum: 1 } }], responses: { "200": { description: "Private image bytes with a version-safe immutable cache header" }, "304": { description: "Not modified" }, "400": { description: "v is missing or malformed (avatar_version_required)" }, "401": { description: "Missing or invalid Bearer token" }, "404": { description: "No avatar exists or v is stale (avatar_not_found / avatar_version_stale)" } } },
    delete: { summary: "Remove the authenticated user's profile avatar", description: "Removes the current profile avatar, advances avatarVersion to invalidate stale image links, and returns the updated profile.", responses: ok("Profile avatar removed", { type: "object", properties: { profile: { $ref: "#/components/schemas/OwnProfile" }, avatarVersion: { type: "integer" } } }) },
  },
  "/v1/profiles/{handle}": {
    get: { summary: "Find a public profile by exact @handle", parameters: [parameter("handle")], responses: ok("Public profile", { type: "object", properties: { profile: { anyOf: [{ $ref: "#/components/schemas/PublicProfile" }, { type: "null" }] } } }) },
  },
  "/v1/friends": {
    get: { summary: "List accepted friends", responses: ok("Friend list", { type: "object", properties: { friends: { type: "array", items: { $ref: "#/components/schemas/PublicProfile" } } } }) },
  },
  "/v1/friends/{friendUid}": {
    delete: { summary: "Remove a friendship", parameters: [parameter("friendUid")], responses: ok("Friendship removed") },
  },
  "/v1/friend-requests": {
    get: { summary: "List pending friend requests", responses: ok("Friend request list", { type: "object", properties: { requests: { type: "array", items: { $ref: "#/components/schemas/FriendRequest" } } } }) },
    post: { summary: "Send a friend request", requestBody: body({ type: "object", required: ["receiverUid"], properties: { receiverUid: { type: "string" } } }), responses: { "201": { description: "Friend request created" } } },
  },
  "/v1/friend-requests/{requestId}/{decision}": {
    post: { summary: "Accept or decline an incoming friend request", parameters: [parameter("requestId"), { ...parameter("decision"), schema: { type: "string", enum: ["accept", "decline"] } }], responses: ok("Friend request updated") },
  },
  "/v1/party": {
    get: { summary: "Get the active party", responses: ok("Active party", { type: "object", properties: { party: { anyOf: [{ $ref: "#/components/schemas/Party" }, { type: "null" }] } } }) },
    post: { summary: "Create a party", requestBody: body({ type: "object", required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 40 } } }), responses: { "201": { description: "Party created" } } },
  },
  "/v1/party/invites": {
    post: { summary: "Create a seven-day party invite", requestBody: body({ type: "object", properties: { inviteeUid: { type: "string" } } }), responses: { "201": { description: "Invite created; raw token is returned once" } } },
  },
  "/v1/party/invites/accept": {
    post: { summary: "Accept a party invite", requestBody: body({ type: "object", properties: { token: { type: "string" }, inviteId: { type: "string" } } }), responses: ok("Party joined") },
  },
  "/v1/party/leave": {
    post: { summary: "Leave the active party", responses: ok("Party left") },
  },
  "/v1/party/members/{memberUid}": {
    delete: { summary: "Remove a party member as owner", parameters: [parameter("memberUid")], responses: ok("Member removed") },
  },
  "/v1/battle/session": {
    get: { summary: "Get the current command battle session", responses: ok("Battle session", { type: "object", properties: { session: { $ref: "#/components/schemas/BattleSession" } } }) },
  },
  "/v1/battle/commands": {
    post: { summary: "Preview or execute one command battle turn", requestBody: body({ $ref: "#/components/schemas/BattleCommandInput" }), responses: { ...ok("Battle command result"), "409": { description: "Stale turn, reused command ID, ended battle, or insufficient MP" } } },
  },
  "/v1/quests/tree": {
    get: { summary: "List parent and child quests as a Quest Tree", parameters: [
      { name: "rootQuestId", in: "query", schema: { type: "string" } },
      { name: "includeArchived", in: "query", schema: { type: "boolean", default: false } },
      { name: "maxDepth", in: "query", schema: { type: "integer", minimum: 1, maximum: 8, default: 8 } },
    ], responses: ok("Quest Tree", { $ref: "#/components/schemas/QuestTree" }) },
  },
  "/v1/quests/batch-score": {
    post: { summary: "Preview or atomically score up to 100 quests", description: "Completing a one-off todo also archives it. dryRun defaults to true.", requestBody: body({ $ref: "#/components/schemas/BatchScoreInput" }), responses: ok("Batch score result", { $ref: "#/components/schemas/BatchScoreResult" }) },
  },
  "/v1/agent-handoffs": {
    get: { summary: "List agent-assigned Quest handoffs", parameters: [
      { name: "assigneeId", in: "query", schema: { type: "string", maxLength: 120 } },
      { name: "state", in: "query", schema: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted", "pending", "all"], default: "all" } },
      { name: "cursor", in: "query", schema: { type: "string" } },
      { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
    ], responses: ok("Agent handoffs", { $ref: "#/components/schemas/AgentHandoffPage" }) },
  },
  "/v1/quests/{questId}/handoff": {
    post: { summary: "Preview or transition an agent handoff", parameters: [parameter("questId")], requestBody: body({ $ref: "#/components/schemas/HandoffTransitionInput" }), responses: ok("Handoff transition", { $ref: "#/components/schemas/HandoffTransitionResult" }) },
  },
  "/v1/quests/{questId}/toggl-focus-task": {
    post: { summary: "Preview or create/update a Toggl Focus task for one Quest", parameters: [parameter("questId")], requestBody: body({ type: "object", properties: { dryRun: { type: "boolean", default: true } } }), responses: ok("Focus task sync") },
  },
  "/v1/integrations/toggl-focus/connect": {
    post: { summary: "Connect Toggl Focus from the Guilduo web app", description: "Web/Appwrite-authenticated endpoint only. The personal API key is encrypted in D1 and never returned by REST or MCP.", requestBody: body({ $ref: "#/components/schemas/TogglFocusConnectInput" }), responses: ok("Focus connection") },
  },
  "/v1/integrations/toggl-focus/resources": {
    get: { summary: "List configured Toggl Focus projects and tags", responses: ok("Focus resources") },
  },
  "/v1/integrations/toggl-focus": {
    patch: { summary: "Save Toggl Focus organization, workspace, project, and auto-create settings", requestBody: body({ $ref: "#/components/schemas/TogglFocusConfiguration" }), responses: ok("Focus configuration") },
  },
  "/v1/integrations/toggl-focus/disconnect": {
    post: { summary: "Disconnect Toggl Focus and remove the encrypted personal API key from Guilduo", responses: ok("Focus disconnection") },
  },
  "/v1/integrations/toggl-focus/tracking": {
    get: { summary: "Read the current Toggl Focus timer", responses: ok("Focus current tracking") },
  },
  "/v1/integrations/toggl-focus/tracking/start": {
    post: { summary: "Preview or start a Focus timer for a Quest", requestBody: body({ $ref: "#/components/schemas/TogglFocusStartInput" }), responses: ok("Focus timer result") },
  },
  "/v1/integrations/toggl-focus/tracking/stop": {
    post: { summary: "Preview or stop the exact current Focus timer", requestBody: body({ $ref: "#/components/schemas/TogglFocusStopInput" }), responses: ok("Focus timer result") },
  },
  "/v1/integrations/toggl-focus/time-entries": {
    get: { summary: "List up to 30 days of Toggl Focus time entries", parameters: [
      { name: "dateFrom", in: "query", schema: { type: "string", format: "date" } }, { name: "dateTo", in: "query", schema: { type: "string", format: "date" } },
      { name: "days", in: "query", schema: { type: "integer", minimum: 1, maximum: 30, default: 30 } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 100 } },
    ], responses: ok("Focus time entries") },
  },
  "/v1/integrations/toggl-focus/attributions": {
    post: { summary: "Preview or confirm one-to-one Focus entry attribution", requestBody: body({ $ref: "#/components/schemas/TogglFocusAttributionInput" }), responses: ok("Focus attribution") },
  },
  "/v1/integrations/toggl-focus/purge": {
    post: { summary: "Preview or remove all Guilduo-side Toggl Focus links", requestBody: body({ type: "object", properties: { dryRun: { type: "boolean", default: true } } }), responses: ok("Focus link purge") },
  },
});

openapi.paths["/v1/quests/{questId}"] ||= {};
openapi.paths["/v1/quests/{questId}"].get = { summary: "Read one Quest with requester and human confirmation metadata", parameters: [parameter("questId")], responses: ok("Quest", { type: "object", properties: { quest: { $ref: "#/components/schemas/Quest" } } }) };

const oauth2 = openapi.components.securitySchemes.oauth2 as OpenApiSchema;
const bearerAuth = openapi.components.securitySchemes.bearerAuth as OpenApiSchema;
bearerAuth.bearerFormat = "Appwrite JWT";
const flows = oauth2.flows as OpenApiSchema;
const authorizationCode = flows.authorizationCode as OpenApiSchema;
const scopes = authorizationCode.scopes as Record<string, string>;
authorizationCode.authorizationUrl = "https://mcp.guilduo.com/oauth/authorize";
authorizationCode.tokenUrl = "https://mcp.guilduo.com/oauth/token";
Object.assign(scopes, {
  "agents:read": "Read registered Agent profiles and the current Agent context",
  "agents:write": "Link and unlink the current OAuth MCP connection to a registered Agent",
  "profiles:read": "Read public profile data",
  "profiles:write": "Create and update the user's public profile",
  "chat:read": "Read channels explicitly shared with the authenticated agent",
  "chat:write": "Post messages and reactions in permitted channels as the authenticated agent",
  "knowledge:read": "Read owner-enabled knowledge with selected Agent consent",
  "knowledge:write": "Capture and revise owner-enabled structured knowledge; never formal Human approval",
  "friends:read": "Read friends and pending requests",
  "friends:write": "Send, respond to, and remove friend connections",
  "parties:read": "Read the active party and public members",
  "parties:write": "Create, invite, join, leave, and manage a party",
  "battle:read": "Read command battle state",
  "battle:write": "Preview and execute command battle turns",
});

const schemas = openapi.components.schemas;
schemas.RegisteredAgentInput = { type: "object", required: ["agentId", "displayName"], properties: { agentId: { type: "string", pattern: "^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$" }, displayName: { type: "string", minLength: 1, maxLength: 40 }, provider: { type: "string", maxLength: 40 }, role: { type: "string", maxLength: 60 }, instructions: { type: "string", maxLength: 4000 }, allowedScopes: { type: "array", items: { type: "string" } }, questProjects: {type:"array", description:"Exact Quest project names. Empty means all. Restricted agents use individual MCP links and a limited tool set.",maxItems:80,uniqueItems:true,items:{type:"string",minLength:1,maxLength:60}}, defaultHandoffState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, reviewRequired: { type: "boolean" }, dryRunDefault: { type: "boolean" } }, additionalProperties: false };
schemas.RegisteredAgentPatch = { type: "object", properties: { displayName: { type: "string", minLength: 1, maxLength: 40 }, provider: { type: "string", maxLength: 40 }, role: { type: "string", maxLength: 60 }, instructions: { type: "string", maxLength: 4000 }, status: { type: "string", enum: ["active", "disabled", "archived"] }, allowedScopes: { type: "array", items: { type: "string" } }, questProjects: {type:"array", description:"Exact Quest project names. Empty means all. Restricted agents use individual MCP links and a limited tool set.",maxItems:80,uniqueItems:true,items:{type:"string",minLength:1,maxLength:60}}, defaultHandoffState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, reviewRequired: { type: "boolean" }, dryRunDefault: { type: "boolean" }, expectedUpdatedAt: { type: "string", format: "date-time" } }, additionalProperties: false };
schemas.RegisteredAgent = { allOf: [{ $ref: "#/components/schemas/RegisteredAgentInput" }, { type: "object", required: ["status", "createdAt", "updatedAt"], properties: { uid: { type: "string" }, status: { type: "string", enum: ["active", "disabled", "archived"] }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" }, avatarVersion: { type: "integer", minimum: 0, description: "Bumped on every avatar upload. The image itself is never embedded here or in the list response." }, hasCustomAvatar: { type: "boolean", description: "Derived from whether an avatar asset is currently active. Fetch the image with GET .../agents/{agentId}/avatar?v={avatarVersion} using a Bearer header." } } }] };
schemas.Assignee = {
  type: "object",
  required: ["type", "id", "label", "handoffState"],
  properties: {
    type: { type: "string", enum: ["self", "human", "agent"] },
    id: { type: "string", minLength: 1, maxLength: 120 },
    label: { type: "string", minLength: 1, maxLength: 80 },
    handoffState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] },
  },
};
schemas.Handoff = {
  type: "object",
  properties: {
    note: { type: "string", maxLength: 500 }, blockedReason: { type: "string", maxLength: 500 }, artifactUrl: { type: "string", format: "uri" },
    startedAt: { type: "string", format: "date-time" }, reviewRequestedAt: { type: "string", format: "date-time" }, reviewedAt: { type: "string", format: "date-time" }, reviewedBy: { type: "string", maxLength: 120 },
  },
};
schemas.HandoffTransitionInput = {
  type: "object", required: ["state"], properties: {
    state: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] }, expectedState: { type: "string", enum: ["none", "ready", "working", "blocked", "review_required", "accepted"] },
    note: { type: "string", maxLength: 500 }, blockedReason: { type: "string", maxLength: 500 }, artifactUrl: { type: "string", format: "uri" }, dryRun: { type: "boolean", default: true },
  },
};
schemas.HandoffTransitionResult = { type: "object", properties: { dryRun: { type: "boolean" }, quest: { $ref: "#/components/schemas/Quest" }, event: { type: "object" }, events: { type: "array", items: { type: "object" } } } };
schemas.AgentHandoffPage = { type: "object", properties: { handoffs: { type: "array", items: { $ref: "#/components/schemas/Quest" } }, total: { type: "integer" }, limit: { type: "integer" }, nextCursor: { type: ["string", "null"] } } };
schemas.QuestTree = { type: "object", properties: { roots: { type: "array", items: { type: "object" } }, nodes: { type: "array", items: { $ref: "#/components/schemas/Quest" } }, total: { type: "integer" }, summary: { type: "object", properties: { childrenTotal: { type: "integer" }, childrenCompleted: { type: "integer" }, progressPercent: { type: "integer" } } } } };
schemas.QuestInput.properties ||= {};
schemas.QuestInput.properties.assignee = { $ref: "#/components/schemas/Assignee" };
schemas.QuestInput.properties.parentQuestId = { type: "string", maxLength: 120 };
schemas.QuestInput.properties.handoff = { $ref: "#/components/schemas/Handoff" };
schemas.QuestInput.properties.reminders = { type: ["array", "null"], maxItems: 3, items: { type: "integer", minimum: 0, maximum: 1440 }, description: "Minutes before the scheduled time to remind the person (0 = at the start). null follows their notification settings; [] turns reminders off." };
schemas.QuestInput.properties.icon = { type: "string", maxLength: 16, description: "One emoji (one grapheme) shown before the title; empty string removes it." };
schemas.QuestInput.properties.iconSource = { type: "string", enum: ["", "auto", "user", "agent"], description: "auto = picked from the title dictionary, user = chosen by the person. MCP writes always record agent." };
schemas.QuestInput.properties.proposal = { type: "null", description: "Clears an Agent's proposed slot (accept or decline). Proposals are created only through the propose_quest_slot MCP tool." };
schemas.QuestPatch = { type: "object", properties: { ...schemas.QuestInput.properties, expectedUpdatedAt: { type: "string", format: "date-time", maxLength: 40, description: "Optional optimistic concurrency guard. Use the latest Quest updatedAt; a mismatch returns 409 quest_conflict." } } };
const questPatch = openapi.paths["/v1/quests/{questId}"].patch!;
questPatch.requestBody = body({ $ref: "#/components/schemas/QuestPatch" });
questPatch.responses = { ...(questPatch.responses as OpenApiSchema), "409": { description: "Quest changed since the supplied expectedUpdatedAt (quest_conflict)" } };
const questScore = openapi.paths["/v1/quests/{questId}/score"].post!;
questScore.requestBody = body({ type: "object", required: ["direction"], properties: { direction: { type: "string", enum: ["up", "down"] }, source: { type: "string" }, expectedUpdatedAt: schemas.QuestPatch.properties!.expectedUpdatedAt } });
questScore.responses = { ...(questScore.responses as OpenApiSchema), "409": { description: "Quest changed since the supplied expectedUpdatedAt (quest_conflict)" } };
openapi.paths["/v1/quests/{questId}/finish-parent"] = {
  post: { ...questScore, operationId: "finishParent", summary: "Complete a parent and handle open steps in a single write",
    requestBody: body({ type: "object", required: ["mode", "expectedUpdatedAt", "children"], properties: {
      mode: { type: "string", enum: ["only", "all", "detach"] }, expectedUpdatedAt: schemas.QuestPatch.properties!.expectedUpdatedAt,
      children: { type: "array", maxItems: 100, items: { type: "object", required: ["id", "updatedAt"], properties: { id: { type: "string" }, updatedAt: { type: "string" } } } }
    } }), responses: ok("Updated tasks", { type: "object", properties: { quests: { type: "array", items: { $ref: "#/components/schemas/Quest" } } } }) }
};
openapi.paths["/v1/quests/{questId}/occurrence"] = {
  post: { ...questScore, operationId: "setQuestOccurrence", summary: "Set one scheduled occurrence (authenticated Web only)",
    description: "Uses a local calendar date. Undo retains existing rewards and never applies a failure penalty.",
    requestBody: body({ type: "object", required: ["date", "done", "expectedUpdatedAt"], additionalProperties: false, properties: {
      date: { type: "string", format: "date" }, done: { type: "boolean" }, expectedUpdatedAt: schemas.QuestPatch.properties!.expectedUpdatedAt
    } }) }
};
schemas.QuestRequester = { type: ["object", "null"], readOnly: true, required: ["type", "id", "label"], properties: { type: { type: "string", enum: ["human", "agent"] }, id: { type: "string" }, label: { type: "string" } }, additionalProperties: false, description: "Trusted creator identity. null means the legacy or unlinked creator is unknown." };
schemas.HumanRequestForm = { ...HUMAN_REQUEST_FORM_SCHEMA };
schemas.HumanRequest = { type: ["object", "null"], readOnly: true, required: ["sourceQuestId", "requestKey", "recipientId", "reason", "checkTarget", "artifactUrl", "status", "seenAt", "respondedAt", "response", "outcome"], properties: { sourceQuestId: { type: "string" }, requestKey: { type: "string" }, recipientId: { type: "string" }, reason: { type: "string" }, checkTarget: { type: "string" }, artifactUrl: { type: "string" }, status: { type: "string", enum: ["pending", "deferred", "answered"] }, seenAt: { type: "string" }, respondedAt: { type: "string" }, response: { type: "string" }, outcome: { type: "string", enum: ["", "approved", "changes_requested"] }, form: { $ref: "#/components/schemas/HumanRequestForm" }, selectedIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string" } }, answerText: { type: "string", maxLength: 2000 } }, additionalProperties: false };
schemas.HumanReviewInput = { ...(MCP_TOOLS.find((tool) => tool.name === "request_human_review")!.inputSchema as OpenApiSchema), required: ["requestKey", "title", "reason", "checkTarget", "completionCriteria"] };
schemas.HumanReviewResponse = { type: "object", required: ["action"], properties: { action: { type: "string", enum: ["seen", "defer", "resume", "approve", "revise", "answer"] }, expectedUpdatedAt: { type: "string", description: "Required for execution; use the latest Quest timestamp." }, response: { type: "string", maxLength: 2000, description: "Comment only; required for revise." }, selectedIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string" }, description: "Selected option IDs for single, multiple, or image forms." }, answerText: { type: "string", maxLength: 2000, description: "Free-text answer for text forms." }, confirmed: { type: "boolean", default: false }, dryRun: { type: "boolean", default: true } }, additionalProperties: false };
schemas.PrivateReviewDraft = { type: "object", properties: {
  mode: { type: "string", enum: ["approve", "revise"] }, comment: { type: "string", maxLength: 2000 },
  answerText: { type: "string", maxLength: 4000 }, selectedIds: { type: "array", items: { type: "string" } },
  attachmentIds: { type: "array", maxItems: 10, items: { type: "string" } },
}, additionalProperties: false };
schemas.HumanReviewResponse.properties!.privateDraft = { $ref: "#/components/schemas/PrivateReviewDraft" };
schemas.HumanReviewResult = { type: "object", required: ["dryRun", "reused", "quest", "events"], properties: { dryRun: { type: "boolean" }, reused: { type: "boolean" }, quest: { $ref: "#/components/schemas/Quest" }, events: { type: "array", items: { type: "object" } } }, additionalProperties: false };
schemas.HumanRequestPage = { type: "object", required: ["quests", "total", "limit", "nextCursor"], properties: { quests: { type: "array", items: { $ref: "#/components/schemas/Quest" } }, total: { type: "integer" }, limit: { type: "integer" }, nextCursor: { type: ["string", "null"] } }, additionalProperties: false };
schemas.QuestProposal = { type: ["object", "null"], readOnly: true, required: ["agentId", "label", "date", "time", "minutes", "note", "createdAt"], properties: { agentId: { type: "string" }, label: { type: "string" }, date: { type: "string", format: "date" }, time: { type: "string" }, minutes: { type: "integer", minimum: 5, maximum: 1440 }, note: { type: "string" }, createdAt: { type: "string" } }, additionalProperties: false, description: "A registered Agent's proposed slot. Accepting copies date and time into the schedule and clears it." };
const questOutputProperties = { reminders: { type: "array", items: { type: "integer" } }, icon: { type: "string" }, iconSource: { type: "string", enum: ["", "auto", "user", "agent"] }, proposal: { $ref: "#/components/schemas/QuestProposal" }, handoff: { $ref: "#/components/schemas/Handoff" }, childrenSummary: { type: "object" }, requester: { $ref: "#/components/schemas/QuestRequester" }, humanRequest: { $ref: "#/components/schemas/HumanRequest" } };
if (Array.isArray(schemas.Quest.allOf)) {
  const outputPart = schemas.Quest.allOf.find((part: OpenApiSchema) => part.properties?.id && part.properties?.createdAt) || schemas.Quest.allOf[schemas.Quest.allOf.length - 1];
  outputPart.properties = { ...(outputPart.properties || {}), ...questOutputProperties };
  delete schemas.Quest.properties;
} else {
  schemas.Quest.properties = { ...(schemas.Quest.properties || {}), ...questOutputProperties };
}
schemas.ProfileInput = {
  type: "object",
  required: ["displayName", "handle"],
  properties: {
    displayName: { type: "string", minLength: 1, maxLength: 60 },
    handle: { type: "string", pattern: "^@?[A-Za-z0-9_]{3,20}$" },
    bio: { type: "string", maxLength: 160 },
    avatarRole: { type: "string", maxLength: 40 },
    avatarVariant: { type: "string", maxLength: 40 },
    level: { type: "integer", minimum: 1 },
  },
};
schemas.PublicProfile = {
  type: "object",
  required: ["uid", "displayName", "handle", "bio", "avatarRole", "avatarVariant", "avatarUrl", "hasCustomAvatar", "avatarVersion", "level"],
  properties: {
    uid: { type: "string" }, displayName: { type: "string" }, handle: { type: "string" }, bio: { type: "string" },
    avatarRole: { type: "string" }, avatarVariant: { type: "string" }, avatarUrl: { type: "string", maxLength: 0, description: "Compatibility field; always empty because image bytes are private." },
    hasCustomAvatar: { type: "boolean" }, avatarVersion: { type: "integer", minimum: 0 }, level: { type: "integer" },
  },
};
schemas.OwnProfile = { allOf: [{ $ref: "#/components/schemas/PublicProfile" }, { type: "object", properties: { handleChangedAt: { type: "string", format: "date-time" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" } } }] };
schemas.FriendRequest = { type: "object", properties: { id: { type: "string" }, direction: { type: "string", enum: ["incoming", "outgoing"] }, senderUid: { type: "string" }, receiverUid: { type: "string" }, status: { type: "string" }, profile: { $ref: "#/components/schemas/PublicProfile" } } };
schemas.Party = { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, ownerUid: { type: "string" }, maxMembers: { type: "integer", maximum: 4 }, members: { type: "array", maxItems: 4, items: { allOf: [{ $ref: "#/components/schemas/PublicProfile" }, { type: "object", properties: { role: { type: "string", enum: ["owner", "member"] }, joinedAt: { type: "string", format: "date-time" } } }] } } } };
schemas.BattleCommandInput = { type: "object", required: ["command"], properties: { command: { type: "string", enum: ["attack", "skill", "guard", "heal", "burst"] }, expectedTurn: { type: "integer", minimum: 1 }, commandId: { type: "string", maxLength: 120 }, dryRun: { type: "boolean", default: true } } };
schemas.BattleSession = { type: "object", required: ["schemaVersion", "character", "boss", "battle", "quests", "commands"], properties: { schemaVersion: { type: "integer", const: 1 }, character: { type: "object" }, boss: { type: "object" }, battle: { type: "object" }, quests: { type: "array", items: { type: "object" } }, commands: { type: "array", items: { type: "object" } } } };
const batchUpdate = schemas.BatchQuestUpdate as { properties: Record<string, OpenApiSchema> };
batchUpdate.properties.expectedVersions = { type:"object", description:"Optional exact updatedAt keyed by every selected questId. A mismatch rejects the entire batch.", additionalProperties:{type:"string",format:"date-time"} };
schemas.BatchScoreInput = { type: "object", required: ["questIds", "direction"], properties: { questIds: { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } }, direction: { type: "string", enum: ["up", "down"] }, dryRun: { type: "boolean", default: true } }, additionalProperties: false };
schemas.BatchScoreResult = { type: "object", properties: { dryRun: { type: "boolean" }, count: { type: "integer" }, quests: { type: "array", items: { $ref: "#/components/schemas/Quest" } }, rewards: { type: "array", items: { type: "object" } }, character: { type: "object" }, battle: { type: "object" }, events: { type: "array", items: { type: "object" } } }, additionalProperties: false };
schemas.TogglFocusConnectInput = { type: "object", required: ["apiKey"], properties: { apiKey: { type: "string", pattern: "^toggl_sk_" }, organizationId: { type: "string", pattern: "^\\d+$" }, workspaceId: { type: "string", pattern: "^\\d+$" }, projectId: { type: "string", pattern: "^\\d+$" }, autoCreateTasks: { type: "boolean", default: false } } };
schemas.TogglFocusConfiguration = { type: "object", properties: { organizationId: { type: "string", pattern: "^\\d+$" }, workspaceId: { type: "string", pattern: "^\\d+$" }, projectId: { type: "string", pattern: "^\\d+$" }, autoCreateTasks: { type: "boolean", default: false } } };
schemas.TogglFocusStartInput = { type: "object", required: ["questId"], properties: { questId: { type: "string" }, expectedCurrentEntryId: { type: "string" }, dryRun: { type: "boolean", default: true } } };
schemas.TogglFocusStopInput = { type: "object", properties: { expectedEntryId: { type: "string" }, end: { type: "string", format: "date-time" }, dryRun: { type: "boolean", default: true } } };
schemas.TogglFocusAttributionInput = { type: "object", properties: { questId: { type: "string" }, entryIds: { type: "array", items: { type: "string" }, maxItems: 100 }, dateFrom: { type: "string", format: "date" }, dateTo: { type: "string", format: "date" }, days: { type: "integer", minimum: 1, maximum: 30, default: 30 }, dryRun: { type: "boolean", default: true } } };

const billingErrors = {
  "400": { description: "Invalid bounded request" }, "401": { description: "Authentication required" },
  "403": { description: "Human web access, plan, consent, or scope denied" },
  "409": { description: "Stale state, reused request ID, or insufficient credits" },
  "503": { description: "Product approval, credentials, or durable storage missing" },
};
const billingOperation = (summary: string, input?: OpenApiSchema): OpenApiOperation => ({
  summary, description: "Authenticated Human web access only. Billing and Jev are never MCP tools. Responses are not cached.",
  ...(input ? { requestBody: body(input) } : {}), responses: { ...ok("Owner-scoped result"), ...billingErrors },
});
const selectionSchema: OpenApiSchema = { type: "object", required: ["agentIds"], additionalProperties: false, properties: {
  agentIds: { type: "array", maxItems: 2, uniqueItems: true, items: { type: "string", maxLength: 80 } },
} };
const decisionSchema: OpenApiSchema = { type: "object", required: ["questId", "expectedUpdatedAt"], additionalProperties: false, properties: {
  questId: { type: "string", maxLength: 160 }, expectedUpdatedAt: { type: "string", format: "date-time" },
  agentIds: { type: "array", minItems: 1, maxItems: 254, uniqueItems: true, items: { type: "string", maxLength: 80 } },
  consent: { type: "boolean", description: "Explicit consent to transmit minimal Quest text and Agent roles to TypeSafe." },
  requestId: { type: "string", minLength: 1, maxLength: 100, pattern: "^[A-Za-z0-9_-]+$", description: "Owner-scoped persistent idempotency key; changed content conflicts." },
} };
Object.assign(openapi.paths, {
  "/v1/billing": { get: billingOperation("Get plan, Agent allowance, published prices, Credits, and referral status") },
  "/v1/billing/agents": { put: billingOperation("Select at most two retained Free Agents without deleting others", selectionSchema) },
  "/v1/billing/credits": { get: { ...billingOperation("Read the owner's paged Credit ledger"), parameters: [
    { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
    { name: "cursor", in: "query", schema: { type: "string" } },
  ] } },
  "/v1/billing/checkout": { post: billingOperation("Create an approved Stripe subscription Checkout", { type: "object", required: ["interval"], additionalProperties: false, properties: {
    interval: { type: "string", enum: ["monthly", "annual"] }, referralCode: { type: "string", maxLength: 80 },
    requestId: { type: "string", pattern: "^[A-Za-z0-9_-]{1,120}$" },
  } }) },
  "/v1/billing/portal": { post: billingOperation("Open the owner's Stripe Customer Portal", { type: "object", additionalProperties: false }) },
  "/v1/billing/webhook": { post: { summary: "Synchronize signed Stripe events; browser return URLs never grant Pro", security: [], parameters: [
    { name: "Stripe-Signature", in: "header", required: true, schema: { type: "string" } },
  ], requestBody: body({ type: "object" }), responses: { ...ok("Event accepted once"), ...billingErrors } } },
  "/v1/decisions/estimate": { post: billingOperation("Estimate a Jev proposal before consent and Credit reservation", decisionSchema) },
  "/v1/decisions": { post: billingOperation("Reserve Credits and request one idempotent official Jev proposal", { ...decisionSchema, required: ["questId", "expectedUpdatedAt", "consent", "requestId"] }) },
  "/v1/decisions/{decisionId}": { get: { ...billingOperation("Read an owner-scoped Jev result; uncertain requests are not retried"), parameters: [parameter("decisionId")] } },
  "/v1/decisions/{decisionId}/apply": { post: { ...billingOperation("Confirm a proposal through the existing Agent assignment and Handoff rules", { type: "object", required: ["expectedUpdatedAt"], additionalProperties: false, properties: { expectedUpdatedAt: { type: "string", format: "date-time" } } }), parameters: [parameter("decisionId")] } },
});
const agentList = openapi.paths["/v1/agents"].get!;
agentList.parameters!.push(
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 }, description: "Optional paging; omitted retains the existing list contract." },
  { name: "cursor", in: "query", schema: { type: "string" } },
);
schemas.RegisteredAgent.allOf!.push({ type: "object", properties: { planAllowed: { type: "boolean" }, restrictionReason: { type: ["string", "null"] } } });

const workErrors = { "400": { description: "Invalid fields, dates, timezone or linked Quest" }, "403": { description: "Authenticated Human Web origin required; OAuth/MCP refused" }, "409": { description: "Record/workspace/current timer conflict" }, "413": { description: "Bounded body or private workspace capacity exceeded; records are not truncated" }, "503": { description: "D1 private workspace unavailable" } };
const workId = { type: "string", minLength: 1, maxLength: 120, pattern: "^[a-zA-Z0-9_-]+$" };
const operationId = { operationId: workId };
const expectedVersion = { expectedUpdatedAt: { type: "string" } };
const noteFields = { title: { type: "string", minLength: 1, maxLength: 120 }, body: { type: "string", maxLength: 50000 }, questId: { type: "string", maxLength: 120 }, archived: { type: "boolean" } };
const entryFields = { questId: { type: "string", minLength: 1, maxLength: 120 }, note: { type: "string", maxLength: 1000 }, startAt: { type: "string", format: "date-time" }, stopAt: { type: "string", format: "date-time" }, archived: { type: "boolean" } };
const prefsFields = { timeSource: { type: "string", enum: ["native", "toggl", "separate"] }, timezone: { type: "string", maxLength: 80 } };
const workBody = (properties: Record<string, OpenApiSchema>, required: string[]) => body({ type: "object", additionalProperties: false, properties, required });
const workGet = (summary: string): OpenApiOperation => ({ summary, description: "Private owner Web REST only. no-store. No MCP tools or public profile exposure.", responses: { ...ok("Owner workspace projection"), ...workErrors } });
const workWrite = (summary: string, properties: Record<string, OpenApiSchema>, required: string[]): OpenApiOperation => ({ ...workGet(summary), requestBody: workBody({ ...operationId, ...properties }, ["operationId", ...required]) });
for (const kind of ["notes", "entries"] as const) {
  const props = kind === "notes" ? noteFields : entryFields;
  const createProps = Object.fromEntries(Object.entries(props).filter(([key]) => key !== "archived"));
  openapi.paths[`/v1/productivity/${kind}`] = {
    get: { ...workGet(`List private ${kind} with revision-stable pagination`), parameters: [
      { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
      ...["cursor", "revision", "questId"].map(name => ({ name, in: "query", schema: { type: "string" } })),
      { name: "archived", in: "query", schema: { type: "boolean", default: false } },
    ] },
    post: workWrite(`Create private ${kind}; retry only with the same operation ID and input`, createProps, kind === "notes" ? ["title", "body"] : ["questId", "startAt", "stopAt"]),
  };
  openapi.paths[`/v1/productivity/${kind}/{recordId}`] = { patch: { ...workWrite(`Edit/archive/restore private ${kind} without deleting history`, { ...props, ...expectedVersion }, ["expectedUpdatedAt"]), parameters: [parameter("recordId")] } };
}
openapi.paths["/v1/productivity/timer"] = { get: workGet("Read the exact running native timer") };
for (const action of ["start", "stop"]) openapi.paths[`/v1/productivity/timer/${action}`] = { post: workWrite(`Atomically ${action} the exact native timer; switching stops the previous entry in the same revision write`, { questId: entryFields.questId, note: entryFields.note, expectedEntryId: { type: "string" }, ...expectedVersion }, action === "start" ? ["questId", "expectedEntryId"] : ["expectedEntryId", "expectedUpdatedAt"]) };
openapi.paths["/v1/productivity/preferences"] = { get: workGet("Read private work-time source and timezone"), put: workWrite("Set work-time projection without changing legacy actualMinutes", { ...prefsFields, ...expectedVersion }, ["timeSource", "timezone", "expectedUpdatedAt"]) };
openapi.paths["/v1/productivity/totals"] = { get: workGet("Read native/Toggl presence and selected minutes; separate mode never sums sources") };
openapi.paths["/v1/productivity/export"] = { get: workGet("Export private Notes, TimeEntries and preferences; independent of legacy Quest backups") };
openapi.paths["/v1/productivity/operations/{operationId}"] = { get: { ...workGet("Reconcile an uncertain operation using its saved receipt"), parameters: [parameter("operationId")] } };
openapi.paths["/v1/productivity/import"] = { post: workWrite("Validate and restore a private workspace; stop running timers first", { expectedRevision: { type: "integer", minimum: 0 }, backup: { type: "object" } }, ["expectedRevision", "backup"]) };
openapi.paths["/v1/productivity"] = { delete: workWrite("Confirmed deletion of owner work data and private settings; stop running timers first", { expectedRevision: { type: "integer", minimum: 0 }, confirm: { type: "string", const: "delete-productivity" } }, ["expectedRevision", "confirm"]) };
openapi.components.schemas.ProductivityNote = { type: "object", properties: { id: workId, ...noteFields, updatedAt: { type: "string", format: "date-time" } } };
openapi.components.schemas.ProductivityTimeEntry = { type: "object", description: "Empty stopAt means a running timer. Instants carry a timezone; closed entries span at most 366 days.", properties: { id: workId, ...entryFields, updatedAt: { type: "string", format: "date-time" } } };

schemas.HumanReviewResult.properties!.privateDraft = { $ref: "#/components/schemas/PrivateReviewDraft" };
for (const schemaName of ["HumanReviewInput", "HumanReviewResponse"]) {
  const schema = openapi.components.schemas[schemaName];
  schema.properties = { ...schema.properties, attachmentIds: IMAGE_IDS_SCHEMA };
}
openapi.components.schemas.HumanRequest.properties = { ...openapi.components.schemas.HumanRequest.properties, attachmentIds: IMAGE_IDS_SCHEMA, responseAttachmentIds: IMAGE_IDS_SCHEMA };
openapi.components.schemas.QuestRelay = { type: ["object", "null"], readOnly: true, properties: { at: { type: "integer", minimum: 0, maximum: 6 }, legs: { type: "array", maxItems: 6, items: { type: "object", properties: {
  id: workId, agentId: workId, ask: { type: "string", maxLength: 500 }, check: { type: "boolean" }, round: { type: "integer", minimum: 0 }, note: { type: "string", maxLength: 500 }, attachmentIds: IMAGE_IDS_SCHEMA,
  reviewQuestId: { type: "string" }, completedAt: { type: "string" }, completedBy: { $ref: "#/components/schemas/QuestRequester" },
} } } } };
openapi.components.schemas.QuestImage = { type: "object", readOnly: true, properties: { id: workId, questId: workId, context: { type: "string", enum: ["reference", "result", "request", "response"] }, filename: { type: "string" }, caption: { type: "string", maxLength: 500 },
  contentType: { type: "string" }, size: { type: "integer" }, previewSize: { type: "integer" }, sha256: { type: "string" }, width: { type: "integer" }, height: { type: "integer" }, reviewQuestId: { type: "string" }, legId: { type: "string" }, createdAt: { type: "string" }, createdBy: { $ref: "#/components/schemas/QuestRequester" }, deletedAt: { type: "string" } } };
openapi.components.schemas.Quest.properties = { ...openapi.components.schemas.Quest.properties, completedDates: { type: "array", items: { type: "string", format: "date" }, readOnly: true }, relay: { $ref: "#/components/schemas/QuestRelay" }, images: { type: "array", readOnly: true, items: { $ref: "#/components/schemas/QuestImage" } } };
const imagePrepare = PRACTICAL_TOOLS.find(tool => tool.name === "prepare_quest_image_upload")!.inputSchema;
openapi.paths["/v1/quests/{questId}/images"] = {
  get: { summary: "List private Quest images and owner storage usage", parameters: [parameter("questId")], responses: ok("Image metadata, never public URLs") },
  post: { summary: "Preview or reserve an image upload; response images require Web authentication", parameters: [parameter("questId")], requestBody: body({ ...imagePrepare, required: imagePrepare.required?.filter(name => name !== "questId"), properties: { ...imagePrepare.properties, context: { type: "string", enum: ["reference", "result", "request", "response"] } } }), responses: ok("A ten-minute upload capability; keep it out of task text and logs") },
};
openapi.paths["/v1/quest-images/uploads/{uploadId}"] = { put: { summary: "Upload exact original bytes with the scoped upload Bearer capability", parameters: [parameter("uploadId")], requestBody: { required: true, content: { "application/octet-stream": { schema: { type: "string", format: "binary", maxLength: 10485760 } } } }, responses: ok("Saved original and generated preview") } };
openapi.paths["/v1/quest-images/{imageId}"] = {
  get: { summary: "Read private image bytes, no-store; a response draft is human-only", parameters: [parameter("imageId"), { name: "variant", in: "query", schema: { type: "string", enum: ["preview", "original"], default: "preview" } }], responses: { "200": { description: "Private image bytes" }, "410": { description: "Image deleted; history retains its reference" } } },
  delete: { summary: "Preview or remove an image; OAuth Agents may remove only their own uploads", parameters: [parameter("imageId")], requestBody: body({ type: "object", properties: { dryRun: { type: "boolean", default: true } } }), responses: ok("Deletion marker") },
};
openapi.paths["/v1/quest-images/export"] = { get: { summary: "Web-only paginated owner image manifest; back up every listed R2 key separately", parameters: [{ name: "cursor", in: "query", schema: { type: "string" } }], responses: ok("Image manifest with nextCursor") } };
openapi.paths["/v1/quest-images"] = { delete: { summary: "Web-only confirmed owner image deletion; revokes transfers and removes at most 50 records per call", requestBody: body({ type: "object", required: ["confirm"], properties: { confirm: { type: "string", const: "delete-quest-images" } } }), responses: ok("Deleted count and remaining count; retry until zero") } };
for (const [tool, suffix] of [["set_quest_relay", ""], ["advance_quest_relay", "/advance"]]) {
  const definition = PRACTICAL_TOOLS.find(item => item.name === tool)!;
  openapi.paths[`/v1/quests/{questId}/relay${suffix}`] = { post: { summary: definition.description, parameters: [parameter("questId")], requestBody: body({ ...definition.inputSchema, required: definition.inputSchema.required?.filter(name => name !== "questId") }), responses: ok("Version-guarded relay change, separate from Quest completion") } };
}
const focusOperation = (operationId: string, summary: string, input?: z.ZodType): OpenApiOperation => ({
  operationId, summary, description: "Signed-in owner Web app only. Private no-store. Membership checked on every channel operation.",
  ...(input ? {requestBody:body(z.toJSONSchema(input,{target:"openapi-3.0",io:"input"}) as OpenApiSchema)} : {}),
  responses: {...ok("Verified workspace operation"), "400":{description:"Invalid request"}, "403":{description:"No access"}, "404":{description:"Unavailable channel or message"}, "409":{description:"Revision conflict, channel closed, request ID reused, or activity limited"}, "413":{description:"Request too large"}, "503":{description:"Workspace storage unavailable"}},
});
openapi.paths["/v1/focus"] = {get:focusOperation("getFocus","Read private workspace preferences, accessible channels, messages, and activity")};
openapi.paths["/v1/focus/memory"] = {post:focusOperation("manageFocusMemory","Owner-only pins, private branches and version-checked merges into Relay Memory",memoryRefInput)};
openapi.paths["/v1/focus/introduction"] = {get:focusOperation("getFocusIntroduction","Owner's introduction and introductions shared with their current team"),put:focusOperation("setFocusIntroduction","Save a private introduction or share it with the exact team shown to the owner",introductionInput)};
openapi.paths["/v1/focus/companion"] = {get:focusOperation("getFocusCompanion","Read Astra's editable fields and version"),put:focusOperation("updateFocusCompanion","Update only Astra's profile, comparing the displayed version",companionInput)};
openapi.paths["/v1/focus/assignee"] = {post:focusOperation("suggestFocusAssignee","Compare authorized candidates by workload. Only an explicit version-checked assign action changes the Quest.",suggestionInput)};
openapi.paths["/v1/focus/setup"] = {post:focusOperation("applyFocusSetup","Create selected private channels and optionally set a posting budget in one batch",setupInput)};
openapi.paths["/v1/focus/preferences"] = {put:focusOperation("saveFocusPreferences","Replace preferences at the exact displayed version",preferencesInput)};
openapi.paths["/v1/focus/channels"] = {post:focusOperation("createFocusChannel","Create a channel or meeting",channelInput),patch:focusOperation("changeFocusChannel","Change membership or meeting state at the current version",changeInput)};
openapi.paths["/v1/focus/search"] = {post:focusOperation("searchFocus","Find messages or attachments in accessible channels",searchInput)};
openapi.paths["/v1/focus/history"] = {post:focusOperation("listFocusMessages","Page through channel history and thread replies",readInput)};
openapi.paths["/v1/focus/messages"] = {post:focusOperation("sendFocusMessage","Post a message using a stable request ID",postInput)};
openapi.paths["/v1/focus/mentions"] = {put:focusOperation("markFocusMention","Mark only the signed-in recipient's own accessible mention as read or unread",mentionInput)};
openapi.paths["/v1/focus/reactions"] = {put:focusOperation("setFocusReaction","Set the caller's reaction",reactInput)};
openapi.paths["/v1/focus/files"] = {delete:focusOperation("removeFocusFile","Remove your own attachment without deleting the conversation",removeFileInput)};
openapi.paths["/v1/focus/files/{messageId}"] = {get:{...focusOperation("readFocusAttachment","Read a channel attachment as base64"),parameters:[parameter("messageId")]}};
const knowledgeErrors = { "400": { description: "Invalid structured input" }, "403": { description: "Missing scope, owner-only management, or Agent not shared" }, "404": { description: "Unavailable/deleted knowledge or project" }, "409": { description: "Revision conflict or reused request ID" }, "413": { description: "Actual request body exceeds 64000 bytes" }, "503": { description: "Feature disabled; no storage change" } };
const knowledgePost = (operationId: string, summary: string, schema: OpenApiSchema): OpenApiOperation => ({ operationId, summary, requestBody: body(schema), responses: { ...ok("Verified result; never changes Quest approval/completion"), ...knowledgeErrors } });
for (const [path, operationId, schema] of [["context", "getWorkContext", KNOWLEDGE_QUERY_SCHEMA], ["search", "searchKnowledge", KNOWLEDGE_QUERY_SCHEMA], ["capture", "captureKnowledge", KNOWLEDGE_CAPTURE_SCHEMA]] as const) {
  openapi.paths[`/v1/knowledge/${path}`] = { post: knowledgePost(operationId, "Owner-scoped shared knowledge; OAuth requires knowledge scope and owner approval of the connection/Agent pair", schema) };
}
openapi.paths["/v1/knowledge"] = { get: { operationId: "listKnowledge", summary: "Human-only bounded knowledge list/export pages, with explicit continuation", parameters: Object.entries(KNOWLEDGE_QUERY_SCHEMA.properties).map(([name, schema]) => ({ name, in: "query", schema })), responses: { ...ok("Knowledge page with scope, provenance, conflicts and continuation"), ...knowledgeErrors } } };
const knowledgeSettingsSchema = { type: "object", additionalProperties: false, required: ["expectedRevision", "enabled", "agentIds"], properties: { expectedRevision: { type: "integer", minimum: 0 }, enabled: { type: "boolean" }, agentIds: { type: "array", maxItems: 20, items: { type: "string", maxLength: 80 } }, grants: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false, required: ["clientId", "agentId"], properties: { clientId: { type: "string", maxLength: 200 }, agentId: { type: "string", maxLength: 80 } } } } } };
openapi.paths["/v1/knowledge/settings"] = {
  get: { operationId: "getKnowledgeSettings", summary: "Human-only read of sharing settings; disabled by default", responses: { ...ok("Sharing settings"), ...knowledgeErrors } },
  put: knowledgePost("setKnowledgeSettings", "Human-only revision-guarded sharing of the owner's knowledge with selected connection/Agent pairs; does not grant scopes", knowledgeSettingsSchema),
};
openapi.paths["/v1/knowledge/note-shares/{noteId}"] = {
  get: { operationId: "getNoteShare", summary: "Human-only current shared excerpt and revision, including a revoked share's revision", parameters: [parameter("noteId")], responses: { ...ok("Shared excerpt state"), ...knowledgeErrors } },
  put: { ...knowledgePost("publishNoteShare", "Human-only publish or update an exact excerpt of a saved note against both versions", NOTE_SHARE_PUBLISH_SCHEMA), parameters: [parameter("noteId")] },
  delete: { ...knowledgePost("revokeNoteShare", "Human-only removal of a published excerpt at its current revision", NOTE_SHARE_REVOKE_SCHEMA), parameters: [parameter("noteId")] },
};
openapi.paths["/v1/knowledge/projects"] = {
  get: { operationId: "listKnowledgeProjects", summary: "Human-only native knowledge projects", responses: { ...ok("Projects"), ...knowledgeErrors } },
  post: knowledgePost("createKnowledgeProject", "Human-only project identity, independent of Quest category and external-link projectId", { type: "object", required: ["name"], additionalProperties: false, properties: { name: { type: "string", minLength: 1, maxLength: 120 } } }),
};
openapi.paths["/v1/knowledge/quest-project"] = { put: knowledgePost("linkKnowledgeQuestProject", "Human-only verified Quest/project association", { type: "object", additionalProperties: false, required: ["questId", "projectId"], properties: { questId: { type: "string" }, projectId: { type: "string" } } }) };
openapi.paths["/v1/knowledge/operations/{requestId}"] = { get: { operationId: "getKnowledgeOperation", summary: "Human-only readback of an uncertain capture/restore; deletion never returns old content", parameters: [parameter("requestId")], responses: { ...ok("Saved receipt or saved=false"), ...knowledgeErrors } } };
const revisionInput = { expectedRevision: { type: "integer", minimum: 1 } };
openapi.paths["/v1/knowledge/{knowledgeId}"] = { delete: { ...knowledgePost("deleteKnowledge", "Human-only permanent content/history deletion with content-free replay tombstone and pending derived-index cleanup", { type: "object", additionalProperties: false, required: ["expectedRevision"], properties: revisionInput }), parameters: [parameter("knowledgeId")] } };
openapi.paths["/v1/knowledge/{knowledgeId}/history"] = { get: { operationId: "getKnowledgeHistory", summary: "Human-only bounded revision history", parameters: [parameter("knowledgeId"), { name: "cursor", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000000 } }], responses: { ...ok("Revisions and nextCursor"), ...knowledgeErrors } } };
for (const [action, properties, required] of [
  ["restore", { ...revisionInput, restoreRevision: { type: "integer", minimum: 1 }, requestId: { type: "string", maxLength: 120 } }, ["expectedRevision", "restoreRevision", "requestId"]],
  ["resolve", { ...revisionInput, expectedRightRevision: { type: "integer", minimum: 1 }, rightId: { type: "string" }, winnerId: { type: "string" } }, ["expectedRevision", "expectedRightRevision", "rightId", "winnerId"]],
] as const) openapi.paths[`/v1/knowledge/{knowledgeId}/${action}`] = { post: { ...knowledgePost(`${action}Knowledge`, `Human-only ${action}; creates history and never attests Quest approval`, { type: "object", additionalProperties: false, required: [...required], properties }), parameters: [parameter("knowledgeId")] } };

await writeFile(openApiPath, `${JSON.stringify(openapi, null, 2)}\n`);
await writeFile(join(apiDirectory, "mcp-tools.json"), `${JSON.stringify({ serverName: "questforge-mcp", version: "2.7.0", tools: MCP_TOOLS }, null, 2)}\n`);

console.log(`Updated OpenAPI and ${MCP_TOOLS.length} MCP tools.`);
