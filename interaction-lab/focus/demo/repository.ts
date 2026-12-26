import { getLocale } from "../../../i18n.ts";
import {
  batchScoreQuests, batchUpdateQuests, battleCommand, characterState, createQuest, DomainError,
  finishParent, getBattleSession, getQuest, listEvents, patchQuest, scoreQuest, setOccurrence, transitionQuestHandoff,
} from "../../../server/questforge-domain.ts";
import { listHumanRequests, requestHumanReview, respondHumanReview } from "../../../server/human-requests.ts";
import { setQuestRelay, advanceQuestRelay } from "../../../server/quest-relay.ts";
import type { Companion, Preferences } from "../../../shared/focus.ts";
import type { PrivateReviewDraft } from "../../../types/questforge.ts";
import type { AllForPort, NotifySettings } from "../../all-for-adhd/app.ts";
import { QuestForgeApiError, QuestForgeRepository } from "../../repository.ts";
import { createDemoChat } from "./chat.ts";
import { createDemoImages } from "./images.ts";
import { createDemoKnowledge } from "./knowledge.ts";
import { createDemoProductivity } from "./productivity.ts";
import { demoStory, owner } from "./story.ts";

type Data = Record<string, unknown>;
type Options = NonNullable<Parameters<QuestForgeRepository["request"]>[1]>;
const nextTime = (previous: string) => new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
function conflict(): never {
  throw new QuestForgeApiError(409, "focus_changed", "The demo changed. Refresh this view.");
}
function unavailable(): never {
  throw new QuestForgeApiError(403, "demo_unavailable", "Sign in to use this feature.");
}

// Each visit owns a fresh, disposable repository. No token, network fallback,
// storage, notification permission or real device registration in this path.
export class DemoRepository extends QuestForgeRepository {
  readonly uid = owner;
  private readonly story: ReturnType<typeof demoStory>;
  private readonly handlers;
  private readonly images = createDemoImages();
  private readonly avatars = new Map<string, Blob>();
  private profile = {
    uid: owner, handle: "bookmark", displayName: getLocale() === "ja" ? "あなた" : "You",
    bio: "", avatarVersion: 0, hasCustomAvatar: false,
  };
  private introduction = { version: 0, body: "", team: null };
  private companion: Companion = { expected: "1", name: "Astra", role: "archivist", personality: "", variant: "femme" };
  private alerts: NotifySettings = { before: 10, atStart: true, summary: "", review: true, proposal: false, report: false };
  readonly notifications: AllForPort["notifications"] = {
    load: async () => ({ settings: this.alerts, devices: 0 }),
    save: async settings => this.alerts = { ...settings },
    device: async () => false, enable: async () => unavailable(), disable: async () => unavailable(), test: async () => unavailable(),
  };

  constructor(today: string) {
    super({ baseUrl: "" });
    this.story = demoStory(today);
    const { focus, memory, notes, projects } = this.story;
    const knowledge = createDemoKnowledge(memory, notes, projects);
    this.handlers = [createDemoChat(focus), knowledge, createDemoProductivity(notes, [], knowledge.onArchive)];
  }

