import type { Quest } from "../types/questforge.ts";
import { nextDueDateForTask } from "../questforge-core.ts";

export const isRecurringQuest = (quest: Pick<Quest, "kind" | "repeat">): boolean => quest.kind === "daily" || quest.kind === "todo" && Boolean(quest.repeat && quest.repeat !== "none");

export const completedDates = (quest: Quest): string[] =>
  quest.completedDates ?? (quest.lastCompletedDate ? [quest.lastCompletedDate] : []);

export const completedOn = (quest: Quest, date: string): boolean =>
  completedDates(quest).includes(date);

export function markOccurrence(quest: Quest, date: string, done: boolean): void {
  const dates = new Set(completedDates(quest));
  if (done) dates.add(date);
  else dates.delete(date);
  quest.completedDates = [...dates].sort();
  quest.lastCompletedDate = done ? date : quest.lastCompletedDate === date ? quest.completedDates.at(-1) ?? "" : quest.lastCompletedDate;
  quest.done = Boolean(quest.lastCompletedDate);
  quest.lifecycleState = "active";
}

/** Calendar dates, not UTC instants; retain the existing due-date recurrence anchor. */
export function occursOnDate(quest: Quest, date: string): boolean {
  if (!isRecurringQuest(quest)) return false;
  if (quest.scheduledDate && quest.scheduledDate > date) return false;
  const anchor = quest.dueDate || quest.scheduledDate || quest.createdAt?.slice(0, 10) || date;
  return nextDueDateForTask({ ...quest, repeat: quest.repeat && quest.repeat !== "none" ? quest.repeat : "daily", dueDate: anchor }, date) === date;
}
