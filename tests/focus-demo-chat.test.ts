import test from "node:test";
import { strict as assert } from "node:assert";
import { createDemoChat } from "../interaction-lab/focus/demo/chat.ts";
import { demoStory } from "../interaction-lab/focus/demo/story.ts";
import { QuestForgeApiError } from "../interaction-lab/repository.ts";
import type { Channel, FilePayload, FocusSnapshot, Messages, PostReceipt } from "../shared/focus.ts";

function makeChat(): {
  focus: FocusSnapshot;
  call: <T = unknown>(path: string, method: string, input?: Record<string, unknown>) => T;
} {
  const focus = demoStory("2026-12-26").focus;
  const chat = createDemoChat(focus);
  const call = <T = unknown>(path: string, method: string, input: Record<string, unknown> = {}): T =>
    chat.handle(path, method, new URLSearchParams(), input) as T;
  return { focus, call };
}

function apiError(action: () => unknown, status: number, code: string): void {
  assert.throws(
    action,
    (error: unknown) => error instanceof QuestForgeApiError && error.status === status && error.code === code,
  );
}

test("demo chat posts, replies, reacts, searches and marks mentions", () => {
  const { focus, call } = makeChat();
  const main = focus.channels[0]!;
  const development = focus.channels[1]!;
  const initialUnread = focus.unreadMentions.map((post) => post.id);
  const requestId = crypto.randomUUID();
  const input = { channel: main.id, requestId, content: "  DEMO-needle root  ", mentions: ["@owner"] };

  const receipt = call<PostReceipt>("/v1/focus/messages", "POST", input);
  assert.equal(receipt.replayed, false);
  assert.equal(focus.recent[0]?.id, receipt.id);
  assert.deepEqual(focus.unreadMentions.map((post) => post.id), initialUnread);
  assert.deepEqual(call("/v1/focus/reactions", "PUT", {
    channel: main.id,
    message: receipt.id,
    emoji: "👍",
    active: true,
  }), { message: receipt.id, emoji: "👍", active: true });

  const replay = call<PostReceipt>("/v1/focus/messages", "POST", input);
  assert.equal(replay.id, receipt.id);
  assert.equal(replay.replayed, true);
  apiError(() => call("/v1/focus/messages", "POST", { ...input, content: "changed" }), 409, "focus_request_reused");
  apiError(() => call("/v1/focus/messages", "POST", {
    channel: development.id,
    requestId: crypto.randomUUID(),
    content: "cross-room",
    parent: receipt.id,
  }), 409, "focus_changed");
  apiError(() => call("/v1/focus/messages", "POST", {
    channel: main.id,
    requestId: crypto.randomUUID(),
    content: "bad mention",
    mentions: ["missing-agent"],
  }), 400, "invalid_focus_input");

  const reply = call<PostReceipt>("/v1/focus/messages", "POST", {
    channel: main.id,
    requestId: crypto.randomUUID(),
    content: "demo reply",
    parent: receipt.id,
  });
  const thread = call<Messages>("/v1/focus/history", "POST", { channel: main.id, parent: receipt.id });
  assert.equal(thread.parent?.id, receipt.id);
  assert.equal(thread.parent?.replies, 1);
  assert.equal(thread.messages[0]?.id, reply.id);
  assert.equal(thread.channelVersion, main.version);

  call("/v1/focus/reactions", "PUT", { channel: main.id, message: receipt.id, emoji: "👍", active: true });
  const reacted = call<Messages>("/v1/focus/history", "POST", { channel: main.id, message: receipt.id });
  assert.deepEqual(reacted.messages[0]?.reactions, [{ emoji: "👍", count: 1, mine: true }]);
  call("/v1/focus/reactions", "PUT", { channel: main.id, message: receipt.id, emoji: "👍", active: false });
  assert.deepEqual(call<Messages>("/v1/focus/history", "POST", { channel: main.id, message: receipt.id }).messages[0]?.reactions, []);

  const found = call<Messages>("/v1/focus/search", "POST", { query: "needle" });
  assert.ok(found.messages.some((post) => post.id === receipt.id));
  const threads = call<Messages>("/v1/focus/search", "POST", { filter: "threads" });
  assert.ok(threads.messages.some((post) => post.id === receipt.id));

  const unread = call<Messages>("/v1/focus/search", "POST", { filter: "unread" });
  assert.equal(unread.messages.length, 1);
  const mentionId = unread.messages[0]!.id;
  assert.deepEqual(call("/v1/focus/mentions", "PUT", { message: mentionId, read: true }), {
    message: mentionId,
    read: true,
  });
  assert.equal(focus.unreadMentions.length, 0);
  assert.equal(call<Messages>("/v1/focus/search", "POST", { filter: "unread" }).messages.length, 0);
  assert.equal(call<Messages>("/v1/focus/search", "POST", { filter: "mentions" }).messages.length, 1);

  apiError(() => call("/v1/focus/mentions", "PUT", { message: crypto.randomUUID(), read: true }), 404, "channel_unavailable");
  apiError(() => call("/v1/focus/history", "POST", { channel: main.id, before: 1, after: 0 }), 400, "invalid_focus_input");
  apiError(() => call("/v1/focus/history", "POST", { channel: "missing-channel" }), 404, "channel_unavailable");
  assert.equal(call("/v1/focus/preferences", "PUT", {}), undefined);
});

