import test from "node:test";
import assert from "node:assert/strict";
import { focusFixture } from "./focus-fixture.ts";
import { defaultPreferences, type FocusSnapshot, type Messages } from "../shared/focus.ts";
import worker from "../worker/src/index.ts";
import { createAgent, relinkAgentConnection } from "../worker/src/agent-store.ts";

type Fixture = Awaited<ReturnType<typeof focusFixture>>;
async function ok<T>(r: Promise<Response>, status = 200): Promise<T> {
  const response = await r,
    text = await response.text();
  assert.equal(response.status, status, text.slice(0, 300));
  if (status === 200) assert.match(response.headers.get("cache-control") || "", /no-store/);
  return JSON.parse(text);
}
const snap = (f: Fixture) => ok<FocusSnapshot>(f.web("/v1/focus"));
async function room(f: Fixture, opts: Record<string, unknown> = {}) {
  const id = crypto.randomUUID();
  const result = await ok<{ channel: { id: string } }>(
    f.web("/v1/focus/channels", "POST", {
      requestId: id,
      name: "設計",
      topic: "画面",
      agents: [f.agentId],
      shared: false,
      ...opts,
    }),
  );
  assert.equal(result.channel.id, id);
  return id;
}
const message = (channel: string, content: string, extra: Record<string, unknown> = {}) => ({
  channel,
  content,
  requestId: crypto.randomUUID(),
  ...extra,
});
const send = (f: Fixture, input: unknown, status = 200) =>
  ok<{ id: string; seq: number; replayed: boolean }>(f.web("/v1/focus/messages", "POST", input), status);
