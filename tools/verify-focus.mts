import { chromium, type Browser, type Page, type Locator } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import sharp from "sharp";
import { getOAuthRecordStore } from "../worker/src/oauth-record-store.ts";
import { linkAgentConnection } from "../worker/src/agent-store.ts";
import { createFocusServer } from "../tests/browser/focus-server.ts";
import type { Quest } from "../types/questforge.ts";
import type { FocusSnapshot, Messages } from "../shared/focus.ts";

const folder = resolve(".qa-artifacts/focus-check");
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.QF_CHROME_PATH ? { executablePath: process.env.QF_CHROME_PATH } : { channel: "chrome" }),
});
const results: { width: number; case: string }[] = [];
async function check(b: Browser, width: number, height: number, only: string) {
  const fixture = await createFocusServer(0, only !== "empty");
  const { origin, fixture: f } = fixture;
  const phone = width < 820;
  const ctx = await b.newContext({
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    viewport: { width, height },
    isMobile: phone,
    hasTouch: phone,
    serviceWorkers: "block",
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [],
    bad: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 180));
  });
  page.on("response", (r) => {
    if (!r.ok()) bad.push(r.status() + " " + new URL(r.url()).pathname);
  });
  await ctx.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(origin + "/") || route.request().url().startsWith("blob:")
      ? route.continue()
      : route.abort(),
  );
  const $ = (s: string) => page.locator(s).filter({ visible: true }).first();
  const button = (name: string, root: Locator | Page = page) =>
    root.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  const tap = async (locator: Locator) => {
    await (phone ? locator.tap() : locator.click());
    await page.waitForTimeout(85);
  };
  const btn = (name: string, root: Locator | Page = page) => tap(button(name, root));
  const shown = (s: string) => $(s).waitFor();
  const field = (s: string) => page.getByLabel(s, { exact: true }).filter({ visible: true }).first();
  const read = async <T,>(path: string, method = "GET", body?: unknown) => {
    const r = await f.web(path, method, body);
    assert.ok(r.ok, path + " " + r.status);
    return r.json() as Promise<T>;
  };
  const snap = () => read<FocusSnapshot>("/v1/focus");
  const png = {
    name: "local-check.png",
    mimeType: "image/png",
    buffer: await sharp({ create: { width: 320, height: 256, channels: 4, background: "#dfc38b" } })
      .png()
      .toBuffer(),
  };
  const loaded = async (selector: string) => {
    await page.waitForFunction(`[...document.querySelectorAll('${selector}')].some(n=>n.complete&&n.naturalWidth>0)`);
  };
  const state = () => read<{ quests: Quest[] }>("/v1/workspace/bootstrap");
  const start = async (p = "") => {
    await page.goto(origin + "/?screen=" + crypto.randomUUID() + (p ? "#" + p : ""), { waitUntil: "networkidle" });
    await shown("#app");
    assert.equal(await page.getByText("画面を表示できませんでした").count(), 0);
  };
  const capture = async (name: string) => {
    await page.waitForTimeout(130);
    await page.screenshot({ path: resolve(folder, width + "-" + name + ".png"), animations: "disabled" });
    const overflow =
      await page.evaluate(`Array.from(document.querySelectorAll("html,body,#app,.wPage,.wScroll,.wInside,.wIndex,.rail,.wEnd,.qGrid,.wRow,.writer,.timeline,.wActions,.fxDialog,.wField,.wTitle,.post,.rooms,.replypane,.conversation,.top,.fxError,.fxPop,#phoneNav"))
     .filter(n=>n.clientWidth>0&&n.scrollWidth-n.clientWidth>3).map(n=>[n.id||n.className||n.tagName,n.clientWidth,n.scrollWidth])`);
    assert.deepEqual(overflow, [], name + " overflow " + JSON.stringify(overflow));
    assert.equal(
      await page.locator(".fxError").count(),
      0,
      name + " " + (await page.locator(".fxError").allInnerTexts()),
    );
    assert.deepEqual(bad, []);
    assert.deepEqual(errors, []);
    results.push({ width, case: name });
    console.log("PASS", width, name);
  };
  let last = "";
  async function section(name: string, fn: () => Promise<void>) {
    if (only && only !== name) return;
    last = name;
    try {
      await fn();
    } catch (e) {
      await page.screenshot({ path: resolve(folder, width + "-failed-" + name + ".png") }).catch(() => {});
      console.error(
        "FAILED",
        width,
        last,
        page.url(),
        errors,
        bad,
        (await page.locator("body").innerText()).split("\n").slice(-22).join(" | "),
        e instanceof Error ? e.message.slice(0, 380) : String(e),
      );
      failures++;
      errors.length = 0;
      bad.length = 0;
    }
  }
  try {
    if (only === "empty")
      await section("empty", async () => {
        await start();
        await shown("[data-page=home]");
        await capture("welcome");
        assert.ok((await snap()).channels.length === 0);
        await $("input[placeholder*=サイト]").fill("初めてのQuest");
        await btn("チャット");
        await shown(".nochat");
        assert.equal(await page.getByRole("button", { name: "会話を検索" }).count(), 0);
        assert.equal(await page.locator(".rooms .roomlink.active").count(), 0);
        const actions = await page.locator(".nochat button").evaluateAll((buttons) =>
          buttons.map((b) => b.getBoundingClientRect().height),
        );
        assert.ok(actions.length === 2 && actions.every((height) => height >= 44));
        await capture("before-first-channel");
        await btn("ホーム");
        assert.equal(await $("input[placeholder*=サイト]").inputValue(), "初めてのQuest");
        await capture("first-quest-resumed");
        await btn("Questを追加");
        await shown("[data-page=task]");
        await page.reload({ waitUntil: "networkidle" });
        await shown("[data-page=task]");
        assert.equal(await $("h1").innerText(), "初めてのQuest");
        await capture("first-quest");
        await start("chat");
        // A second tab may create the first channel while the original one is still open.
        const other = await ctx.newPage();
        try {
          await other.goto(origin + "/#chat", { waitUntil: "networkidle" });
          // A tap from a second device can win the race just before this request.
          await other.route("**/v1/focus/channels", async (route) => {
            await read("/v1/focus/channels", "POST", {
              name: "全体", topic: "", shared: false, agents: [], requestId: crypto.randomUUID(),
            });
            await route.continue();
          }, { times: 1 });
          await tap(button("全体を作成して開く", other));
          await other.locator("#chatText").waitFor({ timeout: 5000 });
          assert.equal(await other.locator(".fxError").count(), 0);
          assert.equal((await snap()).channels.length, 1);
        } finally {
          await other.close();
        }
        await page.bringToFront();
        await page.evaluate("window.dispatchEvent(new Event('focus'))");
        await shown("#chatText");
        await $("#chatText").fill("一人で利用できるチャンネル");
        await btn("送信");
        await page.getByText("一人で利用できるチャンネル").waitFor();
        await capture("first-chat");
        await btn("会話を検索");
        await shown(".fxChatFind input");
        await btn("検索を閉じる");
        await start("setup");
        await $("input[placeholder*=サービス]").fill("調査と研究");
        await btn("構成案を見る");
        await $("input[type=number]").fill("220");
        await capture("first-setup");
        await btn("選んだ3件を作成");
        await btn("適用する", $("dialog"));
        await page.getByText("ギルドの準備ができました").waitFor();
        const s = await snap();
        assert.equal(s.channels.length, 4);
        assert.equal(s.preferences.controls.budget, 220);
        assert.ok(s.channels.every((c) => !c.shared && !c.agents.length));
        await capture("first-ready");
      });
    await section("home", async () => {
      await start();
      assert.equal(await page.locator(".wReview").count(), 2);
      assert.equal(await page.locator(".agendaRow").count(), 4);
      await capture("home");
      await tap($(".wTop [data-a=theme]"));
      await page.waitForSelector("html[data-theme=light]");
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForSelector("html[data-theme=light]");
      assert.equal((await snap()).preferences.tone, "light");
      await capture("theme");
      await tap($(".wTop [data-a=theme]"));
      await page.waitForSelector("html[data-theme=dark]");
    });
    await section("quest", async () => {
      await start();
      await btn("Questを追加");
      await $("input[name=title]").fill("本番候補を実データで確認");
      await $("textarea").fill("入力内容が残ること");
      await tap($("form button[type=submit]"));
      await shown("[data-page=task]");
      const q = (await state()).quests.find((q) => q.title === "本番候補を実データで確認");
      assert.ok(q);
      await capture("created");
      await btn("編集");
      await $("input[name=title]").fill("修正版を保存");
      await tap($("form button[type=submit]"));
      await shown("[data-page=task]");
      assert.equal((await state()).quests.find((x) => x.id === q.id)?.title, "修正版を保存");
      await start("board");
      await capture("board");
      await field("Questを検索").fill("修正版を保存");
      assert.equal(await page.locator(".qOpen").count(), 1);
      await tap($(".qOpen"));
      await tap($(".wBack"));
      await shown("[data-page=board]");
      assert.equal(await field("Questを検索").inputValue(), "修正版を保存");
      await tap($(".wSelectable input"));
      await btn("一括で保管");
      await btn("一括で保管", $("dialog"));
      await page.waitForFunction('!document.querySelector(".qOpen")');
      assert.ok((await state()).quests.find((x) => x.id === q.id)?.archivedAt);
      await btn("保管済み");
      await tap($(".wSelectable input"));
      await btn("一括で戻す");
      await btn("一括で戻す", $("dialog"));
      await btn("一覧");
      await tap($(".qOpen"));
      await btn("Questを完了");
      await btn("Questを完了", $("dialog"));
      await shown("#toast");
      const completed = (await state()).quests.find((x) => x.id === q.id);
      assert.ok(completed?.done);
      await capture("completed");
    });
    await section("review", async () => {
      await start("inbox");
      await btn("絞り込みと並べ替え");
      await btn("未読");
      await capture("inbox");
      const asks = (await state()).quests.filter((q) => q.humanRequest);
      assert.equal(asks.length, 2);
      assert.ok(asks.every((q) => !q.humanRequest?.seenAt));
      await tap($(".item"));
      await btn("回答する");
      await $(".fxResponse textarea").fill("まだ選択していません");
      await btn("保留する");
      await btn("回答を再開");
      assert.equal(await $(".fxResponse textarea").inputValue(), "まだ選択していません");
      assert.equal(await page.locator(".fxResponse [aria-pressed=true]").count(), 0);
      assert.ok(await $(".fxResponse input[type=checkbox]").isDisabled());
      await capture("undecided");
      await btn("修正あり");
      await $(".fxResponse textarea").fill("1行表示に戻してください");
      await btn("下書きを残して閉じる");
      await btn("回答を再開");
      await $(".fxResponse textarea").press("End");
      await $(".fxResponse textarea").press("Enter");
      assert.equal(await button("修正あり").getAttribute("aria-pressed"), "true");
      await btn("保留する");
      await btn("回答を再開");
      assert.match(await $(".fxResponse textarea").inputValue(), /1行表示/);
      assert.ok(!(await $(".fxResponse input[type=checkbox]").isChecked()));
      assert.ok(!(await page.locator("#toast").isVisible()));
      await capture("resumed");
      await tap($(".fxResponse input[type=checkbox]"));
      await btn("回答内容を確認");
      await capture("confirm");
      await btn("回答を記録", $("dialog"));
      await page.getByText("記録した回答", { exact: true }).waitFor();
      const fresh = (await state()).quests;
      const req = fresh.find((x) => x.humanRequest?.outcome === "changes_requested");
      assert.ok(req);
      const source = fresh.find((x) => x.id === req.humanRequest?.sourceQuestId);
      assert.ok(source && !source.done);
      assert.equal(fresh.filter((x) => x.humanRequest && !x.humanRequest.seenAt).length, 1);
      await capture("answer");
    });
    await section("images", async () => {
      await start("account");
      await page.locator(".fxFile input").setInputFiles(png);
      await loaded(".wPhoto img");
      await capture("avatar");
      await page.reload({ waitUntil: "networkidle" });
      await loaded(".wPhoto img");
      await btn("画像を外す");
      await btn("画像を外す", $("dialog"));
      await page.locator(".wPhoto img").waitFor({ state: "detached" });
      await start("agents");
      await tap(page.locator(".wRow").filter({ hasText: "Gemini" }).first());
      await btn("編集");
      await btn("アイコンを選ぶ");
      await page.locator("#form-agentForm input[type=file]").setInputFiles(png);
      await loaded("#agentPreview img");
      await tap($("#form-agentForm button[type=submit]"));
      await loaded(".wPerson img");
      await page.reload({ waitUntil: "networkidle" });
      await loaded(".wPerson img");
      await capture("agent-avatar");
      await start("inbox");
      await tap($(".item"));
      await btn("回答する");
      await btn("修正あり");
      await $(".fxResponse textarea").fill("画像の枠を見直してください");
      await page.locator(".fxResponse input[type=file]").setInputFiles(png);
      await loaded(".fxResponse .a4-image-row img");
      await btn("下書きを残して閉じる");
      await btn("回答を再開");
      await loaded(".fxResponse .a4-image-row img");
      await capture("image-draft");
      await btn("保留する");
      await btn("回答を再開");
      await loaded(".fxResponse .a4-image-row img");
      assert.equal(await $(".fxResponse textarea").inputValue(), "画像の枠を見直してください");
      await capture("image-resumed");
      await btn("下書きを残して閉じる");
      await btn("下書きを破棄");
      await btn("破棄する", $("dialog"));
    });
    await section("agent", async () => {
      await start("agents");
      await btn("登録する", $(".wTitle"));
      await capture("register");
      await $("input[name=displayName]").fill("ソラ");
      await btn("レビュー", $(".roleQuick"));
      assert.equal(await $("input[name=role]").inputValue(), "レビュー");
      await tap($("form button[type=submit]"));
      await shown("[data-page=agent]");
      const a = (
        await read<{ agents: { displayName: string; allowedScopes: string[]; agentId: string }[] }>("/v1/agents")
      ).agents.find((a) => a.displayName === "ソラ");
      assert.ok(a);
      assert.deepEqual([...a.allowedScopes].sort(), ["agents:read", "quests:read"]);
      assert.equal((await snap()).preferences.agents.find((x) => x.agentId === a.agentId)?.icon, "Orbit");
      await capture("agent");
      await btn("MCP 接続を設定");
      await shown("[data-page=connections]");
      await capture("connections");
      await start("agents");
      await tap(page.locator(".wRow").filter({ hasText: "ソラ" }).first());
      await btn("休眠にする");
      await btn("休眠にする", $("dialog"));
      await btn("再参加する");
      await btn("再開する", $("dialog"));
      await capture("wake");
    });
    await section("chat", async () => {
      await start("chat");
      const room = fixture.channel;
      const history = () => read<Messages>("/v1/focus/history", "POST", { channel: room });
      const first = (await history()).messages.length;
      if (phone) {
        const writer = $("#chatText");
        await tap(writer);
        const single = (await writer.boundingBox())!.height;
        await page.setViewportSize({ width: 914, height: 174 });
        await shown("#inputStrip");
        await writer.fill("朝");
        await page.keyboard.insertText(" @存在しない候補");
        await shown(".fxPopEmpty");
        await capture("short-empty-mention");
        await writer.fill("朝");
        await tap($("#inputStrip button"));
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(180);
        assert.equal(await writer.inputValue(), "朝");
        assert.ok((await writer.boundingBox())!.height <= single + 2, "compact height must clear after rotation");
        await capture("portrait-draft");
        await writer.fill("");
      }
      await tap($("#chatText"));
      await page.keyboard.insertText("@シ");
      await shown("#fxMention");
      await capture("mention");
      await tap($("#fxChoice0"));
      await page.keyboard.insertText("最初の送信");
      await btn("送信");
      await page.locator(".post").filter({ hasText: "最初の送信" }).first().waitFor();
      const posts = (await history()).messages;
      assert.equal(posts.length, first + 1);
      assert.equal(await $("#chatText").inputValue(), "");
      assert.deepEqual(posts.at(-1)?.mentions, [f.agentId]);
      const last = page.locator(".post").last();
      if (!phone) await last.hover();
      await btn("リアクション", last);
      await capture("reaction");
      await tap($(".fxEmoji button"));
      await shown(".post .react");
      if (phone) assert.ok(!(await page.evaluate("document.activeElement?.id==='chatText'")));
      assert.equal((await history()).messages.at(-1)?.reactions[0]?.count, 1);
      if (!phone) await last.hover();
      await btn("スレッドで返信", last);
      await capture("thread");
      await $("#chatText").fill("スレッドの内容");
      await btn("返信を送信");
      await page.locator(".replypane .post").filter({ hasText: "スレッドの内容" }).first().waitFor();
      assert.equal((await history()).messages.at(-1)?.parent, posts.at(-1)?.id);
      await btn("スレッドを閉じる");
      await shown("#chatText");
      const reply = await f.mcp("post_guild_message", {
        channel: room,
        content: "AIからの返信",
        requestId: crypto.randomUUID(),
      });
      const out = (await reply.json()) as { result: { isError?: boolean } };
      assert.ok(!out.result.isError);
      await page.getByText("AIからの返信", { exact: true }).waitFor({ timeout: 11000 });
      await capture("mcp-chat");
      await page
        .locator(".writer input[type=file]")
        .setInputFiles({ name: "sample.txt", mimeType: "text/plain", buffer: Buffer.from("private sample") });
      await btn("送信");
      await shown(".fileInfo");
      await capture("attachment");
      await start("files");
      await shown(".fileInfo");
      await capture("files");
      await tap($(".fileInfo"));
      await shown(".fxPreview pre");
      assert.equal(await $(".fxPreview pre").innerText(), "private sample");
      await capture("file-preview");
      await btn("閉じる", $(".fxPreview"));
      await btn("添付を削除");
      await btn("削除する", $("dialog"));
      await page.getByText("添付されたファイルはありません。").waitFor();
      assert.equal((await history()).messages.at(-1)?.file, null);
      await capture("removed");
    });
    await section("draft-caret", async () => {
      await start("chat");
      const writer = $("#chatText");
      const range = () =>
        page.evaluate("(() => { const el = document.getElementById('chatText'); return [el.selectionStart, el.selectionEnd] })()");
      const openThread = async () => {
        const post = $("#stream .post");
        if (!phone) await post.hover();
        await btn("スレッドで返信", post);
        await shown(".replypane #chatText");
      };
      await tap(writer);
      await page.keyboard.insertText("前半と後半");
      await writer.press("Home");
      await writer.press("ArrowRight");
      await writer.press("Shift+ArrowRight");
      assert.deepEqual(await range(), [1, 2]);
      await openThread();
      assert.equal(await writer.inputValue(), "");
      await page.keyboard.insertText("朝💡");
      await btn("スレッドを閉じる");
      await shown("#stream");
      assert.equal(await writer.inputValue(), "前半と後半");
      assert.deepEqual(await range(), [1, 2], "restore the channel selection");
      await openThread();
      assert.equal(await writer.inputValue(), "朝💡");
      assert.deepEqual(await range(), [3, 3], "restore the reply caret after the emoji");
      await page.keyboard.insertText("の確認");
      assert.equal(await writer.inputValue(), "朝💡の確認");
      await capture("reply-resumed");
      await writer.fill("");
      await btn("スレッドを閉じる");
      await writer.fill("");
      await openThread();
      assert.equal(await writer.inputValue(), "");
      assert.deepEqual(await range(), [0, 0]);
    });
    await section("resilience", async () => {
      await start("autonomy");
      const previous = await snap();
      await field("見積予算（円）").fill("450");
      await read("/v1/focus/preferences", "PUT", {
        version: previous.version,
        preferences: { ...previous.preferences, controls: { ...previous.preferences.controls, daily: 20 } },
      });
      await btn("活動条件を保存");
      await shown(".fxError");
      assert.equal(await field("見積予算（円）").inputValue(), "450");
      assert.equal((await snap()).preferences.controls.budget, previous.preferences.controls.budget);
      assert.deepEqual(bad.splice(0), ["409 /v1/focus/preferences"]);
      assert.ok(errors.every((text) => text.includes("409")));
      errors.length = 0;
      await btn("最新の状態を確認");
      await button("入力を引き継ぐ").waitFor();
      assert.ok(await button("活動条件を保存").isDisabled());
      await capture("conflict");
      await btn("入力を引き継ぐ");
      await btn("入力を引き継ぐ", $("dialog"));
      await btn("活動条件を保存");
      const fresh = (await snap()).preferences.controls;
      assert.equal(fresh.daily, 20);
      assert.equal(fresh.budget, 450);
      assert.equal(await page.locator(".formState").count(), 0);
      await capture("combined");
      await start("chat");
      const fieldChat = $("#chatText");
      await fieldChat.waitFor();
      if (!phone) {
        await page.keyboard.press("c");
        assert.ok(await page.evaluate("document.activeElement?.id==='chatText'"));
      }
      await tap(fieldChat);
      await page.keyboard.insertText("@");
      await shown("#fxMention");
      const popup = await $("#fxMention").boundingBox(),
        writer = await $(".writer").boundingBox();
      assert.ok(popup && writer && Math.abs(popup.y + popup.height - writer.y) <= 10);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.match(await fieldChat.inputValue(), /^@.+ $/);
      await fieldChat.fill("再試行しても1回だけ");
      if (!phone) {
        await fieldChat.press("Home");
        await fieldChat.press("ArrowRight");
        const p = page.locator(".post").last();
        await p.hover();
        await btn("リアクション", p);
        await tap($(".fxEmoji button"));
        assert.deepEqual(
          await page.evaluate(
            "(()=>{const el=document.getElementById('chatText');return [document.activeElement===el,el.selectionStart,el.selectionEnd]})()",
          ),
          [true, 1, 1],
        );
      }
      await page.route(
        "**/v1/focus/messages",
        async (route) => {
          const saved = await route.fetch();
          assert.ok(saved.ok());
          await route.fulfill({
            status: 503,
            json: { error: { code: "response_lost", message: "Response unavailable." } },
          });
        },
        { times: 1 },
      );
      await btn("送信");
      await shown(".fxError");
      assert.equal(await fieldChat.inputValue(), "再試行しても1回だけ");
      assert.deepEqual(bad.splice(0), ["503 /v1/focus/messages"]);
      assert.ok(errors.every((text) => text.includes("503")));
      errors.length = 0;
      await btn("閉じる", $(".fxError"));
      await btn("送信");
      await page.getByText("再試行しても1回だけ", { exact: true }).waitFor();
      assert.equal(await fieldChat.inputValue(), "");
      const messages = await read<Messages>("/v1/focus/search", "POST", { query: "再試行しても1回だけ" });
      assert.equal(messages.messages.length, 1);
      await capture("retry");
      await page.keyboard.press("Control+k");
      await field("検索語").fill("再試行しても1回だけ");
      await $(".fxHits .fxSelected").waitFor();
      await page.keyboard.press("Enter");
      await shown(".post.engaged");
      assert.match(await $(".post.engaged").innerText(), /再試行しても1回だけ/);
      await capture("keyboard");
    });
    await section("long-chat", async () => {
      const room = fixture.channel;
      const send = (content: string, parent?: string) =>
        read<{ id: string }>("/v1/focus/messages", "POST", {
          channel: room,
          requestId: crypto.randomUUID(),
          content,
          parent,
        });
      const root = await send("履歴の起点");
      const old = await send("返信の中を検索", root.id);
      for (let i = 1; i <= 54; i++) await send("積み重ね " + i);
      await start("chat");
      await page.getByText("積み重ね 54", { exact: true }).waitFor();
      assert.equal(await page.locator("#stream .post").count(), 50);
      await btn("以前の投稿");
      await shown('[data-post="' + root.id + '"]');
      await $("#chatText").fill("追加投稿で履歴は消えない");
      await btn("送信");
      await page.getByText("追加投稿で履歴は消えない", { exact: true }).waitFor();
      assert.equal(await page.locator('[data-post="' + root.id + '"]').count(), 1);
      const first = $('[data-post="' + root.id + '"]');
      await first.scrollIntoViewIfNeeded();
      if (!phone) await first.hover();
      await btn("リアクション", first);
      await tap($(".fxEmoji button"));
      await first.locator(".react").waitFor();
      await capture("earlier");
      await btn("会話を検索");
      await field("このチャンネルを検索").fill("返信の中を検索");
      await tap(page.locator(".timeline .wRow").filter({ hasText: "返信の中を検索" }).first());
      await shown('.replypane [data-post="' + old.id + '"].engaged');
      await capture("located-reply");
      await btn("スレッドを閉じる");
      if (phone) await tap($(".chatMenu"));
      await btn("スレッド", $(".rooms"));
      await tap(page.locator(".timeline .wRow").filter({ hasText: "履歴の起点" }).first());
      await shown('.replypane [data-post="' + root.id + '"] .react');
      const parent = $('.replypane [data-post="' + root.id + '"]');
      if (!phone) await parent.hover();
      await tap(parent.locator(".react"));
      await parent.locator(".react").waitFor({ state: "detached" });
      await capture("thread-parent");
    });
    await section("notes", async () => {
      await start("notes");
      await btn("メモを追加");
      await field("タイトル").fill("共有前の原稿");
      await field("本文").fill("この一文は公開します。\n原文だけの行は見せません。");
      await tap($("form button[type=submit]"));
      await btn("抜粋を選ぶ");
      await field("共有用のタイトル").fill("共有範囲を限定");
      await $(".wGroup textarea:not([readonly])").fill("この一文は公開します。");
      await capture("excerpt");
      await btn("共有内容を確認");
      await btn("抜粋を共有", $("dialog"));
      await shown(".wDanger");
      const getMemory = async () =>
        JSON.stringify(await (await f.mcp("search_knowledge", { query: "共有範囲を限定" })).json());
      const shared = await getMemory();
      assert.match(shared, /この一文は公開します/);
      assert.doesNotMatch(shared, /原文だけの行/);
      await btn("編集", $(".wTitle"));
      await $("form textarea").fill("更新した非公開本文");
      await tap($("form button[type=submit]"));
      await btn("共有を停止");
      await btn("停止する", $("dialog"));
      await btn("抜粋を選ぶ");
      assert.doesNotMatch(await getMemory(), /この一文は公開します/);
      await capture("private");
    });
    await section("memory", async () => {
      await start("knowledge");
      const audience = /あなたと承認済みの [1-9]\d* 件の接続が閲覧できます。/;
      await page.getByText(audience).first().waitFor();
      let releaseSettings!: () => void;
      const waiting = new Promise<void>(resolve => { releaseSettings = resolve; });
      await page.route("**/v1/knowledge/settings", async route => {
        await waiting;
        await route.continue();
      }, { times: 1 });
      await btn("記憶を追加");
      await field("タイトル").fill("記憶の初版");
      await field("内容").fill("一版目");
      await $("form input[placeholder*='参照']").fill("根拠");
      try {
        assert.equal(await button("保存内容を確認").isDisabled(), true);
        await field("タイトル").press("Enter");
        assert.equal(await page.locator("dialog[open]").count(), 0);
      } finally {
        releaseSettings();
      }
      await btn("保存内容を確認");
      assert.match(await $("dialog").innerText(), audience);
      await btn("保存する", $("dialog"));
      await shown("[data-page=memory]");
      await btn("編集");
      await $("form textarea").fill("二版目");
      await btn("保存内容を確認");
      await btn("保存する", $("dialog"));
      await btn("履歴と差分");
      await tap(page.locator(".wLink").filter({ hasText: "v1" }).first());
      await capture("history");
      await btn("この版を復元");
      await btn("復元する", $("dialog"));
      await page.getByText("v1 の内容を復元しました。", { exact: true }).waitFor();
      assert.match(await $(".wTitle").innerText(), /v3/);
      await page.getByText("一版目", { exact: true }).first().waitFor();
      await capture("restored");
      await btn("固定と別案");
      await btn("この版を固定");
      await field("固定名").fill("動作確認済み");
      await btn("固定する");
      await page.getByText("動作確認済み", { exact: true }).waitFor();
      await btn("別案を作成");
      await field("別案の名前").fill("見直し案");
      await $(".wGroup textarea").fill("別案は私だけ");
      await btn("別案を保存");
      await page.getByText("別案は私だけ", { exact: true }).waitFor();
      await capture("branch");
      const shared = async () =>
        JSON.stringify(await (await f.mcp("search_knowledge", { query: "記憶の初版" })).json());
      assert.doesNotMatch(await shared(), /別案は私だけ/);
      await btn("統合する");
      await field("統合の理由").fill("文章を短く");
      await $(".wGroup textarea").fill("統合された文");
      await capture("merge");
      await btn("統合内容を確認");
      await btn("統合する", $("dialog"));
      await page.getByText("統合された文", { exact: true }).first().waitFor();
      assert.match(await shared(), /統合された文/);
      await capture("merged");
      await btn("記憶を削除");
      await btn("キャンセル", $("dialog"));
      await page.getByText("統合された文", { exact: true }).first().waitFor();
      await btn("記憶を削除");
      await btn("削除する", $("dialog"));
      await shown("[data-page=knowledge]");
      assert.doesNotMatch(await shared(), /統合された文/);
      await capture("memory-removed");
    });
    await section("developer", async () => {
      // Keep the HTTP bridge's outbound-subscription guard. The real Worker/KV
      // behavior is exercised separately with a transport stub, never a real hook.
      let subscribed = false;
      const hooks = "**/v1/webhooks**";
      await page.route(hooks, async route => {
        const r = route.request();
        if (r.method() === "GET") return route.fulfill({ json: { webhooks: [] } });
        if (r.method() === "POST") {
          const data = r.postDataJSON() as { url: string; events: string[] };
          assert.deepEqual(data, { url: "https://events.example.test/hooks", events: ["quest.created"] });
          subscribed = true;
          return route.fulfill({ status: 201, json: { webhook: { id: "test-hook", ...data, enabled: true, failures: 0, secret: "one-time-demo" } } });
        }
        assert.equal(r.method(), "DELETE");
        assert.ok(r.url().endsWith("/test-hook"));
        subscribed = false;
        await route.fulfill({ status: 204 });
      });
      await start("developer");
      await btn("Webhook");
      await field("配信先URL").fill("https://events.example.test/hooks");
      await tap($(".wPairs input[type=checkbox]"));
      await btn("配信内容を確認");
      assert.equal(subscribed, false);
      await btn("配信先を登録", $("dialog"));
      assert.equal(await field("署名キー").inputValue(), "one-time-demo");
      await btn("保存しました");
      assert.equal(subscribed, true);
      assert.equal(await page.locator('[value="one-time-demo"]').count(), 0);
      await capture("webhooks");
      await btn("削除");
      await btn("削除する", $("dialog"));
      await page.getByText("配信先はまだありません。").waitFor();
      assert.equal(subscribed, false);
      await page.unroute(hooks);
      await btn("プラグイン");
      const raw = field("マニフェスト（JSON）");
      await raw.fill("[]");
      await btn("形式を検証");
      await shown("[role=alert]");
      await raw.fill(JSON.stringify({ manifestVersion: "0.1", id: "local-demo", name: "Local test", permissions: ["quests:read"] }));
      await btn("形式を検証");
      await button("登録内容を確認").waitFor();
      await capture("manifest");
      await btn("登録内容を確認");
      await btn("登録する", $("dialog"));
      await btn("解除");
      await btn("登録を解除", $("dialog"));
      await page.getByText("プラグインの登録はありません。").waitFor();
    });
    await section("settings", async () => {
      await start("settings");
      await $(".directoryFinder input").fill("予算");
      await $(".directoryFinder input").press("Enter");
      await shown("[data-page=autonomy]");
      await btn("AIの投稿を一時停止");
      await btn("AIの投稿を再開");
      await btn("再開する", $("dialog"));
      assert.equal((await snap()).preferences.controls.paused, false);
      await start("account");
      await $("input[name=displayName]").fill("田中 葵");
      await btn("変更を保存");
      await start();
      assert.match(await page.locator(".wIdentity").innerText(), /田中/);
      await start("appearance");
      await capture("appearance");
      await tap($(".wPage").getByRole("button", { name: /^従来の画面に切り替える/ }));
      await shown(".a4-settings");
      await field("言語").focus();
      const language = await field("言語").elementHandle();
      const updated = page.waitForResponse((r) => new URL(r.url()).pathname === "/v1/productivity/preferences");
      await page.evaluate("window.dispatchEvent(new Event('focus'))");
      await updated;
      await page.waitForLoadState("networkidle");
      assert.ok(await language.evaluate((select) => select.isConnected), "a refresh must keep the native picker open");
      await tap($(".a4-tab[data-view=all]"));
      await $(".a4-search input").fill("原稿");
      const hit = page.locator(".a4-hit-text:visible").filter({ hasText: "チュートリアルの原稿を整える" });
      await hit.locator("mark").waitFor();
      assert.ok(
        await hit.evaluate((el) => el.clientWidth > 0.6 * el.parentElement!.clientWidth),
        "classic search must give the title space to wrap outside the icon column",
      );
      await capture("classic-search");
      await tap(hit.locator(".a4-row-title"));
      await shown("dialog[open]");
      await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({ state: "hidden" });
      await tap($(".a4-tab[data-view=settings]"));
      await tap(page.locator(".a4-set-row").filter({ hasText: "Guilduo Focus" }).first());
      await shown("[data-page=home]");
      await capture("classic-return");
    });
    await section("relay", async () => {
      const auth = {
        uid: f.uid,
        email: "relay@example.test",
        clientId: "review-test",
        clientName: "Review connection",
        scopes: ["agents:read", "quests:read", "quests:write", "chat:read", "chat:write"],
        firstConnectedAt: new Date().toISOString(),
        lastUsedAt: "",
        revokedAt: "",
      };
      await read("/v1/agents/claude", "PATCH", { allowedScopes: auth.scopes });
      await linkAgentConnection(f.env, f.uid, "claude", {
        clientId: auth.clientId,
        clientName: auth.clientName,
        scopes: auth.scopes,
      });
      await getOAuthRecordStore(f.env).put("user-client:" + f.uid + ":" + auth.clientId, JSON.stringify(auth));
      const title = "リリース前の最終確認";
      const source = async () => (await state()).quests.find((q) => q.title === title)!;
      await start("board");
      await tap(page.locator(".qOpen").filter({ hasText: title }).first());
      await btn("引き継ぎ順を設定");
      await $(".fxRelay select").selectOption(f.agentId);
      await $(".fxRelay textarea").fill("表示の調整");
      await btn("工程を追加");
      await page.locator(".fxRelay select").last().selectOption("claude");
      await page.locator(".fxRelay textarea").last().fill("見た目と操作をレビュー");
      await capture("plan");
      await btn("引き継ぎ順を保存");
      await btn("順番を保存", $("dialog"));
      await shown("[data-page=task] textarea");
      assert.equal((await source()).relay?.legs.length, 2);
      const perform = async (stage: number) => {
        await $("textarea").fill(stage ? "表示と操作を確認しました" : "修正しました");
        await btn("報告内容を確認");
        await btn("確認を依頼", $("dialog"));
        await shown("[data-page=request]");
        const saved = await source();
        assert.ok(!saved.done);
        assert.equal(saved.relay?.at, stage);
        const reviewId = saved.relay?.legs[stage]?.reviewQuestId;
        assert.ok(reviewId);
        await page.goto(origin + "/?quest=" + encodeURIComponent(reviewId) + "#guild", { waitUntil: "networkidle" });
        await shown("[data-page=request]");
        assert.equal(new URL(page.url()).searchParams.get("quest"), null);
        await page.reload({ waitUntil: "networkidle" });
        await shown("[data-page=request]");
        assert.ok(
          await page
            .getByText(stage ? "見た目と操作をレビュー" : "表示の調整", { exact: true })
            .first()
            .isVisible(),
        );
        await btn("回答する");
        await btn("修正なし");
        await tap($(".fxResponse input[type=checkbox]"));
        await btn("回答内容を確認");
        await btn("回答を記録", $("dialog"));
        await page.getByText("記録した回答", { exact: true }).waitFor();
        await tap(page.locator(".reader .wRow").filter({ hasText: "元のQuest" }).first());
        await shown("[data-page=task]");
        assert.equal((await source()).relay?.at, stage);
        const next = stage ? "成果を受領" : "次の担当へ渡す";
        await btn(next);
        await capture("handoff-" + stage);
        await btn(next, $("dialog"));
        await page.waitForTimeout(250);
        const updated = await source();
        assert.equal(updated.relay?.at, stage + 1);
        assert.equal(updated.assignee.id, "claude");
        assert.equal(updated.assignee.handoffState, stage ? "accepted" : "ready");
        assert.ok(!updated.done);
      };
      await perform(0);
      await perform(1);
      await btn("Questを完了");
      await btn("Questを完了", $("dialog"));
      assert.ok((await source()).done);
      await capture("relay-complete");
    });
    await section("time", async () => {
      await start("timer");
      await shown("#w-task");
      await $("#w-task").selectOption({ index: 1 });
      await tap($("#form-timer button[type=submit]"));
      await shown(".wTimerRun");
      assert.ok(!(await $("#w-task").evaluate((el) => el.matches(":user-invalid"))));
      await capture("timer");
      await btn("停止して記録");
      await page.locator(".wTimerRun").waitFor({ state: "detached" });
      await capture("time-log");
      const current = await read<{ current: unknown }>("/v1/productivity/timer");
      assert.equal(current.current, null);
      await start("calendar");
      await capture("calendar");
      await btn("予定を追加");
      await shown("[data-page=editTask]");
    });
    await section("calendar-slots", async () => {
      // The relay flow completes the original 10:00 Quest. Use a known booking
      // even when the timer log is recorded in a different hour.
      const bookingTitle = "時間帯の選択を確認";
      const scheduledDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
      await read("/v1/quests", "POST", {
        kind: "todo",
        title: bookingTitle,
        scheduledDate,
        scheduledTime: "10:00",
        estimatedMinutes: 30,
        planningState: "scheduled",
      });
      await start("calendar");
      await btn("週");
      await shown(".fxWeekScroll");
      const bookedCell = page.locator(".fxBooked").filter({ hasText: bookingTitle });
      const slot = bookedCell.locator("button[data-hour='10']");
      const booking = bookedCell.locator(".wEvent").filter({ hasText: bookingTitle });
      await slot.scrollIntoViewIfNeeded();
      await page.waitForTimeout(140);
      const target = await slot.boundingBox(),
        event = await booking.boundingBox();
      assert.ok(target && event && target.width >= 44 && target.height >= 44);
      assert.ok(event.x + event.width <= target.x + 1);
      const linked = await page.evaluate(`(()=>{
        const button=document.querySelector('.fxBooked button[data-hour="10"]');
        const cell=button.closest('.wHourCell');
        const heading=document.querySelectorAll('.fxWeekHead button')[Array.from(cell.parentElement.children).indexOf(cell)-1];
        return Math.abs(heading.getBoundingClientRect().x-cell.getBoundingClientRect().x)<2;
      })()`);
      assert.ok(linked, "date headings follow horizontal scrolling");
      await capture("calendar-week");
      await tap(slot);
      await shown("#form-slot");
      assert.equal(await $("#w-from").inputValue(), "10:00");
      assert.equal(await $("#w-to").inputValue(), "10:30");
      await capture("booked-slot");
      await btn("キャンセル", $("#form-slot"));
      await btn("日");
      await shown(".fxWeekScroll");
      const cell = $("button[data-hour='11']");
      await cell.focus();
      await cell.press("ArrowDown");
      await cell.press("Shift+ArrowDown");
      await cell.press("Enter");
      assert.equal(await $("#w-from").inputValue(), "11:15");
      assert.equal(await $("#w-to").inputValue(), "11:45");
      await capture("quarter-hour");
      await btn("入力に進む");
      await shown("[data-page=editTask]");
      assert.equal(await $("input[type=time]").inputValue(), "11:15");
      await capture("slot-task");
    });
    await section("meeting", async () => {
      await start("meetings");
      await btn("会議を開く");
      await $("input[placeholder*='予定名']").fill("次のリリース案");
      await tap($("form .wCheck input:not(:disabled)"));
      await btn("会議を開始");
      await btn("開始する", $("dialog"));
      await shown(".fxMeeting");
      await capture("meeting");
      await $("#chatText").fill("公開前に確認をお願いします");
      await btn("送信");
      await page.getByText("公開前に確認をお願いします", { exact: true }).waitFor();
      await btn("会議を一時停止");
      await btn("会議を再開");
      await btn("会議を終了");
      await btn("終了する", $("dialog"));
      await shown(".fxReadOnly");
      await btn("議事録");
      await btn("発言から下書き");
      assert.match(await $(".fxMinutes textarea").inputValue(), /公開前に確認をお願いします/);
      await capture("minute-draft");
      await $(".fxMinutes textarea").fill("議事録の記録");
      await btn("保存する");
      assert.equal(
        (await snap()).channels.find((c) => c.name === "次のリリース案")?.meeting?.minutesText,
        "議事録の記録",
      );
      await capture("minutes");
    });
    await section("exports", async () => {
      await start("data");
      const getFile = async () => {
        const waiting = page.waitForEvent("download", { timeout: 10000 });
        await btn("書き出す", $("dialog"));
        const file = await waiting;
        const raw = await readFile(await file.path(), "utf-8");
        await file.delete();
        assert.doesNotMatch(raw, /focus-owner|focus-access|DEV_BEARER_TOKEN|accessToken|refreshToken/);
        return raw;
      };
      await btn("記憶を書き出す");
      const memory = await getFile();
      assert.equal(JSON.parse(memory).format, "guilduo-knowledge");
      assert.match(memory, /表示の共通ルール/);
      assert.doesNotMatch(memory, /個人メモ|非公開の行|共有前の原稿/);
      await field("書き出す会話").selectOption(fixture.channel);
      await btn("会話を書き出す");
      await capture("export");
      const transcript = await getFile();
      assert.match(transcript, /スマホ版の表示を確認/);
      const ordered = (JSON.parse(transcript) as { messages: { seq: number }[] }).messages;
      assert.ok(ordered.length >= 2);
      assert.ok(ordered.every((m, i) => i === 0 || ordered[i - 1]!.seq < m.seq));
      assert.equal(
        ordered.length,
        f.db.raw.prepare("SELECT COUNT(*) AS count FROM focus_messages WHERE channel=?").get(fixture.channel)?.count,
      );
      assert.doesNotMatch(transcript, /draft|操作ID|requestId|permissions|recipients|grants|private_note/);
    });
    await section("integrations", async () => {
      await start("integrations");
      const panel = page.locator(".fxConnection").filter({ hasText: "Toggl Focus" });
      await btn("接続", panel);
      const input = panel.locator("input[type=password]");
      assert.equal(await input.inputValue(), "");
      await capture("provider");
      // Browser-only provider simulations are not counted as authenticated service connections.
      const fake = crypto.randomUUID();
      let captured: Record<string, unknown> | undefined;
      await input.fill(fake);
      await field("組織ID").fill("123");
      await field("ワークスペースID").fill("456");
      await btn("接続内容を確認");
      assert.ok(!(await $("dialog").innerText()).includes(fake));
      await btn("キャンセル", $("dialog"));
      assert.equal(captured, undefined);
      const linked = {
        status: "connected",
        providerAccountName: "Test",
        settings: { organizationId: "123", workspaceId: "456", autoCreateTasks: false },
      };
      const providers = await read<{ integrations: { id: string }[] }>("/v1/integrations");
      await page.route("**/v1/integrations", (route) =>
        route.fulfill({
          status: 200,
          json: {
            integrations: providers.integrations.map((s) =>
              s.id === "toggl-focus" ? { ...s, account: linked, status: "connected" } : s,
            ),
          },
        }),
      );
      await page.route("**/v1/integrations/toggl-focus/resources", (route) =>
        route.fulfill({ status: 200, json: { resources: [{ type: "project", id: "9", name: "Guilduo" }] } }),
      );
      await page.route(
        "**/v1/integrations/toggl-focus/connect",
        async (route) => {
          captured = route.request().postDataJSON();
          await route.fulfill({ status: 200, json: { service: "toggl-focus", account: { status: "connected" } } });
        },
        { times: 1 },
      );
      await btn("接続内容を確認");
      await btn("接続する", $("dialog"));
      await input.waitFor({ state: "detached" });
      assert.deepEqual(captured, {
        apiKey: fake,
        organizationId: "123",
        workspaceId: "456",
        projectId: "",
        autoCreateTasks: false,
      });
      assert.ok(!JSON.stringify(await snap()).includes(fake));
      assert.ok(
        !((await page.evaluate("JSON.stringify([localStorage,sessionStorage,history.state])")) as string).includes(
          fake,
        ),
      );
      await button("設定", panel).waitFor();
      assert.match(await panel.innerText(), /Test/);
      await btn("設定", panel);
      await field("プロジェクト（任意）").selectOption("9");
      await capture("providers");
      await btn("キャンセル", panel);
      await btn("解除", panel);
      await btn("キャンセル", $("dialog"));
      assert.match(await panel.innerText(), /Test/);
    });
    await section("push-settings", async () => {
      // Simulate browser permission, storage and a subscription receipt only on
      // this fixture. Never ask a real browser for permission or contact a provider.
      await page.addInitScript(`(() => {
        const mode = new URLSearchParams(location.search).get("pushTest");
        if (!mode) return;
        const permission = mode === "blocked" ? "denied" : mode === "grant" ? "default" : "granted";
        const notification = {
          permission,
          requestPermission: async () => {
            notification.permission = "granted";
            return "granted";
          },
        };
        Object.defineProperty(window, "Notification", { value: notification });
        const pushManager = {
          getSubscription: async () => null,
          subscribe: async () => ({ toJSON: () => ({ endpoint: "https://example.invalid/push-test" }) }),
        };
        Object.defineProperty(navigator, "serviceWorker", {
          value: {
            getRegistration: async () => {
              if (mode === "storage") throw Error("Registration unavailable");
              return null;
            },
            ready: Promise.resolve(),
            register: async () => ({ pushManager }),
            addEventListener() {},
          },
        });
      })()`);
      const open = async (mode: string) => {
        await page.goto(origin + "/?pushTest=" + mode + "#notifications", { waitUntil: "networkidle" });
        await field("予定の事前通知").waitFor();
      };
      await open("blocked");
      await page.getByText(/ブラウザでブロック/).waitFor();
      assert.equal(await button("通知を許可").count(), 0);
      await capture("push-blocked");
      await open("storage");
      await page.getByText("この端末の通知状態を確認できません").waitFor();
      await open("grant");
      const reminder = field("予定の事前通知");
      const saved = await reminder.inputValue();
      const edit = saved === "30" ? "15" : "30";
      await reminder.selectOption(edit);
      await page.route("**/v1/notifications/subscriptions", (route) =>
        route.fulfill({ json: { settings: route.request().postDataJSON().settings } }), { times: 1 });
      const receipt = page.waitForResponse("**/v1/notifications/subscriptions");
      await btn("通知を許可");
      assert.equal(String((await receipt).request().postDataJSON().settings.before), saved);
      assert.equal(await page.evaluate("Notification.permission"), "granted");
      assert.equal(await reminder.inputValue(), edit);
      assert.ok(await button("保存する").isEnabled());
      await capture("push-draft");
      await page.goto(origin + "/?workspace=classic&pushTest=blocked#settings", { waitUntil: "networkidle" });
      await tap(page.locator(".a4-set-row").filter({ hasText: "リマインド" }).first());
      const legacy = field("始まる前のリマインド");
      assert.equal(await legacy.inputValue(), saved);
      await page.route("**/v1/notifications/settings", (route) =>
        route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Offline" } } }), { times: 1 });
      await legacy.selectOption(edit);
      await page.getByText("通知の設定を保存できませんでした。").waitFor();
      assert.equal(await legacy.inputValue(), saved);
      assert.deepEqual(bad.splice(0), ["503 /v1/notifications/settings"]);
      assert.ok(errors.every((text) => text.includes("503")));
      errors.length = 0;
      await capture("push-rollback");
    });
    await section("alerts", async () => {
      await start("notifications");
      await shown(".wSwitch");
      const toggle = (name: string) => page.getByRole("switch", { name: new RegExp(name) }).first();
      assert.equal(await toggle("朝のまとめ").isChecked(), false);
      assert.ok(await toggle("自分宛てのメンション").isChecked());
      await tap(toggle("時間を指定して通知を止める"));
      await field("停止する時刻").fill("22:30");
      await btn("時間を保存");
      assert.equal((await snap()).preferences.alerts.from, "22:30");
      await tap(toggle("記録時の通知音"));
      await field("通知音の大きさ").selectOption("medium");
      await capture("quiet");
      await tap(toggle("自分宛てのメンション"));
      await tap(toggle("朝のまとめ"));
      await field("毎日知らせる時刻").fill("09:30");
      await btn("保存する");
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await field("毎日知らせる時刻").inputValue(), "09:30");
      assert.equal(await field("通知音の大きさ").inputValue(), "medium");
      assert.equal(await field("停止する時刻").inputValue(), "22:30");
      assert.ok(!(await toggle("自分宛てのメンション").isChecked()));
      await capture("alert-saved");
      await start("alerts");
      assert.equal(await page.locator(".fxMentionRow").count(), 0);
      await start("notifications");
      await tap(toggle("自分宛てのメンション"));
      await tap(toggle("時間を指定して通知を止める"));
      await tap(toggle("記録時の通知音"));
      await start("alerts");
      await shown(".fxMentionRow");
      const count = (await snap()).unreadMentions.length;
      assert.ok(count > 0);
      const row = $(".fxMentionRow");
      const source = (await snap()).unreadMentions[0]!.id;
      await tap(row.locator(".wRow"));
      await shown(".post.engaged");
      await capture("directed");
      assert.equal(await $(".post.engaged").getAttribute("data-post"), source);
      assert.equal((await snap()).unreadMentions.length, count);
      await btn("メンションを既読にする", $(".post.engaged"));
      assert.equal((await snap()).unreadMentions.length, count - 1);
      const post = $(".post.engaged");
      if (!phone) await post.hover();
      await tap(post.getByRole("button", { name: /^投稿の操作/ }));
      await btn("メンションを未読に戻す");
      assert.equal((await snap()).unreadMentions.length, count);
      await start("alerts");
      await capture("mention-list");
      await btn("メンションを既読にする", $(".fxMentionRow"));
      assert.equal((await snap()).unreadMentions.length, count - 1);
      await btn("すべて見る");
      await shown(".timeline .wRow");
      await capture("mentions-all");
    });
    await section("fallback", async () => {
      const before = (await snap()).version;
      await page.route(
        "**/v1/focus",
        (route) => route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "local test" } } }),
        { times: 1 },
      );
      await start("home");
      await page
        .getByText(/チャットと環境設定に接続できません/)
        .first()
        .waitFor();
      assert.deepEqual(bad.splice(0), ["503 /v1/focus"]);
      assert.ok(errors.every((e) => e.includes("503")));
      errors.length = 0;
      await capture("limited");
      await btn("再読み込み", $(".wNotice"));
      await $(".wNotice").waitFor({ state: "hidden" });
      assert.equal((await snap()).version, before);
      await capture("recovered");
      // Identify the built Focus module via its own bundled stylesheet. Block
      // just this chunk on a fresh navigation and retain the working auth flow.
      const js = (await page.evaluate(
        "performance.getEntriesByType('resource').map(x=>x.name).filter(x=>x.includes('/assets/main-')&&x.endsWith('.js'))",
      )) as string[];
      let file = "";
      for (const url of js) {
        if (url.startsWith(origin + "/") && (await (await ctx.request.get(url)).text()).includes(".fxInbox")) {
          file = url;
          break;
        }
      }
      assert.ok(file, "Focus bundle");
      await page.route(file, (route) => route.fulfill({ status: 503, contentType: "text/javascript", body: "" }), {
        times: 1,
      });
      await page.reload({ waitUntil: "networkidle" });
      const fallback = button("従来の画面に切り替える", $(".a4-boot"));
      await fallback.waitFor();
      assert.deepEqual(bad.splice(0), ["503 " + new URL(file).pathname]);
      assert.ok(errors.every((e) => e.includes("503")));
      errors.length = 0;
      await capture("chunk-recovery");
      await tap(fallback);
      await shown(".a4-rail,.a4-shell,.a4-main,#a4-main");
      assert.equal(await page.locator("[data-workspace=focus]").count(), 0);
      await page.goto(origin + "/?workspace=focus#appearance", { waitUntil: "networkidle" });
      await shown("[data-page=appearance]");
      await tap($(".wPage").getByRole("button", { name: /^従来の画面に切り替える/ }));
      await shown(".a4-settings");
      await tap(page.locator(".a4-set-row").filter({ hasText: "Guilduo Focus" }).first());
      await shown("[data-page=home]");
      await page.goto(origin + "/", { waitUntil: "networkidle" });
      await shown("[data-page=home]");
      await capture("default-return");
    });
    await section("planning", async () => {
      await start("astra");
      await field("相棒の名前").fill("アルト");
      await field("役割").selectOption("archivist");
      await field("スタイル").selectOption("masc");
      await field("性格").fill("記録を残すのが得意");
      await capture("companion");
      await btn("変更を保存");
      await btn("キャンセル", $("dialog"));
      assert.notEqual((await read<{ name: string }>("/v1/focus/companion")).name, "アルト");
      await btn("変更を保存");
      await btn("変更する", $("dialog"));
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await field("相棒の名前").inputValue(), "アルト");
      assert.equal(await field("役割").inputValue(), "archivist");
      await capture("companion-saved");

      await start("editTask");
      await $("input[name=title]").fill("導線の見直し");
      await tap($("form button[type=submit]"));
      await shown("[data-page=task]");
      await btn("子Quest");
      await $("input[name=title]").fill("見出しを確認する");
      await tap($("form button[type=submit]"));
      await shown("[data-page=task]");
      await btn("関連図を見る");
      await shown(".wMap");
      assert.match(await $(".wCenter").innerText(), /見出しを確認する/);
      await capture("network");
      await tap(page.locator(".wMap .wRow").filter({ hasText: "導線の見直し" }).first());
      assert.match(await $(".wCenter").innerText(), /導線の見直し/);
      await capture("network-up");
      await btn("ツリーを見る");
      assert.equal(await button("ツリー").getAttribute("aria-pressed"), "true");
      await capture("network-tree");
      await start("decision");
      const child = (await state()).quests.find((x) => x.title === "見出しを確認する")!;
      await field("対象のQuest").selectOption(child.id);
      await btn("担当候補を比較");
      await button("割り当てを確認").waitFor();
      await capture("suggestion");
      await btn("割り当てを確認");
      await btn("キャンセル", $("dialog"));
      assert.equal((await state()).quests.find((x) => x.id === child.id)?.assignee.type, "self");
      await btn("割り当てを確認");
      await btn("割り当てる", $("dialog"));
      await shown("[data-page=task]");
      const assigned = (await state()).quests.find((x) => x.id === child.id)!;
      assert.equal(assigned.assignee.type, "agent");
      assert.equal(assigned.assignee.handoffState, "ready");
      assert.ok(!assigned.done);
      await capture("assignment");
    });
    await section("guild", async () => {
      await start("privacy");
      const intro = () => read<import("../shared/focus.ts").IntroductionState>("/v1/focus/introduction");
      await field("自己紹介の本文").fill("チームだけに伝えること");
      await btn("自己紹介を保存");
      assert.equal((await intro()).current.team, null);
      await capture("self-only");
      await start("guild");
      await btn("チームを作成");
      await button("招待コードを作成").waitFor();
      await capture("guild-team");
      await start("privacy");
      const share = () => page.getByRole("switch", { name: /チーム内に表示する/ });
      await tap(share());
      await btn("自己紹介を保存");
      await capture("intro-confirm");
      await btn("キャンセル", $("dialog"));
      assert.equal((await intro()).current.team, null);
      await btn("自己紹介を保存");
      await btn("表示する", $("dialog"));
      assert.equal((await intro()).shared.length, 1);
      assert.doesNotMatch(JSON.stringify(await read("/v1/party")), /チームだけに伝えること/);
      await start("guild");
      await page
        .getByText(/チームだけに伝えること/)
        .first()
        .waitFor();
      await capture("guild-shared");
      await start("account");
      await tap(share());
      await btn("自己紹介を保存");
      assert.equal((await intro()).shared.length, 0);
      await start("privacy");
      assert.equal(await field("自己紹介の本文").inputValue(), "チームだけに伝えること");
      assert.ok(!(await share().isChecked()));
      await capture("intro-private");
    });
    await section("channel-edit", async () => {
      await start("channels");
      await btn("全体を編集");
      await field("説明").fill("こちらで編集");
      const old = (await snap()).channels.find((c) => c.id === fixture.channel)!;
      await read("/v1/focus/channels", "PATCH", { channel: old.id, version: old.version, topic: "別画面で更新" });
      await btn("変更を保存");
      await btn("更新する", $("dialog"));
      await shown(".fxError");
      assert.deepEqual(bad.splice(0), ["409 /v1/focus/channels"]);
      assert.ok(errors.every((text) => text.includes("409")));
      errors.length = 0;
      await btn("最新の状態を確認");
      await button("最新の設定を読み込む").waitFor();
      assert.ok(await button("変更を保存").isDisabled());
      assert.equal(await field("説明").inputValue(), "こちらで編集");
      await capture("channel-conflict");
      await btn("最新の設定を読み込む");
      await btn("読み込む", $("dialog"));
      assert.equal(await field("説明").inputValue(), "別画面で更新");
      await field("説明").fill("共有する内容を確認");
      await btn("変更を保存");
      await btn("更新する", $("dialog"));
      await shown(".conversation");
      assert.equal((await snap()).channels.find((c) => c.id === fixture.channel)?.topic, "共有する内容を確認");
      await capture("channel-saved");
    });
    await section("projects", async () => {
      await start("agents");
      await tap(page.locator(".wRow").filter({ hasText: "シアン" }).first());
      await btn("接続と権限");
      await btn("権限を編集");
      await shown("[data-page=access]");
      await field("対象プロジェクト").selectOption("some");
      assert.ok(await button("権限を更新").isDisabled());
      assert.equal(await field("許可する操作").inputValue(), "work");
      assert.equal(await field("許可する操作").locator("option:checked").innerText(), "作業を任せる");
      assert.equal(await page.locator(".wPerms input:checked").count(), 5);
      assert.match(await $("form details summary").innerText(), /5件/);
      await tap($(".wGroup .wCheck input"));
      await capture("project-limit");
      await btn("権限を更新");
      await btn("キャンセル", $("dialog"));
      assert.ok(await $(".wGroup .wCheck input").isChecked());
      await capture("project-cancel");
      const name = await page.locator(".wGroup .wCheck").first().innerText();
      await btn("権限を更新");
      await btn("更新する", $("dialog"));
      await shown("[data-page=agent]");
      const value = await read<{ agents: { agentId: string; questProjects?: string[] }[] }>("/v1/agents");
      assert.deepEqual(value.agents.find((a) => a.agentId === f.agentId)?.questProjects, [name.trim()]);
      const res = (await (await f.mcp("list_quests", {})).json()) as {
        result: { structuredContent: { quests: Quest[] } };
      };
      assert.ok(res.result.structuredContent.quests.length > 0);
      assert.ok(res.result.structuredContent.quests.every((q) => q.category === name.trim()));
      await btn("接続と権限");
      await capture("project-saved");
      await btn("権限を編集");
      await field("対象プロジェクト").selectOption("all");
      assert.equal(await page.locator(".wPerms input:checked").count(), 5);
      await btn("権限を更新");
      await btn("更新する", $("dialog"));
      await shown("[data-page=agent]");
      assert.ok(
        (await read<{ agents: { agentId: string; questProjects?: string[] }[] }>("/v1/agents")).agents.every(
          (a) => !a.questProjects?.length,
        ),
      );
      await start("register");
      await $("input[name=displayName]").fill("ペン");
      await btn("デザイン", $(".roleQuick"));
      await field("対象プロジェクト").selectOption("some");
      await tap($(".wGroup .wGroup .wCheck input"));
      await tap($("form button[type=submit]"));
      await btn("登録する", $("dialog"));
      await shown("[data-page=agent]");
      await btn("接続と権限");
      await capture("project-register");
    });
    await section("resume", async () => {
      await start("home");
      const failOnce = (path: string) =>
        page.route("**" + path, (route) => route.fulfill({
          status: 503, json: { error: { code: "unavailable", message: "Offline" } },
        }), { times: 1 });
      const expected = (path: string) => {
        assert.deepEqual(bad.splice(0), ["503 " + path]);
        assert.ok(errors.every((text) => text.includes("503")));
        errors.length = 0;
      };
      const path = "/v1/workspace/bootstrap";
      await failOnce(path);
      await page.evaluate("window.dispatchEvent(new Event('focus'))");
      await shown(".fxError");
      assert.match(await $(".fxError").innerText(), /再取得できませんでした/);
      expected(path);
      await page.screenshot({ path: resolve(folder, width + "-resume-offline.png"), animations: "disabled" });
      await page.waitForResponse((r) => new URL(r.url()).pathname === path && r.ok(), { timeout: 14000 });
      await page.locator(".fxError").waitFor({ state: "detached" });
      await capture("resume-restored");
      // A successful refresh must not acknowledge or replay a failed user save.
      const savePath = "/v1/focus/preferences";
      let writes = 0;
      page.on("request", (r) => {
        if (new URL(r.url()).pathname === savePath && r.method() === "PUT") writes++;
      });
      await failOnce(savePath);
      await tap($(".wTop [data-a=theme]"));
      await shown(".fxError");
      expected(savePath);
      const warning = await $(".fxError").innerText();
      await page.waitForTimeout(1600);
      const resumed = page.waitForResponse((r) => new URL(r.url()).pathname === path && r.ok());
      await page.evaluate("window.dispatchEvent(new Event('focus'))");
      await resumed;
      await page.waitForLoadState("networkidle");
      assert.equal(await $(".fxError").innerText(), warning);
      assert.equal(writes, 1);
      await btn("閉じる", $(".fxError"));
    });
    await section("quest-sync", async () => {
      await page.clock.install();
      await start("board");
      let probes = 0, reloads = 0;
      page.on("request", (r) => {
        const url = new URL(r.url());
        if (url.pathname === "/v1/events" && url.searchParams.get("limit") === "1") probes++;
        if (url.pathname === "/v1/workspace/bootstrap") reloads++;
      });
      const tick = async () => {
        await page.clock.fastForward(15100);
        await page.waitForTimeout(240);
      };
      await tick();
      assert.equal(probes, 1);
      assert.equal(reloads, 0, "an unchanged event must not refresh every account panel");
      const search = field("Questを検索");
      await search.fill("端末間の同期");
      const { quest } = await read<{ quest: Quest }>("/v1/quests", "POST", { title: "端末間の同期", kind: "todo" });
      await tick();
      assert.equal(probes, 1, "leave the focused filter alone");
      assert.equal(await search.inputValue(), "端末間の同期");
      await search.blur();
      await tick();
      const row = page.locator(".qOpen").filter({ hasText: quest.title });
      await row.waitFor();
      assert.equal(reloads, 1);
      await tap(row);
      await shown("[data-page=task]");
      await read("/v1/quests/" + quest.id, "PATCH", { notes: "別の端末で追記", expectedUpdatedAt: quest.updatedAt });
      await tick();
      await page.getByText("別の端末で追記", { exact: true }).waitFor();
      assert.equal(reloads, 2);
      await capture("sync-detail");
      await btn("編集");
      await $("textarea").fill("この端末から返信");
      await tap($("form button[type=submit]"));
      await shown("[data-page=task]");
      await page.getByText("この端末から返信", { exact: true }).waitFor();
      assert.match(await $("#toast").innerText(), /更新しました/);
      await tap($(".wBack"));
      await shown("[data-page=board]");
      assert.equal(await search.inputValue(), "端末間の同期");
      await capture("edit-back");
      await start("timer");
      await shown("#w-task");
      const timer = "/v1/productivity/timer";
      const note = "別の端末で計測";
      const { current } = await read<{ current: { id: string; updatedAt: string } }>(timer + "/start", "POST", {
        operationId: crypto.randomUUID(), questId: quest.id, expectedEntryId: "", note,
      });
      await tick();
      await shown(".wTimerRun");
      assert.match(await $(".wTimerRun").innerText(), /別の端末で計測/);
      await $("#w-summary").fill("次の作業の下書き");
      await read(timer + "/stop", "POST", {
        operationId: crypto.randomUUID(), questId: quest.id,
        expectedEntryId: current.id, expectedUpdatedAt: current.updatedAt,
      });
      await page.clock.fastForward(8100);
      await page.locator(".wTimerRun").waitFor({ state: "detached" });
      await page.getByText(note, { exact: true }).waitFor();
      assert.equal(await $("#w-summary").inputValue(), "次の作業の下書き");
      await capture("sync-timer");
    });
  } finally {
    await ctx.close();
    fixture.close();
  }
}
let failures = 0;
try {
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    if (process.env.FOCUS_WIDTH && Number(process.env.FOCUS_WIDTH) !== w) continue;
    await check(browser, w, h, process.env.FOCUS_ONLY || "");
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify({ passed: results.length, failures, results }));
assert.equal(failures, 0);
