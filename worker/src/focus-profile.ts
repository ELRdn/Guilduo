import { DomainError, characterState, getQuest, patchQuest } from "../../server/questforge-domain.ts";
import { companionInput, type SuggestionInput, type Suggestion } from "../../shared/focus.ts";
import { isRecurringQuest } from "../../shared/quest-schedule.ts";
import type { QuestForgeState } from "../../types/questforge.ts";
import { getAgentAccessMap, listAgents, listAllAgentConnections } from "./agent-store.ts";
import { getAuthorizedClient } from "./oauth.ts";
import { sha256 } from "./security.ts";
import type { WorkerEnv } from "./worker-types.ts";

const stale = (): never => {
  throw new DomainError(409, "focus_changed", "Read the current record before applying the change.");
};
export async function companion(
  state: QuestForgeState,
  input?: Record<string, unknown>,
): Promise<Record<string, string>> {
  const c = characterState(state);
  const snapshot = async () => {
    const fields = { name: c.name, role: c.role, personality: c.personality, variant: c.variant };
    return { ...fields, expected: await sha256(JSON.stringify(fields)) };
  };
  const previous = await snapshot();
  if (!input) return previous;
  const parsed = companionInput.safeParse(input);
  if (!parsed.success)
    throw new DomainError(400, "invalid_focus_input", "Check the companion's name, role, style and personality.");
  if (input.expected !== previous.expected) stale();
  // Keep experience, inventory, HP, MP, achievements and the Agent registry untouched.
  const { name, role, variant, personality } = parsed.data;
  if (role !== previous.role) state.character.className = role[0]!.toUpperCase() + role.slice(1);
  Object.assign(state.character, { name, role, variant, personality });
  return companion(state);
}

const editable = (scopes: unknown) =>
  Array.isArray(scopes) && scopes.includes("quests:read") && scopes.includes("quests:write");

// This is a deterministic workload comparison. No model, credits or external
// service is invoked. It is also re-evaluated inside each Appwrite CAS attempt.
export async function suggestAssignee(env: WorkerEnv, uid: string, state: QuestForgeState, input: SuggestionInput) {
  const q = getQuest(state, input.questId).quest;
  if (
    q.updatedAt !== input.expectedUpdatedAt ||
    q.humanRequest ||
    q.kind === "reward" ||
    q.done ||
    q.archivedAt ||
    q.lifecycleState === "archived" ||
    q.assignee.type !== "self" ||
    q.relay ||
    isRecurringQuest(q)
  )
    return stale();
  if (new Set(input.candidates).size !== input.candidates.length)
    throw new DomainError(400, "invalid_focus_input", "Choose each candidate once.");
  const [agents, links] = await Promise.all([
    listAgents(env, uid, { includeArchived: true }),
    listAllAgentConnections(env, uid),
  ]);
  const matches = agents.filter(
    (a) =>
      a.status === "active" &&
      input.candidates.includes(a.agentId) &&
      editable(a.allowedScopes) &&
      (!a.questProjects?.length || a.questProjects.includes(q.category)),
  );
  const access = await getAgentAccessMap(env, uid, matches);
  const assigned = state.tasks.filter(
    (t) =>
      !t.humanRequest &&
      t.kind !== "reward" &&
      !t.archivedAt &&
      !t.done &&
      t.lifecycleState !== "archived" &&
      t.assignee?.type === "agent",
  );
  const choices = [];
  for (const a of matches) {
    if (!access.get(a.agentId)?.planAllowed) continue;
    for (const l of links) {
      const ids = l.allowedAgentIds?.length ? l.allowedAgentIds : [l.agentId];
      if (
        l.revokedAt ||
        !ids.includes(a.agentId) ||
        !editable(l.scopes) ||
        (ids.length > 1 && agents.some((b) => ids.includes(b.agentId) && b.questProjects?.length))
      )
        continue;
      const grant = await getAuthorizedClient(env, uid, l.clientId);
      if (!editable(grant?.scopes)) continue;
      choices.push({
        agentId: a.agentId,
        displayName: a.displayName,
        openCount: assigned.filter((t) => t.assignee.id === a.agentId).length,
        revision: a.revision,
        link: l.clientId,
      });
      break;
    }
  }
  choices.sort(
    (a, b) => a.openCount - b.openCount || input.candidates.indexOf(a.agentId) - input.candidates.indexOf(b.agentId),
  );
  const best = choices[0];
  if (!best) throw new DomainError(409, "no_available_agent", "Check authorized connections and Quest permissions.");
  const expected = await sha256(JSON.stringify([q.id, q.updatedAt, input.candidates, choices]));
  const suggestion: Suggestion = {
    agentId: best.agentId,
    displayName: best.displayName,
    openCount: best.openCount,
    expected,
  };
  if (input.action === "preview") return { suggestion };
  if (input.expected !== expected || input.agentId !== best.agentId) return stale();
  return patchQuest(
    state,
    q.id,
    { assignee: { type: "agent", id: best.agentId, label: best.displayName, handoffState: "ready" } },
    { source: "api", returnEvent: true },
  );
}
