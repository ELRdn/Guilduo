import test from "node:test";
import assert from "node:assert/strict";
import { createQuest, getQuest, migrateState, patchQuest, scoreQuest } from "../server/questforge-domain.ts";
import { listHumanRequests, preserveRelayState, requestHumanReview, respondHumanReview, type RelayContext } from "../server/human-requests.ts";
import { asQuestForgeState, hasErrorCode } from "./test-helpers.ts";

const human: RelayContext = { ownerId: "owner", requester: { type: "human", id: "owner", label: "Owner" }, source: "web" };
const agent: RelayContext = { ownerId: "owner", requester: { type: "agent", id: "cyan", label: "Cyan" }, source: "mcp" };
function fixture() {
  const state = asQuestForgeState({ schemaVersion: 7, tasks: [], taskEvents: [], syncEvents: [], rewardClaims: {}, character: { level: 1, hp: 50, maxHp: 50, xp: 0, nextXp: 100, gems: 0, ownedItems: [], equippedItems: [] }, battle: { mp: 0, maxMp: 80 }, boss: { hp: 100, maxHp: 100 } });
  migrateState(state);
  const source = createQuest(state, { kind: "todo", title: "Implement navigation", assignee: { type: "agent", id: "cyan", label: "Cyan", handoffState: "working" } }, { ...human, returnEvent: true }).quest;
  const input = { requestKey: "menu-review-1", title: "Check the menu on your phone", reason: "Touch target comfort needs your feedback.", checkTarget: "Open the mobile menu, then close it with one hand.", completionCriteria: "Report whether it feels comfortable and any needed changes.", artifactUrl: "https://preview.example/menu", expectedUpdatedAt: source.updatedAt, dryRun: false };
  return { state, source, input };
}

test("requester is trusted metadata and legacy authors stay unknown", () => {
  const { state, source } = fixture();
  assert.deepEqual(source.requester, human.requester);
  assert.throws(() => createQuest(state, { kind: "todo", title: "forged", requester: agent.requester }), (e) => hasErrorCode(e, "relay_metadata_readonly"));
  delete state.tasks[0].requester;
  assert.equal(getQuest(state, source.id).quest.requester, null);
});

test("request preview is isolated; execute/retry preserves one independent Quest", () => {
  const { state, source, input } = fixture();
  const before = structuredClone(state);
  assert.equal(requestHumanReview(state, source.id, { ...input, dryRun: true }, agent).dryRun, true);
  assert.deepEqual(state, before);
  const first = requestHumanReview(state, source.id, input, agent);
  const after = structuredClone(state);
  const replay = requestHumanReview(state, source.id, input, agent);
  assert.equal(replay.reused, true);
  assert.equal(replay.quest.id, first.quest.id);
  assert.deepEqual(state, after);
  assert.equal(first.quest.parentQuestId, "");
  assert.equal(first.quest.humanRequest?.sourceQuestId, source.id);
  assert.deepEqual(first.quest.requester, agent.requester);
  assert.equal(getQuest(state, source.id).quest.done, false);
  assert.throws(() => requestHumanReview(state, source.id, { ...input, title: "Changed" }, agent), (e) => hasErrorCode(e, "request_key_conflict"));
  assert.throws(() => requestHumanReview(state, source.id, { ...input, requestKey: "another" }, agent), (e) => hasErrorCode(e, "human_request_pending"));
});

test("stale writes, unlinked/wrong Agents, and unsafe artifact links are rejected", () => {
  const { state, source, input } = fixture();
  assert.throws(() => requestHumanReview(state, source.id, { ...input, expectedUpdatedAt: "stale" }, agent), (e) => hasErrorCode(e, "quest_conflict"));
  assert.throws(() => requestHumanReview(state, source.id, input, { ...agent, requester: null }), (e) => hasErrorCode(e, "requester_required"));
  assert.throws(() => requestHumanReview(state, source.id, input, { ...agent, requester: { type: "agent", id: "other", label: "Other" } }), (e) => hasErrorCode(e, "quest_assignee_mismatch"));
  for (const artifactUrl of ["javascript:alert(1)", "https://user:password@example.com/", "http://example.com/"]) assert.throws(() => requestHumanReview(state, source.id, { ...input, artifactUrl }, agent), (e) => hasErrorCode(e, "invalid_artifact_url"));
  assert.equal(state.tasks.length, 1);
});