const tool = async (f: Fixture, name: string, args: Record<string, unknown>, error = false) => {
  const res = await f.mcp(name, args);
  const b = (await res.json()) as { result: { isError?: boolean; structuredContent: Record<string, unknown> } };
  assert.equal(!!b.result?.isError, error, JSON.stringify(b).slice(0, 400));
  return b.result.structuredContent;
};
test("Focus uses scoped D1 revisions and rejects a stale profile without a second audit record", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const s = await snap(f);
  assert.equal(s.version, 0);
  assert.deepEqual(s.preferences, defaultPreferences());
  const save = () =>
    f.web("/v1/focus/preferences", "PUT", { version: 0, preferences: { ...s.preferences, guild: "チーム" } });
  const r = await Promise.all([save(), save()]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  const updated = await snap(f);
  assert.equal(updated.version, 1);
  assert.equal(updated.preferences.guild, "チーム");
  assert.equal(updated.activity.length, 1);
  await ok(f.web("/v1/focus/preferences", "PUT", { version: 1, preferences: { ...s.preferences, uid: "other" } }), 400);
  await ok(
    f.web("/v1/focus/preferences", "PUT", {
      version: 1,
      preferences: { ...s.preferences, controls: { ...s.preferences.controls, timezone: "invalid/tz" } },
    }),
    400,
  );
});
test("Focus chat idempotency, cross-room isolation, attachment access and thread reactions", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const channel = await room(f),
    other = await room(f, { name: "内部", agents: [] });
  const input = message(channel, "確認", {
    file: { name: "example.txt", type: "text/plain", data: btoa("only humans") },
  });
  const [a, b] = await Promise.all([send(f, input), send(f, input)]);
  assert.equal(a.id, b.id);
  assert.notEqual(a.replayed, b.replayed);
  await send(f, { ...input, content: "changed" }, 409);
  await send(f, { ...input, author: "agent:fake" }, 400);
  await send(f, message(other, "leak", { parent: a.id }), 409);
  await send(f, message(other, "bad", { mentions: [f.agentId] }), 400);
  await send(f, message(channel, "", { file: { type: "text/plain", data: btoa("test"), name: "../x" } }), 400);
  const reply = await send(f, message(channel, "返信", { parent: a.id }));
  const react = { channel, message: reply.id, emoji: "👍", active: true };
  for (let i = 0; i < 2; i++) await ok(f.web("/v1/focus/reactions", "PUT", react));
  await tool(f, "react_to_guild_message", react);
  const history = () => ok<Messages>(f.web("/v1/focus/history", "POST", { channel, parent: a.id }));
  const replies = await history();
  assert.equal(replies.messages.length, 1);
  assert.deepEqual(replies.messages[0]!.reactions, [{ emoji: "👍", count: 2, mine: true }]);
  await ok(f.web("/v1/focus/reactions", "PUT", { ...react, active: false }));
  assert.equal((await history()).messages[0]!.reactions[0]!.count, 1);
  assert.equal((await ok<{ data: string }>(f.web("/v1/focus/files/" + a.id))).data, btoa("only humans"));
  const agentPage = await tool(f, "read_guild_messages", { channel });
  assert.equal((agentPage as unknown as Messages).messages[0]!.file, null);
  assert.doesNotMatch(JSON.stringify(agentPage), /only humans|example.txt|focus-owner|preferences/);
  await tool(f, "read_guild_messages", { channel: other }, true);
  const outsider = async (path: string, method = "GET", body?: unknown) =>
    worker.fetch(
      new Request("https://app.guilduo.com/v1/focus" + path, {
        method,
        headers: {
          authorization: "Bearer " + f.env.DEV_BEARER_TOKEN,
          origin: "https://app.guilduo.com",
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      { ...f.env, DEV_USER_ID: "another-user" },
      { waitUntil() {} },
    );
  assert.equal((await ok<FocusSnapshot>(outsider(""))).channels.length, 0);
  await ok(outsider("/files/" + a.id), 404);
  await ok(outsider("/history", "POST", { channel }), 404);
  await ok(outsider("/messages", "POST", message(channel, "other")), 404);
  await ok(outsider("/reactions", "PUT", react), 404);
  assert.equal((await snap(f)).recent.length, 2);
});
test("Focus requires authorization, channel selection, explicit mention and active connection", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const channel = await room(f);
  const msg = message(channel, "調査しました");
  await tool(f, "post_guild_message", msg, true);
  const root = await send(f, message(channel, "お願いします", { mentions: [f.agentId] }));
  const receipt = await tool(f, "post_guild_message", { ...msg, parent: root.id });
  assert.equal((await tool(f, "post_guild_message", { ...msg, parent: root.id })).id, receipt.id);
  await tool(f, "post_guild_message", message(channel, "繰り返し"), true);
  assert.equal((await snap(f)).recent[0]!.author, "agent:" + f.agentId);
  const prefs = defaultPreferences();
  prefs.controls.paused = true;
  await ok(f.web("/v1/focus/preferences", "PUT", { version: 0, preferences: prefs }));
  await send(f, message(channel, "more", { mentions: [f.agentId] }));
  await tool(f, "post_guild_message", message(channel, "再試行"), true);
  await tool(f, "react_to_guild_message", { channel, message: root.id, active: true, emoji: "👍" }, true);
  const another = await createAgent(f.env, f.uid, { agentId: "no-permissions", displayName: "No permissions" });
  assert.ok(another && !another.allowedScopes.includes("chat:read"));
  f.db.raw
    .prepare("UPDATE agent_registry_connections SET revoked_at=? WHERE uid=?")
    .run(new Date().toISOString(), f.uid);
  await tool(f, "read_guild_messages", { channel }, true);
});
test("Focus enforces meeting limits inside D1, separates meeting notes from formal review and supports pause/end", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const channel = await room(f, { meeting: { chair: f.agentId, format: "相互レビュー", minutes: 5, limit: 1 } });
  const results = await Promise.all(
    [1, 2].map(
      async (i) =>
        (await f.mcp("post_guild_message", message(channel, "proposal " + i))).json() as Promise<{
          result: { isError?: boolean };
        }>,
    ),
  );
  assert.equal(results.filter((r) => r.result.isError).length, 1);
  const patch = (version: number, status: string, extra: Record<string, unknown> = {}) =>
    f.web("/v1/focus/channels", "PATCH", { channel, version, status, ...extra });
  await ok(patch(1, "paused"));
  await ok(patch(1, "open"), 409);
  await send(f, message(channel, "paused"), 409);
  await ok(patch(2, "open"));
  await send(f, message(channel, "human"));
  await ok(patch(3, "closed", { minutesText: "結論" }));
  await ok(patch(4, "open"), 400);
  const s = await snap(f);
  assert.equal(s.usage.count, 1);
  assert.equal(s.channels[0]?.meeting?.minutesText, "結論");
  assert.equal(s.recent.length, 2);
  const boot = (await (await f.web("/v1/workspace/bootstrap")).json()) as { quests: unknown[] };
  assert.equal(boot.quests.length, 0);
});
test("Shared MCP connections never inherit another agent's room membership", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const channel = await room(f);
  await createAgent(f.env, f.uid, {
    agentId: "another",
    displayName: "Another",
    allowedScopes: ["chat:read", "chat:write"],
  });
  await relinkAgentConnection(f.env, f.uid, f.agentId, {
    clientId: f.clientId,
    clientName: "Fixture",
    scopes: ["chat:read", "chat:write"],
    allowedAgentIds: [f.agentId, "another"],
  });
  await tool(f, "read_guild_messages", { channel }, true);
  await tool(f, "read_guild_messages", { channel, actingAgentId: "another" }, true);
  await tool(f, "read_guild_messages", { channel, actingAgentId: f.agentId });
});

