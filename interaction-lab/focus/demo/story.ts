import { getLocale } from "../../../i18n.ts";
import { createQuest, migrateState } from "../../../server/questforge-domain.ts";
import { requestHumanReview } from "../../../server/human-requests.ts";
import { defaultPreferences } from "../../../shared/focus-values.ts";
import { addDays } from "../../../shared/productivity.ts";
import type { QuestForgeState } from "../../../types/questforge.ts";
import type { Channel, FocusSnapshot, Post } from "../../../shared/focus.ts";
import type { KnowledgeItem } from "../../../shared/knowledge.ts";

export const owner = "demo-owner";

// This module is only imported by the guest workspace. Relative times and all
// mutable objects belong to this visit, even when two tabs are open together.
export function demoStory(today: string) {
  const ja = getLocale() === "ja";
  const t = (japanese: string, english: string) => ja ? japanese : english;
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
  const product = t("読書ノート", "Reading journal");
  const club = t("週末の読書会", "Weekend book club");
  const prefs = defaultPreferences();
  prefs.tone = "system";
  prefs.guild = t("しおり編集部", "Bookmark Studio");
  prefs.projects = [product, club];
  prefs.leader = "cyan";
  prefs.agents = [
    { agentId: "cyan", model: "Codex", icon: "CodeXml", tone: "blue", mentor: "" },
    { agentId: "rei", model: "Claude", icon: "PenTool", tone: "peach", mentor: "cyan" },
    { agentId: "noa", model: "Gemini", icon: "Search", tone: "lilac", mentor: "cyan" },
  ];
  const agents = prefs.agents.map(({ agentId }, i) => ({
    agentId, displayName: (ja ? ["シアン", "レイ", "ノア"] : ["Cyan", "Rei", "Noa"])[i]!,
    role: (ja ? ["開発", "編集", "リサーチ"] : ["Engineering", "Editor", "Research"])[i]!,
    instructions: "", provider: "generic", status: "active", defaultHandoffState: "ready",
    allowedScopes: ["quests:read", "quests:write", "chat:read", "chat:write", "knowledge:read"],
    dryRunDefault: true, reviewRequired: true, updatedAt: ago(180 + i),
  }));
  const state = migrateState({ schemaVersion: 7 } as QuestForgeState, today);
  const task = (title: string, category: string, when: string, duration: number, notes = "") => {
    const { id } = createQuest(state, { kind: "todo", title, category, estimatedMinutes: duration, notes,
      ...(when ? { scheduledDate: today, scheduledTime: when, planningState: "scheduled" } : {}) }, { date: today });
    const q = state.tasks.find(item => item.id === id)!;
    q.createdAt = q.updatedAt = ago(620);
    return q;
  };
  const agent = (n: number) => ({ type: "agent" as const, id: agents[n]!.agentId, label: agents[n]!.displayName });
  const headline = task(t("紹介ページの見出しを決める", "Choose a headline"), product, "09:30", 15,
    t("読んだ本と、心に残った一節を記録するアプリの紹介文です。", "A journal for books and the lines you want to remember."));
  headline.assignee = { ...agent(1), handoffState: "review_required" };
  const invite = task(t("読書会の案内を仕上げる", "Finish the invitation"), club, "11:00", 30,
    t("土曜の朝、一冊を持ち寄って好きな一節を紹介します。", "Bring a favorite book and share one passage on Saturday morning."));
  invite.assignee = { ...agent(2), handoffState: "review_required" };
  const search = task(t("本棚の検索をスマホで試す", "Try shelf search on a phone"), product, "14:00", 25,
    t("タイトルの一部や著者名で本を探し、探していた本が先頭に来るかを確認する。", "Try part of a title or an author and check the first result."));
  const feedback = task(t("先行体験の感想をまとめる", "Summarize reader feedback"), product, "16:30", 45);
  feedback.assignee = { ...agent(0), handoffState: "working" };
  const next = task(t("次の一冊の候補を集める", "Collect ideas for the next book"), club, "", 20);
  next.dueDate = addDays(today, 2);
  const headlineChoice = t("どちらの見出しで進めますか？", "Which headline should we use?");
  const ask = (q: typeof headline, index: number, title: string, reason: string, checkTarget: string, choices?: string[]) => {
    const review = requestHumanReview(state, q.id, {
      dryRun: false, expectedUpdatedAt: q.updatedAt, requestKey: crypto.randomUUID(), title, reason, checkTarget,
      completionCriteria: checkTarget,
      ...(choices ? { form: { kind: "single", requireApproval: true,
        options: choices.map((label, i) => ({ id: String.fromCharCode(65 + i), label })) } } : {}),
    }, { ownerId: owner, requester: agent(index), source: "mcp" }).quest;
    const saved = state.tasks.find(item => item.id === review.id)!;
    saved.createdAt = saved.updatedAt = ago(index === 1 ? 14 : 48);
    return saved;
  };
  const choice = ask(headline, 1, headlineChoice,
    t("紹介ページの冒頭に置く言葉を2案に絞りました。", "I narrowed the opening line down to two options."),
    t("初めて読む人に、どちらが伝わりやすいですか？", "Which one is clearer for a new reader?"),
    [t("心に残った一節を、いつでも手元に。", "Keep your favorite lines close."),
     t("読んだ本を、あなただけの一冊に。", "Turn your reading into a book of your own.")]);
  const review = ask(invite, 2, t("読書会の案内を確認してください", "Review the book club invitation"),
    t("初参加の方にも持ち物がわかるように、案内を短くしました。", "I simplified the invitation for first-time visitors."),
    t("土曜10時に図書室で集合。好きな本を一冊ご持参ください。見学だけでも歓迎です。", "Meet in the library on Saturday at 10 am. Bring one book you love. Visitors are welcome."));
  const room = (name: string, topic: string): Channel => ({
    id: crypto.randomUUID(), name, topic, own: true, shared: false, agents: agents.map(a => a.agentId),
    meeting: null, status: "open", version: 1, createdAt: ago(720), updatedAt: ago(120),
  });
  const main = room(t("編集室", "Editorial"), t("読書ノートの公開準備", "Preparing the reading journal for launch"));
  const development = room(t("開発", "Development"), t("実装と動作確認", "Implementation and testing"));
  const books = room(t("読書会", "Book club"), t("次回のテーマと案内", "Next meeting and invitation"));
  const posts: Post[] = [];
  function post(channel: Channel, index: number, minutes: number, content: string, parent?: Post): Post {
    const p: Post = {
      id: crypto.randomUUID(), channel: channel.id, seq: posts.length + 1, parent: parent?.id ?? null,
      author: "agent:" + agents[index]!.agentId, label: agents[index]!.displayName, content, sentAt: ago(minutes),
      file: null, mentions: [], replies: 0, reactions: [],
    };
    if (parent) parent.replies++;
    posts.unshift(p);
    channel.updatedAt = p.sentAt;
    return p;
  }
  post(books, 2, 48, t("土曜の読書会の案内を短くしました。受信トレイでご確認ください。", "The shorter invitation is ready for review in your inbox."));
  post(development, 0, 29, t("著者名でも検索できるようにしました。スマホでの確認をお願いします。", "Search now accepts author names. Please try it on a phone."));
  const first = post(main, 2, 24, t("体験会でいちばん好評だったのは、好きな一節を後から読み返せることでした。", "Readers liked being able to revisit their favorite passages."));
  first.reactions = [{ emoji: "👍", count: 1, mine: false }];
  post(main, 0, 21, t("本の詳細から一節を開くまでの手順も、一つ減らしました。", "I also removed one step from opening a saved passage."), first);
  const last = post(main, 1, 14, t("その感想をもとに見出しを2案作りました。どちらで進めましょう？", "I drafted two headlines using that feedback. Which should we use?"));
  last.mentions = ["@owner"];
  last.mentionedMe = true;
  last.mentionRead = false;
  prefs.sources = [{ questId: headline.id, channel: main.id, post: last.id },
    { questId: search.id, channel: development.id }];
  const focus: FocusSnapshot = {
    version: 1, preferences: prefs, channels: [main, development, books], recent: posts,
    unreadMentions: [last], moreMentions: false, activity: [], usage: { count: posts.length, units: posts.length * 2 },
  };
  const decision: KnowledgeItem = {
    id: crypto.randomUUID(), revision: 1, title: t("記録するのは一冊と一節から", "Start with one book and one passage"),
    content: t("最初の画面では、本のタイトルと心に残った一節だけを尋ねる。感想や星の評価は任意にする。", "Ask only for a book title and a favorite passage. Comments and ratings are optional."),
    kind: "decision", scope: "global", projectId: null, questId: null, epistemic: "human_statement",
    status: "active", actor: "human", authoritative: true, updatedAt: ago(840),
    sources: [{ reference: t("体験会の振り返り", "Reader interviews"), version: "1", excerpt: "", availability: "reported" }],
    conflicts: [], reason: t("読み終わった直後に短時間で記録できるようにする。", "Make it easy to save a line just after reading."),
  };
  const memory: KnowledgeItem[] = [{ ...decision, id: crypto.randomUUID(), title: t("検索対象はタイトルと著者名", "Search titles and authors"),
    content: t("本棚はタイトルの一部と著者名のどちらでも検索できる。", "Find a book by part of its title or by author."),
    actor: "agent:cyan", kind: "finding", scope: "quest", questId: search.id, updatedAt: ago(28),
    reason: t("スマホ版の確認項目に含める。", "Include this in mobile checks."), epistemic: "agent_observation",
    sources: [{ reference: search.title, version: "1", excerpt: "", availability: "reported" }] }, decision];
  const notes = [{ id: crypto.randomUUID(), title: t("次の読書会で聞きたいこと", "Questions for the book club"),
    body: t("お気に入りの一節は、いつ読み返しますか？\n\n自分用のメモ：帰りに図書館へ寄る。", "When do you revisit a favorite passage?\n\nPersonal reminder: stop at the library."),
    questId: invite.id, archived: false, updatedAt: ago(74) }];
  const events = [choice, review].map((q, i) => ({ id: crypto.randomUUID(), type: "quest.human_request.created",
    taskId: q.id, source: "mcp", at: q.updatedAt, details: { actor: agent(i + 1) } }));
  state.taskEvents = events;
  return { state, focus, agents, memory, notes, projects: [{ id: crypto.randomUUID(), name: product }] };
}
