import { tx } from "./copy.ts";
import type { Quest, QuestImage } from "../../types/questforge.ts";
import { isRecurringQuest, occursOnDate, completedOn, completedDates } from "../../shared/quest-schedule.ts";

export function reviewImages(images: readonly QuestImage[], questId: string, selectedIds?: readonly string[]): QuestImage[] {
  return images.filter(image => selectedIds?.length ? selectedIds.includes(image.id)
    : image.context !== "response" && (!image.reviewQuestId || image.reviewQuestId === questId));
}

/** Resolve recurring completion before filtering; never revive archived work. */
export function forDay(quest: Quest, date: string): Quest {
  if (!isRecurringQuest(quest) || quest.lifecycleState === "archived") return quest;
  const done = completedOn(quest, date);
  return { ...quest, done, lifecycleState: done ? "completed" : "active",
    assignee: !done && quest.assignee.handoffState === "working" && quest.lastCompletedDate && !(quest.handoff?.startedAt && Date.parse(quest.handoff.startedAt) >= Date.parse(date + "T00:00:00")) ? { ...quest.assignee, handoffState: "none" } : quest.assignee };
}

/** Active Agent work, with ownership kept separate from actual execution. */
export function agentSummary(quests: readonly Quest[], today: string) {
  const active = quests.map(q => forDay(q, today)).filter(q => isOpen(q) && q.assignee.type === "agent");
  const review = active.filter(needsDecision);
  const requests = new Set(quests.flatMap(q => q.humanRequest ? [q.humanRequest.sourceQuestId] : []));
  const blocked = active.filter(q => !needsDecision(q) && !requests.has(q.id) && q.assignee.handoffState === "blocked");
  const working = active.filter(q => !needsDecision(q) && q.assignee.handoffState === "working");
  return { review, blocked, working, ready: active.filter(q => q.assignee.handoffState === "ready"),
    visible: [...review, ...blocked, ...working].slice(0, 5) };
}

/** Where a Quest belongs on the All for ADHD surface. */
export type Bucket = "review" | "today" | "later" | "inbox" | "agent" | "decision";

export const ESTIMATES = [5, 15, 30, 60] as const;

export function isOpen(quest: Quest): boolean {
  return quest.lifecycleState === "active" && !quest.done && quest.kind !== "reward";
}

/** A human decision is owed: an Agent finished and wants review, or someone asked for a reply. */
export function needsDecision(quest: Quest): boolean {
  return isOpen(quest) && (quest.humanRequest ? quest.humanRequest.status === "pending" : quest.assignee.type === "agent" && quest.assignee.handoffState === "review_required" && !quest.relay?.legs[quest.relay.at]?.reviewQuestId);
}

/** Review requests are conversations, not tasks: once answered or put off they leave the task lists. */
const isSettledRequest = (quest: Quest) => quest.humanRequest != null && quest.humanRequest.status !== "pending";

/** Agent handoff states in plain words. */
export const AGENT_STATE: Readonly<Record<string, string>> = {
  get none() { return tx("担当"); },
  get ready() { return tx("受け取り待ち"); },
  get working() { return tx("作業中"); },
  get blocked() { return tx("止まっている"); },
  get review_required() { return tx("確認してほしい"); },
  get accepted() { return tx("受け取り済み"); },
};
export const AGENT_STATE_ORDER = ["blocked", "working", "ready", "accepted", "none"] as const;

/** Completing a task does not reset its handoff state, so a finished task must not count as running. */
export function isWorking(quest: Quest): boolean {
  return isOpen(quest) && quest.assignee.type === "self" && quest.assignee.handoffState === "working";
}

/** Dailies come back every day; their dates only mark when they began. */
const isDaily = (quest: Quest) => quest.kind === "daily";

/** Open tasks this one waits for ("先にやるタスク"). */
export function blockers(quest: Quest, quests: readonly Quest[]): Quest[] {
  const ids = new Set(quest.dependencyIds ?? []);
  return ids.size === 0 ? [] : quests.filter(q => ids.has(q.id) && isOpen(q));
}