test("seen, deferred, and resumed requests stay open and persist across serialization", () => {
  const { state, source, input } = fixture();
  let quest = requestHumanReview(state, source.id, input, agent).quest;
  for (const action of ["seen", "defer", "resume"]) {
    quest = respondHumanReview(state, quest.id, { action, expectedUpdatedAt: quest.updatedAt, dryRun: false }, human).quest;
    assert.equal(quest.done, false);
    assert.ok(quest.humanRequest?.seenAt);
    assert.equal(quest.humanRequest?.status, action === "defer" ? "deferred" : "pending");
  }
  const reloaded = JSON.parse(JSON.stringify(state));
  assert.equal(listHumanRequests(reloaded).total, 1);
  assert.equal(listHumanRequests(reloaded, { status: "answered" }).total, 0);
});

test("only an explicit human response completes a request; original work remains separate", () => {
  const { state, source, input } = fixture();
  const quest = requestHumanReview(state, source.id, input, agent).quest;
  const response = { action: "approve", confirmed: true, expectedUpdatedAt: quest.updatedAt, dryRun: false, response: "Checked on my phone." };
  assert.throws(() => respondHumanReview(state, quest.id, response, agent), (e) => hasErrorCode(e, "human_response_required"));
  assert.throws(() => respondHumanReview(state, quest.id, { ...response, confirmed: false }, human), (e) => hasErrorCode(e, "human_confirmation_required"));
  assert.throws(() => patchQuest(state, quest.id, { assignee: { type: "agent", id: "cyan", label: "Cyan" } }), (e) => hasErrorCode(e, "human_request_managed"));
  assert.throws(() => scoreQuest(state, quest.id, "up"), (e) => hasErrorCode(e, "human_response_required"));
  const result = respondHumanReview(state, quest.id, response, human);
  assert.equal(result.quest.done, true);
  assert.equal(result.quest.humanRequest?.status, "answered");
  assert.equal(getQuest(state, source.id).quest.done, false);
  assert.equal(getQuest(state, source.id).quest.assignee.handoffState, "working");
  const after = structuredClone(state);
  assert.equal(respondHumanReview(state, quest.id, response, human).reused, true);
  assert.deepEqual(state, after, "replayed answers must not grant another reward or event");
});

test("text feedback survives a new review round without rewriting the previous answer", () => {
  const { state, source, input } = fixture();
  const quest = requestHumanReview(state, source.id, input, agent).quest;
  assert.throws(() => respondHumanReview(state, quest.id, { action: "revise", confirmed: true, response: "", dryRun: false, expectedUpdatedAt: quest.updatedAt }, human), (e) => hasErrorCode(e, "invalid_response"));
  const feedback = "Please increase the close button.\n".repeat(25);
  respondHumanReview(state, quest.id, { action: "revise", confirmed: true, response: feedback, dryRun: false, expectedUpdatedAt: quest.updatedAt }, human);
  const second = requestHumanReview(state, source.id, { ...input, requestKey: "menu-review-2" }, agent).quest;
  assert.notEqual(second.id, quest.id);
  assert.equal(getQuest(state, quest.id).quest.humanRequest?.response, feedback.trim());
  assert.equal(listHumanRequests(state, { status: "all", sourceQuestId: source.id }).total, 2);
});

test("old client snapshots preserve review records and cannot forge requester metadata", () => {
  const { state, source, input } = fixture();
  const oldSnapshot = structuredClone(state);
  const quest = requestHumanReview(state, source.id, input, agent).quest;
  oldSnapshot.tasks[0].requester = agent.requester;
  const merged = preserveRelayState(oldSnapshot, state);
  assert.deepEqual(getQuest(merged, source.id).quest.requester, human.requester);
  assert.deepEqual(getQuest(merged, quest.id).quest.humanRequest, quest.humanRequest);
  assert.ok(merged.taskEvents.some((event) => event.type === "quest.human_request.created"));
  const forged = structuredClone(state);
  forged.tasks.find((item) => item.id === quest.id)!.humanRequest!.status = "answered";
  assert.equal(getQuest(preserveRelayState(forged, state), quest.id).quest.humanRequest?.status, "pending");
  assert.throws(() => preserveRelayState(asQuestForgeState({ tasks: null }), state), (e) => hasErrorCode(e, "invalid_state"));
});

