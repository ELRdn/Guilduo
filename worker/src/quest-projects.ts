import { DomainError, migrateState } from "../../server/questforge-domain.ts";
import type { Quest, QuestForgeState } from "../../types/questforge.ts";
import type { AgentRecord } from "./agent-store.ts";
import type { JsonRecord } from "./worker-types.ts";

// A restricted agent works on the selected Quest categories only. Whole-workspace
// tools, unrestricted REST exports and external integrations cannot be filtered
// after the fact, so they are unavailable through a restricted connection.
const allowed = new Set([
  "get_current_agent_context",
  "get_agent_link",
  "list_registered_agents",
  "list_today_quests",
  "list_quests",
  "get_quest",
  "get_quest_tree",
  "list_agent_handoffs",
  "list_human_requests",
  "create_quest",
  "update_quest",
  "batch_update_quests",
  "transition_quest_handoff",
  "propose_quest_slot",
  "request_human_review",
  "advance_quest_relay",
  "list_guild_channels",
  "read_guild_messages",
  "post_guild_message",
  "react_to_guild_message",
]);
export const limitedScopes = new Set(["quests:read", "quests:write", "agents:read", "chat:read", "chat:write"]);
export function denyProject(): never {
  throw new DomainError(
    403,
    "quest_project_restricted",
    "This connection is limited to selected Quest projects. Use a dedicated MCP link.",
  );
}
export type ProjectCommand = { ids: string[]; projects: string[] };
export function projectCommand(agent: AgentRecord, name: string, args: JsonRecord): ProjectCommand | undefined {
  const projects = agent.questProjects;
  if (!projects?.length) return;
  if (!allowed.has(name)) return denyProject();
  const patch = (name === "batch_update_quests" ? (args.patch ?? {}) : args) as JsonRecord;
  if (
    (name === "create_quest" || Object.hasOwn(patch, "category")) &&
    !projects.includes(String(patch.category ?? "").trim())
  )
    return denyProject();
  // A scoped agent cannot reassign, close, or create an external link.
  for (const k of ["assignee", "handoff", "lifecycleState", "externalLinks"])
    if (Object.hasOwn(patch, k)) return denyProject();
  const ids = [
    args.questId,
    args.sourceQuestId,
    patch.parentQuestId,
    ...(Array.isArray(args.questIds) ? args.questIds : []),
    ...(Array.isArray(patch.dependencyIds) ? patch.dependencyIds : []),
  ].filter((v): v is string => typeof v === "string" && !!v);
  return { ids, projects };
}
function visible(tasks: Quest[], projects: string[]) {
  const ordinary = new Set(
    tasks.filter((q) => projects.includes(q.category) && !q.humanRequest && q.kind !== "reward").map((q) => q.id),
  );
  return new Set(
    tasks
      .filter(
        (q) =>
          ordinary.has(q.id) ||
          (q.humanRequest && projects.includes(q.category) && ordinary.has(q.humanRequest.sourceQuestId)),
      )
      .map((q) => q.id),
  );
}
export function projectView(state: QuestForgeState, command?: ProjectCommand) {
  if (!command) return state;
  const ids = visible(state.tasks, command.projects);
  if (command.ids.some((id) => !ids.has(id))) return denyProject();
  // Never persist the projection. In particular, omit out-of-scope tree links
  // and the owner's private drafts even when the underlying source is visible.
  const view = structuredClone(state);
  delete view.privateReviewDrafts;
  view.tasks = view.tasks.filter((q) => ids.has(q.id));
  for (const q of view.tasks) {
    if (!ids.has(q.parentQuestId)) q.parentQuestId = "";
    q.dependencyIds = (q.dependencyIds ?? []).filter((id) => ids.has(id));
    for (const leg of q.relay?.legs ?? [])
      if (leg.reviewQuestId && !ids.has(leg.reviewQuestId)) delete leg.reviewQuestId;
  }
  return view;
}
export function checkProjectWrite(state: QuestForgeState, command?: ProjectCommand) {
  if (!command) return;
  // Domain mutations normalize every stored Quest before applying an edit.
  // Compare both snapshots at that same normalization boundary.
  migrateState(state);
  const ids = visible(state.tasks, command.projects);
  if (command.ids.some((id) => !ids.has(id))) return denyProject();
  // Evaluate against the CAS attempt, including retries. Fail before running a
  // mutation if a task is linked to any inaccessible workflow.
  for (const task of state.tasks) {
    if (!command.ids.includes(task.id)) continue;
    if (
      (task.parentQuestId && !ids.has(task.parentQuestId)) ||
      task.dependencyIds?.some((id) => !ids.has(id)) ||
      task.relay?.legs.some((l) => l.reviewQuestId && !ids.has(l.reviewQuestId))
    )
      return denyProject();
  }
  const before = new Map(state.tasks.map((q) => [q.id, JSON.stringify(q)]));
  return () => {
    const remaining = visible(state.tasks, command.projects);
    for (const q of state.tasks) {
      const old = before.get(q.id);
      if (old !== JSON.stringify(q) && (!remaining.has(q.id) || (old !== undefined && !ids.has(q.id))))
        return denyProject();
      before.delete(q.id);
    }
    if (before.size) return denyProject();
  };
}
