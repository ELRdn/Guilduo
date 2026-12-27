import { DisplayError, msg } from "./text.ts";
import { getLocale } from "../../i18n.ts";
import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { AllForPort, AllForActivity } from "../all-for-adhd/app.ts";
import { tx } from "../all-for-adhd/copy.ts";
import { QuestForgeApiError, type QuestForgeRepository } from "../repository.ts";
import type { RelayForgeRuntime } from "../relay-forge/production.ts";
import type { FocusSnapshot, Preferences, Post } from "../../shared/focus.ts";
import type { Quest } from "../../types/questforge.ts";

import type { Page } from "./navigation-copy.ts";
export { pages, type Page } from "./navigation-copy.ts";
export type Route = { page: Page; id?: string; sub?: string };
export type Go = (page: Page, id?: string, sub?: string) => void;
export type Groups = readonly (readonly [string, readonly Page[]])[];
export const settings: Groups = [
  [msg("個人"), ["account", "appearance", "notifications", "privacy", "billing"]],
  [msg("ギルド"), ["guild", "agents", "connections", "autonomy", "sharing", "channels"]],
  [msg("環境"), ["integrations", "data", "audit", "developer", "guide"]],
];
export const directory: Groups = [
  [msg("作業"), ["board", "calendar", "notes", "timer", "projects", "review", "decision", "network"]],
  [msg("チーム"), ["guild", "agents", "meetings", "channels", "files", "knowledge", "skills"]],
  [msg("管理"), ["connections", "integrations", "autonomy", "activity", "setup", "benefits", "settings"]],
];
export const settingPages: Page[] = settings.flatMap(([, ps]) => ps);
export const mainPages: Page[] = ["home", "inbox", "board", "chat", "knowledge", "saved", "calendar", "notes", "more"];
export const previous: Partial<Record<Page, Page>> = {
  request: "inbox",
  task: "board",
  editTask: "board",
  agent: "agents",
  register: "agents",
  editAgent: "agents",
  access: "agents",
  link: "connections",
  meeting: "meetings",
  newMeeting: "meetings",
  editNote: "notes",
  memory: "knowledge",
  newMemory: "knowledge",
  editMemory: "knowledge",
  project: "projects",
  newProject: "projects",
  templates: "setup",
  battle: "benefits",
  astra: "guild",
  alerts: "home",
};
export function selected(page: Page): Page {
  if (mainPages.includes(page) || page === "settings") return page;
  const first = previous[page] ?? page;
  if (mainPages.includes(first)) return first;
  return settingPages.includes(first) ? "settings" : "more";
}
export type Drafts = Map<string, unknown>;
export interface Workspace {
  repo: QuestForgeRepository;
  port: AllForPort;
  runtime: RelayForgeRuntime;
  quests: readonly Quest[];
  focus: FocusSnapshot;
  prefs: Preferences;
  today: string;
  events: readonly AllForActivity[];
  unavailable: boolean;
  navigate: Go;
  replace: Go;
  back: () => void;
  route: Route;
  origin?: Route;
  phone: boolean;
  drafts: Drafts;
  busy: boolean;
  notice: (text: string) => void;
  failure: (error: unknown) => void;
  confirm: (title: string, detail: string, action: string) => Promise<boolean>;
  run: <T>(save: () => Promise<T>, success?: (result: T) => void, notice?: string) => Promise<boolean>;
  updatePrefs: (patch: Partial<Preferences>) => Promise<Preferences>;
  refresh: (full?: boolean) => Promise<void>;
  revision: number;
  request: <T>(path: string, body?: unknown, method?: string) => Promise<T>;
}
export const Current = createContext<Workspace | null>(null);
export function useFocus(): Workspace {
  const value = useContext(Current);
  if (!value) throw Error("Missing Focus workspace");
  return value;
}
export function useDraft<T>(
  key: string,
  initial: () => T,
): [T, Dispatch<SetStateAction<T>>, (saved?: T) => void, boolean] {
  const { drafts } = useFocus();
  const [value, setValue] = useState<T>(() => (drafts.has(key) ? (drafts.get(key) as T) : initial()));
  const latest = useRef(value);
  function change(action: SetStateAction<T>) {
    const next = typeof action === "function" ? (action as (old: T) => T)(latest.current) : action;
    drafts.set(key, next);
    latest.current = next;
    setValue(next);
  }
  function reset(saved?: T) {
    drafts.delete(key);
    latest.current = saved ?? initial();
    setValue(latest.current);
  }
  return [value, change, reset, drafts.has(key)];
}
export const short = (s: string, n = 56) => (s.length > n ? s.slice(0, n) + "…" : s);
export const normalize = (s: string) => s.normalize("NFKC").toLocaleLowerCase(getLocale()).trim();
export const clock = (at: string) =>
  Number.isFinite(Date.parse(at))
    ? new Date(at).toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" })
    : "";