test("structured forms validate all five kinds, ranges, image references, and replays", () => {
  const imageOptions = [
    { id: "dawn", label: "Dawn", imageId: "img-a" },
    { id: "lake", label: "Lake", imageId: "img-b" },
  ];
  const validForms = [
    { form: { kind: "approval", requireApproval: true }, attachmentIds: [] },
    { form: { kind: "single", requireApproval: true, options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }, attachmentIds: [] },
    { form: { kind: "multiple", requireApproval: false, options: [{ id: "a", label: "A" }, { id: "b", label: "B" }], min: 1, max: 2 }, attachmentIds: [] },
    { form: { kind: "text", requireApproval: false }, attachmentIds: [] },
    { form: { kind: "image", requireApproval: false, options: imageOptions, min: 1, max: 2 }, attachmentIds: ["img-a", "img-b"] },
  ] as const;
  for (const item of validForms) {
    const f = fixture();
    const created = requestHumanReview(f.state, f.source.id, { ...f.input, requestKey: `valid-${item.form.kind}`, attachmentIds: [...item.attachmentIds], form: item.form }, agent).quest;
    assert.deepEqual(created.humanRequest?.form, item.form);
  }

  const invalidCases: Array<{ form: unknown; attachmentIds?: string[] }> = [
    { form: { kind: "unknown", requireApproval: false } },
    { form: { kind: "approval", requireApproval: false } },
    { form: { kind: "single", requireApproval: false } },
    { form: { kind: "single", requireApproval: false, options: [{ id: "a", label: "A" }, { id: "a", label: "B" }] } },
    { form: { kind: "single", requireApproval: false, options: [{ id: "a", label: "A" }], min: 1, max: 1 } },
    { form: { kind: "text", requireApproval: false, options: [{ id: "a", label: "A" }] } },
    { form: { kind: "multiple", requireApproval: false, options: [{ id: "a", label: "A" }], min: 2 } },
    { form: { kind: "multiple", requireApproval: false, options: [{ id: "a", label: "A" }], max: 2 } },
    { form: { kind: "image", requireApproval: false, options: [{ id: "a", label: "A" }] }, attachmentIds: ["img-a"] },
    { form: { kind: "image", requireApproval: false, options: [{ id: "a", label: "A", imageId: "img-b" }] }, attachmentIds: ["img-a"] },
    { form: { kind: "image", requireApproval: false, options: [{ id: "a", label: "A", imageId: "img-a" }, { id: "b", label: "B", imageId: "img-a" }] }, attachmentIds: ["img-a"] },
    { form: { kind: "text", requireApproval: "false" } },
    { form: { kind: "text", requireApproval: false, extra: true } },
  ];
  for (const [index, item] of invalidCases.entries()) {
    const f = fixture();
    assert.throws(() => requestHumanReview(f.state, f.source.id, { ...f.input, requestKey: `invalid-${index}`, attachmentIds: item.attachmentIds || [], form: item.form }, agent), (e) => hasErrorCode(e, "invalid_review_form"));
  }

  const f = fixture();
  const input = { ...f.input, requestKey: "image-range", attachmentIds: ["img-a", "img-b"], form: { kind: "image", requireApproval: false, options: imageOptions, min: 1, max: 2 } };
  const created = requestHumanReview(f.state, f.source.id, input, agent);
  assert.equal(requestHumanReview(f.state, f.source.id, input, agent).reused, true);
  assert.throws(() => requestHumanReview(f.state, f.source.id, { ...input, form: { ...input.form, max: 1 } }, agent), (e) => hasErrorCode(e, "request_key_conflict"));
  assert.equal(created.quest.humanRequest?.form?.max, 2);
});