test("demo chat stores, returns, lists and removes attachments", () => {
  const { focus, call } = makeChat();
  const main = focus.channels[0]!;
  const data = btoa("demo attachment");
  const receipt = call<PostReceipt>("/v1/focus/messages", "POST", {
    channel: main.id,
    requestId: crypto.randomUUID(),
    content: "",
    file: { name: "note.txt", type: "text/plain", data },
  });
  const message = call<Messages>("/v1/focus/history", "POST", { channel: main.id, message: receipt.id }).messages[0]!;
  assert.deepEqual(message.file, { name: "note.txt", type: "text/plain", bytes: 15 });
  assert.deepEqual(call<FilePayload>(`/v1/focus/files/${receipt.id}`, "GET"), {
    name: "note.txt",
    type: "text/plain",
    data,
  });
  assert.ok(call<Messages>("/v1/focus/search", "POST", { files: true }).messages.some((post) => post.id === receipt.id));

  apiError(() => call("/v1/focus/messages", "POST", {
    channel: main.id,
    requestId: crypto.randomUUID(),
    content: "bad file",
    file: { name: "../bad.txt", type: "text/plain", data: btoa("ok") },
  }), 400, "invalid_focus_input");
  apiError(() => call("/v1/focus/messages", "POST", {
    channel: main.id,
    requestId: crypto.randomUUID(),
    content: "bad bytes",
    file: { name: "bad.txt", type: "text/plain", data: btoa("a\0b") },
  }), 400, "invalid_focus_input");

  assert.deepEqual(call("/v1/focus/files", "DELETE", { channel: main.id, message: receipt.id }), {
    removed: receipt.id,
  });
  assert.equal(focus.recent.find((post) => post.id === receipt.id)?.file, null);
  assert.equal(
    call<Messages>("/v1/focus/search", "POST", { files: true }).messages.some((post) => post.id === receipt.id),
    false,
  );
});

test("removed demo attachments report not found", () => {
  const { focus, call } = makeChat();
  const main = focus.channels[0]!;
  const receipt = call<PostReceipt>("/v1/focus/messages", "POST", {
    channel: main.id,
    requestId: crypto.randomUUID(),
    content: "with attachment",
    file: { name: "note.txt", type: "text/plain", data: btoa("demo attachment") },
  });
  call("/v1/focus/files", "DELETE", { channel: main.id, message: receipt.id });
  apiError(() => call(`/v1/focus/files/${receipt.id}`, "GET"), 404, "channel_unavailable");
});

