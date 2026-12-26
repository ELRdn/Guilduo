import worker from "../worker/src/index.ts";
import { ALL_SCOPES, sha256 } from "../worker/src/security.ts";
import { getOAuthRecordStore } from "../worker/src/oauth-record-store.ts";
import { createAgent, linkAgentConnection } from "../worker/src/agent-store.ts";
import { readState, writeState } from "../worker/src/appwrite-store.ts";
import { setKnowledgeSettings } from "../worker/src/knowledge-store.ts";
import { migrateState } from "../server/questforge-domain.ts";
import type { WorkerEnv } from "../worker/src/worker-types.ts";
import { SqliteD1Database, asQuestForgeState } from "./test-helpers.ts";

const WEB_ORIGIN = "https://app.guilduo.com";
const MCP_ORIGIN = "https://mcp.guilduo.com";

export async function focusFixture(registered = true) {
  const uid = `focus-owner-${crypto.randomUUID()}`;
  const agentId = "focus-agent";
  const clientId = "focus-client";
  const humanToken = `focus-web-${crypto.randomUUID()}`;
  const accessToken = `focus-access-${crypto.randomUUID()}`;
  const db = new SqliteD1Database();
  const env: WorkerEnv = {
    QUESTFORGE_DB: db,
    DEV_BEARER_TOKEN: humanToken,
    DEV_USER_ID: uid,
    ALLOWED_ORIGINS: WEB_ORIGIN,
    MCP_ALLOWED_ORIGINS: MCP_ORIGIN,
    KNOWLEDGE_ENABLED: "true",
    KNOWLEDGE_AUDIENCE: "all",
  };
  const context = {
    waitUntil(promise: Promise<unknown>): void {
      promise.catch(() => {});
    },
  };

  const state = migrateState(asQuestForgeState({ schemaVersion: 7 }));
  const previous = await readState(env, uid);
  await writeState(env, uid, { state, schemaVersion: 7, clientUpdatedAt: new Date().toISOString() }, previous.etag);

  const scopes = [...ALL_SCOPES];
  const agentScopes = scopes.filter((scope) => scope !== "agents:write");
  if (registered)
    await createAgent(env, uid, {
      agentId,
      displayName: "Focus Agent",
      allowedScopes: agentScopes,
    });
  if (registered)
    await linkAgentConnection(env, uid, agentId, {
      clientId,
      clientName: "Guilduo Focus Fixture",
      scopes,
    });

  const grant = {
    uid,
    email: "focus@example.test",
    clientId,
    clientName: "Guilduo Focus Fixture",
    scopes,
    firstConnectedAt: new Date().toISOString(),
    lastUsedAt: "",
    revokedAt: "",
  };
  const oauthStore = getOAuthRecordStore(env);
  if (registered) await oauthStore.put(`user-client:${uid}:${clientId}`, JSON.stringify(grant));
  if (registered)
    await oauthStore.put(
      `access:${await sha256(accessToken)}`,
      JSON.stringify({ ...grant, expiresAt: Date.now() + 60 * 60 * 1000 }),
    );

  if (registered)
    await setKnowledgeSettings(env, uid, {
      expectedRevision: 0,
      enabled: true,
      agentIds: [agentId],
      grants: [{ clientId, agentId }],
    });

  function web(path: string, method = "GET", body?: unknown): Promise<Response> {
    const request = new Request(`${WEB_ORIGIN}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${humanToken}`,
        origin: WEB_ORIGIN,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return worker.fetch(request, env, context);
  }

  function mcp(name: string, args: Record<string, unknown>): Promise<Response> {
    const request = new Request(`${MCP_ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        origin: WEB_ORIGIN,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: crypto.randomUUID(),
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    return worker.fetch(request, env, context);
  }

  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    db.close();
  }

  const oauthWeb = (path: string) =>
    worker.fetch(
      new Request(WEB_ORIGIN + path, {
        headers: {
          authorization: "Bearer " + accessToken,
          origin: WEB_ORIGIN,
        },
      }),
      env,
      context,
    );
  return { env, uid, agentId, clientId, db, web, mcp, oauthWeb, close };
}