function asPerson(
  f: Fixture,
  uid: string,
  path: string,
  method = "GET",
  body?: unknown,
  origin = "https://app.guilduo.com",
) {
  return worker.fetch(
    new Request("https://app.guilduo.com/v1/focus" + path, {
      method,
      headers: { authorization: "Bearer " + f.env.DEV_BEARER_TOKEN, origin, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }),
    { ...f.env, DEV_USER_ID: uid },
    { waitUntil() {} },
  );
}

test("Team membership, room history, stable mention delivery, and file removal follow the current Party", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const db = f.db.raw;
  const add = (uid: string, handle: string) =>
    db
      .prepare(
        "INSERT INTO social_profiles(uid,display_name,handle,handle_changed_at,created_at,updated_at) VALUES(?,?,?,'','','')",
      )
      .run(uid, handle, handle);
  const join = (uid: string, role = "member") =>
    db.prepare("INSERT INTO party_members (party_id,uid,role,joined_at) VALUES('team',?,?,'')").run(uid, role);
  const leave = (uid: string) => db.prepare("DELETE FROM party_members WHERE uid=?").run(uid);
  add(f.uid, "creator");
  add("guest-uid", "friend");
  add("third-uid", "other");
  db.prepare("INSERT INTO parties(id,name,owner_uid,created_at,updated_at) VALUES('team','Example',?,'','')").run(
    f.uid,
  );
  join(f.uid, "owner");
  join("guest-uid");
  join("third-uid");
  const channel = await room(f, { shared: true });
  const list = async (uid: string) => (await ok<FocusSnapshot>(asPerson(f, uid, ""))).channels;
  const guest = (path: string, method = "GET", body?: unknown) => asPerson(f, "guest-uid", path, method, body);
  assert.equal((await list("guest-uid"))[0]!.members?.find((m) => m.self)?.name, "friend");
  await ok(guest("/channels", "PATCH", { channel, version: 1, name: "changed" }), 404);
  await ok(
    guest("/channels", "POST", {
      requestId: crypto.randomUUID(),
      name: "公開",
      topic: "team",
      agents: [],
      shared: true,
    }),
    403,
  );
  const intro = (team: string | null, version: number) =>
    guest("/introduction", "PUT", { version, body: "非公開の自己紹介", team });
  const introductions = () => ok<import("../shared/focus.ts").IntroductionState>(f.web("/v1/focus/introduction"));
  await ok(intro(null, 0));
  assert.equal((await introductions()).shared.length, 0);
  await ok(intro("other", 1), 409);
  await ok(intro("team", 1));
  assert.equal((await introductions()).shared[0]?.body, "非公開の自己紹介");
  assert.doesNotMatch(JSON.stringify(await tool(f, "list_guild_channels", {})), /非公開の自己紹介/);
  assert.doesNotMatch(JSON.stringify(await (await f.web("/v1/party")).json()), /非公開の自己紹介/);
  const target = await send(
    f,
    message(channel, "案内", {
      mentions: ["@member:friend"],
      file: { name: "plan.md", type: "text/markdown", data: btoa("sample") },
    }),
  );
  const byMember = async (uid: string) =>
    (await ok<Messages>(asPerson(f, uid, "/search", "POST", { filter: "mentions" }))).messages;
  assert.equal((await byMember("guest-uid"))[0]?.id, target.id);
  assert.equal((await byMember("third-uid")).length, 0);
  const mark = (read: boolean) => guest("/mentions", "PUT", { message: target.id, read });
  await ok(asPerson(f, "third-uid", "/mentions", "PUT", { message: target.id, read: true }), 404);
  assert.equal((await ok<FocusSnapshot>(guest(""))).unreadMentions[0]?.id, target.id);
  await ok(mark(true));
  await ok(mark(true));
  assert.equal((await ok<FocusSnapshot>(guest(""))).unreadMentions.length, 0);
  assert.equal((await byMember("guest-uid"))[0]?.mentionRead, true);
  await ok(mark(false));
  db.prepare("UPDATE social_profiles SET handle='newname' WHERE uid='guest-uid'").run();
  db.prepare("UPDATE social_profiles SET handle='friend' WHERE uid='third-uid'").run();
  assert.equal((await byMember("guest-uid"))[0]?.id, target.id);
  assert.equal((await byMember("third-uid")).length, 0);
  await ok(guest("/files/" + target.id));
  await ok(guest("/files", "DELETE", { channel, message: target.id }), 404);
  await ok(guest("/messages", "POST", message(channel, "ご確認ください", { mentions: ["@owner"] })));
  assert.equal((await byMember(f.uid)).length, 1);
  const agent = JSON.stringify(await tool(f, "read_guild_messages", { channel }));
  assert.doesNotMatch(agent, /guest-uid|third-uid|focus-owner|recipients|plan.md/);
  leave("guest-uid");
  assert.equal((await introductions()).shared.length, 0);
  join("guest-uid");
  assert.equal((await introductions()).shared.length, 0);
  const stopped = await ok<import("../shared/focus.ts").IntroductionState>(guest("/introduction"));
  assert.equal(stopped.current.team, null);
  assert.equal(stopped.current.body, "非公開の自己紹介");
  await ok(intro("team", 2), 409);
  leave("guest-uid");
  await ok(mark(true), 404);
  assert.equal((await ok<FocusSnapshot>(guest(""))).unreadMentions.length, 0);
  assert.equal((await list("guest-uid")).length, 0);
  await ok(guest("/files/" + target.id), 404);
  await ok(guest("/messages", "POST", message(channel, "blocked")), 404);
  await ok(guest("/history", "POST", { channel }), 404);
  await send(f, message(channel, "absent", { mentions: ["@member:newname"] }), 400);
  leave(f.uid);
  assert.equal((await list("third-uid")).length, 0);
  await ok(asPerson(f, "third-uid", "/files/" + target.id), 404);
  await ok(f.web("/v1/focus/files", "DELETE", { channel, message: target.id }));
  await ok(f.web("/v1/focus/files/" + target.id), 404);
  assert.equal((await snap(f)).recent.find((p) => p.id === target.id)?.content, "案内");
  assert.equal((await snap(f)).recent.find((p) => p.id === target.id)?.file, null);
});

