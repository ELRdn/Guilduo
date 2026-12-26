import { fileLimit, fileTypes, reactionChoices } from "../../../shared/focus-values.ts";
import type {
  Channel,
  FilePayload,
  FocusSnapshot,
  Meeting,
  Messages,
  Post,
  PostReceipt,
} from "../../../shared/focus.ts";
import { QuestForgeApiError } from "../../repository.ts";

type InputRecord = Record<string, unknown>;
type MeetingFormat = "自由討議" | "賛否の比較" | "相互レビュー" | "ブレインストーミング";
type FileType = FilePayload["type"];
type MeetingSpec = Pick<Meeting, "chair" | "format" | "minutes" | "limit">;
type Handler = (
  path: string,
  method: string,
  query: URLSearchParams,
  input: Record<string, unknown>,
) => unknown;

const meetingFormats: readonly MeetingFormat[] = [
  "自由討議",
  "賛否の比較",
  "相互レビュー",
  "ブレインストーミング",
];
const idPattern = /^[a-zA-Z0-9_.-]{1,128}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const agentPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const memberMentionPattern = /^@member:[a-z0-9_]{3,20}$/;
const forbiddenText = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const forbiddenFilename = /[\\/:*?"<>|]/;
const totalFileBytes = 20 * 1024 * 1024;
const pngPlaceholder = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function fail(status: number, code: string, message: string): never {
  throw new QuestForgeApiError(status, code, message);
}

function invalid(message = "Check the input fields."): never {
  return fail(400, "invalid_focus_input", message);
}

function missing(): never {
  return fail(404, "channel_unavailable", "Channel or message unavailable.");
}

function conflict(): never {
  return fail(409, "focus_changed", "The workspace changed. Reload before writing.");
}

function objectInput(value: unknown, keys: readonly string[]): InputRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return invalid();
  const record = value as InputRecord;
  for (const key of Object.keys(record)) {
    if (record[key] !== undefined && !keys.includes(key)) return invalid();
  }
  return record;
}

function idValue(value: unknown): string {
  if (typeof value !== "string" || !idPattern.test(value)) return invalid();
  return value;
}

function uuidValue(value: unknown): string {
  if (typeof value !== "string" || !uuidPattern.test(value)) return invalid();
  return value;
}

function agentValue(value: unknown): string {
  if (typeof value !== "string" || !agentPattern.test(value)) return invalid();
  return value;
}

function flagValue(value: unknown): boolean {
  if (typeof value !== "boolean") return invalid();
  return value;
}

function intValue(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return invalid();
  return value;
}

function textValue(value: unknown, max: number): string {
  if (typeof value !== "string") return invalid();
  const text = value.trim();
  if (text.length > max) return invalid();
  return text;
}

function shortValue(value: unknown, max: number): string {
  const text = textValue(value, max);
  if (!text || forbiddenText.test(text)) return invalid();
  return text;
}

function agentsValue(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) return invalid();
  return value.map(agentValue);
}

function distinctAgents(value: readonly string[]): void {
  if (new Set(value).size !== value.length) return invalid("Check for inactive or duplicate agents.");
}

function mentionsValue(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) return invalid();
  const mentions: string[] = [];
  for (const item of value) {
    if (
      typeof item !== "string" ||
      (item !== "@owner" && !memberMentionPattern.test(item) && !agentPattern.test(item))
    ) {
      return invalid();
    }
    mentions.push(item);
  }
  return [...new Set(mentions)];
}

function formatValue(value: unknown): MeetingFormat {
  if (typeof value !== "string" || !meetingFormats.includes(value as MeetingFormat)) return invalid();
  return value as MeetingFormat;
}

function fileTypeValue(value: unknown): FileType {
  if (typeof value !== "string" || !(fileTypes as readonly string[]).includes(value)) return invalid();
  return value as FileType;
}

function emojiValue(value: unknown): string {
  if (typeof value !== "string" || !(reactionChoices as readonly string[]).includes(value)) return invalid();
  return value;
}

function filterValue(value: unknown): "threads" | "mentions" | "unread" {
  if (value !== "threads" && value !== "mentions" && value !== "unread") return invalid();
  return value;
}

function statusValue(value: unknown): Channel["status"] {
  if (value !== "open" && value !== "paused" && value !== "closed") return invalid();
  return value;
}