  override async request<T = Data>(path: string, options: Options = {}): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//")) unavailable();
    const { pathname, searchParams } = new URL(path, "https://demo.invalid");
    const method = (options.method || "GET").toUpperCase();
    const input: Data = options.body ? JSON.parse(String(options.body)) : {};
    try {
      for (const api of this.handlers) {
        const result = api.handle(pathname, method, searchParams, input);
        if (result !== undefined) return structuredClone(result) as T;
      }
      return structuredClone(this.route(pathname, method, searchParams, input)) as T;
    } catch (error) {
      if (error instanceof DomainError) throw new QuestForgeApiError(error.status, error.code, error.message, error.details);
      throw error;
    }
  }

  private route(path: string, method: string, query: URLSearchParams, input: Data): unknown {
    const { state, focus, agents } = this.story;
    const active = agents.filter(a => a.status !== "archived");
    const actor = { type: "human" as const, id: owner, label: this.profile.displayName };
    const context = { source: "app", ownerId: owner, requester: actor, agents: active };
    const quests = { quests: state.tasks, total: state.tasks.length };
    switch (method + " " + path) {
      case "GET /v1/workspace/bootstrap":
        return { ...quests, profile: this.profile, agents: active, panelErrors: [], knowledgeAvailable: true };
      case "GET /v1/focus": return focus;
      case "GET /v1/character": return { character: characterState(state) };
      case "GET /v1/battle/session": return { session: getBattleSession(state) };
      case "POST /v1/battle/commands": return battleCommand(state, input, context);
      case "GET /v1/events": return { events: listEvents(state, Number(query.get("limit")) || 30) };
      case "GET /v1/party": return { party: null, members: [], invites: [] };
      case "GET /v1/integrations": return { integrations: [] };
      case "GET /v1/billing": return { enabled: false, agentLimit: null, registeredAgentCount: active.length };
      case "GET /v1/analytics/consent": return { enabled: false, consent: false };
      case "POST /mcp": return { result: { tools: [
        { name: "list_quests", description: "条件を指定してQuestを探します。" },
        { name: "post_guild_message", description: "参加が許可されたチャンネルに投稿します。" },
        { name: "search_knowledge", description: "本人が閲覧を許可した記憶を探します。" },
      ] } };
      case "PATCH /v1/profile":
        this.profile = { ...this.profile, ...input, uid: owner };
        return { profile: this.profile };
      case "GET /v1/profile": return { profile: this.profile };
      case "DELETE /v1/profile/avatar":
        this.avatars.delete(owner);
        this.profile.hasCustomAvatar = false;
        return { profile: this.profile };
      case "GET /v1/agents": return { agents: query.get("includeArchived") === "true" ? agents : active };
      case "POST /v1/agents": {
        const agentId = String(input.agentId);
        if (agents.some(a => a.agentId === agentId)) conflict();
        const agent = { ...agents[0]!, ...input, agentId, status: "active", updatedAt: new Date().toISOString() };
        agents.push(agent);
        return { agent };
      }
      case "GET /v1/agent-connections": {
        const connections = active.map(a => ({
          clientId: "demo-" + a.agentId, clientName: "Demo · " + a.displayName, scopes: a.allowedScopes,
          agentId: a.agentId, allowedAgentIds: [a.agentId], firstConnectedAt: a.updatedAt, lastUsedAt: a.updatedAt,
        })).filter(c => ["cyan", "rei", "noa"].includes(c.agentId));
        return { authorizedClients: connections, connections };
      }
      case "PUT /v1/focus/preferences": {
        if (input.version !== focus.version) conflict();
        focus.preferences = input.preferences as Preferences;
        return { version: ++focus.version, preferences: focus.preferences };
      }
      case "POST /v1/focus/setup": {
        if (input.version !== focus.version) conflict();
        const names = input.names as string[];
        if (names.some(name => focus.channels.some(c => c.name === name && c.status !== "closed"))) conflict();
        for (const name of names) this.handlers[0]!.handle("/v1/focus/channels", "POST", query,
          { name, requestId: crypto.randomUUID(), shared: false, topic: "", agents: [] });
        if (typeof input.budget === "number") focus.preferences.controls.budget = input.budget;
        return { version: ++focus.version };
      }
      case "GET /v1/focus/introduction":
      case "PUT /v1/focus/introduction":
        if (method === "PUT") {
          if (input.version !== this.introduction.version || input.team) conflict();
          this.introduction = { version: this.introduction.version + 1, body: String(input.body).trim(), team: null };
        }
        return { current: this.introduction, team: null, shared: [] };
      case "GET /v1/focus/companion": return this.companion;
      case "PUT /v1/focus/companion":
        if (input.expected !== this.companion.expected) conflict();
        this.companion = { ...this.companion, ...input, name: String(input.name).trim(), expected: crypto.randomUUID() };
        return this.companion;
      case "POST /v1/focus/assignee": {
        const q = getQuest(state, String(input.questId)).quest;
        if (input.expectedUpdatedAt !== q.updatedAt) conflict();
        const candidate = active.filter(a => Array.isArray(input.candidates) && input.candidates.includes(a.agentId))
          .map(({ agentId, displayName }) => ({ agentId, displayName, expected: q.updatedAt,
            openCount: state.tasks.filter(t => !t.done && t.lifecycleState === "active" && t.assignee.id === agentId).length }))
          .sort((a, b) => a.openCount - b.openCount)[0];
        if (!candidate) conflict();
        if (input.action === "preview") return { suggestion: candidate };
        if (input.expected !== candidate.expected || input.agentId !== candidate.agentId) conflict();
        return { quest: patchQuest(state, q.id, { expectedUpdatedAt: q.updatedAt,
          assignee: { type: "agent", id: candidate.agentId, label: candidate.displayName, handoffState: "ready" } }, context) };
      }
      case "GET /v1/quests": return quests;
      case "GET /v1/human-requests": return listHumanRequests(state, Object.fromEntries(query));
      case "POST /v1/quests": return { quest: createQuest(state, input, context) };
      case "POST /v1/quests/batch-update": return batchUpdateQuests(state, input, context);
      case "POST /v1/quests/batch-score": return batchScoreQuests(state, input, context);
    }
    const agentMatch = /^\/v1\/agents\/([^/]+)$/.exec(path);
    if (agentMatch && method === "PATCH") return this.updateDemoAgent(decodeURIComponent(agentMatch[1]!), input);
    const questMatch = /^\/v1\/quests\/([^/]+)(.*)$/.exec(path);
    if (!questMatch) unavailable();
    const id = decodeURIComponent(questMatch[1]!);
    switch (method + " " + questMatch[2]) {
      case "GET ": return getQuest(state, id);
      case "PATCH ": return { quest: patchQuest(state, id, input, context) };
      case "POST /score":
        if (input.expectedUpdatedAt && getQuest(state, id).quest.updatedAt !== input.expectedUpdatedAt) conflict();
        return scoreQuest(state, id, input.direction === "down" ? "down" : "up", context);
      case "POST /handoff": return transitionQuestHandoff(state, id, input, context);
      case "POST /finish-parent": return finishParent(state, id, input);
      case "POST /occurrence": return setOccurrence(state, id, input);
      case "POST /review-response": {
        const result = respondHumanReview(state, id, input, context);
        const review = result.quest.humanRequest;
        if (input.dryRun !== false || !review) return result;
        const drafts = state.privateReviewDrafts ??= {};
        if (input.action === "defer" && input.privateDraft)
          drafts[id] = { requestKey: review.requestKey, draft: input.privateDraft as PrivateReviewDraft };
        if (input.action === "resume" && drafts[id]?.requestKey === review.requestKey) {
          const { draft } = drafts[id]!;
          delete drafts[id];
          return { ...result, privateDraft: draft };
        }
        if (review.status === "answered") delete drafts[id];
        return result;
      }
      case "POST /review-requests": return requestHumanReview(state, id, input, context);
      case "POST /relay": return setQuestRelay(state, id, input, context);
      case "POST /relay/advance": return advanceQuestRelay(state, id, input, context);
      default: unavailable();
    }
  }

  private updateDemoAgent(agentId: string, { expectedUpdatedAt, ...patch }: Data) {
    const agent = this.story.agents.find(a => a.agentId === agentId);
    if (!agent || (expectedUpdatedAt && agent.updatedAt !== expectedUpdatedAt)) conflict();
    Object.assign(agent, patch, { agentId, updatedAt: nextTime(agent.updatedAt) });
    return { agent: { ...agent } };
  }

  // Binary endpoints in the live repository bypass request(). Override all of them.
  override questImages() { return this.images; }
  override async uploadProfileAvatar(blob: Blob, progress?: (loaded: number, total: number) => void) {
    this.avatars.set(owner, blob);
    this.profile.hasCustomAvatar = true;
    this.profile.avatarVersion++;
    progress?.(blob.size, blob.size);
    return { profile: { ...this.profile } };
  }
  override async fetchProfileAvatar() { return this.avatars.get(owner) ?? unavailable(); }
  override async uploadAgentAvatar(agentId: string, blob: Blob, expectedUpdatedAt?: string) {
    const result = this.updateDemoAgent(agentId, { expectedUpdatedAt, hasCustomAvatar: true, avatarVersion: Date.now() });
    this.avatars.set("agent:" + agentId, blob);
    return result;
  }
  override async fetchAgentAvatar(agentId: string) { return this.avatars.get("agent:" + agentId) ?? unavailable(); }
}
