import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseSync } from "vite";
import { SUPPORTED_LOCALES, getLocale, setLocale } from "../i18n.ts";
import { COPY } from "../interaction-lab/all-for-adhd/copy.ts";
import { loadToolCopy, toolCopy } from "../interaction-lab/tool-copy.ts";
import { normalizeSkillsModel } from "../interaction-lab/relay-forge/screens/skills-model.ts";
import en from "../interaction-lab/focus/messages/en.ts";
import { loadFocusMessages, msg, duration, wallTime, rating, yen, type MessageKey, type MessageTable } from "../interaction-lab/focus/text.ts";
import { firstRunCopy } from "../interaction-lab/focus/welcome-copy.ts";
import { chromeText, navName, pages, type Page } from "../interaction-lab/focus/navigation-copy.ts";

const root = "interaction-lab/focus";
const slots = (s: string) => Array.from(s.matchAll(/\{(\d+)(?:\}|, plural,)/g), m => m[1]!).sort();
const keys = Object.keys(en) as MessageKey[];
const formats = ["自由討議", "賛否の比較", "相互レビュー", "ブレインストーミング"];

test("localized tool names follow the MCP contract, preserve the original and never add permissions", async () => {
  const { tools } = JSON.parse(readFileSync("api/mcp-tools.json", "utf8")) as {
    tools: { name: string; description: string }[];
  };
  for (const locale of SUPPORTED_LOCALES) {
    const copy = await loadToolCopy(locale);
    assert.deepEqual(Object.keys(copy).sort(), tools.map(t => t.name).sort(), locale);
    const foreign = locale.startsWith("zh") ? /[ぁ-んァ-ヶ]/u : /[ぁ-んァ-ヶ一-龠]/u;
    for (const { name } of tools) {
      const [title, summary] = toolCopy(copy, name)!;
      assert.ok(title.trim() && summary.trim(), locale + " " + name);
      if (locale !== "ja") assert.doesNotMatch(title + summary, foreign, locale + " " + name);
    }
    assert.equal(toolCopy(copy, "constructor"), undefined);
    const shown = [
      { name: "search_knowledge", description: "Server reference", available: false },
      { name: "other_tool", title: "Custom", description: "Custom summary" },
    ];
    const options = { tools: shown, copy, connected: true };
    const actual = normalizeSkillsModel(options);
    assert.equal(actual.totalToolCount, 2);
    const rendered = actual.groups.flatMap(group => group.tools);
    assert.equal(rendered.find(t => t.name === "other_tool")?.description, "Custom summary");
    const known = rendered.find(t => t.name === "search_knowledge")!;
    assert.equal(known.title, copy.search_knowledge[0]);
    assert.equal(known.description, copy.search_knowledge[1]);
    assert.equal(known.original, "Server reference");
    assert.equal(known.availability, "unavailable");
    for (const query of [known.title, known.name, known.original]) {
      assert.equal(normalizeSkillsModel({ ...options, query }).visibleToolCount, 1, locale + " " + query);
    }
  }
});

