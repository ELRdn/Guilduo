import { listSeparator, wallTime, msg, duration } from "./text.ts";
import { getLocale } from "../../i18n.ts";
import type {
  CSSProperties,
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isRecurringQuest, occursOnDate } from "../../shared/quest-schedule.ts";
import type { Quest } from "../../types/questforge.ts";
import { Icon, Wait } from "./ui.tsx";
import { assigneeName, useFocus, useLoad } from "./model.ts";
import { calendarItems, type CalendarItem, type WorkPreferences } from "../../shared/productivity.ts";
import { loadEntries } from "./Timer.tsx";

type CalendarMode = "month" | "week" | "day";
type CalendarEventKind = "plan" | "due" | "record";
type CalendarFilter = CalendarEventKind | "all";

interface CalendarEvent {
  questId: string;
  title: string;
  at: string;
  kind: CalendarEventKind;
  entryId?: string;
  minutes: number;
  assignee: string;
  alsoDue?: boolean;
}

interface SlotState {
  date: string;
}

interface SlotProbe {
  date: string;
  hour: number;
  start: number;
  now: number;
  from?: number;
  to?: number;
}

interface DragState extends SlotProbe {
  pointerId: number;
  x: number;
  y: number;
  armed: boolean;
  timerId: number | null;
  target: HTMLButtonElement;
}

interface SlotPreview {
  date: string;
  hour: number;
  from: number;
  to: number;
}