test("Long channel history keeps roots, thread parents, reactions and cross-room mentions reachable beyond a page", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const channel = await room(f),
    second = await room(f, { name: "記録" });
  const root = await send(f, message(channel, "起点", { mentions: [f.agentId] }));
  await tool(f, "post_guild_message", message(channel, "確認", { parent: root.id, mentions: ["@owner"] }));
  const secondRoot = await send(f, message(second, "別室"));
  await send(f, message(second, "追加", { parent: secondRoot.id }));
  for (let i = 0; i < 52; i++) await send(f, message(channel, "履歴" + i));
  const read = (body: Record<string, unknown>) =>
    ok<Messages>(f.web("/v1/focus/history", "POST", { channel, ...body }));
  const latest = await read({ roots: true });
  assert.ok(latest.more);
  assert.equal(latest.messages.length, 50);
  const older = await read({ roots: true, before: latest.messages[0]!.seq });
  assert.equal(older.messages.length, 3);
  assert.equal(older.messages[0]?.id, root.id);
  assert.equal(older.messages[0]?.replies, 1);
  assert.equal((await read({ after: root.seq })).messages[0]?.parent, root.id);
  await ok(f.web("/v1/focus/reactions", "PUT", { channel, message: root.id, emoji: "🙏", active: true }));
  const replies = await read({ parent: root.id });
  assert.equal(replies.parent?.reactions[0]?.mine, true);
  assert.equal(replies.messages[0]?.parent, root.id);
  const filter = (filter: string) => ok<Messages>(f.web("/v1/focus/search", "POST", { filter }));
  assert.deepEqual(
    (await filter("threads")).messages.map((r) => r.id),
    [root.id, secondRoot.id],
  );
  assert.equal((await filter("mentions")).messages[0]?.parent, root.id);
  assert.equal((await snap(f)).unreadMentions[0]?.parent, root.id);
  assert.equal(
    (await snap(f)).recent.some((m) => m.mentionedMe),
    false,
  );
  await ok(f.web("/v1/focus/history", "POST", { channel, roots: true, parent: root.id }), 400);
  await ok(f.web("/v1/focus/history", "POST", { channel, after: 1, before: 99 }), 400);
});

test("A shared connection requires per-agent membership and identity for an AI to AI handoff; thanks never ping another agent", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const other = "reviewer";
  await createAgent(f.env, f.uid, {
    agentId: other,
    displayName: "Review",
    allowedScopes: ["chat:read", "chat:write"],
  });
  await relinkAgentConnection(f.env, f.uid, f.agentId, {
    clientId: f.clientId,
    clientName: "Fixture",
    scopes: ["chat:read", "chat:write"],
    allowedAgentIds: [f.agentId, other],
  });
  const channel = await room(f, { agents: [f.agentId, other] });
  const root = await send(f, message(channel, "調査をお願いします", { mentions: [f.agentId] }));
  const ai = (actingAgentId: string, content: string, mentions: string[] = [], error = false) =>
    tool(f, "post_guild_message", message(channel, content, { actingAgentId, parent: root.id, mentions }), error);
  await ai(other, "呼ばれる前", [], true);
  await ai(f.agentId, "レビューをお願いします", [other]);
  const result = await ai(other, "確認しました");
  await ai(other, "重複", [], true);
  await tool(f, "react_to_guild_message", {
    channel,
    message: result.id,
    emoji: "🙏",
    active: true,
    actingAgentId: f.agentId,
  });
  await ai(f.agentId, "繰り返し", [], true);
  await ai(other, "繰り返し", [], true);
  assert.equal((await snap(f)).usage.count, 2);
  assert.equal((await snap(f)).recent[0]?.reactions[0]?.count, 1);
  await ok(f.web("/v1/focus/channels", "PATCH", { channel, version: 1, agents: [other] }));
  await tool(f, "read_guild_messages", { channel, actingAgentId: f.agentId }, true);
  await tool(f, "read_guild_messages", { channel, actingAgentId: other });
  f.db.raw.prepare("UPDATE agent_registry_connections SET scopes='[]' WHERE client_id=?").run(f.clientId);
  await tool(f, "read_guild_messages", { channel, actingAgentId: other }, true);
});

test("Mention inbox persists past recent history, isolates read state and adds only one notification per delivery", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const channel = await room(f);
  await send(f, message(channel, "自分から自分に", { mentions: ["@owner"] }));
  assert.equal((await snap(f)).unreadMentions.length, 0);
  for (let n = 0; n < 8; n++) {
    await send(f, message(channel, "question " + n, { mentions: [f.agentId] }));
    const payload = message(channel, "notice " + n, { mentions: ["@owner", "@owner"] });
    await tool(f, "post_guild_message", payload);
    await tool(f, "post_guild_message", payload);
  }
  const before = await snap(f);
  assert.equal(before.unreadMentions.length, 6);
  assert.equal(before.moreMentions, true);
  assert.equal(before.unreadMentions[0]?.content, "notice 7");
  const unread = () => ok<Messages>(f.web("/v1/focus/search", "POST", { filter: "unread" }));
  assert.equal((await unread()).messages.length, 8);
  const messageId = before.unreadMentions[0]!.id;
  await ok(f.web("/v1/focus/mentions", "PUT", { message: messageId, read: true }));
  assert.equal((await unread()).messages.length, 7);
  const forAgent = await tool(f, "read_guild_messages", { channel, message: messageId });
  assert.doesNotMatch(JSON.stringify(forAgent), /mentionRead|readAt|seen_at|mentionedMe/);
});

