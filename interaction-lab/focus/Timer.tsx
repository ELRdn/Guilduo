import { wallTime, DisplayError, msg } from "./text.ts";
import { getLocale } from "../../i18n.ts";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Quest } from "../../types/questforge.ts";
import {
  entrySeconds,
  localDate,
  wallClockInstant,
  type TimeEntry,
  type WorkPreferences,
  type TimeSource,
} from "../../shared/productivity.ts";
import { sampleTone } from "./tone.ts";
import { useFocus, useLoad } from "./model.ts";
import { questRef } from "../relay-forge/model.ts";
import { Badge, Btn, Empty, Field, Ghost, Group, Hint, Line, Pairs, Primary, Title, Wait } from "./ui.tsx";

interface TimerSnapshot {
  running: TimeEntry | null;
  preferences: WorkPreferences;
  entries: TimeEntry[];
  revision: number;
}

interface EntryEditor {
  id: string;
  questId: string;
  note: string;
  date: string;
  time: string;
  minutes: string;
  seconds: string;
  updatedAt: string;
  originalStartAt: string;
  originalDate: string;
  originalTime: string;
}

type ManualField = "quest" | "date" | "start" | "mins" | "sec" | "form";

interface ManualError {
  field: ManualField;
  message: string;
}

type PendingAction = "timer-start" | "timer-stop" | "entry" | "preferences";

const TIME_SOURCE_OPTIONS: readonly (readonly [TimeSource, string])[] = [
  ["native", msg("Guilduo優先")],
  ["toggl", msg("Toggl優先")],
  ["separate", msg("出所別")],
];
const MAX_ENTRY_MINUTES = 366 * 24 * 60;
const MAX_ENTRY_SECONDS = 366 * 24 * 60 * 60;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isInstant(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isTimeEntry(value: unknown): value is TimeEntry {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id !== "" &&
    typeof value.questId === "string" &&
    value.questId !== "" &&
    typeof value.note === "string" &&
    isInstant(value.startAt) &&
    (value.stopAt === "" || isInstant(value.stopAt)) &&
    typeof value.archived === "boolean" &&
    isInstant(value.updatedAt)
  );
}

function isTimeSource(value: unknown): value is TimeSource {
  return value === "native" || value === "toggl" || value === "separate";
}

function isWorkPreferences(value: unknown): value is WorkPreferences {
  return (
    isRecord(value) &&
    isTimeSource(value.timeSource) &&
    typeof value.timezone === "string" &&
    typeof value.updatedAt === "string" &&
    (value.updatedAt === "" || Number.isFinite(Date.parse(value.updatedAt)))
  );
}

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function effectiveTimezone(preference: string): string {
  const candidate = preference.trim();
  if (!candidate) return browserTimezone();
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate }).format();
    return candidate;
  } catch {
    return browserTimezone();
  }
}

function timeInZone(instant: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instant));
}