const DAY_NAMES = Array.from({ length: 7 }, (_, i) =>
  new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(getLocale(), { weekday: "short", timeZone: "UTC" }),
);
const MODE_OPTIONS: readonly (readonly [CalendarMode, string])[] = [
  ["month", msg("月")],
  ["week", msg("週")],
  ["day", msg("日")],
];
const FILTER_OPTIONS: readonly (readonly [CalendarFilter, string])[] = [
  ["all", msg("すべて")],
  ["plan", msg("予定")],
  ["due", msg("期限")],
  ["record", msg("記録")],
];
const EVENT_TYPE_LABEL: Record<CalendarEventKind, string> = {
  plan: msg("予定"),
  due: msg("期限"),
  record: msg("記録"),
};
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function parseNoonUtc(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

function dayOfUtc(date: Date): string {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function dayAdd(date: string, amount: number): string {
  const next = parseNoonUtc(date);
  next.setUTCDate(next.getUTCDate() + amount);
  return dayOfUtc(next);
}

function weekday(date: string): number {
  return parseNoonUtc(date).getUTCDay();
}

function weekStart(date: string): string {
  return dayAdd(date, -((weekday(date) + 6) % 7));
}

function pretty(date: string, withWeekday = false): string {
  return parseNoonUtc(date).toLocaleDateString(getLocale(), {
    month: "long",
    day: "numeric",
    ...(withWeekday ? { weekday: "short" as const } : {}),
    timeZone: "UTC",
  });
}

function monthGridDates(anchor: string): string[] {
  const year = Number(anchor.slice(0, 4));
  const monthIndex = Number(anchor.slice(5, 7)) - 1;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const monthStart = `${anchor.slice(0, 7)}-01`;
  const monthEnd = `${anchor.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
  const first = weekStart(monthStart);
  const last = dayAdd(weekStart(monthEnd), 6);
  const count = Math.round((parseNoonUtc(last).getTime() - parseNoonUtc(first).getTime()) / 86400000) + 1;
  return Array.from({ length: count }, (_, index) => dayAdd(first, index));
}

function fold(value: string): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase(getLocale())
    .trim();
}

function clockMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

function clockTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}


function eventName(event: CalendarEvent): string {
  return [EVENT_TYPE_LABEL[event.kind], wallTime(event.at), event.title].filter(Boolean).join("　");
}

function isCalendarFilter(value: string): value is CalendarFilter {
  return value === "all" || value === "plan" || value === "due" || value === "record";
}

function isPlanOccurrence(quest: Quest, date: string): boolean {
  if (quest.planningState !== "scheduled") return false;
  if (isRecurringQuest(quest)) return occursOnDate(quest, date);
  if (quest.scheduledDate === date) return true;
  return (
    quest.planningMode === "until_due" &&
    (quest.scheduledDate || "") < date &&
    Boolean(quest.dueDate) &&
    date <= quest.dueDate
  );
}

function calendarEntries(
  date: string,
  quests: readonly Quest[],
  query: string,
  filter: CalendarFilter,
  entries: CalendarItem[],
): CalendarEvent[] {
  const events: CalendarEvent[] = entries
    .filter((x) => x.date === date)
    .map((item) => ({
      questId: item.questId,
      entryId: item.entryId,
      title: item.title,
      at: item.time,
      minutes: Math.round(item.minutes),
      kind: "record",
      assignee: "",
    }));
  for (const quest of quests) {
    if (isPlanOccurrence(quest, date)) {
      events.push({
        questId: quest.id,
        title: quest.title,
        at: quest.scheduledTime || "",
        kind: "plan",
        minutes: quest.estimatedMinutes || 0,
        assignee: assigneeName(quest),
      });
    }
    if (quest.dueDate === date) {
      events.push({
        questId: quest.id,
        title: quest.title,
        at: "",
        kind: "due",
        minutes: 0,
        assignee: assigneeName(quest),
      });
    }
  }

  const foldedQuery = fold(query);
  const filtered = events
    .filter((event) => (filter === "all" || filter === event.kind) && fold(event.title).includes(foldedQuery))
    .sort((left, right) => left.at.localeCompare(right.at));
  const plans = new Set(filtered.filter((event) => event.kind === "plan").map((event) => event.questId));
  const dues = new Set(filtered.filter((event) => event.kind === "due").map((event) => event.questId));
  return filtered
    .filter((event) => event.kind !== "due" || !plans.has(event.questId))
    .map((event) => (event.kind === "plan" && dues.has(event.questId) ? { ...event, alsoDue: true } : event));
}

function MonthEventTitle({ event }: { event: CalendarEvent }) {
  const title = `${eventName(event)}${event.alsoDue ? msg("（当日期限）") : ""}`;
  const glyph = event.kind === "due" || event.alsoDue ? "Flag" : "CalendarDays";
  return (
    <span className={`wEvent ${event.alsoDue ? "due" : event.kind}`} title={title}>
      <Icon name={glyph} />
      <span className="cut">{event.title}</span>
    </span>
  );
}

export function Calendar({
  quests,
  open,
  create,
  today,
}: {
  quests: readonly Quest[];
  open: (id: string) => void;
  create: (date: string, time?: string, minutes?: number) => void;
  today: string;
}) {
  const { repo, navigate } = useFocus();
  const records = useLoad(async () => {
    const [entries, prefs] = await Promise.all([
      loadEntries(repo),
      repo.productivity<{ preferences: WorkPreferences }>("/preferences"),
    ]);
    return {
      entries: entries.items,
      timezone: prefs.preferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }, "calendar-time");
  const [mode, setMode] = useState<CalendarMode>("month");
  const [selectedDate, setSelectedDate] = useState(today);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CalendarFilter>("all");
  const [slot, setSlot] = useState<SlotState | null>(null);
  const [slotFrom, setSlotFrom] = useState("");
  const [slotTo, setSlotTo] = useState("");
  const [slotError, setSlotError] = useState("");
  const [preview, setPreview] = useState<SlotPreview | null>(null);

  const weekRef = useRef<HTMLDivElement>(null);
  const daysRef = useRef<HTMLDivElement>(null);
  const slotBoxRef = useRef<HTMLDivElement>(null);
  const slotHeadingRef = useRef<HTMLHeadingElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const keySlotRef = useRef<SlotProbe | null>(null);

  const cancelDrag = (): void => {
    const drag = dragRef.current;
    if (drag) {
      if (drag.timerId !== null) window.clearTimeout(drag.timerId);
      dragRef.current = null;
    }
    keySlotRef.current = null;
    setPreview(null);
  };

  const applyPreview = (probe: SlotProbe): void => {
    const from = Math.min(probe.start, probe.now);
    const to = Math.min(1440, Math.max(probe.start, probe.now) + 15);
    probe.from = from;
    probe.to = to;
    setPreview({ date: probe.date, hour: probe.hour, from, to });
  };

  const showSlot = (date: string, from: number, to: number): void => {
    cancelDrag();
    setSelectedDate(date);
    setSlot({ date });
    setSlotFrom(clockTime(from));
    setSlotTo(clockTime(to));
    setSlotError("");
  };

  const onCellPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, date: string, hour: number): void => {
    if (event.button !== 0) return;
    cancelDrag();
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    const quarter =
      rect.height > 0 ? Math.min(3, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * 4))) : 0;
    const start = hour * 60 + quarter * 15;
    const drag: DragState = {
      date,
      hour,
      start,
      now: start,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      armed: false,
      timerId: null,
      target,
    };
    dragRef.current = drag;

    const arm = (): void => {
      if (dragRef.current !== drag) return;
      drag.armed = true;
      if (typeof target.setPointerCapture === "function") {
        try {
          target.setPointerCapture(drag.pointerId);
        } catch {
          // Pointer capture can be unavailable for synthetic pointers.
        }
      }
      applyPreview(drag);
    };

    if (event.pointerType === "mouse") arm();
    else drag.timerId = window.setTimeout(arm, 380);
  };

  const onCellKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, date: string, hour: number): void => {
    if (!["Enter", " ", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    if (event.key === "Escape") {
      cancelDrag();
      return;
    }

    let keySlot = keySlotRef.current;
    if (!keySlot || keySlot.date !== date || keySlot.hour !== hour) {
      cancelDrag();
      keySlot = { date, hour, start: hour * 60, now: hour * 60 };
      keySlotRef.current = keySlot;
    }
    if (event.key === "Enter" || event.key === " ") {
      const from = keySlot.from ?? keySlot.start;
      const to = keySlot.to ?? Math.min(keySlot.start + 30, 1440);
      keySlotRef.current = null;
      setPreview(null);
      showSlot(date, from, to);
      return;
    }

    const delta = ["ArrowDown", "ArrowRight"].includes(event.key) ? 15 : -15;
    keySlot.now = Math.min(1425, Math.max(0, keySlot.now + delta));
    if (!event.shiftKey) keySlot.start = keySlot.now;
    applyPreview(keySlot);
  };

  const onCellBlur = (date: string, hour: number): void => {
    const keySlot = keySlotRef.current;
    if (keySlot && keySlot.date === date && keySlot.hour === hour) {
      cancelDrag();
    }
  };

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag) return;
      if (!drag.armed && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8) {
        cancelDrag();
        return;
      }
      if (!drag.armed) return;
      const rows = Array.from(weekRef.current?.querySelectorAll<HTMLElement>(".wHour") ?? []);
      const rowIndex = rows.findIndex((row) => {
        const rect = row.getBoundingClientRect();
        return rect.top <= event.clientY && rect.bottom >= event.clientY;
      });
      if (rowIndex < 0) return;
      const rect = rows[rowIndex].getBoundingClientRect();
      const quarter =
        rect.height > 0 ? Math.min(3, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * 4))) : 0;
      drag.now = rowIndex * 60 + quarter * 15;
      applyPreview(drag);
    };

    const handlePointerUp = (): void => {
      const drag = dragRef.current;
      if (!drag) return;
      // The plus is one discrete target. Its centre can land just above or
      // below a quarter boundary depending on device pixel rounding.
      const bookedTap = drag.start === drag.now && drag.target.closest(".fxBooked");
      const begin = bookedTap ? drag.hour * 60 : drag.armed ? (drag.from ?? drag.start) : drag.start;
      const end =
        drag.armed && drag.from !== undefined && drag.to !== undefined && drag.to - drag.from > 15
          ? drag.to
          : Math.min(begin + 30, 1440);
      const date = drag.date;
      const connected = drag.target.isConnected;
      cancelDrag();
      if (!connected) return;
      showSlot(date, begin, end);
    };

    const handlePointerCancel = (): void => cancelDrag();
    const handleTouchMove = (event: TouchEvent): void => {
      if (dragRef.current?.armed && event.cancelable) event.preventDefault();
    };

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerCancel);
    document.addEventListener("touchmove", handleTouchMove, {
      passive: false,
    });

    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerCancel);
      document.removeEventListener("touchmove", handleTouchMove);
      const drag = dragRef.current;
      if (drag && drag.timerId !== null) window.clearTimeout(drag.timerId);
    };
  }, []);

  useEffect(() => {
    if (!slot) return;
    const box = slotBoxRef.current;
    if (box && typeof box.scrollIntoView === "function") {
      box.scrollIntoView({ block: "nearest" });
    }
    slotHeadingRef.current?.focus({ preventScroll: true });
  }, [slot]);

  useEffect(() => {
    const root = weekRef.current;
    if (!root) return;
    const hourEight = root.querySelector<HTMLElement>('[data-hour="8"]')?.closest<HTMLElement>(".wHour");
    const head = daysRef.current;
    root.scrollTop = hourEight?.offsetTop ?? 0;
    const selected = head?.querySelector<HTMLElement>(".wToday");
    if (selected && head) {
      const x = selected.offsetLeft;
      if (x < root.scrollLeft + 62 || x + selected.offsetWidth > root.scrollLeft + root.clientWidth) {
        root.scrollLeft = Math.max(0, x - 62);
      }
      head.scrollLeft = root.scrollLeft;
    }
  }, [mode, selectedDate]);

  const activeQuests = useMemo(() => quests.filter((quest) => quest.lifecycleState !== "archived"), [quests]);

  const visibleDates = useMemo(() => {
    if (mode === "month") return monthGridDates(selectedDate);
    if (mode === "day") return [selectedDate];
    const monday = weekStart(selectedDate);
    return Array.from({ length: 7 }, (_, index) => dayAdd(monday, index));
  }, [mode, selectedDate]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const data = records.value;
    const entries = data
      ? calendarItems(quests, data.entries, visibleDates[0]!, visibleDates.at(-1)!, data.timezone).filter(
          (item) => item.kind === "recorded",
        )
      : [];
    for (const date of visibleDates) {
      map.set(date, calendarEntries(date, activeQuests, query, filter, entries));
    }
    return map;
  }, [visibleDates, activeQuests, query, filter, records.value, quests]);

  const selectedEntries = entriesByDate.get(selectedDate) ?? [];
  const unscheduled = useMemo(
    () => activeQuests.filter((quest) => !quest.scheduledDate && fold(quest.title).includes(fold(query))),
    [activeQuests, query],
  );

  const movePeriod = (direction: -1 | 1): void => {
    let next = selectedDate;
    if (mode === "month") {
      const date = new Date(Date.UTC(Number(selectedDate.slice(0, 4)), Number(selectedDate.slice(5, 7)) - 1, 1, 12));
      date.setUTCMonth(date.getUTCMonth() + direction);
      next = dayOfUtc(date);
    } else {
      next = dayAdd(selectedDate, direction * (mode === "week" ? 7 : 1));
    }
    cancelDrag();
    setSelectedDate(next);
    setSlot(null);
    setSlotError("");
  };

  const goToday = (): void => {
    cancelDrag();
    setSelectedDate(today);
    setSlot(null);
    setSlotError("");
  };

  const changeMode = (nextMode: CalendarMode): void => {
    cancelDrag();
    setMode(nextMode);
    setSlot(null);
    setSlotError("");
  };

  const pickDate = (date: string): void => {
    const same = selectedDate === date;
    cancelDrag();
    setSelectedDate(date);
    setSlot(null);
    setSlotError("");
    if (same && mode !== "day") setMode("day");
  };

  const startPrimaryCreate = (): void => {
    cancelDrag();
    setSlot(null);
    setSlotError("");
    create(selectedDate, "09:00");
  };

  const cancelSlot = (): void => {
    cancelDrag();
    setSlot(null);
    setSlotError("");
  };

  const handleSlotSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!slot) return;
    if (!TIME_PATTERN.test(slotFrom) || !TIME_PATTERN.test(slotTo)) {
      setSlotError(msg("開始と終了の時刻を入力してください。"));
      return;
    }
    const start = clockMinutes(slotFrom);
    const end = clockMinutes(slotTo);
    if (end <= start && end !== 0) {
      setSlotError(msg("終了は開始より後にしてください。"));
      return;
    }
    const date = slot.date;
    setSlotError("");
    setSlot(null);
    create(date, slotFrom, (end || 1440) - start);
  };

  const renderAgenda = () => (
    <section className="wGroup">
      <div className="wHeading">
        <h2>{pretty(selectedDate, true)}</h2>
        <button type="button" className="wGhost" onClick={() => showSlot(selectedDate, 540, 600)}>
          <Icon name="Plus" />
          {msg("時間帯を指定")}
        </button>
      </div>
      {selectedEntries.length === 0 ? (
        <p className="wHint">{msg("この日に該当する項目はありません。")}</p>
      ) : (
        selectedEntries.map((event) => {
          const label = event.kind === "due" ? msg("期限") : wallTime(event.at) || msg("終日");
          const meta = [
            event.kind === "due" ? "" : EVENT_TYPE_LABEL[event.kind],
            event.minutes ? duration(event.minutes) : "",
            event.assignee,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <button
              key={event.entryId ?? `${event.questId}:${event.kind}`}
              type="button"
              className={`wRow wLink dayEvent event-${event.kind}`}
              onClick={() => (event.entryId ? navigate("timer", event.questId, event.entryId) : open(event.questId))}
            >
              <span className="calAt">{label}</span>
              <span className="fill">
                <strong>{event.title}</strong>
                <small>{meta}</small>
              </span>
              {event.alsoDue ? <span className="pill">{msg("当日期限")}</span> : null}
              <Icon name="ChevronRight" />
            </button>
          );
        })
      )}
    </section>
  );

  const renderMonth = () => (
    <div className="wMonth" aria-label={msg("月のカレンダー")}>
      {DAY_NAMES.map((name) => (
        <div className="wWeekName" key={name}>
          {name}
        </div>
      ))}
      {visibleDates.map((date) => {
        const events = entriesByDate.get(date) ?? [];
        const ariaLabel = msg("{0} {1}件{2}", pretty(date, true), events.length, events.length
            ? `　${events.map((event) => `${eventName(event)}${event.alsoDue ? msg(" 当日期限") : ""}`).join(listSeparator())}`
            : "");
        const className = `wDay${date === today ? " today" : ""}${
          selectedDate.slice(0, 7) !== date.slice(0, 7) ? " off" : ""
        }`;
        return (
          <button
            key={date}
            type="button"
            className={className}
            aria-description={ariaLabel}
            aria-pressed={date === selectedDate}
            onClick={() => pickDate(date)}
          >
            <span className="fxSrOnly">{pretty(date, true)}</span>
            <span aria-hidden="true" className="wDateNum">{Number(date.slice(-2))}</span>
            <span className="wCalItems">
              {events.slice(0, 2).map((event) => (
                <MonthEventTitle key={event.entryId ?? `${event.questId}:${event.kind}`} event={event} />
              ))}
              {events.length > 2 ? <small>{msg("他 {0}件", events.length - 2)}</small> : null}
            </span>
            <span className="wDots">{events.length ? <small>{msg("{0}件", events.length)}</small> : null}</span>
          </button>
        );
      })}
    </div>
  );

  const renderWeek = () => {
    const dates = mode === "day" ? [selectedDate] : visibleDates;
    const groups = dates.map((date) => entriesByDate.get(date) ?? []);
    const weekStyle: CSSProperties & { "--days": number } = {
      "--days": dates.length,
    };
    return (
      <div className="wWeek fxWeek" style={weekStyle}>
        <div
          className="fxWeekHead"
          ref={daysRef}
          onFocus={(e) => {
            const date = e.target,
              body = weekRef.current;
            if (date instanceof HTMLButtonElement && body) {
              const left = date.offsetLeft;
              if (left < body.scrollLeft + 62 || left + date.clientWidth > body.scrollLeft + body.clientWidth)
                body.scrollLeft = Math.max(0, left - 62);
            }
          }}
        >
          <div className="wWeekAxis">
            <span>{msg("時刻")}</span>
            {dates.map((date) => (
              <button
                key={date}
                type="button"
                className={date === selectedDate ? "wToday" : ""}
                onClick={() => pickDate(date)}
              >
                {pretty(date, true)}
              </button>
            ))}
          </div>
        </div>
        <div
          className="fxWeekScroll"
          ref={weekRef}
          tabIndex={0}
          role="region"
          aria-label={msg("時間帯を選択")}
          onScroll={(e) => {
            const head = daysRef.current;
            if (head && head.scrollLeft !== e.currentTarget.scrollLeft) head.scrollLeft = e.currentTarget.scrollLeft;
          }}
        >
          <div className="wWeekAxis wAllDay">
            <span>{msg("終日")}</span>
            {groups.map((events, index) => (
              <div key={dates[index]}>
                {events
                  .filter((event) => !event.at)
                  .map((event) => (
                    <button
                      key={event.entryId ?? `${event.questId}:${event.kind}`}
                      type="button"
                      className={`wEvent ${event.alsoDue ? "due" : event.kind}`}
                      onClick={() =>
                        event.entryId ? navigate("timer", event.questId, event.entryId) : open(event.questId)
                      }
                    >
                      {`${eventName(event)}${event.alsoDue ? msg("　当日期限") : ""}`}
                    </button>
                  ))}
              </div>
            ))}
          </div>
          {Array.from({ length: 24 }, (_, hour) => (
            <div className="wWeekAxis wHour" key={hour}>
              <time>{wallTime(clockTime(hour * 60))}</time>
              {dates.map((date, index) => {
                const events = groups[index].filter(
                  (event) => event.at && Math.floor(clockMinutes(event.at) / 60) === hour,
                );
                const activePreview =
                  preview !== null && preview.date === date && preview.hour === hour ? preview : null;
                return (
                  <div className={events.length ? "wHourCell fxBooked" : "wHourCell"} key={date}>
                    <button
                      type="button"
                      className={`wCell${activePreview ? " choosing" : ""}`}
                      data-slot={date}
                      data-hour={hour}
                      aria-label={msg("{0} {1}時の範囲を選択", pretty(date), hour)}
                      onPointerDown={(event) => onCellPointerDown(event, date, hour)}
                      onKeyDown={(event) => onCellKeyDown(event, date, hour)}
                      onBlur={() => onCellBlur(date, hour)}
                      onContextMenu={(event) => event.preventDefault()}
                    >
                      {activePreview ? (
                        `${wallTime(clockTime(activePreview.from))} – ${wallTime(clockTime(activePreview.to))}`
                      ) : events.length ? (
                        <Icon name="Plus" />
                      ) : null}
                    </button>
                    {events.map((event) => (
                      <button
                        key={event.entryId ?? `${event.questId}:${event.kind}`}
                        type="button"
                        className={`wEvent ${event.alsoDue ? "due" : event.kind}`}
                        onClick={() =>
                          event.entryId ? navigate("timer", event.questId, event.entryId) : open(event.questId)
                        }
                      >
                        {`${eventName(event)}${event.alsoDue ? msg("　当日期限") : ""}`}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <>
      <header className="wTitle">
        <div className="row between">
          <h1 tabIndex={-1}>{msg("カレンダー")}</h1>
          <button type="button" className="primary" onClick={startPrimaryCreate}>
            <Icon name="Plus" />
            {msg("予定を追加")}
          </button>
        </div>
      </header>

      {records.error && <Wait error={records.error} reload={records.reload} />}
      <div className="wCalendarBar">
        <div className="wActions">
          <button type="button" className="ico" aria-label={msg("前の期間")} title={msg("前の期間")} onClick={() => movePeriod(-1)}>
            <Icon name="ChevronLeft" />
          </button>
          <h2>
            {parseNoonUtc(selectedDate).toLocaleDateString(getLocale(), { year: "numeric", month: "long", timeZone: "UTC" })}
          </h2>
          <button type="button" className="ico" aria-label={msg("次の期間")} title={msg("次の期間")} onClick={() => movePeriod(1)}>
            <Icon name="ChevronRight" />
          </button>
          <button type="button" className="btn" onClick={goToday}>
            {msg("今日")}
          </button>
        </div>
        <div className="wTabs">
          {MODE_OPTIONS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => changeMode(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="wCalFilter">
        <input
          type="search"
          aria-label={msg("予定を検索")}
          placeholder={msg("予定・記録を検索")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label={msg("表示内容")}
          value={filter}
          onChange={(event) => {
            const value = event.target.value;
            if (isCalendarFilter(value)) setFilter(value);
          }}
        >
          {FILTER_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {mode !== "month" ? (
        <p className="wHint">
          {msg("空き時間をクリック、ドラッグ、または長押しして選択します。方向キーで15分単位に調整できます。")}
        </p>
      ) : null}

      <div id="calContent">
        {slot ? (
          <div className="wSlotBox" ref={slotBoxRef}>
            <form id="form-slot" autoComplete="off" onSubmit={handleSlotSubmit}>
              <h2 ref={slotHeadingRef} tabIndex={-1}>{msg("{0}の時間帯", pretty(slot.date, true))}</h2>
              <div className="wPairs">
                <label className="wField">
                  <span className="wCaption">{msg("開始")}</span>
                  <input
                    id="w-from"
                    name="from"
                    type="time"
                    required
                    step={900}
                    value={slotFrom}
                    onChange={(event) => {
                      setSlotFrom(event.target.value);
                      if (slotError) setSlotError("");
                    }}
                  />
                </label>
                <label className="wField">
                  <span className="wCaption">{msg("終了")}</span>
                  <input
                    id="w-to"
                    name="to"
                    type="time"
                    required
                    step={900}
                    value={slotTo}
                    aria-invalid={slotError ? true : undefined}
                    aria-describedby={slotError ? "slot-to-error" : undefined}
                    onChange={(event) => {
                      setSlotTo(event.target.value);
                      if (slotError) setSlotError("");
                    }}
                  />
                  {slotError ? (
                    <span className="wError" id="slot-to-error" role="alert">
                      {slotError}
                    </span>
                  ) : null}
                </label>
              </div>
              <footer className="wEnd">
                <div className="fill" />
                <button type="button" className="btn" onClick={cancelSlot}>
                  {msg("キャンセル")}
                </button>
                <button type="submit" className="primary">
                  {msg("入力に進む")}
                </button>
              </footer>
            </form>
          </div>
        ) : null}

        {mode === "month" ? (
          <div className="monthWithAgenda">
            {renderMonth()}
            <div className="monthAgenda">{renderAgenda()}</div>
          </div>
        ) : (
          <>
            {renderWeek()}
            {renderAgenda()}
          </>
        )}

        {unscheduled.length > 0 && (filter === "all" || filter === "plan") ? (
          <section className="wGroup">
            <div className="wHeading">
              <h2>{msg("予定日なし")}</h2>
            </div>
            {unscheduled.map((quest) => {
              const done = quest.done || quest.lifecycleState === "completed";
              const meta = [
                quest.dueDate ? msg("期限 {0}", pretty(quest.dueDate)) : "",
                quest.estimatedMinutes ? duration(quest.estimatedMinutes) : "",
                assigneeName(quest),
              ]
                .filter(Boolean)
                .join("　·　");
              return (
                <button
                  key={quest.id}
                  type="button"
                  className="wRow wLink dayEvent event-plan"
                  onClick={() => open(quest.id)}
                >
                  <span className="fill">
                    <strong>{quest.title}</strong>
                    <small>{meta}</small>
                  </span>
                  <span className={`pill${done ? "" : " quiet"}`}>{done ? msg("完了") : msg("予定")}</span>
                  <Icon name="ChevronRight" />
                </button>
              );
            })}
          </section>
        ) : null}
      </div>
    </>
  );
}