test("A rolling budget applies across channels even under contention. Time windows and consecutive turns are independent", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const one = await room(f),
    two = await room(f, { name: "もう一つ" });
  const preferences = defaultPreferences();
  preferences.controls.byMention = false;
  const change = (version: number, patch: Partial<typeof preferences.controls>) => {
    Object.assign(preferences.controls, patch);
    return ok(f.web("/v1/focus/preferences", "PUT", { version, preferences }));
  };
  await change(0, { budget: 2, unit: 2, daily: 3 });
  const results = await Promise.all(
    [one, two].map(
      async (channel) =>
        (await f.mcp("post_guild_message", message(channel, "仕事"))).json() as Promise<{
          result: { isError?: boolean };
        }>,
    ),
  );
  assert.equal(results.filter((r) => r.result.isError).length, 1);
  const current = await snap(f);
  assert.deepEqual(current.usage, { count: 1, units: 2 });
  const channel = current.recent[0]!.channel;
  await change(1, { budget: 100, consecutive: 1 });
  await tool(f, "post_guild_message", message(channel, "連続"), true);
  await send(f, message(channel, "続けてください"));
  await tool(f, "post_guild_message", message(channel, "次の作業"));
  const hour = (n: number) => String((new Date().getUTCHours() + n) % 24).padStart(2, "0") + ":00";
  await change(2, { timezone: "UTC", from: hour(3), until: hour(4), consecutive: 3 });
  await tool(f, "post_guild_message", message(channel, "時間外"), true);
  await change(3, { from: "00:00", until: "00:00" });
  await tool(f, "post_guild_message", message(channel, "3回目"));
  await tool(f, "post_guild_message", message(channel, "4回目"), true);
  await send(f, message(channel, "本人は止めない"));
  assert.equal((await snap(f)).usage.count, 3);
});

test("Batch updates keep the displayed revision of every selected Quest, including after a successful preview", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  type Q = { id: string; updatedAt: string; title: string; category: string };
  async function create(title: string) {
    const res = await f.web("/v1/quests", "POST", { kind: "todo", title, category: "元" });
    assert.ok(res.ok);
    return ((await res.json()) as { quest: Q }).quest;
  }
  const a = await create("A"),
    b = await create("B");
  const expectedVersions = { [a.id]: a.updatedAt, [b.id]: b.updatedAt };
  const batch = (dryRun: boolean, versions = expectedVersions) =>
    f.web("/v1/quests/batch-update", "POST", {
      questIds: [a.id, b.id],
      expectedVersions: versions,
      dryRun,
      patch: { category: "更新" },
    });
  assert.equal((await batch(false, { [a.id]: a.updatedAt })).status, 400);
  assert.ok((await batch(true)).ok);
  assert.ok((await f.web("/v1/quests/" + b.id, "PATCH", { title: "別画面", expectedUpdatedAt: b.updatedAt })).ok);
  assert.equal((await batch(false)).status, 409);
  const state = (await (await f.web("/v1/workspace/bootstrap")).json()) as { quests: Q[] };
  assert.equal(state.quests.find((q) => q.id === a.id)?.category, "元");
  assert.equal(state.quests.find((q) => q.id === b.id)?.title, "別画面");
});

