import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Locator, type Page } from "playwright-core";
import { LOCALE_STORAGE_KEY, setLocale, SUPPORTED_LOCALES, type SupportedLocale } from "../i18n.ts";
import { tx } from "../interaction-lab/all-for-adhd/copy.ts";
import { chromeText, navName } from "../interaction-lab/focus/navigation-copy.ts";
import { storyCopyFor } from "../interaction-lab/focus/demo/story-copy.ts";
import { loadFocusMessages, msg } from "../interaction-lab/focus/text.ts";
import { loadToolCopy } from "../interaction-lab/tool-copy.ts";

// Test real input with isolated guest sessions. No account, provider or live API.
const entry = new URL(process.argv[2] ?? "http://127.0.0.1:4173/next/all-for-adhd/");
assert.equal(entry.hostname, "127.0.0.1");
const engine = process.env.FOCUS_ENGINE ?? "chrome";
assert.ok(["chrome", "msedge", "webkit", "firefox"].includes(engine));
const folder = resolve(".qa-artifacts/focus-languages", engine);
await mkdir(folder, { recursive: true });
const browser = await (engine === "webkit" ? webkit.launch()
  : engine === "firefox" ? firefox.launch()
  : chromium.launch(engine === "chrome" && process.env.QF_CHROME_PATH
      ? { executablePath: process.env.QF_CHROME_PATH } : { channel: engine }));
const failures: string[] = [];
const languageTags: Record<SupportedLocale, string> = {
  ja: "ja-JP", en: "en-US", es: "es-MX", "pt-BR": "pt-BR", fr: "fr-FR", de: "de-DE",
  ko: "ko-KR", "zh-Hans": "zh-CN", ru: "ru-RU", "zh-Hant": "zh-TW",
};

