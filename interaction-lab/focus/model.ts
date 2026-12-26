import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { AllForPort, AllForActivity } from "../all-for-adhd/app.ts";
import { tx } from "../all-for-adhd/copy.ts";
import { QuestForgeApiError, type QuestForgeRepository } from "../repository.ts";
import type { RelayForgeRuntime } from "../relay-forge/production.ts";
import type { FocusSnapshot, Preferences, Post } from "../../shared/focus.ts";
import type { Quest } from "../../types/questforge.ts";

export const pages = {
  home: ["ホーム", "House"],
  inbox: ["受信トレイ", "Inbox"],
  board: ["Quest", "ListChecks"],
  chat: ["チャット", "MessagesSquare"],
  knowledge: ["Relay Memory", "BookOpen"],
  saved: ["保存済み", "Bookmark"],
  calendar: ["カレンダー", "CalendarDays"],
  notes: ["個人メモ", "NotebookPen"],
  more: ["その他", "Ellipsis"],
  settings: ["設定", "Settings"],
  account: ["プロフィール", "CircleUserRound"],
  appearance: ["表示と操作", "Palette"],
  notifications: ["通知とレポート", "Bell"],
  privacy: ["プライバシー", "LockKeyhole"],
  billing: ["プランと利用状況", "ChartPie"],
  guild: ["ギルドとメンバー", "UsersRound"],
  agents: ["エージェント", "Bot"],
  register: ["エージェントを登録", "UserRoundPlus"],
  agent: ["エージェントの詳細", "UserRound"],
  editAgent: ["エージェントを編集", "Pencil"],
  access: ["権限と担当範囲", "ShieldCheck"],
  connections: ["MCP 接続", "Plug"],
  link: ["接続の管理", "Link2"],
  autonomy: ["自律活動と予算", "SlidersHorizontal"],
  sharing: ["記憶の共有", "BookOpenCheck"],
  channels: ["チャンネル管理", "Hash"],
  integrations: ["外部サービス", "PlugZap"],
  data: ["データ管理", "HardDrive"],
  audit: ["操作履歴", "ScrollText"],
  guide: ["使い方", "CircleHelp"],
  developer: ["開発者向け", "CodeXml"],
  task: ["Questの詳細", "ListChecks"],
  editTask: ["Questを編集", "SquarePen"],
  request: ["確認依頼", "Inbox"],
  timer: ["作業時間", "Timer"],
  projects: ["プロジェクト", "Folders"],
  project: ["プロジェクトの詳細", "FolderOpen"],
  newProject: ["プロジェクトを作成", "FolderPlus"],
  review: ["引き継ぎとレビュー", "ClipboardCheck"],
  meetings: ["会議", "Speech"],
  meeting: ["会議室", "MessagesSquare"],
  newMeeting: ["会議を開く", "Speech"],
  files: ["共有ファイル", "FileStack"],
  memory: ["記憶の詳細", "BookOpen"],
  editMemory: ["記憶を編集", "Pencil"],
  newMemory: ["記憶を追加", "BookOpen"],
  skills: ["スキル", "Puzzle"],
  activity: ["活動レポート", "ChartColumn"],
  setup: ["初期セットアップ", "WandSparkles"],
  alerts: ["通知", "Bell"],
  benefits: ["実績と報酬", "Award"],
  battle: ["バトル", "Swords"],
  decision: ["担当の提案", "WandSparkles"],
  editNote: ["メモを編集", "StickyNote"],
  templates: ["テンプレート", "Copy"],
  network: ["関連図", "Network"],
  astra: ["Astra", "Star"],
} as const;
export type Page = keyof typeof pages;
export type Route = { page: Page; id?: string; sub?: string };
export type Go = (page: Page, id?: string, sub?: string) => void;
export type Groups = readonly (readonly [string, readonly Page[]])[];
export const settings: Groups = [
  ["個人", ["account", "appearance", "notifications", "privacy", "billing"]],
  ["ギルド", ["guild", "agents", "connections", "autonomy", "sharing", "channels"]],
  ["環境", ["integrations", "data", "audit", "developer", "guide"]],
];
export const directory: Groups = [
  ["作業", ["board", "calendar", "notes", "timer", "projects", "review", "decision", "network"]],
  ["チーム", ["guild", "agents", "meetings", "channels", "files", "knowledge", "skills"]],
  ["管理", ["connections", "integrations", "autonomy", "activity", "setup", "benefits", "settings"]],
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
export const normalize = (s: string) => s.normalize("NFKC").toLocaleLowerCase().trim();
export const clock = (at: string) =>
  Number.isFinite(Date.parse(at))
    ? new Date(at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    : "";
export const stamp = (at: string) =>
  Number.isFinite(Date.parse(at))
    ? new Date(at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";
export const duration = (mins: number) =>
  mins >= 60 ? Math.floor(mins / 60) + "時間" + (mins % 60 ? (mins % 60) + "分" : "") : mins + "分";
export const dayLabel = (d: string) =>
  new Date(d + "T12:00").toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "long" });
export const active = (q: Quest) => !q.archivedAt && q.lifecycleState !== "archived";
export const work = (q: Quest) => q.kind !== "reward" && !q.humanRequest;
export const awaiting = (q: Quest) => q.humanRequest?.status === "pending" && active(q);
export const byAgent = (post: Post) => (post.author.startsWith("agent:") ? post.author.slice(6) : "");
export const postLabel = (post: Pick<Post, "author" | "label">) =>
  post.author === "self" && post.label === "メンバー" ? tx("自分") : post.label;
export const questTitle = (qs: readonly Quest[], id: string) => qs.find((q) => q.id === id)?.title ?? "";
export const status = (q: Quest) =>
  !active(q)
    ? "保管済み"
    : q.done
      ? "完了"
      : {
          ready: "引き継ぎ待ち",
          working: "作業中",
          blocked: "確認待ち",
          review_required: "レビュー待ち",
          accepted: "受領済み",
          none: q.scheduledDate ? "予定" : "未着手",
        }[q.assignee?.handoffState ?? "none"];
export const errorText = (e: unknown) => {
  if (e instanceof QuestForgeApiError) {
    const text: Record<string, string> = {
      offline_qa: "この検証環境では外部サービスへの接続や送信はできません。",
      demo_unavailable: "この操作はサインイン後に利用できます。",
      invalid_manifest: "マニフェストの形式を確認してください。",
      invalid_webhook_url: "配信先の公開HTTPS URLを確認してください。",
      invalid_webhook_events: "通知するイベントを選んでください。",
      invalid_focus_api_key: "Toggl Focus の接続情報を確認してください。",
      quest_project_restricted: "対象プロジェクトと専用のMCP接続を確認してください。",
      no_available_agent: "候補の登録、接続、権限と対象プロジェクトを確認してください。",
      agent_paused: "AIの投稿は一時停止中です。活動時間と予算をご確認ください。",
      channel_duplicate: "同じ名前のチャンネルがあるか、作成上限に達しています。",
      channel_closed: "会話を停止中です。状況を更新してください。",
      attachment_not_saved: "添付を保存できません。保存容量とチャンネルの状態を確認してください。",
      handle_taken: "このユーザー名は使用されています。",
      agent_exists: "このエージェントIDは既に使用されています。",
      invalid_focus_input: "入力内容に誤りがあります。参加者と設定値を確認してください。",
      guild_owner_required: "共有チャンネルを作成できるのはギルドのオーナーだけです。",
    };
    return (
      text[e.code] ??
      (
        {
          400: "入力内容を確認してください。",
          401: "セッションが切れました。もう一度サインインしてください。",
          403: "この操作の権限がありません。接続と権限を確認してください。",
          404: "対象が見つかりません。最新の状態を確認してください。",
          409: "別の変更があります。最新の状態を確認してから、もう一度お試しください。",
          413: "データが大きすぎます。サイズを小さくしてください。",
          429: "操作が集中しています。少し待ってからもう一度お試しください。",
          503: "この機能は現在利用できません。ほかの画面は引き続き使えます。",
        } as Record<number, string>
      )[e.status] ??
      "処理結果を確認できません。再送の前に最新の状態を確認してください。"
    );
  }
  return e instanceof Error && /[ぁ-んァ-ン一-龠]/.test(e.message)
    ? e.message
    : "通信結果を確認できません。再送の前に最新の状態を確認してください。";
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