test("Signed-in Web management rejects untrusted origins and OAuth clients", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const input = { version: 0, preferences: defaultPreferences() };
  await ok(f.oauthWeb("/v1/focus"), 403);
  const env = { ...f.env, APPWRITE_ENDPOINT: "https://synthetic.invalid/v1", APPWRITE_PROJECT_ID: "focus-local" };
  const original = globalThis.fetch;
  let verified = 0;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://synthetic.invalid/v1/account");
    assert.equal(new Headers(init?.headers).get("x-appwrite-jwt"), "synthetic.owner.signature");
    verified++;
    return Response.json({ $id: f.uid });
  };
  try {
    const save = (origin: string) =>
      worker.fetch(
        new Request("https://app.guilduo.com/v1/focus/preferences", {
          method: "PUT",
          headers: { authorization: "Bearer synthetic.owner.signature", origin, "content-type": "application/json" },
          body: JSON.stringify(input),
        }),
        env,
        { waitUntil() {} },
      );
    await ok(save("https://untrusted.example"), 403);
    assert.equal((await snap(f)).version, 0);
    await ok(save("https://app.guilduo.com"));
    assert.equal((await snap(f)).version, 1);
    assert.equal(verified, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("Pinned knowledge revisions and branches are owner-only. Merges compare both versions and erase drafts with the source", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const capture = {
    title: "表示",
    content: "初版",
    kind: "decision",
    scope: "global",
    epistemic: "human_statement",
    sources: [{ reference: "manual", availability: "reported", version: "", excerpt: "" }],
    reason: "方針",
    requestId: crypto.randomUUID(),
  };
  const res = await f.web("/v1/knowledge/capture", "POST", capture);
  assert.ok(res.ok);
  const id = ((await res.json()) as { knowledge: { id: string } }).knowledge.id;
  const refId = crypto.randomUUID(),
    pinId = crypto.randomUUID();
  const call = (action: string, data: Record<string, unknown> = {}, status = 200) =>
    ok<{ refs: { name: string; mergedRevision: number | null }[]; savedRevision: number; replayed: boolean }>(
      f.web("/v1/focus/memory", "POST", { action, knowledgeId: id, ...data }),
      status,
    );
  const base = { kind: "branch", baseRevision: 1, name: "作業案", refId, content: "非公開の原案" };
  await call("create", base);
  await call("create", base);
  await call("create", { kind: "pin", baseRevision: 1, name: "公開前", refId: pinId });
  assert.equal((await call("list")).refs.length, 2);
  const inspect = async () => JSON.stringify(await tool(f, "search_knowledge", { knowledgeId: id }));
  assert.doesNotMatch(await inspect(), /非公開の原案|作業案|公開前/);
  await call("edit", { refId: pinId, version: 1, content: "別案" }, 409);
  await call("edit", { refId, version: 1, content: "新しい原案" });
  const merge = {
    version: 2,
    refId,
    expectedRevision: 1,
    content: "採用した方針",
    reason: "共有の判断",
    requestId: crypto.randomUUID(),
  };
  await call("merge", { ...merge, version: 1 }, 409);
  await call("merge", { ...merge, expectedRevision: 2 }, 409);
  assert.doesNotMatch(await inspect(), /非公開の原案|新しい原案|採用した方針/);
  assert.equal((await call("merge", merge)).savedRevision, 2);
  assert.equal((await call("merge", merge)).replayed, true);
  assert.equal((await call("list")).refs.find((x) => x.name === "作業案")?.mergedRevision, 2);
  assert.match(await inspect(), /採用した方針/);
  await call("edit", { refId, version: 3, content: "別の案" }, 409);
  await call("remove", { refId: pinId, version: 1 });
  assert.equal((await call("list")).refs.length, 1);
  const deleted = await f.web("/v1/knowledge/" + id, "DELETE", { expectedRevision: 2 });
  assert.ok(deleted.ok);
  const count = f.db.raw
    .prepare("SELECT count(*) n FROM focus_memory_refs WHERE uid=? AND knowledge_id=?")
    .get(f.uid, id);
  assert.equal(count?.n, 0);
  await call("list", {}, 404);
});

test("Share publication compares the source, excerpt revision and approved audience at write time. Shared excerpts cannot be copied into branches", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const noteResponse = await f.web("/v1/productivity/notes", "POST", {
    operationId: crypto.randomUUID(),
    title: "原文",
    body: "抜粋と非公開の行",
    questId: "",
  });
  assert.ok(noteResponse.ok);
  const notes = (await (await f.web("/v1/productivity/notes")).json()) as {
    items: { id: string; updatedAt: string }[];
  };
  const note = notes.items[0]!;
  const path = "/v1/knowledge/note-shares/" + note.id;
  const input = {
    requestId: crypto.randomUUID(),
    expectedRevision: 0,
    sourceVersion: note.updatedAt,
    title: "公開",
    content: "抜粋",
    kind: "note",
    scope: "global",
  };
  assert.equal((await f.web(path, "PUT", { ...input, expectedSettingsRevision: 0 })).status, 409);
  assert.doesNotMatch(JSON.stringify(await tool(f, "search_knowledge", { query: "公開" })), /非公開の行|抜粋/);
  const saved = await f.web(path, "PUT", { ...input, expectedSettingsRevision: 1 });
  assert.ok(saved.ok);
  const shared = (await saved.json()) as { knowledge: { id: string } };
  await ok(f.web("/v1/focus/memory", "POST", { action: "list", knowledgeId: shared.knowledge.id }), 404);
  await ok(
    f.web("/v1/focus/memory", "POST", {
      action: "create",
      kind: "branch",
      baseRevision: 1,
      content: "抜粋",
      name: "コピー",
      refId: crypto.randomUUID(),
      knowledgeId: shared.knowledge.id,
    }),
    404,
  );
});

test("New workspace setup is private, all-or-nothing and replay-safe without seeding a real agent", async (t) => {
  const f = await focusFixture(false);
  t.after(f.close);
  const input = { names: ["全体", "レビュー", "開発"], requestId: crypto.randomUUID(), version: 0, budget: 156 };
  const apply = (data: unknown) => f.web("/v1/focus/setup", "POST", data);
  await ok(apply({ ...input, names: ["one", "ONE"] }), 400);
  const results = await Promise.all([ok<{ replayed: boolean }>(apply(input)), ok<{ replayed: boolean }>(apply(input))]);
  assert.deepEqual(results.map((x) => x.replayed).sort(), [false, true]);
  await ok(apply({ ...input, requestId: crypto.randomUUID(), names: ["企画"], budget: 1 }), 409);
  await ok(apply({ ...input, requestId: crypto.randomUUID(), version: 1, names: ["企画", "レビュー"] }), 409);
  const actual = await snap(f);
  assert.equal(actual.preferences.controls.budget, 156);
  assert.equal(actual.channels.length, 3);
  assert.equal(actual.version, 1);
  assert.ok(actual.channels.every((c) => !c.shared && !c.agents.length));
  assert.equal(actual.activity.length, 1);
});

test("A global pause freezes open meeting clocks, keeps prior manual pauses, and needs a separate explicit resume", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const meeting = { chair: f.agentId, format: "相互レビュー", minutes: 5, limit: 8 };
  const a = await room(f, { meeting }),
    b = await room(f, { name: "2", meeting });
  const prefs = defaultPreferences();
  prefs.controls.paused = true;
  await ok(f.web("/v1/focus/preferences", "PUT", { version: 0, preferences: prefs }));
  const paused = await snap(f);
  assert.ok(paused.channels.every((c) => c.status === "paused" && c.version === 2));
  const action = (id: string) => f.web("/v1/focus/channels", "PATCH", { channel: id, version: 2, status: "open" });
  await ok(action(a), 409);
  await tool(f, "post_guild_message", message(a, "pause"), true);
  const c = await room(f, { name: "3", meeting });
  assert.equal((await snap(f)).channels.find((r) => r.id === c)?.status, "paused");
  prefs.controls.paused = false;
  await ok(f.web("/v1/focus/preferences", "PUT", { version: 1, preferences: prefs }));
  assert.deepEqual(
    (await snap(f)).channels.map((r) => r.status),
    ["paused", "paused", "paused"],
  );
  await ok(action(a));
  await tool(f, "post_guild_message", message(a, "next"));
  await tool(f, "post_guild_message", message(b, "still paused"), true);
  assert.ok(!JSON.stringify(await tool(f, "list_guild_channels", {})).includes("budget"));
});