// Read source before JSX lowering, so aria-label, option text, nested expressions
// and template literals are checked too. Never scan user data at runtime.
test("Focus routes visible Japanese through the catalogs and supplies the declared slots", () => {
  type Node = { type?: string; value?: unknown; start?: number; name?: string; callee?: Node;
    arguments?: Node[]; regex?: unknown };
  const used = new Set(formats);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter(path => /\.tsx?$/.test(path) && !/^(messages[\\/])|-copy\.ts$/.test(path));
  const unwrapped: string[] = [];
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    const parsed = parseSync(file, text);
    assert.deepEqual(parsed.errors, [], file);
    function visit(object: unknown, parent?: Node) {
      if (!object || typeof object !== "object") return;
      const n = object as Node;
      if (n.type === "CallExpression" && n.callee?.name === "msg") {
        const [first, ...args] = n.arguments!;
        if (typeof first?.value === "string") {
          assert.ok(Object.hasOwn(en, first.value), file + " " + first.value);
          used.add(first.value);
          assert.deepEqual(slots(first.value), args.map((_, i) => String(i)), first.value);
        } else assert.ok(file === "Chat.tsx" && first?.name === "format", file);
      }
      const value = n.type === "TemplateElement" ? (n.value as { cooked?: string }).cooked : n.value;
      if (typeof value === "string" && /[ぁ-んァ-ヶ一-龠]/u.test(value) && !n.regex) {
        const call = parent?.callee?.name;
        if (call === "msg" && parent?.arguments?.[0] === n) return;
        if (call === "tx") { assert.ok(Object.hasOwn(COPY, value), file + " " + value); return; }
        // Stable API values, the default workspace name.
        if (formats.includes(value) && /(?:^|[\\/])chat\.tsx?$/i.test(file)) return;
        if (value === "メンバー" && /model\.ts|demo[\\/]chat\.ts/.test(file)) return;
        if (value === "個人ギルド" && file === "navigation.tsx") return;
        if (value === "自分" && file === "Quests.tsx" && parent?.type === "Property") return;
        unwrapped.push(file + ":" + text.slice(0, n.start).split("\n").length + " " + value.slice(0, 55));
      }
      for (const child of Object.values(n)) {
        if (Array.isArray(child)) child.forEach(item => visit(item, n));
        else visit(child, n);
      }
    }
    visit(parsed.program);
  }
  assert.deepEqual(unwrapped, []);
  assert.deepEqual(keys.filter(key => !used.has(key)), [], "remove unused Focus messages");
});

test("all Focus languages load with complete messages, variables, page names and first-run text", async () => {
  const previous = getLocale();
  try {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      await loadFocusMessages(locale);
      const leaked = locale.startsWith("zh") ? /[ぁ-んァ-ヶ]/ : /[ぁ-んァ-ヶ一-龠]/;
      const check = (text: string) => {
        assert.ok(text.trim(), locale + " empty message");
        if (locale !== "ja") assert.doesNotMatch(text, leaked, locale + " " + text);
      };
      for (const name of Object.keys(pages)) check(navName(name as Page, locale));
      for (const welcome of Object.values(firstRunCopy())) check(welcome);
      check(chromeText("today", locale));
      assert.equal(chromeText("newQuest", locale), msg("Questを追加"));
      if (locale === "ja") continue;
      const table: MessageTable = (await import(`../interaction-lab/focus/messages/${locale}.ts`)).default;
      assert.deepEqual(Object.keys(table).sort(), [...keys].sort());
      for (const key of keys) {
        const template = table[key];
        check(template);
        assert.deepEqual(slots(template), slots(key), locale + " " + key);
        const rendered = msg(key, ...slots(key).map((_, i) => i + 1));
        assert.doesNotMatch(rendered, /\{\d|undefined|\[object Object\]/, locale + " " + key);
      }
      assert.ok(msg("投稿の操作　{0}", "{1} <x> $&").includes("{1} <x> $&"));
    }
  } finally { setLocale(previous); await loadFocusMessages(previous); }
});

test("Focus switches plural rules and formats dates without changing wall-clock values", async () => {
  const previous = getLocale();
  try {
    await loadFocusMessages("de");
    assert.equal(msg("{0}件の返信", 1), "1 Antwort");
    assert.equal(msg("{0}件の返信", 2), "2 Antworten");
    assert.equal(wallTime("14:05"), "14:05");
    assert.equal(rating(4.5), "4,5");
    assert.match(yen(15000), /15\.000\s*JPY/);
    await loadFocusMessages("zh-Hans");
    assert.match(yen(15000), /JPY\s*15,000/);
    await loadFocusMessages("ru");
    for (const [n, expected] of [[1, "1 ответ"], [2, "2 ответа"], [5, "5 ответов"], [21, "21 ответ"]] as const)
      assert.equal(msg("{0}件の返信", n), expected);
    await loadFocusMessages("en");
    assert.match(wallTime("14:05"), /02:05\s*PM/);
    assert.equal(wallTime(""), "");
    await loadFocusMessages("ja");
    assert.equal(duration(95), "1時間35分");
    assert.equal(msg("保存する"), "保存する");
  } finally { await loadFocusMessages(previous); }
});
