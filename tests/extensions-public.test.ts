import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/src/index.ts";
import { deliverEvent, retryDeliveries } from "../worker/src/extensions.ts";
import type { KvNamespaceLike, WorkerEnv } from "../worker/src/worker-types.ts";

class MemoryKv implements KvNamespaceLike {
  private readonly values = new Map<string, string>();
  async get<T = unknown>(key: string, type?: "text" | "json"): Promise<T | null> {
    const value = this.values.get(key);
    return value === undefined ? null : (type === "json" ? JSON.parse(value) : value) as T;
  }
  async put(key: string, value: string): Promise<void> { this.values.set(key, String(value)); }
  async delete(key: string): Promise<void> { this.values.delete(key); }
  async list({ prefix = "" }: { prefix?: string } = {}) {
    return { keys: [...this.values.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })) };
  }
}
const token = "extensions-dev";
function fixture(): { kv: MemoryKv; env: WorkerEnv } {
  const kv = new MemoryKv();
  return { kv, env: { QUESTFORGE_KV: kv, DEV_BEARER_TOKEN: token } };
}
function rest(env: WorkerEnv, uid: string | null, path: string, method = "GET", body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (uid) headers.authorization = "Bearer " + token;
  return worker.fetch(
    new Request("https://app.guilduo.test" + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    uid ? { ...env, DEV_USER_ID: uid } : env,
    { waitUntil(promise) { void promise.catch(() => {}); } },
  );
}

test("extension REST requires auth, isolates dev UIDs, hides secrets, and validates arrays", async () => {
  const { env } = fixture();
  const unauth = [
    ["GET", "/v1/webhooks"], ["POST", "/v1/webhooks", { url: "https://a.hooks.test/in", events: ["quest.created"] }],
    ["DELETE", "/v1/webhooks/wh_missing"], ["GET", "/v1/plugins"], ["POST", "/v1/plugins", {}],
    ["POST", "/v1/plugins/validate", []], ["DELETE", "/v1/plugins/missing"],
  ] as const;
  for (const [method, path, body] of unauth) assert.equal((await rest(env, null, path, method, body)).status, 401);

  for (const invalid of [
    { manifestVersion: "0.1", id: "bad-array", name: "Bad", permissions: [42], events: [null] },
    [],
  ]) {
    const response = await rest(env, "owner-a", "/v1/plugins/validate", "POST", invalid);
    assert.equal(response.status, 200);
    const result = await response.json() as { valid: boolean; errors: string[] };
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
  }

  const hookResponse = await rest(env, "owner-a", "/v1/webhooks", "POST", { url: "https://a.hooks.test/in", events: ["quest.created"] });
  assert.equal(hookResponse.status, 201);
  const hook = (await hookResponse.json() as { webhook: { id: string; secret: string } }).webhook;
  assert.match(hook.secret, /^whsec_/);
  const listedResponse = await rest(env, "owner-a", "/v1/webhooks");
  assert.equal(listedResponse.status, 200);
  const listedText = await listedResponse.text();
  const listed = JSON.parse(listedText) as { webhooks: Array<Record<string, unknown>> };
  assert.equal(listed.webhooks.length, 1);
  assert.equal("secret" in listed.webhooks[0]!, false);
  assert.doesNotMatch(listedText, new RegExp(hook.secret));
  assert.deepEqual((await (await rest(env, "owner-b", "/v1/webhooks")).json() as { webhooks: unknown[] }).webhooks, []);
  assert.equal((await rest(env, "owner-b", "/v1/webhooks/" + hook.id, "DELETE")).status, 204);
  assert.equal(((await (await rest(env, "owner-a", "/v1/webhooks")).json()) as { webhooks: unknown[] }).webhooks.length, 1);
  assert.equal((await rest(env, "owner-a", "/v1/webhooks/" + hook.id, "DELETE")).status, 204);
  assert.deepEqual(((await (await rest(env, "owner-a", "/v1/webhooks")).json()) as { webhooks: unknown[] }).webhooks, []);

  const manifest = { manifestVersion: "0.1", id: "shared-plugin", name: "Shared", permissions: ["quests:read"], events: ["quest.created"], uiSlots: [] };
  for (const uid of ["owner-a", "owner-b"]) assert.equal((await rest(env, uid, "/v1/plugins", "POST", manifest)).status, 201);
  const plugins = async (uid: string) => ((await (await rest(env, uid, "/v1/plugins")).json()) as { plugins: unknown[] }).plugins;
  assert.equal((await plugins("owner-a")).length, 1);
  assert.equal((await plugins("owner-b")).length, 1);
  assert.equal((await rest(env, "owner-b", "/v1/plugins/shared-plugin", "DELETE")).status, 204);
  assert.deepEqual(await plugins("owner-b"), []);
  assert.equal((await plugins("owner-a")).length, 1);
  assert.equal((await rest(env, "owner-a", "/v1/plugins/shared-plugin", "DELETE")).status, 204);
  assert.deepEqual(await plugins("owner-a"), []);
});

test("webhook retry delivers only the failed hook and never leaves reserved test hosts", async () => {
  const { env, kv } = fixture();
  const create = async (url: string) => {
    const response = await rest(env, "owner-a", "/v1/webhooks", "POST", { url, events: ["quest.created"] });
    assert.equal(response.status, 201);
    return (await response.json() as { webhook: { id: string } }).webhook.id;
  };
  const good = await create("https://good.hooks.test/ok");
  const bad = await create("https://bad.hooks.test/fail");
  const calls: string[] = [];
  let badDown = true;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.protocol, "https:");
    assert.ok(url.hostname.endsWith(".test"), "only reserved .test hosts are allowed");
    calls.push(url.href);
    if (url.hostname === "bad.hooks.test" && badDown) return new Response("down", { status: 503 });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const first = await deliverEvent(env, "owner-a", { id: "evt-1", type: "quest.created" });
    assert.deepEqual(Object.fromEntries(first.map((item) => [item.webhookId, item.ok])), { [good]: true, [bad]: false });
    assert.deepEqual(calls.sort(), ["https://bad.hooks.test/fail", "https://good.hooks.test/ok"]);
    const pending = (await kv.list({ prefix: "delivery:owner-a:" })).keys;
    assert.equal(pending.length, 1);
    const record = await kv.get<Record<string, unknown>>(pending[0]!.name, "json");
    assert.ok(record);
    await kv.put(pending[0]!.name, JSON.stringify({ ...record, nextAttemptAt: 0 }));
    badDown = false;
    calls.length = 0;
    await retryDeliveries(env);
    assert.deepEqual(calls, ["https://bad.hooks.test/fail"]);
    assert.equal((await kv.list({ prefix: "delivery:owner-a:" })).keys.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