test("A project-limited agent sees and updates only selected Quests while the owner retains every project", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const create = async (category: string, title: string) =>
    (
      (await (await f.web("/v1/quests", "POST", { category, title, kind: "todo" })).json()) as {
        quest: { id: string; updatedAt: string };
      }
    ).quest;
  const a = await create("App", "公開中"),
    b = await create("Internal", "別の作業は見せない");
  const change = (projects: string[]) => f.web("/v1/agents/" + f.agentId, "PATCH", { questProjects: projects });
  assert.equal((await change(["App", "App"])).status, 400);
  assert.equal((await change(["App"])).status, 200);
  const assign = (category: string) =>
    f.web("/v1/quests", "POST", {
      title: "引き継ぎ",
      category,
      kind: "todo",
      assignee: { type: "agent", id: f.agentId, label: "AI", handoffState: "ready" },
    });
  assert.equal((await assign("Internal")).status, 403);
  assert.ok((await assign("App")).ok);
  const read = async () => JSON.stringify(await tool(f, "list_quests", {}));
  assert.match(await read(), /公開中/);
  assert.doesNotMatch(await read(), /別の作業は見せない/);
  await tool(f, "get_quest", { questId: b.id }, true);
  await tool(f, "list_activity_events", {}, true);
  await tool(f, "search_knowledge", { query: "全体" }, true);
  await tool(f, "update_quest", { questId: b.id, title: "変更しない", expectedUpdatedAt: b.updatedAt }, true);
  await tool(f, "update_quest", { questId: a.id, category: "Internal", expectedUpdatedAt: a.updatedAt }, true);
  await tool(f, "batch_update_quests", { questIds: [a.id, b.id], patch: { title: "上書き" }, dryRun: false }, true);
  await tool(f, "update_quest", { questId: a.id, title: "許可された作業", expectedUpdatedAt: a.updatedAt });
  assert.match(await read(), /許可された作業/);
  assert.equal((await f.oauthWeb("/v1/quests")).status, 403);
  const all = await (await f.web("/v1/quests")).text();
  assert.match(all, /別の作業は見せない/);
  assert.match(all, /許可された作業/);
  const channel = await room(f);
  await tool(f, "read_guild_messages", { channel });
  await createAgent(f.env, f.uid, { agentId: "other", displayName: "Other", allowedScopes: ["quests:read"] });
  await relinkAgentConnection(f.env, f.uid, f.agentId, {
    clientId: f.clientId,
    clientName: "Example",
    scopes: ["quests:read"],
    allowedAgentIds: [f.agentId, "other"],
  });
  await tool(f, "list_quests", { actingAgentId: "other" }, true);
  await tool(f, "list_quests", { actingAgentId: f.agentId }, true);
  assert.equal((await change([])).status, 200);
  assert.match(JSON.stringify(await tool(f, "list_quests", { actingAgentId: "other" })), /別の作業は見せない/);
});

test("Quiet hours handle overnight intervals in the selected time zone and silence automatic delivery without losing tomorrow's schedule", async (t) => {
  const { inQuietPeriod } = await import("../shared/focus-values.ts");
  const { handleNotifications, sendDueNotifications } = await import("../worker/src/notifications.ts");
  const f = await focusFixture();
  t.after(f.close);
  const p = defaultPreferences();
  p.alerts.quiet = true;
  const at = (hour: string) => Date.parse("2026-12-25T" + hour + ":00+09:00");
  assert.ok(!inQuietPeriod(p.alerts, at("21:59")));
  assert.ok(inQuietPeriod(p.alerts, at("22:00")));
  assert.ok(inQuietPeriod(p.alerts, at("06:59")));
  assert.ok(!inQuietPeriod(p.alerts, at("07:00")));
  const save = () => f.web("/v1/focus/preferences", "PUT", { preferences: p, version: 0 });
  p.alerts.timezone = "invalid/query";
  await ok(save(), 400);
  p.alerts.timezone = "Asia/Tokyo";
  await ok(save());
  const { raw } = f.db;
  const identity = { authType: "appwrite", uid: f.uid };
  const read = async () => null;
  const get = async () =>
    (await (
      await handleNotifications(new Request("https://app.guilduo.com/v1/notifications"), f.env, identity, read)
    ).json()) as { configured: boolean };
  assert.equal((await get()).configured, false);
  raw
    .prepare("INSERT INTO notification_settings(uid,value_json,updated_at) VALUES(?,?,'')")
    .run(f.uid, JSON.stringify({ timeZone: "Asia/Tokyo", summary: "23:30" }));
  assert.equal((await get()).configured, true);
  const job = raw.prepare("INSERT INTO notification_jobs(id,uid,kind,fire_at,payload_json) VALUES(?,?,?,?,?)");
  const time = at("23:30");
  for (const kind of ["daily", "agent", "reminder"]) job.run(kind, f.uid, kind, time, "{}");
  const { asQuestForgeState } = await import("./test-helpers.ts");
  const world = asQuestForgeState({ tasks: [] });
  await sendDueNotifications(f.env, async () => world, time);
  const pending = raw.prepare("SELECT kind,fire_at FROM notification_jobs WHERE sent_at IS NULL").all() as {
    kind: string;
    fire_at: number;
  }[];
  assert.equal(pending.length, 1);
  assert.equal(pending[0]?.kind, "daily");
  assert.ok(pending[0]!.fire_at > time);
});