test("image forms default to one choice and honor min/max ranges", () => {
  const options = [
    { id: "dawn", label: "Dawn", imageId: "img-a" },
    { id: "lake", label: "Lake", imageId: "img-b" },
  ];
  const make = (form: Record<string, unknown>, requestKey: string) => {
    const f = fixture();
    const quest = requestHumanReview(f.state, f.source.id, { ...f.input, requestKey, attachmentIds: ["img-a", "img-b"], form }, agent).quest;
    return { ...f, quest };
  };
  const defaultSingle = make({ kind: "image", requireApproval: false, options }, "image-single");
  assert.throws(() => respondHumanReview(defaultSingle.state, defaultSingle.quest.id, { action: "answer", selectedIds: ["dawn", "lake"], expectedUpdatedAt: defaultSingle.quest.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  const single = respondHumanReview(defaultSingle.state, defaultSingle.quest.id, { action: "answer", selectedIds: ["dawn"], expectedUpdatedAt: defaultSingle.quest.updatedAt, dryRun: false }, human).quest;
  assert.deepEqual(single.humanRequest?.selectedIds, ["dawn"]);
  assert.equal(single.humanRequest?.outcome, "");

  const ranged = make({ kind: "image", requireApproval: false, options, min: 1, max: 2 }, "image-range-answer");
  const two = respondHumanReview(ranged.state, ranged.quest.id, { action: "answer", selectedIds: ["dawn", "lake"], response: "Both fit", expectedUpdatedAt: ranged.quest.updatedAt, dryRun: false }, human).quest;
  assert.deepEqual(two.humanRequest?.selectedIds, ["dawn", "lake"]);
  assert.equal(two.humanRequest?.response, "Both fit");
  assert.equal(two.humanRequest?.outcome, "");

  const minimumTwo = make({ kind: "image", requireApproval: true, options, min: 2 }, "image-min-two");
  assert.throws(() => respondHumanReview(minimumTwo.state, minimumTwo.quest.id, { action: "approve", confirmed: true, selectedIds: ["dawn"], expectedUpdatedAt: minimumTwo.quest.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  const approved = respondHumanReview(minimumTwo.state, minimumTwo.quest.id, { action: "approve", confirmed: true, selectedIds: ["dawn", "lake"], response: "Approved pair", expectedUpdatedAt: minimumTwo.quest.updatedAt, dryRun: false }, human).quest;
  assert.equal(approved.humanRequest?.outcome, "approved");
  assert.deepEqual(approved.humanRequest?.selectedIds, ["dawn", "lake"]);
});

test("structured answers persist separately from comments and replay idempotently", () => {
  const { state, source, input } = fixture();
  const form = { kind: "multiple", requireApproval: false, options: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }, { id: "c", label: "Gamma" }], min: 2, max: 2 };
  const quest = requestHumanReview(state, source.id, { ...input, requestKey: "choose-two", form }, agent).quest;
  const answer = { action: "answer", selectedIds: ["a", "c"], response: "Comment only", expectedUpdatedAt: quest.updatedAt, dryRun: false };
  assert.throws(() => respondHumanReview(state, quest.id, { ...answer, answerText: "not used" }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  assert.throws(() => respondHumanReview(state, quest.id, { ...answer, selectedIds: ["a"] }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  assert.throws(() => respondHumanReview(state, quest.id, { ...answer, action: "approve", confirmed: true }, human), (e) => hasErrorCode(e, "approval_not_required"));
  const saved = respondHumanReview(state, quest.id, answer, human);
  assert.equal(saved.quest.humanRequest?.status, "answered");
  assert.equal(saved.quest.humanRequest?.outcome, "", "answer is not approval");
  assert.deepEqual(saved.quest.humanRequest?.selectedIds, ["a", "c"]);
  assert.equal(saved.quest.humanRequest?.response, "Comment only");
  assert.equal(saved.quest.humanRequest?.answerText, undefined);
  const after = structuredClone(state);
  assert.equal(respondHumanReview(state, quest.id, answer, human).reused, true);
  assert.deepEqual(state, after);
  assert.throws(() => respondHumanReview(state, quest.id, { ...answer, selectedIds: ["b", "c"] }, human), (e) => hasErrorCode(e, "human_request_answered"));
  assert.throws(() => respondHumanReview(state, quest.id, { ...answer, response: "Different comment" }, human), (e) => hasErrorCode(e, "human_request_answered"));
});

test("text answers stay separate from approval and legacy requests remain compatible", () => {
  const f = fixture();
  const textQuest = requestHumanReview(f.state, f.source.id, { ...f.input, requestKey: "text-answer", form: { kind: "text", requireApproval: false } }, agent).quest;
  assert.throws(() => respondHumanReview(f.state, textQuest.id, { action: "answer", response: "Only comment", expectedUpdatedAt: textQuest.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  const textSaved = respondHumanReview(f.state, textQuest.id, { action: "answer", answerText: "  Detailed answer  ", response: "  Extra comment  ", expectedUpdatedAt: textQuest.updatedAt, dryRun: false }, human).quest;
  assert.equal(textSaved.humanRequest?.answerText, "Detailed answer");
  assert.equal(textSaved.humanRequest?.response, "Extra comment");
  assert.equal(textSaved.humanRequest?.outcome, "");

  const g = fixture();
  const singleQuest = requestHumanReview(g.state, g.source.id, { ...g.input, requestKey: "single-approval", form: { kind: "single", requireApproval: true, options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] } }, agent).quest;
  assert.throws(() => respondHumanReview(g.state, singleQuest.id, { action: "approve", confirmed: true, expectedUpdatedAt: singleQuest.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  assert.throws(() => respondHumanReview(g.state, singleQuest.id, { action: "answer", selectedIds: ["a"], expectedUpdatedAt: singleQuest.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "approval_required"));
  const approved = respondHumanReview(g.state, singleQuest.id, { action: "approve", confirmed: true, selectedIds: ["a"], response: "Use A", expectedUpdatedAt: singleQuest.updatedAt, dryRun: false }, human).quest;
  assert.equal(approved.humanRequest?.outcome, "approved");
  assert.deepEqual(approved.humanRequest?.selectedIds, ["a"]);
  assert.equal(approved.humanRequest?.response, "Use A");

  const revision = requestHumanReview(g.state, g.source.id, { ...g.input, requestKey: "text-revision", form: { kind: "text", requireApproval: true } }, agent).quest;
  assert.throws(() => respondHumanReview(g.state, revision.id, { action: "revise", confirmed: true, answerText: "Change it", response: "", expectedUpdatedAt: revision.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "invalid_response"));
  const revised = respondHumanReview(g.state, revision.id, { action: "revise", confirmed: true, answerText: "Revised answer", response: "Please apply", expectedUpdatedAt: revision.updatedAt, dryRun: false }, human).quest;
  assert.equal(revised.humanRequest?.outcome, "changes_requested");
  assert.equal(revised.humanRequest?.answerText, "Revised answer");
  assert.equal(revised.humanRequest?.response, "Please apply");

  const h = fixture();
  const legacy = requestHumanReview(h.state, h.source.id, h.input, agent).quest;
  assert.equal(legacy.humanRequest?.form, undefined);
  assert.throws(() => respondHumanReview(h.state, legacy.id, { action: "answer", response: "Try", expectedUpdatedAt: legacy.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "approval_required"));
  assert.throws(() => respondHumanReview(h.state, legacy.id, { action: "approve", confirmed: true, selectedIds: ["a"], expectedUpdatedAt: legacy.updatedAt, dryRun: false }, human), (e) => hasErrorCode(e, "invalid_review_answer"));
  const legacyApproved = respondHumanReview(h.state, legacy.id, { action: "approve", confirmed: true, response: "Old style comment", expectedUpdatedAt: legacy.updatedAt, dryRun: false }, human).quest;
  assert.equal(legacyApproved.humanRequest?.outcome, "approved");
  assert.equal(legacyApproved.humanRequest?.response, "Old style comment");
});
