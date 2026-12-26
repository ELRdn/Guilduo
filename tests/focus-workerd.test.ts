import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { Miniflare, Response as WorkerResponse, type Request as WorkerRequest } from "miniflare";
import { SqliteD1Database } from "./test-helpers.ts";
import { createAgent, linkAgentConnection } from "../worker/src/agent-store.ts";
import { getOAuthRecordStore } from "../worker/src/oauth-record-store.ts";
import { sha256 } from "../worker/src/security.ts";
import { defaultPreferences, type FocusSnapshot, type Messages } from "../shared/focus.ts";
import type { WorkerEnv } from "../worker/src/worker-types.ts";

test("Focus on workerd and local D1 uses the real Worker, browser JWT checks, scoped MCP, D1 batches, and no public traffic", async (t) => {
  const { outputFiles } = await build({
    entryPoints: ["worker/src/index.ts"],
    platform: "browser",
    format: "esm",
    target: "es2022",
    bundle: true,
    write: false,
    external: ["node:async_hooks"],
  });
  let external = 0,
    identityChecks = 0;
  const uid = "workerd-focus-owner",
    origin = "https://app.guilduo.com",
    mcp = "https://mcp.guilduo.com";
  const jwt = "synthetic.focus.jwt",
    accessToken = "private-local-access-" + crypto.randomUUID();
  const runtime = new Miniflare({
    modules: true,
    script: outputFiles[0]!.text,
    compatibilityDate: "2026-08-06",
    compatibilityFlags: ["nodejs_compat"],
    host: "127.0.0.1",
    port: 0,
    cf: false,
    d1Databases: ["QUESTFORGE_DB"],
    bindings: {
      APPWRITE_ENDPOINT: "https://identity.fixture.test/v1",
      APPWRITE_PROJECT_ID: "test",
      ALLOWED_ORIGINS: origin,
      WEB_API_ENABLED: "true",
      WEB_APP_URL: origin,
      MCP_ALLOWED_ORIGINS: mcp,
      KNOWLEDGE_ENABLED: "true",
      KNOWLEDGE_AUDIENCE: "all",
    },
    outboundService: async (req: WorkerRequest) => {
      if (req.url === "https://identity.fixture.test/v1/account" && req.headers.get("x-appwrite-jwt") === jwt) {
        identityChecks++;
        return WorkerResponse.json({ $id: uid, email: "operator@example.test" });
      }
      external++;
      return new WorkerResponse("No public requests", { status: 502 });
    },
  });
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("QUESTFORGE_DB");
  const schema = new SqliteD1Database();
  try {
    const rows = schema.raw
      .prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
      .all() as { sql: string }[];
    await db.batch(rows.map((r) => db.prepare(r.sql)));
  } finally {
    schema.close();
  }
  const env = { QUESTFORGE_DB: db } as unknown as WorkerEnv;
  const clientId = "test-editor",
    agentId = "tester",
    scopes = ["agents:read", "chat:read", "chat:write"];
  await createAgent(env, uid, { agentId, displayName: "Test", allowedScopes: scopes });
  const grant = {
    uid,
    scopes,
    clientId,
    clientName: "Test",
    firstConnectedAt: new Date().toISOString(),
    lastUsedAt: "",
    revokedAt: "",
  };
  await linkAgentConnection(env, uid, agentId, { scopes, clientId, clientName: grant.clientName });
  const storage = getOAuthRecordStore(env);
  await storage.put("user-client:" + uid + ":" + clientId, JSON.stringify(grant));
  await storage.put(
    "access:" + (await sha256(accessToken)),
    JSON.stringify({ ...grant, expiresAt: Date.now() + 60000 }),
  );
  const web = (path = "", method = "GET", body?: unknown) =>
    runtime.dispatchFetch(origin + "/v1/focus" + path, {
      method,
      headers: { authorization: "Bearer " + jwt, origin, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const ok = async <T>(r: ReturnType<typeof web>) => {
    const response = await r,
      body = await response.text();
    assert.equal(response.status, 200, body.slice(0, 240));
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return JSON.parse(body) as T;
  };
  const before = await ok<FocusSnapshot>(web());
  assert.equal(before.version, 0);
  const setup = { requestId: crypto.randomUUID(), names: ["Plan", "Review"], version: 0, budget: 2 };
  await ok(web("/setup", "POST", setup));
  const channel = crypto.randomUUID();
  await ok(web("/channels", "POST", { requestId: channel, name: "Main", topic: "", shared: false, agents: [agentId] }));
  const msg = {
    channel,
    requestId: crypto.randomUUID(),
    mentions: [agentId],
    content: "Check",
    file: { name: "data.txt", type: "text/plain", data: btoa("local-data") },
  };
  const receipt = await ok<{ id: string }>(web("/messages", "POST", msg));
  await ok(web("/files/" + receipt.id));
  const send = async () =>
    ok<{ result: { isError?: boolean; structuredContent?: { id: string } } }>(
      runtime.dispatchFetch(mcp + "/mcp", {
        method: "POST",
        headers: { authorization: "Bearer " + accessToken, origin, "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "post_guild_message",
            arguments: {
              channel,
              requestId: crypto.randomUUID(),
              content: "Result",
              parent: receipt.id,
              mentions: ["@owner"],
            },
          },
        }),
      }),
    );
  const results = await Promise.all([send(), send()]);
  assert.equal(results.filter((r) => r.result.isError).length, 1);
  const thread = await ok<Messages>(web("/history", "POST", { channel, parent: receipt.id }));
  assert.equal(thread.parent?.replies, 1);
  assert.equal(thread.messages[0]?.author, "agent:" + agentId);
  const after = await ok<FocusSnapshot>(web());
  assert.equal(after.unreadMentions.length, 1);
  await ok(web("/mentions", "PUT", { message: after.unreadMentions[0]!.id, read: true }));
  assert.equal((await ok<FocusSnapshot>(web())).unreadMentions.length, 0);
  assert.equal(after.usage.units, 2);
  assert.equal(after.channels.length, 3);
  const routed = await ok<FocusSnapshot>(
    runtime.dispatchFetch(origin + "/api/v1/focus", {
      headers: { authorization: "Bearer " + jwt, "sec-fetch-site": "same-origin" },
    }),
  );
  assert.equal(routed.recent.length, 2);
  assert.equal(routed.recent[0]?.author, "agent:" + agentId);
  const p = defaultPreferences();
  p.controls.paused = true;
  const pause = () => web("/preferences", "PUT", { version: 1, preferences: p });
  assert.deepEqual((await Promise.all([pause(), pause()])).map((r) => r.status).sort(), [200, 409]);
  assert.ok((await ok<FocusSnapshot>(web())).preferences.controls.paused);
  assert.ok(identityChecks >= 8);
  assert.equal(external, 0);
});