function formatDate(date: string): string {
  if (!DATE_PATTERN.test(date)) return date;
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(getLocale(), {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

function isCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function clockMinutes(value: string): number | null {
  if (!TIME_PATTERN.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function entryTitle(entry: TimeEntry, quests: readonly Quest[]): string {
  const note = entry.note.trim();
  if (note) return note;
  return quests.find((quest) => quest.id === entry.questId)?.title || msg("作業記録");
}

function entryDetail(entry: TimeEntry, quests: readonly Quest[], timezone: string): string {
  const quest = quests.find((item) => item.id === entry.questId);
  const date = localDate(new Date(entry.startAt), timezone);
  return [
    formatDate(date),
    wallTime(timeInZone(entry.startAt, timezone)),
    quest ? questRef(String(quest.questNo ?? quest.id)) : "",
  ]
    .filter(Boolean)
    .join("　·　");
}

export async function loadEntries(repo: {
  productivity<T>(path: string, input?: Record<string, unknown>, method?: string): Promise<T>;
}): Promise<{ items: TimeEntry[]; revision: number }> {
  const items: TimeEntry[] = [];
  let cursor: string | null = null;
  let revision: number | null = null;

  for (let guard = 0; guard < 1000; guard += 1) {
    const query = new URLSearchParams({ limit: "200" });
    if (cursor) {
      query.set("cursor", cursor);
      if (revision !== null) query.set("revision", String(revision));
    }
    const page = await repo.productivity<unknown>(`/entries?${query.toString()}`, undefined, "GET");
    if (
      !isRecord(page) ||
      !Array.isArray(page.items) ||
      !isInteger(page.revision) ||
      !(page.nextCursor === null || typeof page.nextCursor === "string")
    ) {
      throw new DisplayError(msg("作業記録を読み込めませんでした。"));
    }

    const pageItems: TimeEntry[] = [];
    for (const item of page.items) {
      if (!isTimeEntry(item)) throw new DisplayError(msg("作業記録を読み込めませんでした。"));
      pageItems.push(item);
    }
    if (revision === null) revision = page.revision;
    else if (revision !== page.revision) throw new DisplayError(msg("作業記録の読み込み中に更新がありました。"));
    items.push(...pageItems);

    if (!page.nextCursor) return { items, revision };
    if (page.nextCursor === cursor) throw new DisplayError(msg("作業記録を読み込めませんでした。"));
    cursor = page.nextCursor;
  }
  throw new DisplayError(msg("作業記録が多すぎるため読み込めませんでした。"));
}

export function Timer() {
  const { repo, run, confirm, quests, today, route, prefs } = useFocus();
  const [now, setNow] = useState(() => Date.now());
  const [timerQuestId, setTimerQuestId] = useState(route.id || "");
  const [timerNote, setTimerNote] = useState("");
  const [timerError, setTimerError] = useState("");
  const [editor, setEditor] = useState<EntryEditor | null>(null);
  const [manualError, setManualError] = useState<ManualError | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [receipt, setReceipt] = useState<{ revision: number; entry: TimeEntry } | null>(null);

  const loaded = useLoad<TimerSnapshot>(async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const [timerResult, preferenceResult, entryResult] = await Promise.all([
        repo.productivity<unknown>("/timer", undefined, "GET"),
        repo.productivity<unknown>("/preferences", undefined, "GET"),
        loadEntries(repo),
      ]);
      if (
        !isRecord(timerResult) ||
        !isInteger(timerResult.revision) ||
        !(timerResult.current === null || isTimeEntry(timerResult.current))
      ) {
        throw new DisplayError(msg("計測状態を読み込めませんでした。"));
      }
      if (
        !isRecord(preferenceResult) ||
        !isInteger(preferenceResult.revision) ||
        !isWorkPreferences(preferenceResult.preferences)
      ) {
        throw new DisplayError(msg("集計設定を読み込めませんでした。"));
      }
      if (timerResult.revision === preferenceResult.revision && timerResult.revision === entryResult.revision) {
        return {
          running: timerResult.current,
          preferences: preferenceResult.preferences,
          entries: entryResult.items,
          revision: timerResult.revision,
        };
      }
    }
    throw new DisplayError(msg("作業時間の読み込み中に更新がありました。再読み込みしてください。"));
  }, "focus-timer");

  // A confirmed start or stop is authoritative while the three reads above
  // catch up. Never apply it over a newer snapshot from another device.
  const snapshot = useMemo(() => {
    const base = loaded.value;
    if (!base || !receipt || base.revision !== receipt.revision) return base;
    const entry = receipt.entry;
    const entries = base.entries.filter((item) => item.id !== entry.id && item.id !== base.running?.id);
    // Switching closes the previous entry at the server's new start time.
    if (!entry.stopAt && base.running && base.running.id !== entry.id)
      entries.push({ ...base.running, stopAt: entry.startAt, updatedAt: entry.startAt });
    return { ...base, running: entry.stopAt ? null : entry, entries: [...entries, entry] };
  }, [loaded.value, receipt]);
  const running = snapshot?.running ?? null;
  const runningId = running?.id ?? "";
  const timezone = snapshot ? effectiveTimezone(snapshot.preferences.timezone) : browserTimezone();
  const todayInZone = snapshot?.preferences.timezone ? localDate(new Date(), timezone) : today;

  useEffect(() => {
    if (!runningId) {
      setNow(Date.now());
      return undefined;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [runningId]);

  useEffect(() => {
    if (!snapshot || pending || editor) return;
    let live = true, checking = false;
    const check = async () => {
      if (checking || document.hidden || !navigator.onLine || document.querySelector("dialog[open]")) return;
      checking = true;
      try {
        const head = await repo.productivity<unknown>("/timer", undefined, "GET");
        if (live && isRecord(head) && isInteger(head.revision) && head.revision > snapshot.revision)
          loaded.reload();
      } catch {
        // Keep the last confirmed entry visible. Normal reload still handles errors.
      } finally {
        checking = false;
      }
    };
    const poll = window.setInterval(() => void check(), runningId ? 8000 : 15000);
    return () => {
      live = false;
      window.clearInterval(poll);
    };
  }, [repo, snapshot, runningId, pending, editor]);

  const activeQuests = useMemo(
    () => quests.filter((quest) => quest.lifecycleState === "active" && quest.kind !== "reward" && !quest.humanRequest),
    [quests],
  );
  const visibleEntries = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.entries
      .filter((entry) => !entry.archived && entry.id !== runningId)
      .sort((left, right) => Date.parse(right.startAt) - Date.parse(left.startAt) || right.id.localeCompare(left.id));
  }, [snapshot, runningId]);
  const totalSeconds = useMemo(
    () => visibleEntries.reduce((sum, entry) => sum + Math.floor(entrySeconds(entry, now)), 0),
    [visibleEntries, now],
  );
  const selectedTimerQuest = activeQuests.find((quest) => quest.id === timerQuestId);
  const editorQuest = editor ? quests.find((quest) => quest.id === editor.questId) : undefined;
  const manualQuests = useMemo(() => {
    if (!editor?.questId || activeQuests.some((quest) => quest.id === editor.questId) || !editorQuest)
      return activeQuests;
    return [...activeQuests, editorQuest];
  }, [activeQuests, editor?.questId, editorQuest]);

  function clearTimerError() {
    if (timerError) setTimerError("");
  }

  function openManualCreate() {
    if (!snapshot) return;
    const at = new Date(Date.now() - 30 * 60 * 1000);
    const instant = at.toISOString();
    setEditor({
      id: "",
      questId: "",
      note: "",
      date: localDate(at, timezone),
      time: timeInZone(instant, timezone),
      minutes: "30",
      seconds: "0",
      updatedAt: "",
      originalStartAt: "",
      originalDate: "",
      originalTime: "",
    });
    setManualError(null);
  }

  function openManualEdit(entry: TimeEntry) {
    if (!entry.stopAt) return;
    const seconds = Math.max(0, Math.floor(entrySeconds(entry)));
    const date = localDate(new Date(entry.startAt), timezone);
    const time = timeInZone(entry.startAt, timezone);
    setEditor({
      id: entry.id,
      questId: entry.questId,
      note: entry.note,
      date,
      time,
      minutes: String(Math.floor(seconds / 60)),
      seconds: String(seconds % 60),
      updatedAt: entry.updatedAt,
      originalStartAt: entry.startAt,
      originalDate: date,
      originalTime: time,
    });
    setManualError(null);
  }

  async function startTimer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !snapshot) return;
    const targetQuest = activeQuests.find((quest) => quest.id === timerQuestId);
    if (!targetQuest) {
      setTimerError(msg("対象のQuestを選択してください。"));
      return;
    }
    const note = timerNote.trim();
    const targetTitle = note || targetQuest.title || msg("作業記録");
    setTimerError("");
    if (running) {
      const runningTitle = entryTitle(running, quests);
      const approved = await confirm(
        msg("現在の計測を記録して切り替えますか？"),
        `${runningTitle} → ${targetTitle}`,
        msg("切り替える"),
      );
      if (!approved) return;
    }
    setPending("timer-start");
    const saved = await run(
      async () => {
        const payload: Record<string, unknown> = {
          operationId: crypto.randomUUID(),
          questId: targetQuest.id,
          expectedEntryId: running?.id ?? "",
          note,
        };
        if (running) payload.expectedUpdatedAt = running.updatedAt;
        const result = await repo.productivity<unknown>("/timer/start", payload, "POST");
        if (
          !isRecord(result) ||
          !isTimeEntry(result.current) ||
          result.current.stopAt !== "" ||
          result.current.questId !== targetQuest.id
        ) {
          throw new DisplayError(msg("計測の開始結果を確認できませんでした。最新の状態を確認してください。"));
        }
        return result.current;
      },
      (entry) => setReceipt({ revision: snapshot.revision, entry }),
      msg("計測を開始しました"),
    );
    setPending(null);
    if (saved) {
      setTimerQuestId("");
      setTimerNote("");
    }
    loaded.reload();
  }

  async function stopTimer() {
    if (pending || !snapshot || !running) return;
    setPending("timer-stop");
    await run(
      async () => {
        const result = await repo.productivity<unknown>(
          "/timer/stop",
          {
            operationId: crypto.randomUUID(),
            questId: running.questId,
            expectedEntryId: running.id,
            expectedUpdatedAt: running.updatedAt,
          },
          "POST",
        );
        if (
          !isRecord(result) ||
          result.current !== null ||
          !isTimeEntry(result.entry) ||
          result.entry.id !== running.id ||
          result.entry.stopAt === ""
        ) {
          throw new DisplayError(msg("計測の停止結果を確認できませんでした。最新の状態を確認してください。"));
        }
        return result.entry;
      },
      (entry) => {
        setReceipt({ revision: snapshot.revision, entry });
        void sampleTone(prefs.alerts);
      },
      msg("作業時間を記録しました"),
    );
    setPending(null);
    loaded.reload();
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !editor || !snapshot) return;

    const quest = manualQuests.find((item) => item.id === editor.questId);
    if (!quest) {
      setManualError({ field: "quest", message: msg("関連するQuestを選択してください。") });
      return;
    }
    if (!isCalendarDate(editor.date)) {
      setManualError({ field: "date", message: msg("作業日を入力してください。") });
      return;
    }
    if (editor.date > todayInZone) {
      setManualError({ field: "date", message: msg("未来の日付は記録できません。") });
      return;
    }
    const startMinutes = clockMinutes(editor.time);
    if (startMinutes === null) {
      setManualError({ field: "start", message: msg("開始時刻を入力してください。") });
      return;
    }
    const minutesText = editor.minutes.trim();
    const minutes = Number(minutesText);
    if (!minutesText || !Number.isInteger(minutes) || minutes < 0 || minutes > MAX_ENTRY_MINUTES) {
      setManualError({ field: "mins", message: msg("作業時間（分）は0〜527040の整数で入力してください。") });
      return;
    }
    const secondsText = editor.seconds.trim();
    const seconds = Number(secondsText);
    if (!secondsText || !Number.isInteger(seconds) || seconds < 0 || seconds > 59) {
      setManualError({ field: "sec", message: msg("端数（秒）は0〜59の整数で入力してください。") });
      return;
    }
    const durationSeconds = minutes * 60 + seconds;
    if (durationSeconds < 1) {
      setManualError({ field: "mins", message: msg("1秒以上の作業時間を入力してください。") });
      return;
    }
    if (durationSeconds > MAX_ENTRY_SECONDS) {
      setManualError({ field: "mins", message: msg("1件の記録は366日以内にしてください。") });
      return;
    }

    let startAt: string;
    const unchangedStart =
      editor.id !== "" &&
      editor.date === editor.originalDate &&
      editor.time === editor.originalTime &&
      Number.isFinite(Date.parse(editor.originalStartAt));
    if (unchangedStart) {
      startAt = editor.originalStartAt;
    } else {
      try {
        startAt = wallClockInstant(editor.date, startMinutes, timezone);
      } catch {
        setManualError({ field: "start", message: msg("指定した日時は存在しません。別の時刻を選んでください。") });
        return;
      }
    }
    const startMs = Date.parse(startAt);
    const stopMs = startMs + durationSeconds * 1000;
    if (!Number.isFinite(startMs) || !Number.isFinite(stopMs)) {
      setManualError({ field: "start", message: msg("開始時刻を確認してください。") });
      return;
    }
    if (stopMs > Date.now()) {
      setManualError({ field: "start", message: msg("未来の時間は記録できません。予定として追加してください。") });
      return;
    }
    const stopAt = new Date(stopMs).toISOString();
    const note = editor.note.trim();
    const editingId = editor.id;
    const expectedUpdatedAt = editor.updatedAt;

    setManualError(null);
    setPending("entry");
    const saved = await run(
      async () => {
        const payload: Record<string, unknown> = {
          operationId: crypto.randomUUID(),
          questId: quest.id,
          note,
          startAt,
          stopAt,
        };
        if (editingId) payload.expectedUpdatedAt = expectedUpdatedAt;
        const result = await repo.productivity<unknown>(
          editingId ? `/entries/${encodeURIComponent(editingId)}` : "/entries",
          payload,
          editingId ? "PATCH" : "POST",
        );
        if (
          !isRecord(result) ||
          !isTimeEntry(result.entry) ||
          result.entry.questId !== quest.id ||
          result.entry.stopAt === "" ||
          (editingId !== "" && result.entry.id !== editingId)
        ) {
          throw new DisplayError(msg("作業記録の保存結果を確認できませんでした。最新の状態を確認してください。"));
        }
        return result.entry;
      },
      undefined,
      msg("作業時間を保存しました"),
    );
    setPending(null);
    if (saved) {
      setEditor(null);
    }
    loaded.reload();
  }

  async function archiveEntry() {
    if (pending || !editor?.id || !snapshot) return;
    const approved = await confirm(
      msg("この記録を削除しますか？"),
      msg("作業時間の集計から除きます。Questは残ります。"),
      msg("削除する"),
    );
    if (!approved) return;
    const editingId = editor.id;
    const expectedUpdatedAt = editor.updatedAt;
    setPending("entry");
    const saved = await run(
      async () => {
        const result = await repo.productivity<unknown>(
          `/entries/${encodeURIComponent(editingId)}`,
          {
            operationId: crypto.randomUUID(),
            expectedUpdatedAt,
            archived: true,
          },
          "PATCH",
        );
        if (
          !isRecord(result) ||
          !isTimeEntry(result.entry) ||
          result.entry.id !== editingId ||
          !result.entry.archived
        ) {
          throw new DisplayError(msg("作業記録の削除結果を確認できませんでした。最新の状態を確認してください。"));
        }
        return result.entry;
      },
      undefined,
      msg("作業記録を削除しました"),
    );
    setPending(null);
    if (saved) {
      setEditor(null);
    }
    loaded.reload();
  }

  async function changeSource(next: TimeSource) {
    if (pending || !snapshot || next === snapshot.preferences.timeSource) return;
    const expectedUpdatedAt = snapshot.preferences.updatedAt;
    setPending("preferences");
    await run(
      async () => {
        const result = await repo.productivity<unknown>(
          "/preferences",
          {
            operationId: crypto.randomUUID(),
            expectedUpdatedAt,
            timeSource: next,
            timezone,
          },
          "PUT",
        );
        if (
          !isRecord(result) ||
          !isWorkPreferences(result.preferences) ||
          result.preferences.timeSource !== next ||
          result.preferences.timezone !== timezone
        ) {
          throw new DisplayError(msg("集計設定の保存結果を確認できませんでした。最新の状態を確認してください。"));
        }
        return result.preferences;
      },
      undefined,
      msg("集計設定を保存しました"),
    );
    setPending(null);
    loaded.reload();
  }

  if (!snapshot) {
    return (
      <>
        <Title
          action={
            <Btn icon="Plus" disabled>
              {msg("手動で記録")}
            </Btn>
          }
        >
          {msg("作業時間")}
        </Title>
        <Wait error={loaded.error} reload={loaded.reload} />
      </>
    );
  }

  if (editor) {
    return (
      <>
        <Title desc={msg("実際に作業した時間を記録します。今後の予定はカレンダーから追加できます。")}>
          {editor.id ? msg("作業記録を編集") : msg("時間を記録")}
        </Title>
        <form id="form-entry" autoComplete="off" noValidate onSubmit={saveEntry}>
          <Field label={msg("作業内容")}>
            <input
              id="w-title"
              name="title"
              type="text"
              autoComplete="off"
              maxLength={1000}
              placeholder={msg("未入力ならQuest名を使用")}
              value={editor.note}
              onChange={(event) => {
                setEditor({ ...editor, note: event.currentTarget.value });
                if (manualError) setManualError(null);
              }}
            />
          </Field>
          <Field label={msg("関連するQuest")}>
            <select
              id="w-task"
              required
              name="task"
              aria-invalid={manualError?.field === "quest" ? true : undefined}
              aria-describedby={manualError?.field === "quest" ? "entry-task-error" : undefined}
              value={editor.questId}
              onChange={(event) => {
                setEditor({ ...editor, questId: event.currentTarget.value });
                if (manualError) setManualError(null);
              }}
            >
              <option value="">{msg("Questを選択")}</option>
              {manualQuests.map((quest) => (
                <option key={quest.id} value={quest.id}>
                  {quest.title}
                </option>
              ))}
            </select>
            {manualError?.field === "quest" ? (
              <span className="wFieldError" id="entry-task-error" role="alert">
                {manualError.message}
              </span>
            ) : null}
          </Field>
          <Field label={msg("作業日")}>
            <input
              id="w-date"
              name="date"
              type="date"
              required
              max={todayInZone}
              value={editor.date}
              aria-invalid={manualError?.field === "date" ? true : undefined}
              aria-describedby={manualError?.field === "date" ? "entry-date-error" : undefined}
              onChange={(event) => {
                setEditor({ ...editor, date: event.currentTarget.value });
                if (manualError) setManualError(null);
              }}
            />
            {manualError?.field === "date" ? (
              <span className="wFieldError" id="entry-date-error" role="alert">
                {manualError.message}
              </span>
            ) : null}
          </Field>
          <Pairs>
            <Field label={msg("開始時刻")}>
              <input
                id="w-start"
                name="start"
                type="time"
                required
                value={editor.time}
                aria-invalid={manualError?.field === "start" ? true : undefined}
                aria-describedby={manualError?.field === "start" ? "entry-start-error" : undefined}
                onChange={(event) => {
                  setEditor({ ...editor, time: event.currentTarget.value });
                  if (manualError) setManualError(null);
                }}
              />
              {manualError?.field === "start" ? (
                <span className="wFieldError" id="entry-start-error" role="alert">
                  {manualError.message}
                </span>
              ) : null}
            </Field>
            <Field label={msg("作業時間（分）")}>
              <input
                id="w-mins"
                name="mins"
                type="number"
                required
                inputMode="numeric"
                min={0}
                max={MAX_ENTRY_MINUTES}
                step={1}
                value={editor.minutes}
                aria-invalid={manualError?.field === "mins" ? true : undefined}
                aria-describedby={manualError?.field === "mins" ? "entry-mins-error" : undefined}
                onChange={(event) => {
                  setEditor({ ...editor, minutes: event.currentTarget.value });
                  if (manualError) setManualError(null);
                }}
              />
              {manualError?.field === "mins" ? (
                <span className="wFieldError" id="entry-mins-error" role="alert">
                  {manualError.message}
                </span>
              ) : null}
            </Field>
          </Pairs>
          <Field label={msg("端数（秒）")}>
            <input
              id="w-sec"
              name="sec"
              type="number"
              required
              inputMode="numeric"
              min={0}
              max={59}
              step={1}
              value={editor.seconds}
              aria-invalid={manualError?.field === "sec" ? true : undefined}
              aria-describedby={manualError?.field === "sec" ? "entry-sec-error" : undefined}
              onChange={(event) => {
                setEditor({ ...editor, seconds: event.currentTarget.value });
                if (manualError) setManualError(null);
              }}
            />
            {manualError?.field === "sec" ? (
              <span className="wFieldError" id="entry-sec-error" role="alert">
                {manualError.message}
              </span>
            ) : null}
          </Field>
          {manualError?.field === "form" ? (
            <p className="wError" role="alert">
              {manualError.message}
            </p>
          ) : null}
          <footer className="wEnd">
            {editor.id ? (
              <Btn className="btn wDanger" disabled={pending !== null} onClick={() => void archiveEntry()}>
                {msg("削除")}
              </Btn>
            ) : null}
            <div className="fill" />
            <Btn
              disabled={pending !== null}
              onClick={() => {
                setEditor(null);
                setManualError(null);
              }}
            >
              {msg("キャンセル")}
            </Btn>
            <Primary type="submit" disabled={pending !== null}>
              {pending === "entry" ? msg("保存中…") : msg("記録を保存")}
            </Primary>
          </footer>
        </form>
      </>
    );
  }

  return (
    <>
      <Title
        action={
          <Btn icon="Plus" disabled={pending !== null} onClick={openManualCreate}>
            {msg("手動で記録")}
          </Btn>
        }
      >
        {msg("作業時間")}
      </Title>

      {running ? (
        <div className="wTimerRun">
          <div>
            <small>{msg("計測中")}</small>
            <h2>{entryTitle(running, quests)}</h2>
            <time dateTime={running.startAt}>{formatClock(entrySeconds(running, now))}</time>
          </div>
          <Primary icon="Square" disabled={pending !== null} onClick={() => void stopTimer()}>
            {pending === "timer-stop" ? msg("記録中…") : msg("停止して記録")}
          </Primary>
        </div>
      ) : null}

      <form id="form-timer" autoComplete="off" noValidate onSubmit={startTimer}>
        <Pairs>
          <Field label={msg("対象のQuest")}>
            <select
              key={receipt?.entry.id}
              id="w-task"
              required
              name="task"
              value={timerQuestId}
              disabled={pending !== null}
              aria-invalid={timerError ? true : undefined}
              aria-describedby={timerError ? "timer-task-error" : undefined}
              onChange={(event) => {
                setTimerQuestId(event.currentTarget.value);
                clearTimerError();
              }}
            >
              <option value="">{msg("Questを選択")}</option>
              {activeQuests.map((quest) => (
                <option key={quest.id} value={quest.id}>
                  {quest.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label={msg("作業内容")}>
            <input
              id="w-summary"
              name="summary"
              type="text"
              autoComplete="off"
              maxLength={1000}
              placeholder={selectedTimerQuest?.title || msg("作業内容を入力")}
              value={timerNote}
              disabled={pending !== null}
              onChange={(event) => {
                setTimerNote(event.currentTarget.value);
                clearTimerError();
              }}
            />
          </Field>
        </Pairs>
        {!activeQuests.length ? (
          <Hint>{msg("計測できる進行中のQuestがありません。Questを作成するか、状態を有効にしてください。")}</Hint>
        ) : null}
        {timerError ? (
          <p className="wError" id="timer-task-error" role="alert">
            {timerError}
          </p>
        ) : null}
        <footer className="wEnd">
          <div className="fill" />
          <Primary type="submit" disabled={pending !== null}>
            {pending === "timer-start" ? msg("開始中…") : running ? msg("別の作業に切り替える") : msg("計測を開始")}
          </Primary>
        </footer>
      </form>

      <Group title={msg("記録の一覧")} desc={msg("合計 {0}", formatClock(totalSeconds))}>
        {visibleEntries.length ? (
          visibleEntries.map((entry) => (
            <Line
              key={entry.id}
              title={entryTitle(entry, quests)}
              detail={entryDetail(entry, quests, timezone)}
              icon="Clock3"
              action={<Badge>{formatClock(entrySeconds(entry, now))}</Badge>}
              onClick={() => openManualEdit(entry)}
            />
          ))
        ) : (
          <Empty
            icon="Clock"
            action={
              <Ghost icon="Plus" onClick={openManualCreate}>
                {msg("時間を追加")}
              </Ghost>
            }
          >
            {msg("作業記録はありません。")}
          </Empty>
        )}
      </Group>

      <Group title={msg("集計設定")}>
        <div className="wRow wSelectRow">
          <span className="fill">
            <strong>{msg("集計元")}</strong>
            <small>{msg("同じQuestの同日分は選択した記録を優先します。時刻は {0} で表示します。", timezone)}</small>
          </span>
          <select
            aria-label={msg("集計元")}
            name="source"
            value={snapshot.preferences.timeSource}
            disabled={pending !== null}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (isTimeSource(value)) void changeSource(value);
            }}
          >
            {TIME_SOURCE_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Ghost to="activity" icon="ChartColumn">
          {msg("集計を見る")}
        </Ghost>
      </Group>
    </>
  );
}