/** A parent's open steps in working order: ready ones first, each group by creation. */
export function stepsOf(parent: Quest, quests: readonly Quest[]): Quest[] {
  return quests.filter(q => q.parentQuestId === parent.id && isOpen(q))
    .sort((a, b) => Number(blockers(a, quests).length > 0) - Number(blockers(b, quests).length > 0) || (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.title.localeCompare(b.title));
}

export function bucketOf(quest: Quest, today: string): Bucket {
  if (needsDecision(quest)) return "decision";
  if (quest.assignee.type !== "self") return "agent";
  if (isRecurringQuest(quest)) return quest.planningState === "backlog" && quest.kind !== "daily" ? "inbox" : onDay(quest, today) ? "today" : "later";
  const start = quest.scheduledDate || quest.dueDate;
  if (!start) return "inbox";
  // "until due" work stays on today from its start until the due date.
  if (quest.planningMode === "until_due" && quest.dueDate && start <= today && today <= quest.dueDate) return "today";
  if (start === today) return "today";
  return start < today ? "review" : "later";
}

const byTime = (a: Quest, b: Quest) => (a.scheduledTime || "99:99").localeCompare(b.scheduledTime || "99:99");
const byDate = (a: Quest, b: Quest) => (a.scheduledDate || a.dueDate).localeCompare(b.scheduledDate || b.dueDate);
const byRecent = (a: Quest, b: Quest) => b.updatedAt.localeCompare(a.updatedAt);

/**
 * The order in which the Now screen offers work: what is already running,
 * then today's actionable plan. Other dates require an explicit choice.
 * Only the person's own open tasks are offered; Agent work is never "next".
 */
export function nextCandidates(quests: readonly Quest[], today: string): Quest[] {
  quests = quests.map(q => forDay(q, today));
  // A parent with open steps is a container: its steps are offered instead. Waiting steps are not offered yet.
  const containers = new Set(quests.filter(q => q.parentQuestId && isOpen(q)).map(q => q.parentQuestId));
  const mine = quests.filter(q => isOpen(q) && !needsDecision(q) && !isSettledRequest(q) && q.assignee.type === "self"
    && (!containers.has(q.id) || isWorking(q)) && blockers(q, quests).length === 0);
  const of = (bucket: Bucket) => mine.filter(q => !isWorking(q) && (bucketOf(q, today) === bucket ||
    (bucket === "today" && !q.scheduledDate && !q.dueDate && q.parentQuestId && quests.some(parent => parent.id === q.parentQuestId && isOpen(parent) && bucketOf(parent, today) === "today"))));
  return [
    ...mine.filter(isWorking),
    ...of("today").sort((a, b) => (a.scheduledTime || quests.find(q => q.id === a.parentQuestId)?.scheduledTime || "99:99").localeCompare(b.scheduledTime || quests.find(q => q.id === b.parentQuestId)?.scheduledTime || "99:99")),
  ];
}

export function groups(quests: readonly Quest[], today: string): Record<Bucket, Quest[]> {
  quests = quests.map(q => forDay(q, today));
  const result: Record<Bucket, Quest[]> = { decision: [], review: [], today: [], later: [], inbox: [], agent: [] };
  // Undated steps are shown under their open parent, not again in the inbox.
  const parents = new Set(quests.filter(isOpen).map(q => q.id));
  for (const quest of quests) {
    if (!isOpen(quest) || isSettledRequest(quest) || (quest.parentQuestId && parents.has(quest.parentQuestId) && !quest.scheduledDate && !quest.dueDate)) continue;
    result[bucketOf(quest, today)].push(quest);
  }
  result.today.sort(byTime);
  result.review.sort(byDate);
  result.later.sort(byDate);
  result.inbox.sort(byRecent);
  return result;
}

export function plannedMinutes(quests: readonly Quest[]): number {
  return quests.reduce((sum, quest) => sum + (quest.estimatedMinutes > 0 ? quest.estimatedMinutes : 0), 0);
}

export function minutesLabel(total: number): string {
  if (total <= 0) return tx("0分");
  const hours = Math.floor(total / 60), minutes = total % 60;
  return hours === 0 ? tx("{count}分", { count: minutes }) : minutes === 0 ? tx("{count}時間", { count: hours }) : tx("{hours}時間{minutes}分", { hours, minutes });
}

export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** Whether a Quest sits on a calendar day: its planned day, or every day of an "until due" span. */
export function onDay(quest: Quest, date: string): boolean {
  if (isRecurringQuest(quest)) return occursOnDate(quest, date);
  if (isDaily(quest)) return !quest.scheduledDate || quest.scheduledDate <= date;
  const start = quest.scheduledDate || quest.dueDate;
  if (!start) return false;
  if (quest.planningMode === "until_due" && quest.dueDate && start <= date && date <= quest.dueDate) return true;
  return start === date;
}

export function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function clock(minutes: number): string {
  const day = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(day / 60)).padStart(2, "0")}:${String(day % 60).padStart(2, "0")}`;
}

/** Untimed tasks have no length on the timeline; a short default keeps the rail readable. */
export const DEFAULT_BLOCK = 15;
export const endOf = (quest: Quest) => toMinutes(quest.scheduledTime) + (quest.estimatedMinutes > 0 ? quest.estimatedMinutes : DEFAULT_BLOCK);

export interface DayPlan {
  readonly anytime: Quest[];
  readonly timed: Quest[];
}

/** One day of the timeline. Completed Quests stay visible (ticked) on the day they were planned for. */
export function dayPlan(quests: readonly Quest[], date: string): DayPlan {
  const visible = quests.map(q => forDay(q, date)).filter(q => q.kind !== "reward" && (q.lifecycleState !== "archived" || (q.done && q.lastCompletedDate === date)) && (isOpen(q) || q.done) && !isSettledRequest(q) && onDay(q, date));
  const previous = addDays(date, -1);
  const carried = quests.filter(q => q.kind !== "reward" && q.lifecycleState !== "archived" && !isSettledRequest(q)
    && (isRecurringQuest(q) ? occursOnDate(q, previous) : q.scheduledDate === previous) && q.scheduledTime && endOf(q) > 1440)
    .map(q => ({ ...forDay(q, previous), scheduledDate: date, scheduledTime: "00:00", estimatedMinutes: endOf(q) - 1440, occurrenceDate: previous }));
  const timed = [...visible.filter(q => q.scheduledTime && (isRecurringQuest(q) || q.scheduledDate === date)), ...carried];
  return {
    anytime: visible.filter(q => !timed.some(item => item.id === q.id)).sort((a, b) => Number(a.done) - Number(b.done)),
    timed: timed.sort(byTime),
  };
}

/** Free stretches of at least `min` minutes between timed tasks. */
export function gaps(timed: readonly Quest[], min = 30): { start: number; minutes: number; before: string }[] {
  const result: { start: number; minutes: number; before: string }[] = [];
  let cursor = -1;
  for (const quest of timed) {
    const start = toMinutes(quest.scheduledTime);
    if (cursor >= 0 && start - cursor >= min) result.push({ start: cursor, minutes: start - cursor, before: quest.id });
    cursor = Math.max(cursor, endOf(quest));
  }
  return result;
}

/** Free stretches still ahead today: clipped to `now`, at least 15 minutes. */
export function freeAhead(timed: readonly Quest[], now: number): { start: number; minutes: number; before: string }[] {
  return gaps(timed, 1)
    .map(gap => ({ ...gap, start: Math.max(gap.start, now), minutes: gap.start + gap.minutes - Math.max(gap.start, now) }))
    .filter(gap => gap.minutes >= 15);
}

/**
 * One inbox task worth offering for a free stretch: the person's own, undated, with an estimate that fits.
 * Oldest first, so nothing lingers. Tasks without an estimate are never offered.
 */
export function fitForGap(quests: readonly Quest[], minutes: number, today: string): Quest | null {
  const parents = new Set(quests.filter(isOpen).map(q => q.id));
  return quests
    .filter(q => isOpen(q) && q.kind !== "reward" && !isSettledRequest(q) && bucketOf(q, today) === "inbox" && !(q.parentQuestId && parents.has(q.parentQuestId))
      && q.estimatedMinutes > 0 && q.estimatedMinutes <= minutes && blockers(q, quests).length === 0)
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""))[0] ?? null;
}

/** Monday-first week containing `date`. */
export function weekOf(date: string): string[] {
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(date, i - weekday));
}

/** An Agent's proposal that fits a free stretch today: it starts inside the stretch and ends by its close. */
export function proposalFor(quests: readonly Quest[], gap: { start: number; minutes: number }, today: string): Quest | null {
  return quests.find(q => {
    const proposal = q.proposal;
    if (!proposal || !isOpen(q) || proposal.date !== today) return false;
    const start = toMinutes(proposal.time);
    return start >= gap.start && start + proposal.minutes <= gap.start + gap.minutes;
  }) ?? null;
}

/**
 * The last `days` days of a daily, oldest first: true where it was done. Only the current streak is
 * stored, so earlier gaps read as "not done" even when the history had them done.
 */
export function habitDays(quest: Quest, today: string, days = 14): boolean[] {
  const last = quest.lastCompletedDate ?? "";
  const streak = Math.max(last ? 1 : 0, Number(quest.streak) || 0);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    if (quest.completedDates) return completedOn(quest, date);
    return last !== "" && date <= last && date > addDays(last, -streak);
  });
}

/** Three numbers for the week so far (Monday to `today`): finished, planned time, and moved later. */
export function weekReview(quests: readonly Quest[], today: string): { done: number; planned: number; moved: number } {
  const from = weekOf(today)[0]!;
  const inWeek = (value: string | undefined) => { const day = (value ?? "").slice(0, 10); return day >= from && day <= today; };
  const mine = quests.filter(q => q.kind !== "reward" && q.assignee.type === "self");
  return {
    done: mine.reduce((count, q) => count + (isRecurringQuest(q) ? completedDates(q).filter(inWeek).length : Number(q.done && inWeek(q.completedAt))), 0),
    planned: plannedMinutes(mine.filter(q => inWeek(q.scheduledDate))),
    moved: mine.filter(q => inWeek(q.lastRolledOverDate)).length,
  };
}
