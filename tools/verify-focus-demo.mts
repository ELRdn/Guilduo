import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";

// Only disposable browser contexts. Block every API request from the preview,
// including calls that could otherwise pick up a browser session on the same origin.
const entry = new URL(process.argv[2] || "http://127.0.0.1:5173/interaction-lab/all-for-adhd/");
assert.ok(entry.hostname === "127.0.0.1" || entry.href === "https://app.guilduo.com/");
const folder = resolve(process.argv[3] || ".qa-artifacts/focus-demo");
await mkdir(folder, { recursive: true });
const results: string[] = [];
const errors: string[] = [];
async function check(browser: Browser, width: number, height: number) {
  const phone = width < 800;
  const ctx = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo", viewport: { width, height },
    isMobile: phone, hasTouch: phone, colorScheme: phone ? "light" : "dark", serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5500);
  let demo = false;
  const invalid: string[] = [];
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    // The production host can issue its own browser challenge on anonymous pages.
    if (url.origin === "https://app.guilduo.com" && entry.origin === url.origin &&
        url.pathname.startsWith("/cdn-cgi/challenge-platform/") && ["GET", "POST"].includes(req.method())) {
      return route.continue();
    }
    if (url.origin === entry.origin && req.method() === "GET" && !/^\/(?:api\/|v1\/|mcp)/.test(url.pathname)) {
      return route.continue();
    }
    if (!demo && ["/v1/account", "/v1/account/jwts"].includes(url.pathname))
      return route.fulfill({ status: 401, json: { type: "user_unauthorized", message: "No session", code: 401 } });
    invalid.push(req.method() + " " + url.pathname);
    return route.abort();
  });
  page.on("pageerror", e => invalid.push(e.message));
  const $ = (s: string) => page.locator(s).filter({ visible: true }).first();
  const tap = async (l: Locator) => { await (phone ? l.tap() : l.click()); };
  const btn = async (name: string, root: Page | Locator = page) =>
    tap(root.getByRole("button", { name, exact: true }).filter({ visible: true }).first());
  const field = (s: string) => page.getByLabel(s, { exact: true }).filter({ visible: true }).first();
  const visible = async (s: string) => page.getByText(s, { exact: true }).filter({ visible: true }).first().waitFor();
  const capture = async (label: string) => {
    await page.waitForTimeout(110);
    await page.screenshot({ path: resolve(folder, width + "-" + label + ".png"), animations: "disabled" });
    assert.equal(await page.locator(".fxError:visible,.fxProblem:visible").count(), 0);
    assert.ok(await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
    if (demo) {
      const fits = await page.evaluate(`(() => {
      const bar = document.querySelector(".fxDemoBar")?.getBoundingClientRect();
      const app = document.querySelector("#app")?.getBoundingClientRect();
      return bar && app && Math.abs(bar.width - innerWidth) <= 1 && app.top >= bar.bottom && app.bottom <= innerHeight + 1;
      })()`);
      assert.equal(fits, true, "preview must fit above the workspace without clipping");
    }
    assert.deepEqual(invalid, []);
    results.push(width + "-" + label);
  };
  async function visit(section: string, run: () => Promise<void>) {
    if (process.argv[4] && process.argv[4] !== section) return;
    try {
      demo = true;
      await page.goto(entry.href + "?demo=1&quest=private-id#guild", { waitUntil: "domcontentloaded", timeout: 30000 });
      await $("[data-page=home]").waitFor();
      assert.equal(new URL(page.url()).search, "?demo=1");
      await run();
      assert.deepEqual(invalid, []);
    } catch (error) {
      await page.screenshot({ path: resolve(folder, width + "-failed-" + section + ".png") }).catch(() => {});
      const message = String(error).slice(0, 420);
      console.error(width, section, page.url(), message, (await page.locator("body").innerText()).slice(-260));
      errors.push(width + "-" + section + " " + message);
    }
  }
  const nav = async (key: string) => {
    if (phone) await btn("メニュー");
    await tap($(".rail [data-a=" + key + "]"));
  };
  try {
    await page.addInitScript(() => localStorage.setItem("guilduo-workspace-mode-v1", "classic"));
    if (!process.argv[4] || process.argv[4] === "entry") {
      await page.goto(entry.href, { waitUntil: "domcontentloaded", timeout: 30000 });
      await visible("Googleでサインイン");
      await capture("entry");
      demo = true;
      await btn("デモを見る");
      await $("[data-page=home]").waitFor();
      await visible("どちらの見出しで進めますか？");
      await capture("home");
      await tap($(".wTop [data-a=theme]"));
      await $("html[data-theme=" + (phone ? "dark" : "light") + "]").waitFor();
      await capture("theme");
      await btn("最初から");
      await btn("最初から", $("dialog"));
      await $("html[data-theme=" + (phone ? "light" : "dark") + "] #app").waitFor();
      demo = false;
      await btn("デモを終了");
      await visible("Googleでサインイン");
      assert.equal(new URL(page.url()).search, "");
      assert.equal(await page.evaluate(() => localStorage.getItem("guilduo-workspace-mode-v1")), "classic");
      await capture("exit");
    }
    await visit("review", async () => {
      await tap(page.getByText("どちらの見出しで進めますか？", { exact: true }).first());
      await btn("回答する");
      await btn("修正なし");
      await tap($(".fxResponse input[type=checkbox]"));
      await $(".fxResponse textarea").fill("第一案でお願いします");
      await btn("保留する");
      await btn("回答を再開");
      assert.equal(await $(".fxResponse textarea").inputValue(), "第一案でお願いします");
      assert.equal(await page.locator(".fxResponse [aria-pressed=true]").count(), 1);
      assert.equal(await $(".fxResponse input[type=checkbox]").isChecked(), true);
      await tap(field("内容を確認し、この回答を記録します"));
      await btn("回答内容を確認");
      await btn("回答を記録", $("dialog"));
      await visible("記録した回答");
      await capture("review");
    });
    await visit("quick-editor", async () => {
      await nav("board");
      await btn("新規作成");
      const title = $(".qQuick .qName"), notes = $(".qQuick .qNotes");
      const checkUnderline = async (field: Locator) => {
        assert.equal(await field.and(page.locator(":focus")).count(), 1);
        assert.ok(await page.evaluate(`(() => {
          const style = getComputedStyle(document.activeElement);
          return style.outlineStyle === "none" &&
            style.borderBottomStyle === "solid" && style.borderBottomWidth === "2px" &&
            style.borderBottomColor !== "rgba(0, 0, 0, 0)";
        })()`), "Quick editor should show a single focus underline");
      };
      await title.fill("読書会を企画");
      await checkUnderline(title);
      const top = (await notes.boundingBox())?.y;
      await page.keyboard.press("Tab");
      await checkUnderline(notes);
      assert.equal((await notes.boundingBox())?.y, top, "Focus must not move the editor");
      await capture("quick-editor");
      try {
        await page.emulateMedia({ forcedColors: "active" });
        assert.ok(await page.evaluate('getComputedStyle(document.activeElement).outlineStyle !== "none"'));
      } finally {
        await page.emulateMedia({ forcedColors: "none" });
      }
    });
    await visit("quest", async () => {
      await btn("Questを追加");
      await $("input[name=title]").fill("本の表紙を選ぶ");
      await tap($("form button[type=submit]"));
      await $("[data-page=task]").waitFor();
      await btn("編集");
      await $("input[name=title]").fill("表紙のデザインを選ぶ");
      await tap($("form button[type=submit]"));
      await $("[data-page=task]").waitFor();
      await visible("表紙のデザインを選ぶ");
      await btn("Questを完了");
      await btn("Questを完了", $("dialog"));
      await capture("completed");
    });
    await visit("chat", async () => {
      await nav("chat");
      await tap($("#chatText"));
      await page.keyboard.insertText("@シ");
      await $("#fxChoice0").waitFor();
      await capture("mention");
      await tap($("#fxChoice0"));
      await page.keyboard.insertText("試しに投稿");
      await btn("送信");
      const last = page.locator(".post").filter({ hasText: "試しに投稿" }).first();
      await last.waitFor();
      if (!phone) await last.hover();
      await btn("リアクション", last);
      await tap($(".fxEmoji button"));
      await last.locator(".react").waitFor();
      if (!phone) await last.hover();
      await btn("スレッドで返信", last);
      await $("#chatText").fill("返信のテスト");
      await btn("返信を送信");
      await page.locator(".replypane .post").filter({ hasText: "返信のテスト" }).first().waitFor();
      await capture("thread");
      await btn("スレッドを閉じる");
      const post = page.locator(".post").filter({ hasText: "その感想をもとに見出し" }).first();
      if (!phone) await post.hover();
      await tap(post.locator("button[aria-haspopup],button[aria-label*=その他],button[aria-label*=操作]").last());
      await btn("記憶に残す");
      assert.equal(await field("タイトル").inputValue(), "その感想をもとに見出しを2案作りました");
      await $("form input[placeholder*=参照]").fill("編集室の相談");
      await btn("保存内容を確認");
      const summary = await $("dialog").innerText();
      assert.equal(summary.split("その感想をもとに").length, 2);
      await btn("保存する", $("dialog"));
      await tap(page.getByText("会話の出典を開く").first());
      await page.locator(".post.engaged").filter({ hasText: "その感想をもとに" }).waitFor();
      await capture("source");
    });
    await visit("memory", async () => {
      await nav("knowledge");
      await btn("記憶を追加");
      await field("タイトル").fill("読書会の準備");
      await field("内容").fill("一版目");
      await $("form input[placeholder*=参照]").fill("読書会の議事録");
      await btn("保存内容を確認");
      await btn("保存する", $("dialog"));
      await $("[data-page=memory]").waitFor();
      await btn("編集");
      await $("form textarea").fill("二版目");
      await btn("保存内容を確認");
      await btn("保存する", $("dialog"));
      await btn("履歴と差分");
      await tap(page.locator(".wLink").filter({ hasText: "v1" }).first());
      await capture("history");
      await btn("この版を復元");
      await btn("復元する", $("dialog"));
      await visible("v1 の内容を復元しました。");
      assert.match(await $(".wTitle").innerText(), /v3/);
      await visible("一版目");
      await capture("restored");
      await btn("固定と別案");
      await btn("この版を固定");
      await field("固定名").fill("確認済み");
      await btn("固定する");
      await visible("確認済み");
      await btn("別案を作成");
      await field("別案の名前").fill("見直し案");
      await $(".wGroup textarea").fill("別案は非公開");
      await btn("別案を保存");
      await visible("別案は非公開");
      await btn("統合する");
      await field("統合の理由").fill("次回向けに変更");
      await $(".wGroup textarea").fill("次の読書会に向けて");
      await btn("統合内容を確認");
      await btn("統合する", $("dialog"));
      await visible("次の読書会に向けて");
      await nav("knowledge");
      await field("記憶を検索").fill("読書会の準備");
      await visible("読書会の準備");
      await capture("search");
      await btn("共有設定");
      assert.equal(await $(".wGroup input[type=checkbox]").isChecked(), false);
      await tap($(".wGroup input[type=checkbox]"));
      await btn("共有先を確認");
      await btn("共有先を更新", $("dialog"));
      await visible("共有先を更新しました");
      await capture("sharing");
      await nav("knowledge");
      await tap(page.getByText("読書会の準備", { exact: true }).first());
      await btn("記憶を削除");
      await btn("キャンセル", $("dialog"));
      await visible("次の読書会に向けて");
      await btn("記憶を削除");
      await btn("削除する", $("dialog"));
      await visible("記録するのは一冊と一節から");
      assert.equal(await page.getByText("読書会の準備").count(), 0);
      await capture("deleted");
      await page.reload();
      await nav("knowledge");
      await visible("記録するのは一冊と一節から");
      assert.equal(await page.getByText("読書会の準備").count(), 0);
      await btn("共有設定");
      assert.equal(await $(".wGroup input[type=checkbox]").isChecked(), false);
    });
    await visit("notes", async () => {
      await nav("knowledge");
      await btn("共有設定");
      await tap($(".wGroup input[type=checkbox]"));
      await btn("共有先を確認");
      await btn("共有先を更新", $("dialog"));
      await visible("共有先を更新しました");
      await nav("notes");
      await btn("メモを追加");
      await field("タイトル").fill("自分だけの原稿");
      await field("本文").fill("読書会の案内です。\nここは非公開。");
      await tap($("form button[type=submit]"));
      await btn("抜粋を選ぶ");
      await field("共有用のタイトル").fill("案内の抜粋");
      await $(".wGroup textarea:not([readonly])").fill("読書会の案内です。");
      await btn("共有内容を確認");
      await btn("抜粋を共有", $("dialog"));
      await btn("共有を停止");
      await btn("停止する", $("dialog"));
      await visible("抜粋を選ぶ");
      await capture("notes");
    });
    await visit("agent", async () => {
      await nav("more");
      await tap(page.locator(".wIndexItem").filter({ hasText: "エージェント" }).first());
      await btn("登録する", $(".wTitle"));
      await $("input[name=displayName]").fill("ソラ");
      await btn("レビュー", $(".roleQuick"));
      await tap($("form button[type=submit]"));
      await $("[data-page=agent]").waitFor();
      await capture("agent");
      await btn("MCP 接続を設定");
      await visible("架空のチームで試しています。外部には送信しません。");
      await capture("sign-in-required");
    });
    await visit("time", async () => {
      await nav("more");
      await tap(page.locator(".wIndexItem").filter({ hasText: "作業時間" }).first());
      await $("#w-task").selectOption({ index: 1 });
      await tap($("#form-timer button[type=submit]"));
      await $(".wTimerRun").waitFor();
      await capture("timer");
      await btn("停止して記録");
      await page.locator(".wTimerRun").waitFor({ state: "detached" });
      await capture("time-log");
    });
    await visit("meeting", async () => {
      await nav("more");
      await tap(page.locator(".wIndexItem").filter({ hasText: "会議" }).first());
      await btn("会議を開く");
      await $("input[placeholder*='予定名']").fill("次の読書会");
      await tap($("form .wCheck input:not(:disabled)"));
      await btn("会議を開始");
      await btn("開始する", $("dialog"));
      await $(".fxMeeting").waitFor();
      await $("#chatText").fill("次回は水曜日");
      await btn("送信");
      await visible("次回は水曜日");
      await btn("会議を一時停止");
      await btn("会議を再開");
      await btn("会議を終了");
      await btn("終了する", $("dialog"));
      await $(".fxReadOnly").waitFor();
      await btn("議事録");
      await btn("発言から下書き");
      assert.match(await $(".fxMinutes textarea").inputValue(), /次回は水曜日/);
      await capture("minutes");
    });
    assert.deepEqual(invalid, []);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(k => k !== "guilduo-workspace-mode-v1")), []);
  } finally {
    await ctx.close();
  }
}
const browser = await chromium.launch({ headless: true,
  ...(process.env.QF_CHROME_PATH ? { executablePath: process.env.QF_CHROME_PATH } : { channel: "chrome" }) });
try {
  await Promise.all([check(browser, 1440, 900), check(browser, 390, 844)]);
  assert.deepEqual(errors, []);
  assert.ok(results.length > 0);
  console.log("Focus demo:", results.length, "captures, no API or device writes");
} finally {
  await writeFile(resolve(folder, "checks.json"), JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
