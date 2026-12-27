import { DisplayError, msg } from "./text.ts";
import type { QuestForgeRepository } from "../repository.ts";
import {
  KNOWLEDGE_EPISTEMICS,
  KNOWLEDGE_KINDS,
  type KnowledgeItem,
  type KnowledgeSource,
} from "../../shared/knowledge.ts";
import type { Channel } from "../../shared/focus.ts";
import type { Workspace } from "./model.ts";

const KNOWLEDGE_PAGE_LIMIT = 50;
const MAX_PAGES = 10_000;

const KNOWLEDGE_MISSING = msg("Relay Memoryの項目が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const KNOWLEDGE_INVALID = msg("Relay Memoryの項目形式が正しくないため、書き出しを中断しました。もう一度お試しください。");
const KNOWLEDGE_PAGE_MISSING =
  msg("Relay Memoryの取得結果が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const KNOWLEDGE_VERSION_MISSING =
  msg("Relay Memoryの版情報が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const KNOWLEDGE_RETRY =
  msg("Relay Memoryの内容が更新された可能性があります。最新の状態を確認してから、もう一度お試しください。");
const KNOWLEDGE_LIMIT = msg("Relay Memoryの取得が完了しないため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_MISSING = msg("会話履歴の投稿が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_RESPONSE_MISSING =
  msg("会話履歴の取得結果が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_ATTACHMENT_MISSING =
  msg("会話履歴の添付情報が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_PAGING = msg("会話履歴のページングが進まないため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_PAGE_MISSING =
  msg("会話履歴のページまたは投稿が欠損しているため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_DUPLICATE =
  msg("会話履歴に重複した投稿が含まれているため、書き出しを中断しました。もう一度お試しください。");
const CONVERSATION_LIMIT = msg("会話履歴の取得が完了しないため、書き出しを中断しました。もう一度お試しください。");

const SCOPES = ["global", "project", "quest"] as const;
const EXPORTED_STATUSES = ["active", "superseded"] as const;
const AVAILABILITIES = ["reported", "verified", "unavailable"] as const;

export interface KnowledgeExportItem {
  id: string;
  revision: number;
  title: string;
  content: string;
  kind: KnowledgeItem["kind"];
  scope: KnowledgeItem["scope"];
  projectId: string | null;
  questId: string | null;
  epistemic: KnowledgeItem["epistemic"];
  status: KnowledgeItem["status"];
  reviewRequired: boolean;
  reason: string;
  updatedAt: string;
  sources: KnowledgeSource[];
  conflicts: string[];
  authoritative: boolean;
}

export interface KnowledgeExport {
  format: "guilduo-knowledge";
  schemaVersion: 1;
  exportedAt: string;
  items: KnowledgeExportItem[];
}

export interface ConversationAttachment {
  name: string;
  type: string;
  bytes: number;
}

export interface ConversationReaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface ConversationMessage {
  id: string;
  seq: number;
  parent: string | null;
  author: string;
  label: string;
  content: string;
  sentAt: string;
  replies: number;
  mentions: string[];
  file: ConversationAttachment | null;
  reactions: ConversationReaction[];
}

export interface ConversationExport {
  format: "guilduo-conversation";
  schemaVersion: 1;
  exportedAt: string;
  channel: {
    id: string;
    name: string;
    topic: string;
    own: boolean;
    shared: boolean;
    status: Channel["status"];
    createdAt: string;
    updatedAt: string;
  };
  messages: ConversationMessage[];
}

function objectValue(value: unknown, message: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new DisplayError(message);
  return value as Record<string, unknown>;
}

function stringValue(value: unknown, message: string): string {
  if (typeof value !== "string") throw new DisplayError(message);
  return value;
}

function nonEmptyString(value: unknown, message: string): string {
  if (typeof value !== "string" || !value) throw new DisplayError(message);
  return value;
}

function nullableString(value: unknown, message: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new DisplayError(message);
  return value;
}

function nonNegativeInteger(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new DisplayError(message);
  return value;
}

function positiveInteger(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new DisplayError(message);
  return value;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[]): T | null {
  return typeof value === "string" && (choices as readonly string[]).includes(value) ? (value as T) : null;
}

function knowledgeExportItem(raw: unknown): KnowledgeExportItem | null {
  const item = objectValue(raw, KNOWLEDGE_MISSING);
  if (item.origin === "private_note" || item.kind === "note" || item.status === "deleted") return null;
  const id = nonEmptyString(item.id, KNOWLEDGE_MISSING);
  const revision = positiveInteger(item.revision, KNOWLEDGE_MISSING);
  const title = stringValue(item.title, KNOWLEDGE_MISSING);
  const content = stringValue(item.content, KNOWLEDGE_MISSING);
  const kind = oneOf(item.kind, KNOWLEDGE_KINDS);
  if (!kind) throw new DisplayError(KNOWLEDGE_INVALID);
  const scope = oneOf(item.scope, SCOPES);
  if (!scope) throw new DisplayError(KNOWLEDGE_INVALID);
  const epistemic = oneOf(item.epistemic, KNOWLEDGE_EPISTEMICS);
  if (!epistemic) throw new DisplayError(KNOWLEDGE_INVALID);
  const status = oneOf(item.status, EXPORTED_STATUSES);
  if (!status) throw new DisplayError(KNOWLEDGE_INVALID);
  const projectId = nullableString(item.projectId, KNOWLEDGE_INVALID);
  const questId = nullableString(item.questId, KNOWLEDGE_INVALID);
  if (item.reviewRequired !== undefined && typeof item.reviewRequired !== "boolean") throw new DisplayError(KNOWLEDGE_INVALID);
  if (item.authoritative !== undefined && typeof item.authoritative !== "boolean") throw new DisplayError(KNOWLEDGE_INVALID);
  const reason = stringValue(item.reason, KNOWLEDGE_MISSING);
  const updatedAt = nonEmptyString(item.updatedAt, KNOWLEDGE_MISSING);
  const sourceList: unknown = item.sources;
  if (sourceList !== undefined && !Array.isArray(sourceList)) throw new DisplayError(KNOWLEDGE_INVALID);
  const rawSources: unknown[] = sourceList === undefined ? [] : (sourceList as unknown[]);
  const sources: KnowledgeSource[] = rawSources.map((source) => {
    const value = objectValue(source, KNOWLEDGE_INVALID);
    const availability = oneOf(value.availability, AVAILABILITIES);
    if (!availability) throw new DisplayError(KNOWLEDGE_INVALID);
    return {
      reference: stringValue(value.reference, KNOWLEDGE_INVALID),
      version: stringValue(value.version, KNOWLEDGE_INVALID),
      excerpt: stringValue(value.excerpt, KNOWLEDGE_INVALID),
      availability,
    };
  });
  const conflictList: unknown = item.conflicts;
  if (conflictList !== undefined && !Array.isArray(conflictList)) throw new DisplayError(KNOWLEDGE_INVALID);
  const rawConflicts: unknown[] = conflictList === undefined ? [] : (conflictList as unknown[]);
  const conflicts: string[] = [];
  for (const conflict of rawConflicts) {
    if (typeof conflict !== "string") throw new DisplayError(KNOWLEDGE_INVALID);
    conflicts.push(conflict);
  }
  return {
    id,
    revision,
    title,
    content,
    kind,
    scope,
    projectId,
    questId,
    epistemic,
    status,
    reviewRequired: item.reviewRequired === true,
    reason,
    updatedAt,
    sources,
    conflicts,
    authoritative: item.authoritative === true,
  };
}

function knowledgeChanged(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const value = error as { status?: unknown; code?: unknown };
  return value.status === 409 || value.code === "knowledge_page_changed";
}

export async function exportKnowledge(repo: QuestForgeRepository): Promise<KnowledgeExport> {
  const items: KnowledgeExportItem[] = [];
  const seenIds = new Set<string>();
  const seenCursors = new Set<number>();
  let cursor: number | null = null;
  let pageVersion: string | undefined;
  let pages = 0;
  while (true) {
    pages += 1;
    if (pages > MAX_PAGES) throw new DisplayError(KNOWLEDGE_LIMIT);
    let query = `?includeSuperseded=true&limit=${KNOWLEDGE_PAGE_LIMIT}`;
    if (cursor !== null) {
      if (!pageVersion) throw new DisplayError(KNOWLEDGE_VERSION_MISSING);
      query += `&cursor=${cursor}&pageVersion=${encodeURIComponent(pageVersion)}`;
    }
    let rawPage: unknown;
    try {
      rawPage = await repo.knowledge<unknown>(query);
    } catch (error) {
      if (knowledgeChanged(error)) throw new DisplayError(KNOWLEDGE_RETRY);
      throw error;
    }
    const page = objectValue(rawPage, KNOWLEDGE_PAGE_MISSING);
    if (!Array.isArray(page.items)) throw new DisplayError(KNOWLEDGE_PAGE_MISSING);
    const rawItems: unknown[] = page.items;
    if (rawItems.length > KNOWLEDGE_PAGE_LIMIT)
      throw new DisplayError(msg("Relay Memoryの1ページに50件を超える項目が含まれていたため、書き出しを中断しました。"));
    if (cursor !== null && rawItems.length === 0) throw new DisplayError(KNOWLEDGE_PAGE_MISSING);
    if (page.pageVersion !== undefined && typeof page.pageVersion !== "string")
      throw new DisplayError(KNOWLEDGE_VERSION_MISSING);
    const currentVersion = typeof page.pageVersion === "string" ? page.pageVersion : undefined;
    if (cursor === null) {
      if (currentVersion !== undefined) {
        if (!currentVersion) throw new DisplayError(KNOWLEDGE_VERSION_MISSING);
        pageVersion = currentVersion;
      }
    } else if (currentVersion !== undefined && currentVersion !== pageVersion) {
      throw new DisplayError(KNOWLEDGE_RETRY);
    }
    const nextCursor: unknown = page.nextCursor;
    if (nextCursor !== null) {
      if (
        typeof nextCursor !== "number" ||
        !Number.isSafeInteger(nextCursor) ||
        nextCursor < 1 ||
        nextCursor > 1_000_000
      ) {
        throw new DisplayError(KNOWLEDGE_PAGE_MISSING);
      }
      if (!pageVersion) throw new DisplayError(KNOWLEDGE_VERSION_MISSING);
      if (rawItems.length === 0) throw new DisplayError(KNOWLEDGE_PAGE_MISSING);
      if (nextCursor <= (cursor ?? 0) || seenCursors.has(nextCursor)) throw new DisplayError(KNOWLEDGE_RETRY);
      seenCursors.add(nextCursor);
    }
    for (const rawItem of rawItems) {
      const item = knowledgeExportItem(rawItem);
      if (!item) continue;
      if (seenIds.has(item.id))
        throw new DisplayError(msg("Relay Memoryの取得結果に重複した項目があるため、書き出しを中断しました。"));
      seenIds.add(item.id);
      items.push(item);
    }
    if (nextCursor === null) break;
    if (typeof nextCursor !== "number") throw new DisplayError(KNOWLEDGE_PAGE_MISSING);
    cursor = nextCursor;
  }
  return { format: "guilduo-knowledge", schemaVersion: 1, exportedAt: new Date().toISOString(), items };
}

function attachmentMetadata(value: unknown): ConversationAttachment | null {
  if (value === null || value === undefined) return null;
  const file = objectValue(value, CONVERSATION_ATTACHMENT_MISSING);
  return {
    name: stringValue(file.name, CONVERSATION_ATTACHMENT_MISSING),
    type: stringValue(file.type, CONVERSATION_ATTACHMENT_MISSING),
    bytes: nonNegativeInteger(file.bytes, CONVERSATION_ATTACHMENT_MISSING),
  };
}

function conversationReactions(value: unknown): ConversationReaction[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new DisplayError(CONVERSATION_MISSING);
  const rawReactions: unknown[] = value;
  return rawReactions.map((raw) => {
    const reaction = objectValue(raw, CONVERSATION_MISSING);
    if (reaction.mine !== undefined && typeof reaction.mine !== "boolean") throw new DisplayError(CONVERSATION_MISSING);
    return {
      emoji: stringValue(reaction.emoji, CONVERSATION_MISSING),
      count: nonNegativeInteger(reaction.count, CONVERSATION_MISSING),
      mine: reaction.mine === true,
    };
  });
}

function conversationMentions(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new DisplayError(CONVERSATION_MISSING);
  const rawMentions: unknown[] = value;
  const mentions: string[] = [];
  for (const mention of rawMentions) {
    if (typeof mention !== "string") throw new DisplayError(CONVERSATION_MISSING);
    mentions.push(mention);
  }
  return mentions;
}

function conversationMessage(raw: unknown, channelId: string): ConversationMessage {
  const message = objectValue(raw, CONVERSATION_MISSING);
  if (message.channel !== undefined && message.channel !== null && message.channel !== channelId) {
    throw new DisplayError(msg("会話履歴に別のチャンネルの投稿が含まれているため、書き出しを中断しました。"));
  }
  return {
    id: nonEmptyString(message.id, CONVERSATION_MISSING),
    seq: positiveInteger(message.seq, CONVERSATION_MISSING),
    parent: nullableString(message.parent, CONVERSATION_MISSING),
    author: stringValue(message.author, CONVERSATION_MISSING),
    label: stringValue(message.label, CONVERSATION_MISSING),
    content: stringValue(message.content, CONVERSATION_MISSING),
    sentAt: nonEmptyString(message.sentAt, CONVERSATION_MISSING),
    replies: message.replies === undefined ? 0 : nonNegativeInteger(message.replies, CONVERSATION_MISSING),
    mentions: conversationMentions(message.mentions),
    file: attachmentMetadata(message.file),
    reactions: conversationReactions(message.reactions),
  };
}

export async function exportConversation(request: Workspace["request"], channel: Channel): Promise<ConversationExport> {
  if (!channel || channel.own !== true) throw new DisplayError(msg("本人が所有するチャンネルだけを書き出せます。"));
  const channelId = nonEmptyString(
    channel.id,
    msg("チャンネル情報が欠損しているため、書き出しを中断しました。もう一度お試しください。"),
  );
  const messages: ConversationMessage[] = [];
  const seenIds = new Set<string>();
  const seenSeqs = new Set<number>();
  let before: number | undefined;
  let pages = 0;
  while (true) {
    pages += 1;
    if (pages > MAX_PAGES) throw new DisplayError(CONVERSATION_LIMIT);
    const responseRaw = await request<unknown>(
      "/history",
      before === undefined ? { channel: channelId } : { channel: channelId, before },
    );
    const response = objectValue(responseRaw, CONVERSATION_RESPONSE_MISSING);
    if (!Array.isArray(response.messages)) throw new DisplayError(CONVERSATION_RESPONSE_MISSING);
    if (typeof response.more !== "boolean") throw new DisplayError(CONVERSATION_RESPONSE_MISSING);
    const rawMessages: unknown[] = response.messages;
    if (rawMessages.length === 0) {
      if (response.more) throw new DisplayError(CONVERSATION_PAGE_MISSING);
      if (before !== undefined) throw new DisplayError(CONVERSATION_PAGE_MISSING);
      break;
    }
    const pageMessages = rawMessages.map((rawMessage) => conversationMessage(rawMessage, channelId));
    const bound = before;
    if (bound !== undefined && pageMessages.some((message) => message.seq >= bound))
      throw new DisplayError(CONVERSATION_PAGING);
    for (const message of pageMessages) {
      if (seenIds.has(message.id) || seenSeqs.has(message.seq)) throw new DisplayError(CONVERSATION_DUPLICATE);
      seenIds.add(message.id);
      seenSeqs.add(message.seq);
      messages.push(message);
    }
    if (!response.more) break;
    let oldest = pageMessages[0].seq;
    for (const message of pageMessages) if (message.seq < oldest) oldest = message.seq;
    if (before !== undefined && oldest >= before) throw new DisplayError(CONVERSATION_PAGING);
    before = oldest;
  }
  messages.sort((left, right) => left.seq - right.seq);
  const status: Channel["status"] =
    channel.status === "open" || channel.status === "paused" || channel.status === "closed" ? channel.status : "closed";
  return {
    format: "guilduo-conversation",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    channel: {
      id: channelId,
      name: typeof channel.name === "string" ? channel.name : "",
      topic: typeof channel.topic === "string" ? channel.topic : "",
      own: true,
      shared: channel.shared === true,
      status,
      createdAt: typeof channel.createdAt === "string" ? channel.createdAt : "",
      updatedAt: typeof channel.updatedAt === "string" ? channel.updatedAt : "",
    },
    messages,
  };
}