function meetingSpec(value: unknown): MeetingSpec {
  const input = objectInput(value, ["chair", "format", "minutes", "limit"]);
  return {
    chair: agentValue(input.chair),
    format: formatValue(input.format),
    minutes: intValue(input.minutes, 1, 180),
    limit: intValue(input.limit, 1, 100),
  };
}

function parseFile(value: unknown): { name: string; type: FileType; data: string } {
  const input = objectInput(value, ["name", "type", "data"]);
  const name = shortValue(input.name, 120);
  if (forbiddenFilename.test(name)) return invalid("Invalid attachment name.");
  const type = fileTypeValue(input.type);
  if (typeof input.data !== "string" || input.data.length < 4 || input.data.length > 699052) return invalid();
  return { name, type, data: input.data };
}

function checkFile(shape: { name: string; type: FileType; data: string }): { file: FilePayload; size: number } {
  let binary: string;
  try {
    binary = atob(shape.data);
  } catch {
    return invalid("Invalid attachment encoding.");
  }
  if (!binary.length || binary.length > fileLimit || btoa(binary) !== shape.data) {
    return invalid("Invalid attachment size.");
  }
  const type = shape.type;
  const valid =
    type === "image/png"
      ? binary.startsWith("\x89PNG\r\n\x1a\n")
      : type === "image/jpeg"
        ? binary.charCodeAt(0) === 0xff && binary.charCodeAt(1) === 0xd8 && binary.charCodeAt(2) === 0xff
        : type === "image/webp"
          ? binary.startsWith("RIFF") && binary.slice(8, 12) === "WEBP"
          : type === "application/pdf"
            ? binary.startsWith("%PDF-")
            : !binary.includes("\x00");
  if (!valid) return invalid("Attachment format mismatch.");
  return { file: { name: shape.name, type, data: shape.data }, size: binary.length };
}

function meetingRemaining(meeting: Meeting, status: Channel["status"], at = Date.now()): number {
  const since = Date.parse(meeting.since);
  const elapsed = status === "open" && Number.isFinite(since) ? Math.max(0, at - since) : 0;
  return Math.max(0, meeting.remaining - elapsed);
}

function exposePost(post: Post): Post {
  return {
    id: post.id,
    seq: post.seq,
    channel: post.channel,
    parent: post.parent,
    author: post.author,
    label: post.label,
    content: post.content,
    mentions: [...post.mentions],
    ...(post.mentionedMe !== undefined ? { mentionedMe: post.mentionedMe } : {}),
    ...(post.mentionRead !== undefined ? { mentionRead: post.mentionRead } : {}),
    sentAt: post.sentAt,
    replies: post.replies,
    file: post.file ? { ...post.file } : null,
    reactions: post.reactions.map((reaction) => ({ ...reaction })),
  };
}

function exposeChannel(channel: Channel): Channel {
  return {
    id: channel.id,
    own: channel.own,
    shared: channel.shared,
    name: channel.name,
    topic: channel.topic,
    agents: [...channel.agents],
    meeting: channel.meeting ? { ...channel.meeting } : null,
    status: channel.status,
    version: channel.version,
    createdAt: channel.createdAt,
    updatedAt: channel.updatedAt,
  };
}

function base64Bytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64Text(value: string): string {
  return base64Bytes(new TextEncoder().encode(value));
}

function fallbackFile(post: Post): FilePayload {
  const file = post.file!;
  const type = fileTypeValue(file.type);
  const data =
    type === "image/png"
      ? pngPlaceholder
      : type === "application/pdf"
        ? base64Text("%PDF-1.4\n%%EOF\n")
        : base64Text(post.content || file.name);
  return { name: file.name, type, data };
}

