import { getLocale } from "../../../i18n.ts";
import { createQuest, migrateState } from "../../../server/questforge-domain.ts";
import { requestHumanReview } from "../../../server/human-requests.ts";
import { defaultPreferences } from "../../../shared/focus-values.ts";
import { addDays } from "../../../shared/productivity.ts";
import type { QuestForgeState } from "../../../types/questforge.ts";
import type { Channel, FocusSnapshot, Post } from "../../../shared/focus.ts";
import type { KnowledgeItem } from "../../../shared/knowledge.ts";
import { storyCopyFor } from "./story-copy.ts";

export const owner = "demo-owner";

// This module is only imported by the guest workspace. Relative times and all
// mutable objects belong to this visit, even when two tabs are open together.
export function demoStory(today: string) {
  const copy = storyCopyFor(getLocale());
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
  const product = copy.product;
  const club = copy.club;
  const prefs = defaultPreferences();
  prefs.tone = "system";
  prefs.guild = copy.guild;
  prefs.projects = [product, club];
  prefs.leader = "cyan";
  prefs.agents = [
    { agentId: "cyan", model: "Codex", icon: "CodeXml", tone: "blue", mentor: "" },
    { agentId: "rei", model: "Claude", icon: "PenTool", tone: "peach", mentor: "cyan" },
    { agentId: "noa", model: "Gemini", icon: "Search", tone: "lilac", mentor: "cyan" },
  ];
  const agents = prefs.agents.map(({ agentId }, i) => {
    const agentCopy = copy.agents[i]!;
    return {
      agentId, displayName: agentCopy.displayName, role: agentCopy.role,
      instructions: "", provider: "generic", status: "active", defaultHandoffState: "ready",
      allowedScopes: ["quests:read", "quests:write", "chat:read", "chat:write", "knowledge:read"],
      dryRunDefault: true, reviewRequired: true, updatedAt: ago(180 + i),
    };
  });
  const state = migrateState({ schemaVersion: 7 } as QuestForgeState, today);
  const task = (title: string, category: string, when: string, duration: number, notes = "") => {
    const { id } = createQuest(state, { kind: "todo", title, category, estimatedMinutes: duration, notes,
      ...(when ? { scheduledDate: today, scheduledTime: when, planningState: "scheduled" } : {}) }, { date: today });
    const q = state.tasks.find(item => item.id === id)!;
    q.createdAt = q.updatedAt = ago(620);
    return q;
  };
  const agent = (n: number) => ({ type: "agent" as const, id: agents[n]!.agentId, label: agents[n]!.displayName });
  const headline = task(copy.tasks.headline.title, product, "09:30", 15, copy.tasks.headline.notes);
  headline.assignee = { ...agent(1), handoffState: "review_required" };
  const invite = task(copy.tasks.invitation.title, club, "11:00", 30, copy.tasks.invitation.notes);
  invite.assignee = { ...agent(2), handoffState: "review_required" };
  const search = task(copy.tasks.shelfSearch.title, product, "14:00", 25, copy.tasks.shelfSearch.notes);
  const feedback = task(copy.tasks.feedback.title, product, "16:30", 45);
  feedback.assignee = { ...agent(0), handoffState: "working" };
  const next = task(copy.tasks.nextBook.title, club, "", 20);
  next.dueDate = addDays(today, 2);
  const headlineChoice = copy.review.headlineChoice;
  const ask = (q: typeof headline, index: number, title: string, reason: string, checkTarget: string, choices?: string[]) => {
    const review = requestHumanReview(state, q.id, {
      dryRun: false, expectedUpdatedAt: q.updatedAt, requestKey: crypto.randomUUID(), title, reason, checkTarget,
      completionCriteria: checkTarget,
      ...(choices ? { form: { kind: "single", requireApproval: true,
        options: choices.map((label, i) => ({ id: String.fromCharCode(65 + i), label })) } } : {}),
    }, { ownerId: owner, requester: agent(index), source: "mcp" }).quest;
    const saved = state.tasks.find(item => item.id === review.id)!;
    saved.createdAt = saved.updatedAt = ago(index === 1 ? 14 : 48);
    return saved;
  };
  const choice = ask(headline, 1, headlineChoice.title, headlineChoice.reason, headlineChoice.checkTarget,
    [...headlineChoice.options]);
  const invitationReview = copy.review.invitation;
  const review = ask(invite, 2, invitationReview.title, invitationReview.reason, invitationReview.checkTarget);
  const room = (name: string, topic: string): Channel => ({
    id: crypto.randomUUID(), name, topic, own: true, shared: false, agents: agents.map(a => a.agentId),
    meeting: null, status: "open", version: 1, createdAt: ago(720), updatedAt: ago(120),
  });
  const main = room(copy.rooms.editorial.name, copy.rooms.editorial.topic);
  const development = room(copy.rooms.development.name, copy.rooms.development.topic);
  const books = room(copy.rooms.bookClub.name, copy.rooms.bookClub.topic);
  const posts: Post[] = [];
  function post(channel: Channel, index: number, minutes: number, content: string, parent?: Post): Post {
    const p: Post = {
      id: crypto.randomUUID(), channel: channel.id, seq: posts.length + 1, parent: parent?.id ?? null,
      author: "agent:" + agents[index]!.agentId, label: agents[index]!.displayName, content, sentAt: ago(minutes),
      file: null, mentions: [], replies: 0, reactions: [],
    };
    if (parent) parent.replies++;
    posts.unshift(p);
    channel.updatedAt = p.sentAt;
    return p;
  }
  post(books, 2, 48, copy.posts.invitationReady);
  post(development, 0, 29, copy.posts.authorSearch);
  const first = post(main, 2, 24, copy.posts.favoritePassages);
  first.reactions = [{ emoji: "👍", count: 1, mine: false }];
  post(main, 0, 21, copy.posts.oneStepLess, first);
  const last = post(main, 1, 14, copy.posts.headlineDrafts);
  last.mentions = ["@owner"];
  last.mentionedMe = true;
  last.mentionRead = false;
  prefs.sources = [{ questId: headline.id, channel: main.id, post: last.id },
    { questId: search.id, channel: development.id }];
  const focus: FocusSnapshot = {
    version: 1, preferences: prefs, channels: [main, development, books], recent: posts,
    unreadMentions: [last], moreMentions: false, activity: [], usage: { count: posts.length, units: posts.length * 2 },
  };
  const decision: KnowledgeItem = {
    id: crypto.randomUUID(), revision: 1, title: copy.knowledge.decision.title,
    content: copy.knowledge.decision.content,
    kind: "decision", scope: "global", projectId: null, questId: null, epistemic: "human_statement",
    status: "active", actor: "human", authoritative: true, updatedAt: ago(840),
    sources: [{ reference: copy.knowledge.decision.source, version: "1", excerpt: "", availability: "reported" }],
    conflicts: [], reason: copy.knowledge.decision.reason,
  };
  const memory: KnowledgeItem[] = [{ ...decision, id: crypto.randomUUID(), title: copy.knowledge.finding.title,
    content: copy.knowledge.finding.content,
    actor: "agent:cyan", kind: "finding", scope: "quest", questId: search.id, updatedAt: ago(28),
    reason: copy.knowledge.finding.reason, epistemic: "agent_observation",
    sources: [{ reference: search.title, version: "1", excerpt: "", availability: "reported" }] }, decision];
  const notes = [{ id: crypto.randomUUID(), title: copy.note.title,
    body: copy.note.body,
    questId: invite.id, archived: false, updatedAt: ago(74) }];
  const events = [choice, review].map((q, i) => ({ id: crypto.randomUUID(), type: "quest.human_request.created",
    taskId: q.id, source: "mcp", at: q.updatedAt, details: { actor: agent(i + 1) } }));
  state.taskEvents = events;
  return { state, focus, agents, memory, notes, projects: [{ id: crypto.randomUUID(), name: product }] };
}
