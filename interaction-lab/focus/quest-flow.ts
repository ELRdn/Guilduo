import { occursOnDate } from "../../shared/quest-schedule.ts";
import type { Quest } from "../../types/questforge.ts";

export function canMove(q: Quest) {
  return (
    !q.done &&
    q.lifecycleState === "active" &&
    !q.archivedAt &&
    !q.relay &&
    !q.humanRequest &&
    q.kind !== "reward" &&
    q.assignee.type !== "human" &&
    (q.assignee.handoffState === "none" ||
      q.assignee.handoffState === "ready" ||
      (q.assignee.type === "self" && q.assignee.handoffState === "working"))
  );
}

export function canStart(q: Quest, all: readonly Quest[]) {
  return (
    canMove(q) &&
    q.assignee.type === "self" &&
    q.dependencyIds.every((id) => all.some((p) => p.id === id && (p.done || p.lifecycleState === "completed")))
  );
}

export function checks(notes: string) {
  const lines = notes.split("\n");
  return lines.flatMap((line, index) => {
    const match = /^- \[([ xX])\] (.+)$/.exec(line);
    return match ? [{ index, done: match[1] !== " ", label: match[2] }] : [];
  });
}

export const flowDate = (q: Quest) => q.dueDate || q.scheduledDate;
const stamp = (date: string) => Date.parse(date + "T00:00:00Z");
export function monday(date: string) {
  if (!date) return "";
  const d = new Date(stamp(date));
  if (!Number.isFinite(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function offset(date: string, days: number) {
  return new Date(stamp(date) + days * 86400000).toISOString().slice(0, 10);
}

// Time determines the bands. Within one band, place prerequisites before their dependents.
// References outside this view never create synthetic tasks or imply that work was completed.
export function layoutFlow(rows: readonly Quest[], today: string, day: boolean, columns: number) {
  const byId = new Map(rows.map((q) => [q.id, q]));
  const parents = new Map<string, string[]>(),
    children = new Map<string, string[]>();
  for (const q of rows) {
    const ids = q.dependencyIds.filter((id) => id !== q.id && byId.has(id));
    parents.set(q.id, ids);
    for (const id of ids) {
      const list = children.get(id) ?? [];
      list.push(q.id);
      children.set(id, list);
    }
  }
  const current = new Set(
    rows.filter((q) => q.dueDate === today || q.scheduledDate === today || occursOnDate(q, today)).map((q) => q.id),
  );
  const solo: Quest[] = [];
  const bands = new Map<string, Quest[]>();
  for (const q of rows) {
    const up = parents.get(q.id)!,
      down = children.get(q.id) ?? [];
    if (!up.length && !down.length) {
      if (!day || current.has(q.id)) solo.push(q);
      if (children.size) continue;
    }
    const key = day
      ? current.has(q.id)
        ? "1"
        : down.some((id) => current.has(id))
          ? "0"
          : up.some((id) => current.has(id))
            ? "2"
            : ""
      : monday(flowDate(q)) || "undated";
    if (!key) continue;
    const group = bands.get(key) ?? [];
    group.push(q);
    bands.set(key, group);
  }
  const levels: { key: string; start: boolean; items: Quest[] }[] = [];
  const positions = new Map<string, { row: number; col: number }>();
  for (const [key, group] of [...bands].sort(([a], [b]) => a.localeCompare(b))) {
    const pending = new Map(group.map((q) => [q.id, q]));
    let batch = group.filter((q) => !parents.get(q.id)!.some((id) => pending.has(id)));
    let start = true;
    while (pending.size) {
      // Remain navigable with invalid legacy data.
      if (!batch.length) batch = [pending.values().next().value!];
      const following = new Set<string>();
      for (let i = 0; i < batch.length; i += columns) {
        const items = batch.slice(i, i + columns);
        items.forEach((q, k) => {
          positions.set(q.id, { row: levels.length, col: (k + 0.5) / items.length });
          pending.delete(q.id);
          for (const id of children.get(q.id) ?? []) following.add(id);
        });
        levels.push({ key, start, items });
        start = false;
      }
      batch = [...following]
        .filter((id) => pending.has(id) && !parents.get(id)!.some((x) => pending.has(x)))
        .map((id) => byId.get(id)!);
    }
  }
  const edges = [...positions.keys()].flatMap((to) =>
    parents
      .get(to)!
      .filter((from) => positions.has(from))
      .map((from) => ({ from, to })),
  );
  return { levels, positions, edges, solo };
}
