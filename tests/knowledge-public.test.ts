import test from "node:test";
import assert from "node:assert/strict";
import { SqliteD1Database, hasErrorCode } from "./test-helpers.ts";
import { getKnowledgeSettings, searchKnowledge, setKnowledgeSettings, type KnowledgeIdentity } from "../worker/src/knowledge-store.ts";
import { createAgent, linkAgentConnection } from "../worker/src/agent-store.ts";
import worker from "../worker/src/index.ts";
import type { WorkerEnv } from "../worker/src/worker-types.ts";
import type { NoteShareState } from "../shared/knowledge.ts";
import type { NoteRecord } from "../shared/productivity.ts";

test("public note sharing keeps identical note IDs, archives, and approvals separate per user", async (t) => {
  const db = new SqliteD1Database();
  t.after(() => db.close());
  const bearer = "public-note-share";
  const env: WorkerEnv = {
    QUESTFORGE_DB: db, DEV_BEARER_TOKEN: bearer,
    KNOWLEDGE_ENABLED: "true", KNOWLEDGE_AUDIENCE: "all",
  };
  const first = "user-a", second = "user-b", noteId = "shared-memo";
  const firstVersion = "2026-01-01T00:00:00.000Z", secondVersion = "2026-01-02T00:00:00.000Z";
  const seedNote = (uid: string, body: string, updatedAt: string) =>
    db.raw.prepare("INSERT INTO productivity_workspaces(uid,revision,value_json,updated_at) VALUES(?,1,?,?)").run(
      uid,
      JSON.stringify({
        notes: [{ id: noteId, title: uid, body, questId: "", archived: false, updatedAt }],
        entries: [], preferences: { timeSource: "native", timezone: "", updatedAt: "" }, receipts: {},
      }),
      updatedAt,
    );
  seedNote(first, "Alpha visible. Private A.", firstVersion);
  seedNote(second, "Beta visible. Private B.", secondVersion);
  const rest = (uid: string, path: string, method = "GET", body?: unknown) =>
    worker.fetch(new Request("http://localhost/v1" + path, {
      method,
      headers: { authorization: "Bearer " + bearer, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), { ...env, DEV_USER_ID: uid }, { waitUntil() {} });
  const sharePath = "/knowledge/note-shares/" + noteId;
  const publish = (uid: string, requestId: string, sourceVersion: string, content: string, expectedRevision = 0) =>
    rest(uid, sharePath, "PUT", { requestId, expectedRevision, sourceVersion, title: uid, content, kind: "note", scope: "global" });

  const firstRes = await publish(first, "share-a", firstVersion, "Alpha visible.");
  assert.equal(firstRes.status, 200);
  const sharedA = await firstRes.json() as NoteShareState;
  assert.equal(sharedA.revision, 1);
  assert.equal(sharedA.knowledge?.content, "Alpha visible.");
  assert.equal(sharedA.sourceVersion, firstVersion);
  const secondRes = await publish(second, "share-b", secondVersion, "Beta visible.");
  assert.equal(secondRes.status, 200);
  const sharedB = await secondRes.json() as NoteShareState;
  assert.equal(sharedB.revision, 1);
  assert.equal(sharedB.knowledge?.content, "Beta visible.");
  assert.notEqual(sharedB.knowledge?.id, sharedA.knowledge?.id);

  const editRes = await rest(first, "/productivity/notes/" + noteId, "PATCH", {
    operationId: "edit-a", expectedUpdatedAt: firstVersion, body: "Alpha visible. Alpha revised. Private A.",
  });
  assert.equal(editRes.status, 200);
  const latestA = (await editRes.json() as { note: NoteRecord }).note;
  const updateRes = await publish(first, "update-share-a", latestA.updatedAt, "Alpha revised.", 1);
  assert.equal(updateRes.status, 200);
  const updatedA = await updateRes.json() as NoteShareState;
  assert.equal(updatedA.revision, 2);
  assert.equal(updatedA.knowledge?.id, sharedA.knowledge?.id);
  assert.equal(updatedA.knowledge?.content, "Alpha revised.");
  assert.equal(((await (await rest(second, sharePath)).json()) as NoteShareState).knowledge?.content, "Beta visible.");

  const scopes = ["knowledge:read"];
  for (const uid of [first, second]) {
    await createAgent(env, uid, { agentId: "reader", displayName: "Reader", allowedScopes: scopes });
    await linkAgentConnection(env, uid, "reader", { clientId: "shared-client", clientName: "Shared", scopes });
  }
  await setKnowledgeSettings(env, first, {
    expectedRevision: 0, enabled: true, agentIds: ["reader"], grants: [{ clientId: "shared-client", agentId: "reader" }],
  });
  assert.deepEqual(await getKnowledgeSettings(env, second), { revision: 0, enabled: false, agentIds: [], grants: [] });
  const reader = (uid: string): KnowledgeIdentity => ({
    uid, email: "", authType: "oauth", scopes, clientId: "shared-client",
    agent: { agentId: "reader", status: "active" }, agentConnection: { revokedAt: null },
  });
  assert.equal((await searchKnowledge(env, reader(first), { query: "Alpha revised" })).items[0]?.content, "Alpha revised.");
  await assert.rejects(searchKnowledge(env, reader(second), { query: "Beta" }), e => hasErrorCode(e, "knowledge_not_shared"));

  const archiveRes = await rest(first, "/productivity/notes/" + noteId, "PATCH", {
    operationId: "archive-a", expectedUpdatedAt: latestA.updatedAt, archived: true,
  });
  assert.equal(archiveRes.status, 200);
  const revokedA = await (await rest(first, sharePath)).json() as NoteShareState;
  assert.equal(revokedA.knowledge, null);
  assert.equal(revokedA.revision, 3);
  assert.equal((await searchKnowledge(env, reader(first), { query: "Alpha revised" })).items.length, 0);

  const remainingB = await (await rest(second, sharePath)).json() as NoteShareState;
  assert.equal(remainingB.revision, 1);
  assert.equal(remainingB.knowledge?.content, "Beta visible.");
  const notesB = await (await rest(second, "/productivity/notes")).json() as { items: NoteRecord[] };
  assert.equal(notesB.items[0]?.id, noteId);
  assert.equal(notesB.items[0]?.body, "Beta visible. Private B.");
  assert.equal(notesB.items[0]?.archived, false);
});