test("demo chat creates channels and manages meetings", () => {
  const { focus, call } = makeChat();
  const requestId = crypto.randomUUID();
  const channelInput = { requestId, name: "Demo channel", topic: "Topic", agents: ["cyan", "rei"], shared: false };
  const created = call<{ channel: Channel }>("/v1/focus/channels", "POST", channelInput);
  assert.equal(created.channel.id, requestId);
  assert.equal(created.channel.own, true);
  assert.equal(created.channel.version, 1);
  assert.equal(focus.channels[0]?.id, requestId);

  const replayed = call<{ channel: Channel }>("/v1/focus/channels", "POST", channelInput);
  assert.equal(replayed.channel.createdAt, created.channel.createdAt);
  assert.equal(focus.channels.filter((channel) => channel.id === requestId).length, 1);
  apiError(() => call("/v1/focus/channels", "POST", { ...channelInput, name: "Different" }), 409, "channel_duplicate");
  apiError(() => call("/v1/focus/channels", "POST", {
    ...channelInput,
    requestId: crypto.randomUUID(),
  }), 409, "channel_duplicate");

  const updated = call<{ channel: Channel }>("/v1/focus/channels", "PATCH", {
    channel: requestId,
    version: 1,
    name: "Renamed",
    topic: "Changed",
  });
  assert.deepEqual([updated.channel.name, updated.channel.topic, updated.channel.version], ["Renamed", "Changed", 2]);
  apiError(() => call("/v1/focus/channels", "PATCH", {
    channel: requestId,
    version: 1,
    name: "Stale",
  }), 409, "focus_changed");
  apiError(() => call("/v1/focus/channels", "PATCH", {
    channel: requestId,
    version: 2,
    status: "paused",
  }), 400, "invalid_focus_input");

  const meetingId = crypto.randomUUID();
  const meeting = call<{ channel: Channel }>("/v1/focus/channels", "POST", {
    requestId: meetingId,
    name: "Demo meeting",
    topic: "Plan",
    agents: ["cyan", "rei"],
    shared: false,
    meeting: { chair: "cyan", format: "相互レビュー", minutes: 15, limit: 4 },
  });
  assert.equal(meeting.channel.status, "open");
  assert.equal(meeting.channel.meeting?.remaining, 900000);

  const paused = call<{ channel: Channel }>("/v1/focus/channels", "PATCH", {
    channel: meetingId,
    version: 1,
    status: "paused",
  });
  assert.equal(paused.channel.status, "paused");
  assert.ok((paused.channel.meeting?.remaining ?? 0) > 0);
  apiError(() => call("/v1/focus/messages", "POST", {
    channel: meetingId,
    requestId: crypto.randomUUID(),
    content: "while paused",
  }), 409, "channel_closed");

  const resumed = call<{ channel: Channel }>("/v1/focus/channels", "PATCH", {
    channel: meetingId,
    version: 2,
    status: "open",
  });
  assert.equal(resumed.channel.status, "open");
  const minutes = call<{ channel: Channel }>("/v1/focus/channels", "PATCH", {
    channel: meetingId,
    version: 3,
    minutesText: "結論",
  });
  assert.equal(minutes.channel.meeting?.minutesText, "結論");
  const closed = call<{ channel: Channel }>("/v1/focus/channels", "PATCH", {
    channel: meetingId,
    version: 4,
    status: "closed",
  });
  assert.equal(closed.channel.status, "closed");
  assert.equal(closed.channel.meeting?.minutesText, "結論");
  apiError(() => call("/v1/focus/channels", "PATCH", {
    channel: meetingId,
    version: 5,
    status: "open",
  }), 400, "invalid_focus_input");
  apiError(() => call("/v1/focus/channels", "PATCH", {
    channel: meetingId,
    version: 5,
    name: "No rename",
  }), 400, "invalid_focus_input");
  apiError(() => call("/v1/focus/channels", "POST", {
    requestId: crypto.randomUUID(),
    name: "Bad meeting",
    topic: "",
    agents: ["cyan"],
    shared: false,
    meeting: { chair: "rei", format: "自由討議", minutes: 5, limit: 2 },
  }), 400, "invalid_focus_input");
});
