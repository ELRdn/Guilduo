import { test } from "node:test";
import assert from "node:assert/strict";
import type { Quest } from "../types/questforge.ts";
import { layoutFlow, monday, canStart, canMove, checks } from "../interaction-lab/focus/quest-flow.ts";

const today = "2026-12-30";
const task = (id: string, dependencyIds: string[] = [], dueDate = today) =>
  ({
    id,
    dependencyIds,
    dueDate,
    scheduledDate: "",
    lifecycleState: "active",
    kind: "todo",
    assignee: { type: "self", id: "self", handoffState: "none" },
  }) as Quest;

test("Flow layers same-week dependencies and separates unrelated rows across the year boundary", () => {
  const data = [
    task("end", ["a", "b"], "2027-01-02"),
    task("b", ["start"]),
    task("start"),
    task("a", ["start"]),
    task("loose"),
  ];
  const map = layoutFlow(data, today, false, 3);
  assert.equal(monday("2027-01-03"), "2026-12-28");
  assert.equal(map.levels.length, 3);
  assert.equal(map.levels[0]!.items[0]!.id, "start");
  assert.equal(map.positions.get("end")!.row, 2);
  assert.equal(map.edges.length, 4);
  assert.deepEqual(
    map.solo.map((q) => q.id),
    ["loose"],
  );
  assert.deepEqual(data[0]!.dependencyIds, ["a", "b"]);
});

test("Today includes only the day and direct neighbors and does not invent filtered edges", () => {
  const a = task("a", [], "2026-12-16"),
    b = task("b", ["a"], "2026-12-22"),
    c = task("c", ["b", "private"], "2027-01-02"),
    d = task("d", ["c"], "");
  c.scheduledDate = today;
  const result = layoutFlow([a, b, c, d], today, true, 2);
  assert.deepEqual(
    result.levels.map((l) => l.items[0]!.id),
    ["b", "c", "d"],
  );
  assert.equal(result.edges.length, 2);
  assert.equal(layoutFlow([c], today, true, 2).positions.size, 1);
  assert.equal(layoutFlow([a], today, true, 2).positions.size, 0);
});

test("Flow bounds intermediate rows and handles cycles and undated records", () => {
  const result = layoutFlow([task("a", ["b"], ""), task("b", ["a"], ""), task("c", ["a"], "")], today, false, 2);
  assert.equal(result.positions.size, 3);
  assert.ok(result.levels.every((l) => l.key === "undated" && l.items.length <= 2));
  assert.equal(
    layoutFlow(
      Array.from({ length: 31 }, (_, j) => task(String(j))),
      today,
      false,
      3,
    ).levels.length,
    11,
  );
});

test("Movement never starts unresolved, reviewed, relayed or completed quests", () => {
  const q = task("q", ["p"]),
    p = task("p");
  assert.equal(canStart(q, []), false);
  assert.equal(canStart(q, [p]), false);
  p.done = true;
  assert.equal(canStart(q, [p]), true);
  assert.equal(canMove(p), false);
  for (const handoffState of ["review_required", "blocked", "accepted"] as const)
    assert.equal(canMove({ ...q, assignee: { ...q.assignee, handoffState } }), false);
  assert.equal(canMove({ ...q, lifecycleState: "archived" }), false);
  assert.equal(canMove({ ...q, relay: {} as Quest["relay"] }), false);
  assert.equal(canMove({ ...q, assignee: { ...q.assignee, type: "agent", handoffState: "working" } }), false);
});

test("Checklist notation is local to complete lines and preserves other notes", () => {
  assert.deepEqual(checks("本文 - [ ] text\n- [x] 完了\n- [ ] 次\n- [n] 例"), [
    { index: 1, done: true, label: "完了" },
    { index: 2, done: false, label: "次" },
  ]);
});
