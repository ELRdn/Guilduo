import { DomainError } from "../../server/questforge-domain.ts";
import type { MemoryRef, MemoryRefInput } from "../../shared/focus.ts";
import {
  authorizeKnowledge,
  captureKnowledge,
  knowledgeDb,
  readKnowledge,
  type KnowledgeIdentity,
} from "./knowledge-store.ts";
import type { WorkerEnv } from "./worker-types.ts";

const unavailable = (): never => {
  throw new DomainError(404, "memory_ref_unavailable", "Reference unavailable.");
};
const conflict = (): never => {
  throw new DomainError(409, "knowledge_conflict", "Compare the latest revision before saving.");
};
const columns =
  "id,kind,base_revision AS baseRevision,version,name,content,merged_revision AS mergedRevision,changed_at AS changedAt";

export async function focusMemory(env: WorkerEnv, identity: KnowledgeIdentity, input: MemoryRefInput) {
  if (identity.authType === "oauth") return unavailable();
  await authorizeKnowledge(env, identity, input.action !== "list");
  const db = knowledgeDb(env),
    uid = identity.uid,
    id = input.knowledgeId,
    at = new Date().toISOString();
  const current = await readKnowledge(env, uid, id);
  if (current.origin === "private_note" || current.kind === "note") return unavailable();
  if (input.action === "list") {
    // Never use the shared search or embedding index to store private drafts.
    const rows = await db
      .prepare(
        `SELECT ${columns} FROM focus_memory_refs
      WHERE uid=? AND knowledge_id=? ORDER BY changed_at DESC,id`,
      )
      .bind(uid, id)
      .all<MemoryRef>();
    return { refs: rows.results ?? [] };
  }
  const key = [uid, id, input.refId];
  if (input.action === "merge") {
    // The branch and the underlying knowledge are both guarded inside captureKnowledge's D1 batch.
    // Keep source references and scope intact. The proposed text becomes visible only upon merge.
    const item = await captureKnowledge(
      env,
      identity,
      {
        requestId: input.requestId,
        knowledgeId: id,
        expectedRevision: input.expectedRevision,
        title: current.title,
        content: input.content,
        kind: current.kind,
        scope: current.scope,
        ...(current.projectId ? { projectId: current.projectId } : {}),
        ...(current.questId ? { questId: current.questId } : {}),
        epistemic: "human_statement",
        sources: current.sources,
        reason: input.reason,
        change: "explicit",
      },
      undefined,
      { id: input.refId, version: input.version },
    );
    return { knowledge: item.knowledge, replayed: item.replayed, savedRevision: item.savedRevision };
  }
  if (input.action === "remove") {
    const result = await db
      .prepare("DELETE FROM focus_memory_refs WHERE uid=? AND knowledge_id=? AND id=? AND version=?")
      .bind(...key, input.version)
      .run();
    if (!result.meta?.changes) return conflict();
    return { removed: input.refId };
  }
  const ref = () =>
    db
      .prepare(`SELECT ${columns} FROM focus_memory_refs WHERE uid=? AND knowledge_id=? AND id=?`)
      .bind(...key)
      .first<MemoryRef>();
  if (input.action === "create") {
    if ((input.kind === "pin" && input.content !== undefined) || (input.kind === "branch" && !input.content))
      throw new DomainError(400, "invalid_focus_input", "Check branch content.");
    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO focus_memory_refs(uid,knowledge_id,id,base_revision,name,kind,content,changed_at)
      SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM knowledge_revisions WHERE uid=? AND knowledge_id=? AND revision=?)
      AND (SELECT count(*) FROM focus_memory_refs WHERE uid=? AND knowledge_id=?)<40`,
      )
      .bind(
        ...key,
        input.baseRevision,
        input.name,
        input.kind,
        input.content ?? "",
        at,
        uid,
        id,
        input.baseRevision,
        uid,
        id,
      )
      .run();
    if (!result.meta?.changes) {
      const old = await ref();
      if (
        !old ||
        old.kind !== input.kind ||
        old.name !== input.name ||
        old.baseRevision !== input.baseRevision ||
        old.content !== (input.content ?? "")
      )
        return conflict();
    }
  } else {
    const result = await db
      .prepare(
        `UPDATE focus_memory_refs SET content=?,version=version+1,changed_at=?
      WHERE uid=? AND knowledge_id=? AND id=? AND version=? AND kind='branch' AND merged_revision IS NULL`,
      )
      .bind(input.content, at, ...key, input.version)
      .run();
    if (!result.meta?.changes) return conflict();
  }
  return { ref: (await ref()) ?? unavailable() };
}