export const stamp = (at: string) =>
  Number.isFinite(Date.parse(at))
    ? new Date(at).toLocaleString(getLocale(), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";
export { duration } from "./text.ts";
export const dayLabel = (d: string) =>
  new Date(d + "T12:00").toLocaleDateString(getLocale(), { month: "long", day: "numeric", weekday: "long" });
export const active = (q: Quest) => !q.archivedAt && q.lifecycleState !== "archived";
export const work = (q: Quest) => q.kind !== "reward" && !q.humanRequest;
export const assigneeName = (q: Quest) => q.assignee.type === "self" ? msg("自分") : q.assignee.label;
export const awaiting = (q: Quest) => q.humanRequest?.status === "pending" && active(q);
export const byAgent = (post: Post) => (post.author.startsWith("agent:") ? post.author.slice(6) : "");
export const postLabel = (post: Pick<Post, "author" | "label">) =>
  post.author === "self" && post.label === "メンバー" ? tx("自分") : post.label;
export const questTitle = (qs: readonly Quest[], id: string) => qs.find((q) => q.id === id)?.title ?? "";
export const status = (q: Quest) =>
  !active(q)
    ? msg("保管済み")
    : q.done
      ? msg("完了")
      : {
          ready: msg("引き継ぎ待ち"),
          working: msg("作業中"),
          blocked: msg("確認待ち"),
          review_required: msg("レビュー待ち"),
          accepted: msg("受領済み"),
          none: q.scheduledDate ? msg("予定") : msg("未着手"),
        }[q.assignee?.handoffState ?? "none"];
export const errorText = (e: unknown) => {
  if (e instanceof QuestForgeApiError) {
    const text: Record<string, string> = {
      offline_qa: msg("この検証環境では外部サービスへの接続や送信はできません。"),
      demo_unavailable: msg("この操作はサインイン後に利用できます。"),
      invalid_manifest: msg("マニフェストの形式を確認してください。"),
      invalid_webhook_url: msg("配信先の公開HTTPS URLを確認してください。"),
      invalid_webhook_events: msg("通知するイベントを選んでください。"),
      invalid_focus_api_key: msg("Toggl Focus の接続情報を確認してください。"),
      quest_project_restricted: msg("対象プロジェクトと専用のMCP接続を確認してください。"),
      no_available_agent: msg("候補の登録、接続、権限と対象プロジェクトを確認してください。"),
      agent_paused: msg("AIの投稿は一時停止中です。活動時間と予算をご確認ください。"),
      channel_duplicate: msg("同じ名前のチャンネルがあるか、作成上限に達しています。"),
      channel_closed: msg("会話を停止中です。状況を更新してください。"),
      attachment_not_saved: msg("添付を保存できません。保存容量とチャンネルの状態を確認してください。"),
      handle_taken: msg("このユーザー名は使用されています。"),
      agent_exists: msg("このエージェントIDは既に使用されています。"),
      invalid_focus_input: msg("入力内容に誤りがあります。参加者と設定値を確認してください。"),
      guild_owner_required: msg("共有チャンネルを作成できるのはギルドのオーナーだけです。"),
    };
    return (
      text[e.code] ??
      (
        {
          400: msg("入力内容を確認してください。"),
          401: msg("セッションが切れました。もう一度サインインしてください。"),
          403: msg("この操作の権限がありません。接続と権限を確認してください。"),
          404: msg("対象が見つかりません。最新の状態を確認してください。"),
          409: msg("別の変更があります。最新の状態を確認してから、もう一度お試しください。"),
          413: msg("データが大きすぎます。サイズを小さくしてください。"),
          429: msg("操作が集中しています。少し待ってからもう一度お試しください。"),
          503: msg("この機能は現在利用できません。ほかの画面は引き続き使えます。"),
        } as Record<number, string>
      )[e.status] ??
      msg("処理結果を確認できません。再送の前に最新の状態を確認してください。")
    );
  }
  return e instanceof DisplayError
    ? e.message
    : msg("通信結果を確認できません。再送の前に最新の状態を確認してください。");
};
export function useLoad<T>(load: () => Promise<T>, key: string, watch = true) {
  const { revision } = useFocus();
  const [record, setRecord] = useState<{ key: string; value?: T; error?: string }>({ key });
  const [step, retry] = useState(0);
  const rev = watch ? revision : 0;
  useEffect(() => {
    let disposed = false;
    load().then(
      (value) => {
        if (!disposed) setRecord({ key, value });
      },
      (error) => {
        if (!disposed) setRecord({ key, error: errorText(error) });
      },
    );
    return () => {
      disposed = true;
    };
  }, [key, rev, step]);
  return {
    value: record.key === key ? record.value : undefined,
    error: record.key === key ? record.error : undefined,
    reload: () => retry((n) => n + 1),
  };
}
export function download(name: string, data: Blob | string) {
  const url = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type: "application/json" }) : data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