export function createDemoChat(initial: FocusSnapshot): { handle: Handler } {
  const posts = new Map<string, Post>();
  for (const post of initial.recent) if (!posts.has(post.id)) posts.set(post.id, post);
  for (const post of initial.unreadMentions) if (!posts.has(post.id)) posts.set(post.id, post);

  const initialUnreadIds = new Set(initial.unreadMentions.map((post) => post.id));
  const directed = new Set<string>();
  for (const post of posts.values()) {
    const channel = initial.channels.find((item) => item.id === post.channel);
    const selfHandle = channel?.members?.find((member) => member.self)?.handle;
    const inferred =
      post.mentionedMe === undefined &&
      post.author !== "self" &&
      ((channel?.own === true && post.mentions.includes("@owner")) ||
        (channel?.shared === true &&
          selfHandle !== undefined &&
          post.mentions.includes("@member:" + selfHandle)));
    if (post.mentionedMe === true || initialUnreadIds.has(post.id) || inferred) {
      directed.add(post.id);
      post.mentionedMe = true;
      post.mentionRead = initialUnreadIds.has(post.id) ? false : Boolean(post.mentionRead);
    }
  }

  const replyParents = new Set<string>();
  const childCounts = new Map<string, number>();
  for (const post of posts.values()) {
    if (!post.parent) continue;
    const parent = posts.get(post.parent);
    if (!parent || parent.channel !== post.channel) continue;
    replyParents.add(parent.id);
    childCounts.set(parent.id, (childCounts.get(parent.id) ?? 0) + 1);
  }
  for (const [parentId, count] of childCounts) {
    const parent = posts.get(parentId);
    if (parent && parent.replies < count) parent.replies = count;
  }

  const recentCap = Math.max(8, initial.recent.length);
  let nextSeq = 1;
  for (const post of posts.values()) {
    if (Number.isFinite(post.seq)) nextSeq = Math.max(nextSeq, post.seq + 1);
  }

  const countUnread = () => {
    let count = 0;
    for (const postId of directed) {
      const post = posts.get(postId);
      if (post && !post.mentionRead) count += 1;
    }
    return count;
  };
  const hiddenUnread = initial.moreMentions ? Math.max(0, 7 - countUnread()) : 0;

  const receipts = new Map<string, { digest: string; id: string; seq: number }>();
  const fileData = new Map<string, FilePayload>();
  let ownedFileBytes = 0;
  for (const post of posts.values()) {
    if (post.file && post.author === "self") ownedFileBytes += post.file.bytes;
  }

  const findChannel = (channelId: string): Channel | undefined =>
    initial.channels.find((channel) => channel.id === channelId);

  function syncSnapshot(): void {
    const ordered = [...posts.values()].sort((left, right) => right.seq - left.seq);
    initial.recent.splice(0, initial.recent.length, ...ordered.slice(0, recentCap));
    const unread = ordered.filter((post) => directed.has(post.id) && !post.mentionRead);
    initial.unreadMentions.splice(0, initial.unreadMentions.length, ...unread.slice(0, 6));
    initial.moreMentions = unread.length + hiddenUnread > 6;
  }

  function ensureOpen(channel: Channel): void {
    if (
      channel.status !== "open" ||
      (channel.meeting !== null && meetingRemaining(channel.meeting, channel.status) <= 0)
    ) {
      fail(409, "channel_closed", "Channel paused, closed or expired.");
    }
  }

  function pagePosts(
    matches: (post: Post) => boolean,
    before?: number,
    after?: number,
  ): { items: Post[]; more: boolean } {
    const sorted = [...posts.values()].filter(matches).sort((left, right) => left.seq - right.seq);
    const selected =
      after !== undefined
        ? sorted.filter((post) => post.seq > after).slice(0, 51)
        : (before !== undefined ? sorted.filter((post) => post.seq < before) : sorted).slice(-51);
    const items = after !== undefined ? selected.slice(0, 50) : selected.slice(-50);
    return { items, more: selected.length > 50 };
  }

  function history(raw: unknown): Messages {
    const input = objectInput(raw, ["channel", "before", "after", "parent", "message", "query", "files", "roots"]);
    const channelId = idValue(input.channel);
    const before = input.before === undefined ? undefined : intValue(input.before, 1);
    const after = input.after === undefined ? undefined : intValue(input.after, 0);
    const parent = input.parent === undefined ? undefined : idValue(input.parent);
    const message = input.message === undefined ? undefined : idValue(input.message);
    const query = input.query === undefined ? undefined : shortValue(input.query, 120);
    const files = input.files === undefined ? undefined : flagValue(input.files);
    const roots = input.roots === undefined ? undefined : flagValue(input.roots);
    if (before !== undefined && after !== undefined) return invalid();
    if (roots && (parent !== undefined || message !== undefined)) return invalid();

    const channel = findChannel(channelId) ?? missing();
    const needle = query?.toLowerCase();
    const page = pagePosts(
      (post) =>
        post.channel === channelId &&
        (parent === undefined || post.parent === parent) &&
        (message === undefined || post.id === message) &&
        (needle === undefined || post.content.toLowerCase().includes(needle)) &&
        (!files || post.file !== null) &&
        (!roots || post.parent === null),
      before,
      after,
    );
    const result: Messages = {
      messages: page.items.map(exposePost),
      more: page.more,
      channelVersion: channel.version,
    };
    if (parent !== undefined) {
      const root = posts.get(parent);
      if (!root || root.channel !== channelId || root.parent !== null) return missing();
      result.parent = exposePost(root);
    }
    return result;
  }

  function search(raw: unknown): Messages {
    const input = objectInput(raw, ["query", "files", "before", "filter"]);
    const query = input.query === undefined ? undefined : shortValue(input.query, 120);
    const files = input.files === undefined ? undefined : flagValue(input.files);
    const before = input.before === undefined ? undefined : intValue(input.before, 1);
    const filter = input.filter === undefined ? undefined : filterValue(input.filter);
    const needle = query?.toLowerCase();
    const page = pagePosts((post) => {
      if (needle !== undefined && !post.content.toLowerCase().includes(needle)) return false;
      if (files && post.file === null) return false;
      if (filter === "threads") {
        return post.parent === null && (post.replies > 0 || replyParents.has(post.id));
      }
      if (filter === "mentions" || filter === "unread") {
        if (!directed.has(post.id)) return false;
        return filter === "mentions" || !post.mentionRead;
      }
      return true;
    }, before);
    return { messages: page.items.map(exposePost), more: page.more };
  }

  function postMessage(raw: unknown): PostReceipt {
    const input = objectInput(raw, ["channel", "requestId", "content", "parent", "mentions", "file"]);
    const channelId = idValue(input.channel);
    const requestId = uuidValue(input.requestId);
    if (typeof input.content !== "string") return invalid();
    const content = input.content.trim();
    if (content.length > 4000) return invalid();
    const parentId = input.parent === undefined ? undefined : idValue(input.parent);
    const mentions = mentionsValue(input.mentions);
    const fileShape = input.file === undefined ? undefined : parseFile(input.file);

    const channel = findChannel(channelId) ?? missing();
    if (!content && !fileShape) return invalid();
    const file = fileShape ? checkFile(fileShape) : undefined;
    for (const mention of mentions) {
      if (mention === "@owner" || mention.startsWith("@member:")) continue;
      if (!channel.agents.includes(mention)) return invalid("Mention a participant of this channel.");
    }
    const handles = mentions
      .filter((mention) => mention.startsWith("@member:"))
      .map((mention) => mention.slice(8));
    if (handles.length) {
      if (!channel.shared) return invalid("Choose a guild member.");
      const members = channel.members ?? [];
      if (handles.some((handle) => !members.some((member) => member.handle === handle))) {
        return invalid("Mention a current guild member.");
      }
    }

    const digest = JSON.stringify([content, parentId ?? null, mentions, file ? file.file : null]);
    const receiptKey = channelId + "\u0000" + requestId;
    const prior = receipts.get(receiptKey);
    if (prior) {
      if (prior.digest !== digest) {
        return fail(409, "focus_request_reused", "Message request ID already used for different content.");
      }
      return { id: prior.id, seq: prior.seq, replayed: true };
    }

    ensureOpen(channel);
    let parentPost: Post | undefined;
    if (parentId !== undefined) {
      parentPost = posts.get(parentId);
      if (!parentPost || parentPost.channel !== channelId || parentPost.parent !== null) {
        if (file) return fail(409, "attachment_not_saved", "Check the storage limit and channel access.");
        return conflict();
      }
    }
    if (file && ownedFileBytes + file.size > totalFileBytes) {
      return fail(409, "attachment_not_saved", "Check the storage limit and channel access.");
    }

    const seq = nextSeq++;
    const postId = crypto.randomUUID();
    const post: Post = {
      id: postId,
      seq,
      channel: channelId,
      parent: parentId ?? null,
      author: "self",
      label: "メンバー",
      content,
      mentions,
      sentAt: new Date().toISOString(),
      replies: 0,
      file: file ? { name: file.file.name, type: file.file.type, bytes: file.size } : null,
      reactions: [],
    };
    posts.set(postId, post);
    receipts.set(receiptKey, { digest, id: postId, seq });
    if (file) {
      fileData.set(postId, file.file);
      ownedFileBytes += file.size;
    }
    if (parentPost) {
      parentPost.replies += 1;
      replyParents.add(parentPost.id);
    }
    syncSnapshot();
    return { id: postId, seq, replayed: false };
  }

  function markMention(raw: unknown): { message: string; read: boolean } {
    const input = objectInput(raw, ["message", "read"]);
    const messageId = idValue(input.message);
    const read = flagValue(input.read);
    const post = posts.get(messageId);
    if (!post || !directed.has(messageId)) return missing();
    post.mentionRead = read;
    syncSnapshot();
    return { message: messageId, read };
  }

  function react(raw: unknown): { message: string; emoji: string; active: boolean } {
    const input = objectInput(raw, ["channel", "message", "emoji", "active"]);
    const channelId = idValue(input.channel);
    const messageId = idValue(input.message);
    const emoji = emojiValue(input.emoji);
    const active = flagValue(input.active);
    const channel = findChannel(channelId) ?? missing();
    ensureOpen(channel);
    const post = posts.get(messageId);
    if (!post || post.channel !== channelId) return missing();

    const reactions = post.reactions;
    const index = reactions.findIndex((reaction) => reaction.emoji === emoji);
    if (active) {
      if (index < 0) reactions.push({ emoji, count: 1, mine: true });
      else if (!reactions[index]!.mine) {
        reactions[index]!.mine = true;
        reactions[index]!.count += 1;
      }
    } else if (index >= 0 && reactions[index]!.mine) {
      reactions[index]!.count -= 1;
      if (reactions[index]!.count <= 0) reactions.splice(index, 1);
      else reactions[index]!.mine = false;
    }
    reactions.sort((left, right) =>
      left.emoji < right.emoji ? -1 : left.emoji > right.emoji ? 1 : 0,
    );
    syncSnapshot();
    return { message: messageId, emoji, active };
  }

  function getFile(messageId: string): FilePayload {
    const post = posts.get(messageId);
    if (!post || !post.file || !findChannel(post.channel)) return missing();
    let payload = fileData.get(messageId);
    if (!payload) {
      payload = fallbackFile(post);
      fileData.set(messageId, payload);
    }
    return { ...payload };
  }

  function removeFile(raw: unknown): { removed: string } {
    const input = objectInput(raw, ["channel", "message"]);
    const channelId = idValue(input.channel);
    const messageId = idValue(input.message);
    const post = posts.get(messageId);
    if (
      !post ||
      post.channel !== channelId ||
      !post.file ||
      post.author !== "self" ||
      !findChannel(channelId)
    ) {
      return missing();
    }
    ownedFileBytes = Math.max(0, ownedFileBytes - post.file.bytes);
    post.file = null;
    fileData.delete(messageId);
    syncSnapshot();
    return { removed: messageId };
  }

  function createChannel(raw: unknown): { channel: Channel } {
    const input = objectInput(raw, ["name", "topic", "agents", "shared", "meeting", "requestId"]);
    const requestId = uuidValue(input.requestId);
    const name = shortValue(input.name, 60);
    const topic = textValue(input.topic, 500);
    const agents = agentsValue(input.agents);
    const shared = flagValue(input.shared);
    const meeting = input.meeting === undefined ? undefined : meetingSpec(input.meeting);
    distinctAgents(agents);
    if (meeting && !agents.includes(meeting.chair)) {
      return invalid("Choose a meeting chair from the participants.");
    }
    if (meeting && agents.length > initial.preferences.controls.participants) {
      return invalid("Check the meeting participant limit.");
    }

    const existing = findChannel(requestId);
    if (existing) {
      const sameMeeting =
        !meeting && existing.meeting === null
          ? true
          : !!meeting &&
            !!existing.meeting &&
            existing.meeting.chair === meeting.chair &&
            existing.meeting.format === meeting.format &&
            existing.meeting.minutes === meeting.minutes &&
            existing.meeting.limit === meeting.limit;
      const same =
        existing.own &&
        existing.name === name &&
        existing.topic === topic &&
        existing.agents.length === agents.length &&
        existing.agents.every((agent, index) => agent === agents[index]) &&
        existing.shared === shared &&
        sameMeeting;
      if (same) return { channel: exposeChannel(existing) };
      return fail(409, "channel_duplicate", "Channel name or ID already used, or channel limit reached.");
    }

    const ownedCount = initial.channels.filter((channel) => channel.own).length;
    const duplicateName =
      !meeting &&
      initial.channels.some(
        (channel) =>
          channel.own &&
          channel.meeting === null &&
          channel.status !== "closed" &&
          channel.name.toLowerCase() === name.toLowerCase(),
      );
    if (ownedCount >= 200 || duplicateName) {
      return fail(409, "channel_duplicate", "Channel name or ID already used, or channel limit reached.");
    }

    const at = new Date().toISOString();
    const channel: Channel = {
      id: requestId,
      own: true,
      shared,
      name,
      topic,
      agents: [...agents],
      meeting: meeting
        ? {
            ...meeting,
            remaining: meeting.minutes * 60000,
            since: at,
            minutesText: "",
          }
        : null,
      status: meeting && initial.preferences.controls.paused ? "paused" : "open",
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    initial.channels.unshift(channel);
    return { channel: exposeChannel(channel) };
  }

  function updateChannel(raw: unknown): { channel: Channel } {
    const input = objectInput(raw, [
      "channel",
      "version",
      "status",
      "name",
      "topic",
      "agents",
      "minutesText",
    ]);
    const channelId = idValue(input.channel);
    const version = intValue(input.version, 0);
    const status = input.status === undefined ? undefined : statusValue(input.status);
    const name = input.name === undefined ? undefined : shortValue(input.name, 60);
    const topic = input.topic === undefined ? undefined : textValue(input.topic, 500);
    const agents = input.agents === undefined ? undefined : agentsValue(input.agents);
    const minutesText = input.minutesText === undefined ? undefined : textValue(input.minutesText, 8000);

    const channel = findChannel(channelId) ?? missing();
    if (!channel.own) return missing();
    if (channel.version !== version) return conflict();
    if (agents) distinctAgents(agents);

    const nextStatus = status ?? channel.status;
    const at = new Date().toISOString();
    let nextMeeting: Meeting | null = null;
    if (channel.meeting) {
      if (
        agents !== undefined ||
        name !== undefined ||
        topic !== undefined ||
        (channel.status === "closed" && nextStatus !== "closed")
      ) {
        return invalid();
      }
      nextMeeting = { ...channel.meeting };
      nextMeeting.remaining = meetingRemaining(nextMeeting, channel.status, Date.parse(at));
      if (nextStatus === "open" && nextMeeting.remaining <= 0) {
        return fail(409, "meeting_ended", "This meeting has ended.");
      }
      nextMeeting.since = at;
      if (minutesText !== undefined) nextMeeting.minutesText = minutesText;
      if (nextStatus === "open" && initial.preferences.controls.paused) {
        return fail(409, "agent_paused", "Resume chat activity first.");
      }
    } else if (nextStatus === "paused" || minutesText !== undefined) {
      return invalid();
    }

    const nextName = name ?? channel.name;
    if (!channel.meeting && nextStatus !== "closed") {
      const duplicate = initial.channels.some(
        (other) =>
          other.id !== channel.id &&
          other.own &&
          other.meeting === null &&
          other.status !== "closed" &&
          other.name.toLowerCase() === nextName.toLowerCase(),
      );
      if (duplicate) return conflict();
    }

    channel.name = nextName;
    channel.topic = topic ?? channel.topic;
    if (agents) channel.agents = [...agents];
    if (nextMeeting) channel.meeting = nextMeeting;
    channel.status = nextStatus;
    channel.version += 1;
    channel.updatedAt = at;
    return { channel: exposeChannel(channel) };
  }

  function handle(path: string, method: string, _query: URLSearchParams, input: Record<string, unknown>): unknown {
    if (typeof path !== "string" || typeof method !== "string") return undefined;
    const verb = method.toUpperCase();
    switch (path) {
      case "/v1/focus/history":
        return verb === "POST" ? history(input) : undefined;
      case "/v1/focus/search":
        return verb === "POST" ? search(input) : undefined;
      case "/v1/focus/messages":
        return verb === "POST" ? postMessage(input) : undefined;
      case "/v1/focus/mentions":
        return verb === "PUT" ? markMention(input) : undefined;
      case "/v1/focus/reactions":
        return verb === "PUT" ? react(input) : undefined;
      case "/v1/focus/files":
        return verb === "DELETE" ? removeFile(input) : undefined;
      case "/v1/focus/channels":
        if (verb === "POST") return createChannel(input);
        if (verb === "PATCH") return updateChannel(input);
        return undefined;
      default: {
        const match = /^\/v1\/focus\/files\/([^/]+)$/.exec(path);
        if (!match || verb !== "GET") return undefined;
        return getFile(decodeURIComponent(match[1]!));
      }
    }
  }

  return { handle };
}
