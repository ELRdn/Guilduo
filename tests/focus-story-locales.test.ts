import test from "node:test";
import { strict as assert } from "node:assert";
import { getLocale, setLocale, SUPPORTED_LOCALES } from "../i18n.ts";
import { demoStory } from "../interaction-lab/focus/demo/story.ts";
import { storyCopyFor } from "../interaction-lab/focus/demo/story-copy.ts";

const expectedLocales = ["ja", "en", "es", "pt-BR", "fr", "de", "ko", "zh-Hans", "ru", "zh-Hant"] as const;

type Leaf = { path: string; value: string };

function leaves(value: unknown, path = ""): Leaf[] {
  if (typeof value === "string") return [{ path, value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => leaves(item, `${path}[${index}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      leaves(item, path ? `${path}.${key}` : key));
  }
  throw new Error(`Unexpected story copy value at ${path}`);
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((match) => match[1]!).sort();
}

function eventActorId(details: unknown): string | undefined {
  if (!details || typeof details !== "object" || !("actor" in details)) return undefined;
  const actor = (details as { actor?: unknown }).actor;
  if (!actor || typeof actor !== "object" || !("id" in actor)) return undefined;
  const id = (actor as { id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
}

test("focus story copies cover all ten locales with complete keys and placeholders", () => {
  assert.deepEqual([...SUPPORTED_LOCALES], [...expectedLocales]);
  const baseLeaves = leaves(storyCopyFor("en"));
  const basePaths = baseLeaves.map((leaf) => leaf.path);

  for (const locale of expectedLocales) {
    const copy = storyCopyFor(locale);
    const rows = leaves(copy);
    assert.deepEqual(rows.map((leaf) => leaf.path), basePaths, `${locale} keys`);
    rows.forEach((row, index) => {
      assert.ok(row.value.trim().length > 0, `${locale}:${row.path} must not be empty`);
      assert.deepEqual(placeholders(row.value), placeholders(baseLeaves[index]!.value),
        `${locale}:${row.path} placeholders`);
      if (locale !== "ja") {
        assert.doesNotMatch(row.value, /[\u3040-\u30ff]/, `${locale}:${row.path} contains Japanese kana`);
      }
    });

    if (locale !== "en" && locale !== "ja") {
      const english = storyCopyFor("en");
      assert.notEqual(copy.product, english.product, `${locale} product must be translated`);
      assert.notEqual(copy.guild, english.guild, `${locale} guild must be translated`);
      assert.notEqual(copy.tasks.headline.title, english.tasks.headline.title,
        `${locale} headline must be translated`);
      assert.notEqual(copy.posts.headlineDrafts, english.posts.headlineDrafts,
        `${locale} post must be translated`);
    }
  }
});

test("existing Japanese and English story copy is preserved", () => {
  const ja = storyCopyFor("ja");
  assert.equal(ja.product, "読書ノート");
  assert.equal(ja.club, "週末の読書会");
  assert.equal(ja.guild, "しおり編集部");
  assert.deepEqual(ja.agents, [
    { displayName: "シアン", role: "開発" },
    { displayName: "レイ", role: "編集" },
    { displayName: "ノア", role: "リサーチ" },
  ]);
  assert.equal(ja.tasks.headline.title, "紹介ページの見出しを決める");
  assert.equal(ja.tasks.headline.notes, "読んだ本と、心に残った一節を記録するアプリの紹介文です。");
  assert.equal(ja.review.headlineChoice.title, "どちらの見出しで進めますか？");
  assert.deepEqual(ja.review.headlineChoice.options, [
    "心に残った一節を、いつでも手元に。",
    "読んだ本を、あなただけの一冊に。",
  ]);
  assert.equal(ja.review.invitation.checkTarget,
    "土曜10時に図書室で集合。好きな本を一冊ご持参ください。見学だけでも歓迎です。");
  assert.equal(ja.rooms.editorial.topic, "読書ノートの公開準備");
  assert.equal(ja.posts.headlineDrafts, "その感想をもとに見出しを2案作りました。どちらで進めましょう？");
  assert.equal(ja.knowledge.decision.content,
    "最初の画面では、本のタイトルと心に残った一節だけを尋ねる。感想や星の評価は任意にする。");
  assert.equal(ja.note.body, "お気に入りの一節は、いつ読み返しますか？\n\n自分用のメモ：帰りに図書館へ寄る。");

  const en = storyCopyFor("en");
  assert.equal(en.product, "Reading journal");
  assert.equal(en.club, "Weekend book club");
  assert.equal(en.guild, "Bookmark Studio");
  assert.deepEqual(en.agents, [
    { displayName: "Cyan", role: "Engineering" },
    { displayName: "Rei", role: "Editor" },
    { displayName: "Noa", role: "Research" },
  ]);
  assert.equal(en.tasks.headline.title, "Choose a headline");
  assert.equal(en.tasks.headline.notes, "A journal for books and the lines you want to remember.");
  assert.equal(en.review.headlineChoice.title, "Which headline should we use?");
  assert.deepEqual(en.review.headlineChoice.options, [
    "Keep your favorite lines close.",
    "Turn your reading into a book of your own.",
  ]);
  assert.equal(en.review.invitation.checkTarget,
    "Meet in the library on Saturday at 10 am. Bring one book you love. Visitors are welcome.");
  assert.equal(en.rooms.editorial.topic, "Preparing the reading journal for launch");
  assert.equal(en.posts.headlineDrafts, "I drafted two headlines using that feedback. Which should we use?");
  assert.equal(en.knowledge.decision.content,
    "Ask only for a book title and a favorite passage. Comments and ratings are optional.");
  assert.equal(en.note.body, "When do you revisit a favorite passage?\n\nPersonal reminder: stop at the library.");
});

test("demoStory localizes display copy for every locale and keeps demo structure unchanged", () => {
  const initial = getLocale();
  try {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      assert.equal(getLocale(), locale);

      const story = demoStory("2026-12-26");
      const copy = storyCopyFor(locale);
      const { state, focus } = story;

      assert.deepEqual(story.agents.map((agent) => agent.displayName), copy.agents.map((agent) => agent.displayName));
      assert.deepEqual(story.agents.map((agent) => agent.role), copy.agents.map((agent) => agent.role));
      assert.deepEqual(story.agents.map((agent) => agent.agentId), ["cyan", "rei", "noa"]);
      assert.deepEqual(story.agents.map((agent) => agent.provider), ["generic", "generic", "generic"]);

      assert.equal(focus.preferences.guild, copy.guild);
      assert.deepEqual(focus.preferences.projects, [copy.product, copy.club]);
      assert.equal(focus.preferences.leader, "cyan");
      assert.deepEqual(focus.preferences.agents.map((agent) => agent.agentId), ["cyan", "rei", "noa"]);

      const tasks = state.tasks;
      assert.equal(tasks.length, 7);
      assert.deepEqual(tasks.slice(0, 5).map((task) => task.scheduledTime),
        ["09:30", "11:00", "14:00", "16:30", ""]);
      assert.deepEqual(tasks.slice(0, 5).map((task) => task.title), [
        copy.tasks.headline.title,
        copy.tasks.invitation.title,
        copy.tasks.shelfSearch.title,
        copy.tasks.feedback.title,
        copy.tasks.nextBook.title,
      ]);
      assert.deepEqual(tasks.slice(0, 5).map((task) => task.estimatedMinutes), [15, 30, 25, 45, 20]);
      assert.equal(tasks[0]?.notes, copy.tasks.headline.notes);
      assert.equal(tasks[1]?.notes, copy.tasks.invitation.notes);
      assert.equal(tasks[2]?.notes, copy.tasks.shelfSearch.notes);
      assert.equal(tasks[0]?.category, copy.product);
      assert.equal(tasks[1]?.category, copy.club);
      assert.deepEqual([tasks[0]?.assignee?.id, tasks[1]?.assignee?.id, tasks[3]?.assignee?.id],
        ["rei", "noa", "cyan"]);
      assert.deepEqual([tasks[0]?.assignee?.handoffState, tasks[1]?.assignee?.handoffState,
        tasks[3]?.assignee?.handoffState], ["review_required", "review_required", "working"]);
      assert.equal(tasks[4]?.dueDate, "2026-12-28");

      const headlineReview = tasks.find((task) => task.title === copy.review.headlineChoice.title);
      assert.ok(headlineReview);
      assert.equal(headlineReview.notes, copy.review.headlineChoice.reason);
      assert.equal(headlineReview.requester?.id, "rei");
      assert.equal(headlineReview.humanRequest?.reason, copy.review.headlineChoice.reason);
      assert.equal(headlineReview.humanRequest?.checkTarget, copy.review.headlineChoice.checkTarget);
      assert.deepEqual(headlineReview.humanRequest?.form?.options?.map((option) => option.id), ["A", "B"]);
      assert.deepEqual(headlineReview.humanRequest?.form?.options?.map((option) => option.label),
        [...copy.review.headlineChoice.options]);
      assert.equal(headlineReview.humanRequest?.status, "pending");

      const invitationReview = tasks.find((task) => task.title === copy.review.invitation.title);
      assert.ok(invitationReview);
      assert.equal(invitationReview.notes, copy.review.invitation.reason);
      assert.equal(invitationReview.requester?.id, "noa");
      assert.equal(invitationReview.humanRequest?.reason, copy.review.invitation.reason);
      assert.equal(invitationReview.humanRequest?.checkTarget, copy.review.invitation.checkTarget);
      assert.equal(invitationReview.humanRequest?.form, undefined);

      assert.deepEqual(focus.channels.map((channel) => [channel.name, channel.topic]), [
        [copy.rooms.editorial.name, copy.rooms.editorial.topic],
        [copy.rooms.development.name, copy.rooms.development.topic],
        [copy.rooms.bookClub.name, copy.rooms.bookClub.topic],
      ]);
      assert.deepEqual(focus.channels.map((channel) => channel.agents),
        [["cyan", "rei", "noa"], ["cyan", "rei", "noa"], ["cyan", "rei", "noa"]]);
      assert.deepEqual(focus.channels.map((channel) => [channel.own, channel.shared, channel.status]),
        [[true, false, "open"], [true, false, "open"], [true, false, "open"]]);

      assert.deepEqual(focus.recent.map((post) => post.content), [
        copy.posts.headlineDrafts,
        copy.posts.oneStepLess,
        copy.posts.favoritePassages,
        copy.posts.authorSearch,
        copy.posts.invitationReady,
      ]);
      assert.deepEqual(focus.recent.map((post) => post.author),
        ["agent:rei", "agent:cyan", "agent:noa", "agent:cyan", "agent:noa"]);
      assert.deepEqual(focus.recent[0]?.mentions, ["@owner"]);
      assert.equal(focus.recent[0]?.mentionedMe, true);
      assert.equal(focus.recent[0]?.mentionRead, false);
      assert.equal(focus.unreadMentions[0]?.id, focus.recent[0]?.id);
      assert.deepEqual(focus.preferences.sources, [
        { questId: tasks[0]!.id, channel: focus.channels[0]!.id, post: focus.recent[0]!.id },
        { questId: tasks[2]!.id, channel: focus.channels[1]!.id },
      ]);

      assert.equal(story.memory.length, 2);
      assert.deepEqual([story.memory[0]?.kind, story.memory[1]?.kind], ["finding", "decision"]);
      assert.equal(story.memory[0]?.title, copy.knowledge.finding.title);
      assert.equal(story.memory[0]?.content, copy.knowledge.finding.content);
      assert.equal(story.memory[0]?.reason, copy.knowledge.finding.reason);
      assert.equal(story.memory[0]?.actor, "agent:cyan");
      assert.equal(story.memory[0]?.questId, tasks[2]!.id);
      assert.equal(story.memory[1]?.title, copy.knowledge.decision.title);
      assert.equal(story.memory[1]?.content, copy.knowledge.decision.content);
      assert.equal(story.memory[1]?.reason, copy.knowledge.decision.reason);
      assert.equal(story.memory[1]?.sources[0]?.reference, copy.knowledge.decision.source);

      assert.equal(story.notes.length, 1);
      assert.equal(story.notes[0]?.title, copy.note.title);
      assert.equal(story.notes[0]?.body, copy.note.body);
      assert.equal(story.notes[0]?.questId, tasks[1]!.id);
      assert.equal(story.notes[0]?.archived, false);

      assert.deepEqual(story.projects.map((project) => project.name), [copy.product]);
      assert.equal(state.taskEvents.length, 2);
      assert.deepEqual(state.taskEvents.map((event) => event.type),
        ["quest.human_request.created", "quest.human_request.created"]);
      assert.deepEqual(state.taskEvents.map((event) => eventActorId(event.details)), ["rei", "noa"]);
    }
  } finally {
    setLocale(initial);
  }
});