async function exercise(locale: SupportedLocale, width: number) {
  const phone = width < 800;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    ...(engine === "firefox" ? {} : { isMobile: phone }), hasTouch: phone, colorScheme: phone ? "dark" : "light",
    locale: languageTags[locale], serviceWorkers: "block", reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors: string[] = [];
  let guest = false, stage = "entry";
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === entry.origin && request.method() === "GET" && !/^\/(v1|api|mcp)\//.test(url.pathname))
      return route.continue();
    if (!guest && ["/v1/account", "/v1/account/jwts"].includes(url.pathname))
      return route.fulfill({ status: 401, json: { code: 401, message: "No session", type: "user_unauthorized" } });
    errors.push(request.method() + " " + url.pathname);
    return route.abort();
  });
  const visible = (s: string) => page.locator(s).filter({ visible: true }).first();
  const tap = (target: Locator) => phone ? target.tap() : target.click();
  const button = (name: string, root: Page | Locator = page) =>
    tap(root.getByRole("button", { name, exact: true }).filter({ visible: true }).first());
  const text = (name: string) => page.getByText(name, { exact: true }).filter({ visible: true }).first();
  const nav = async (screen: string) => {
    if (phone) await button(chromeText("menu", locale));
    await tap(visible('.rail [data-a="' + screen + '"]'));
  };
  const check = async (label: string) => {
    stage = label;
    await page.evaluate("document.fonts.ready.then(() => true)");
    assert.equal(await page.locator("html").getAttribute("lang"), locale);
    const clipped = await page.evaluate(`[...document.querySelectorAll(
      'body,#app,.fxDemoBar,.wInside,.wScroll,.wEnd,dialog,.facets,.wTitle,#phoneNav,.dockLink,.wActions,.a4-boot'
    )].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2 &&
      !el.closest('[inert]') && getComputedStyle(el).overflowX !== 'auto')
      .map(el => [el.className, el.clientWidth, el.scrollWidth])`);
    assert.deepEqual(clipped, [], label + " horizontal overflow " + JSON.stringify(clipped));
    assert.deepEqual(errors, []);
    if (process.env.FOCUS_CAPTURE) await page.screenshot({ path: resolve(folder, locale + "-" + width + "-" + label + ".png") });
  };
  try {
    setLocale(locale);
    await loadFocusMessages(locale);
    const story = storyCopyFor(locale);
    await page.goto(entry.href, { waitUntil: "domcontentloaded", timeout: 25000 });
    const picker = visible(".a4-boot-language");
    await picker.waitFor();
    assert.equal(await picker.inputValue(), locale);
    assert.equal(await picker.locator("option").count(), SUPPORTED_LOCALES.length);
    await check("entry");
    guest = true;
    await button(tx("デモを見る"));
    await text(story.review.headlineChoice.title).waitFor();
    await check("home");
    await tap(text(story.review.headlineChoice.title));
    await button(msg("回答する"));
    await button(msg("修正あり"));
    await visible(".fxResponse textarea").fill("QA · αβ");
    await button(msg("下書きを残して閉じる"));
    await button(msg("回答を再開"));
    assert.equal(await visible(".fxResponse textarea").inputValue(), "QA · αβ");
    assert.equal(await visible(".fxResponse [aria-pressed=true]").innerText(), msg("修正あり"));
    await check("review");
    await button(msg("下書きを残して閉じる"));
    await nav("chat");
    await tap(visible("#chatText"));
    await page.keyboard.insertText("@");
    await visible("#fxChoice0").waitFor();
    await check("mention");
    await tap(visible("#fxChoice0"));
    await page.keyboard.insertText("QA · " + locale);
    await button(msg("送信"));
    const post = page.locator(".post").filter({ hasText: "QA · " + locale }).first();
    await post.waitFor();
    if (!phone) await post.hover();
    await button(msg("リアクション"), post);
    await tap(visible(".fxEmoji button"));
    await post.locator(".react").first().waitFor();
    await check("chat");
    await nav("knowledge");
    await text(story.knowledge.decision.title).waitFor();
    await text(msg("現在、この記憶を読めるのはあなただけです。")).waitFor();
    await check("memory");
    await button(msg("記憶を追加"));
    const title = "QA " + locale + " {1}";
    const editor = visible("[data-page=newMemory] form");
    await editor.locator("input[maxlength='160']").fill(title);
    await editor.locator("textarea").fill("A · 日本語を保持");
    await editor.locator("input[placeholder]").first().fill("QA");
    const save = async () => {
      await button(msg("保存内容を確認"));
      await visible("dialog").getByText(title, { exact: false }).first().waitFor();
      await check("confirm");
      await button(msg("保存する"), visible("dialog"));
      await visible("[data-page=memory]").waitFor();
    };
    await save();
    await button(msg("編集"));
    await visible("form textarea").fill("B · {0}");
    await save();
    await button(msg("履歴と差分"));
    await tap(page.locator(".wLink").filter({ hasText: "v1" }).first());
    await button(msg("この版を復元"));
    await button(msg("復元する"), visible("dialog"));
    await text(msg("v{0} の内容を復元しました。", 1)).waitFor();
    await text("A · 日本語を保持").waitFor();
    await check("restored");
    await nav("knowledge");
    await visible(".directoryFinder input").fill(title);
    await text(title).waitFor();
    await nav("more");
    await button(navName("skills", locale));
    const copy = await loadToolCopy(locale);
    const toolSearch = visible(".directoryFinder input");
    await toolSearch.fill(copy.search_knowledge[0]);
    const card = visible("details.fxTool");
    await tap(card.locator("summary").first());
    assert.ok((await card.innerText()).includes("search_knowledge"));
    await text(msg("本人が閲覧を許可した記憶を探します。")).waitFor();
    await check("tools");
    await toolSearch.fill("no_such_tool");
    await text(msg("検索結果はありません。")).waitFor();
    await toolSearch.fill("list_quests");
    await card.getByText("list_quests", { exact: true }).waitFor();
    await nav("more");
    await button(navName("network", locale));
    const choice = visible(".fxQuestChoice select");
    const [name, identifier] = (await choice.locator("option").nth(1).innerText()).split(" · QF-");
    assert.ok(name && identifier);
    await choice.selectOption({ index: 1 });
    await page.locator(".fxQuestChoice bdi").filter({ hasText: name }).waitFor();
    assert.equal(await visible(".fxQuestChoice code").innerText(), "QF-" + identifier);
    await check("network");
    await nav("settings");
    await button(navName("appearance", locale));
    const language = page.getByLabel(msg("言語"), { exact: true }).first();
    assert.equal(await language.inputValue(), locale);
    await check("settings");
    const next = locale === "ja" ? "en" : "ja";
    await language.selectOption(next);
    await button(msg("キャンセル"), visible("dialog"));
    assert.equal(await language.inputValue(), locale);
    await language.selectOption(next);
    await button(tx("最初から"), visible("dialog"));
    await visible('html[lang="' + next + '"] [data-page=home]').waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), LOCALE_STORAGE_KEY), next);
    await text(storyCopyFor(next).review.headlineChoice.title).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS", locale, width);
  } catch (error) {
    await page.screenshot({ path: resolve(folder, locale + "-" + width + "-error.png") }).catch(() => {});
    const reason = [locale, width, stage, page.url(), String(error).slice(0, 350), errors.join(",")].join(" ");
    failures.push(reason);
    console.error(reason);
  } finally { await context.close(); }
}
try {
  if (process.env.FOCUS_LOCALE) assert.ok(SUPPORTED_LOCALES.some(value => value === process.env.FOCUS_LOCALE));
  for (const locale of SUPPORTED_LOCALES) {
    if (process.env.FOCUS_LOCALE && locale !== process.env.FOCUS_LOCALE) continue;
    for (const width of [1440, 320]) await exercise(locale, width);
  }
} finally { await browser.close(); }
assert.deepEqual(failures, []);