test("Astra uses the authenticated character state. Only profile fields may change, and conflicting edits are rejected", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const path = "/v1/focus/companion";
  const read = () => ok<import("../shared/focus.ts").Companion>(f.web(path));
  const state = async () => (await ok<{ character: Record<string, unknown> }>(f.web("/v1/character"))).character;
  const initial = await read(),
    before = await state();
  const update = { ...initial, name: "ルナ", role: "archivist", variant: "masc", personality: "記録を整理する" };
  await ok(f.web(path, "PUT", { ...update, gems: 45 }), 400);
  const responses = await Promise.all([f.web(path, "PUT", update), f.web(path, "PUT", update)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const next = await read(),
    after = await state();
  assert.equal(next.name, "ルナ");
  assert.equal(next.role, "archivist");
  assert.notEqual(next.expected, initial.expected);
  assert.equal(after.name, next.name);
  for (const key of ["gems", "level", "xp", "hp", "mp", "boss"]) assert.deepEqual(after[key], before[key]);
  await ok(f.web(path, "PUT", initial), 409);
});
test("Workload suggestion is read-only until assignment and rechecks the selected agent, version and approved connection", async (t) => {
  const f = await focusFixture();
  t.after(f.close);
  const task = await ok<{ quest: { id: string; updatedAt: string } }>(
    f.web("/v1/quests", "POST", { title: "担当を決める", kind: "todo" }),
    201,
  );
  const q = task.quest;
  const pool = { questId: q.id, expectedUpdatedAt: q.updatedAt, candidates: [f.agentId] };
  const call = (body: object = {}) => f.web("/v1/focus/assignee", "POST", { ...pool, action: "preview", ...body });
  const get = async () =>
    (await ok<{ quest: import("../types/questforge.ts").Quest }>(f.web("/v1/quests/" + q.id))).quest;
  const preview = async () => (await ok<{ suggestion: import("../shared/focus.ts").Suggestion }>(call())).suggestion;
  const first = await preview();
  assert.equal((await get()).assignee.type, "self");
  assert.equal(first.openCount, 0);
  await ok(call({ action: "assign", expected: first.expected, agentId: "other" }), 409);
  await ok(call({ action: "assign", expected: "stale", agentId: f.agentId }), 409);
  await ok(call({ candidates: ["inactive"] }), 409);
  const pick = { action: "assign", expected: first.expected, agentId: f.agentId };
  const edited = await ok<{ agent: unknown }>(f.web("/v1/agents/" + f.agentId, "PATCH", { role: "Developer" }));
  assert.ok(edited.agent);
  await ok(call(pick), 409);
  const next = await preview();
  await ok(call({ ...pick, expected: next.expected }));
  assert.equal((await get()).assignee.id, f.agentId);
  assert.equal((await get()).assignee.handoffState, "ready");
  assert.equal((await get()).done, false);
  await ok(call({ ...pick, expected: next.expected }), 409);
});

test("Migration 0022 keeps a populated 0021 database readable by old clients, without demo data or expanded Agent scopes", async (t) => {
  const { SqliteD1Database } = await import("./test-helpers.ts");
  const db = new SqliteD1Database({ throughMigration: "0021_relay_memory_note_shares.sql" });
  t.after(() => db.close());
  const agentInsert = db.raw.prepare(
    "INSERT INTO agent_registry_agents(uid,agent_id,display_name,allowed_scopes,created_at,updated_at) VALUES(?,?,?,?,'','')",
  );
  agentInsert.run("u", "a", "First", '["quests:read"]');
  db.raw
    .prepare(
      "INSERT INTO social_profiles(uid,display_name,handle,bio,handle_changed_at,created_at,updated_at) VALUES('u','First','first','old bio','','','')",
    )
    .run();
  db.raw
    .prepare("INSERT INTO notification_settings(uid,value_json,updated_at) VALUES(?,?,?)")
    .run("u", '{"summary":"08:30"}', "");
  db.applyMigration("0022_focus.sql");
  // A client built from the prior release can still create and edit agents.
  agentInsert.run("u", "b", "Second", '["agents:read"]');
  db.raw.prepare("UPDATE agent_registry_agents SET display_name='Edited' WHERE agent_id='a'").run();
  const rows = db.raw
    .prepare("SELECT display_name,allowed_scopes,quest_projects FROM agent_registry_agents ORDER BY agent_id")
    .all();
  assert.deepEqual(
    rows.map((r) => Object.values(r)),
    [
      ["Edited", '["quests:read"]', "[]"],
      ["Second", '["agents:read"]', "[]"],
    ],
  );
  assert.equal(db.raw.prepare("SELECT bio FROM social_profiles").get()?.bio, "old bio");
  assert.equal(db.raw.prepare("SELECT value_json FROM notification_settings").get()?.value_json, '{"summary":"08:30"}');
  for (const table of [
    "focus_preferences",
    "focus_channels",
    "focus_messages",
    "focus_introductions",
    "focus_memory_refs",
  ]) {
    assert.equal(db.raw.prepare("SELECT count(*) AS n FROM " + table).get()?.n, 0);
  }
  assert.deepEqual(db.raw.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.raw.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
});
