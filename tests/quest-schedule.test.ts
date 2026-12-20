import test from "node:test";
import assert from "node:assert/strict";
import { createQuest, getQuest, listQuestPage, migrateState, scoreQuest, finishParent, setOccurrence } from "../server/questforge-domain.ts";
import { dayPlan, forDay, onDay, bucketOf } from "../interaction-lab/all-for-adhd/model.ts";
import { calendarItems } from "../shared/productivity.ts";
import { occursOnDate } from "../shared/quest-schedule.ts";
import { reminderJobs, DEFAULT_SETTINGS } from "../worker/src/notifications.ts";
import { asQuestForgeState } from "./test-helpers.ts";

test("weekday, weekly and month-end projections agree across UI, MCP views, calendar and reminders", () => {
  const state = asQuestForgeState({ schemaVersion: 7 }); migrateState(state);
  const weekday = createQuest(state, { kind: "todo", title: "Weekdays", planningState: "scheduled", scheduledDate: "2026-10-30", scheduledTime: "10:00", repeat: "weekdays" });
  assert.equal(occursOnDate(weekday, "2026-10-31"), false); assert.equal(onDay(weekday, "2026-11-02"), true);
  assert.equal(bucketOf(weekday, "2026-10-31"), "later");
  assert.equal(listQuestPage(state, { view: "today", date: "2026-10-31" }).quests.length, 0);
  assert.equal(listQuestPage(state, { view: "today", date: "2026-11-02" }).quests.length, 1);
  const weekly = createQuest(state, { kind: "todo", title: "Friday", planningState: "scheduled", scheduledDate: "2026-10-30", repeat: "weekly" });
  assert.equal(occursOnDate(weekly, "2026-11-06"), true); assert.equal(occursOnDate(weekly, "2026-11-05"), false);
  const monthly = createQuest(state, { kind: "todo", title: "Month end", planningState: "scheduled", scheduledDate: "2026-01-31", repeat: "monthly" });
  assert.equal(occursOnDate(monthly, "2026-02-28"), true); assert.equal(occursOnDate(monthly, "2026-03-31"), true);
  const days = calendarItems([weekday], [], "2026-10-30", "2026-11-03", "Asia/Tokyo").map(item => item.date);
  assert.deepEqual(days, ["2026-10-30", "2026-11-02", "2026-11-03"]);
  const jobs = reminderJobs("owner", state, { ...DEFAULT_SETTINGS, timeZone: "Asia/Tokyo" }, Date.parse("2026-11-01T00:00:00Z"));
  assert.ok(jobs.some(job => job.fireAt === Date.parse("2026-11-02T01:00:00Z")));
});

test("recurring To Dos return on their next date and reward once per completed occurrence, preserving old claims", () => {
  const state = asQuestForgeState({ schemaVersion: 7 }); migrateState(state);
  const quest = createQuest(state, { kind: "todo", title: "Weekly", planningState: "scheduled", scheduledDate: "2026-10-23", dueDate: "2026-10-23", repeat: "weekly" });
  assert.equal(scoreQuest(state, quest.id, "up", { date: "2026-10-23" }).rewardGranted, true);
  const next = getQuest(state, quest.id).quest;
  assert.equal(forDay(next, "2026-10-30").done, false);
  assert.equal(scoreQuest(state, quest.id, "up", { date: "2026-10-30" }).rewardGranted, true);
  scoreQuest(state, quest.id, "up", { date: "2026-10-30" });
  assert.equal(scoreQuest(state, quest.id, "up", { date: "2026-10-30" }).rewardGranted, false);
  delete state.rewardClaims[`${quest.id}:todo:2026-10-30`];
  scoreQuest(state, quest.id, "up", { date: "2026-10-30" });
  assert.equal(scoreQuest(state, quest.id, "up", { date: "2026-10-30" }).rewardGranted, false);
});

test("past, present and future weekly occurrences survive a reload, without repeat rewards or failure penalties", () => {
  const state = asQuestForgeState({ schemaVersion: 7 });
  migrateState(state);
  const q = createQuest(state, { title: "Weekly", kind: "todo", repeat: "weekly", scheduledDate: "2026-12-11", scheduledTime: "23:50", estimatedMinutes: 30, planningState: "scheduled" });
  const read = () => getQuest(state, q.id).quest;
  const set = (date: string, done: boolean, expectedUpdatedAt = read().updatedAt) => setOccurrence(state, q.id, { date, done, expectedUpdatedAt });
  assert.throws(() => set("2026-12-24", true));
  assert.throws(() => set("2026-02-30", true));
  assert.equal(set("2026-12-25", true).rewardGranted, true);
  assert.equal(forDay(read(), "2026-12-18").done, false);
  assert.throws(() => set("2026-12-25", true, q.updatedAt));
  assert.equal(dayPlan([read()], "2026-12-25").timed[0]?.scheduledTime, "23:50");
  assert.equal(dayPlan([read()], "2026-12-26").timed[0]?.estimatedMinutes, 20);
  set("2026-12-11", true);
  set("2026-12-18", true);
  migrateState(state);
  const character = structuredClone(state.character);
  const mp = state.battle.mp;
  set("2026-12-25", false);
  assert.deepEqual(read().completedDates, ["2026-12-11", "2026-12-18"]);
  assert.equal(set("2026-12-25", true).rewardGranted, false);
  assert.deepEqual(state.character, character);
  assert.equal(state.battle.mp, mp);
  assert.deepEqual(read().completedDates, ["2026-12-11", "2026-12-18", "2026-12-25"]);
});

test("finishing a parent checks the whole step set and keeps scoring independent of the chosen path", () => {
  const state = asQuestForgeState({ schemaVersion: 7 }); migrateState(state);
  const parent = createQuest(state, { kind: "todo", title: "Submit" });
  const child = createQuest(state, { kind: "todo", title: "Check", parentQuestId: parent.id });
  const finish = (mode: string) => {
    const target = structuredClone(state);
    finishParent(target, parent.id, { mode, expectedUpdatedAt: parent.updatedAt, children: [{ id: child.id, updatedAt: child.updatedAt }] });
    assert.equal(getQuest(target, parent.id).quest.done, true);
    return target;
  };
  const only = finish("only"), all = finish("all"), detached = finish("detach");
  assert.equal(getQuest(only, child.id).quest.parentQuestId, parent.id);
  assert.equal(getQuest(only, child.id).quest.done, false);
  assert.equal(getQuest(detached, child.id).quest.parentQuestId, "");
  assert.deepEqual(only.character, detached.character);
  assert.equal(getQuest(all, child.id).quest.done, true);
  scoreQuest(detached, child.id);
  assert.deepEqual(all.character, detached.character);
  assert.equal(all.battle.mp, detached.battle.mp);
  assert.throws(() => finishParent(state, parent.id, { mode: "all", expectedUpdatedAt: parent.updatedAt, children: [] }));
  assert.equal(getQuest(state, parent.id).quest.done, false);
});
