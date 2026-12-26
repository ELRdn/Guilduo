import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { startRelayWorkerFixture } from "../tests/browser/worker-fixture.ts";
import { fakeImages } from "../tests/image-fixture.ts";
import { SqliteD1Database } from "../tests/test-helpers.ts";
import type { QuestImage } from "../types/questforge.ts";

const origin = process.argv[2] || "http://127.0.0.1:4319";
assert.equal(new URL(origin).hostname, "127.0.0.1");
const output = resolve(process.argv[3] || ".qa-artifacts/practical-v1"); await mkdir(output, { recursive: true });
const fixture = await startRelayWorkerFixture(origin, { QUESTFORGE_DB: new SqliteD1Database(), IMAGES: fakeImages(), ALLOWED_ORIGINS: `${origin},https://app.guilduo.com` });
const browser = await chromium.launch({ executablePath: process.env.QF_CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const errors: string[] = []; const checks: string[] = [];
const png = await sharp(Buffer.from('<svg width="1800" height="700"><rect width="1800" height="700" fill="#13352f"/><text x="80" y="200" fill="#e7e3da" font-size="100">CYAN IMAGE 42</text><text x="80" y="350" fill="#b89a5e" font-size="60">Private reference image</text></svg>')).png().toBuffer();
await writeFile(resolve(output, "reference.png"), png);
try {
  for (const width of [390, 1440]) for (const theme of ["light", "dark"]) for (const lang of ["ja", "en"]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
    const originalReads: string[] = []; page.on("request", request => { if (request.url().includes("variant=original")) originalReads.push(request.url()); });
    await page.goto(`${origin}/tests/browser/quest-images.html?api=${encodeURIComponent(fixture.baseUrl)}&quest=${fixture.first.source.id}&theme=${theme}&lang=${lang}`);
    await page.locator(".a4-images input[type=file]").setInputFiles({ name: `${lang}-${theme}-${width}.png`, mimeType: "image/png", buffer: png });
    if (width === 390 && theme === "light" && lang === "ja") {
      let failed = false;
      let previewFailed = false;
      await page.route("**/v1/quest-images/*?variant=preview", route => { if (!previewFailed) { previewFailed = true; return route.abort(); } return route.continue(); });
      await page.route("**/v1/quest-images/uploads/**", route => { if (!failed) { failed = true; return route.abort(); } return route.continue(); });
      await page.getByRole("button", { name: "Save fixture" }).click();
      await page.locator("#fixture-status").filter({ hasText: "Failed" }).waitFor({ timeout: 5000 }).catch(async error => {
        console.log(JSON.stringify({ fixtureStatus: await page.locator("#fixture-status").textContent(), rows: await page.locator(".a4-image-row").count(), imageStatus: await page.locator(".a4-images p[role=status]").textContent() }));
        await page.screenshot({ path: resolve(output, "failure.png"), fullPage: true }); throw error;
      });
      assert.ok(await page.locator(".a4-image-row").filter({ hasText: "ja-light-390.png" }).count());
      checks.push("HTTP failure retains the selected file and retries the same upload");
    }
    await page.getByRole("button", { name: "Save fixture" }).click();
    await page.locator("#fixture-status").filter({ hasText: "Saved" }).waitFor();
    if (width === 390 && theme === "light" && lang === "ja") {
      await page.getByRole("button", { name: "再試行", exact: true }).click();
      checks.push("a failed thumbnail has an explicit retry that restores its image");
    }
    await page.waitForFunction("Array.from(document.querySelectorAll('.a4-image-row img')).some(img => img.complete && img.naturalWidth > 0)");
    assert.equal(originalReads.length, 0, "The original is never prefetched");
    const open = page.locator(".a4-image-row button").filter({ has: page.locator("img") }).first(); await open.click();
    await page.locator("dialog.a4-image-viewer").waitFor();
    await page.locator("dialog.a4-image-viewer .a4-image-viewer-head .a4-link").click();
    await page.waitForFunction("document.querySelector('dialog img')?.naturalWidth === 1800");
    await page.keyboard.press("Escape"); assert.equal(await open.evaluate(node => node.matches(":focus")), true);
    const overflow = await page.evaluate("document.documentElement.scrollWidth > innerWidth"); assert.equal(overflow, false);
    await page.screenshot({ path: resolve(output, `${lang}-${theme}-${width}.png`), fullPage: true });
    checks.push(`${lang} ${theme} ${width}: upload, preview, original, modal focus and width`);
    await context.close();
  }
  const images = await fixture.mcp("list_quest_images", { questId: fixture.first.source.id }) as unknown as { images: QuestImage[] };
  assert.equal(images.images.length, 8);
  const peer = await fixture.receive("artifact-peer");
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
    const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
    const originals: string[] = [], writes: string[] = [];
    page.on("request", request => { if (request.url().includes("variant=original")) originals.push(request.url()); if (!["GET", "HEAD"].includes(request.method())) writes.push(request.method()); });
    await page.goto(`${origin}/tests/browser/quest-images.html?api=${encodeURIComponent(fixture.baseUrl)}&quest=${fixture.first.quest.id}&surface=decision&theme=dark&lang=ja#guild`);
    const gallery = page.locator(".a4-dec .a4-images-gallery");
    await gallery.locator("img").first().waitFor();
    await page.waitForFunction("document.querySelector('.a4-images-gallery img')?.naturalWidth > 0");
    assert.equal(await gallery.locator("img").count(), 8, "Requests without selected IDs show source attachments directly on the card");
    assert.equal(await page.locator(".a4-dec .a4-dec-title").textContent(), "Review first");
    // The rail (wide) and the fold (narrow) hold the same list; CSS shows one.
    const activity = page.locator(".a4-activity-list").first().locator(".a4-activity");
    await activity.last().waitFor({ state: "attached" }); // Folded on narrow widths.
    const lines = await activity.locator("span:last-child").allTextContents();
    assert.ok(lines[0]!.includes("「確認してほしい」にしました"));
    assert.ok(lines[1]!.includes("「確認してほしい」にしました"), "Stored relay events carry the state in details.assignee");
    assert.ok(lines[2]!.includes("更新しました"), "An event without a recorded state must not render empty quotes");
    checks.push(`${width}: handoff activity reads ordinary and relay event states and keeps missing states explicit`);
    assert.equal(lines.length, 10);
    assert.ok(lines[3]!.startsWith("claude スカーレット が"), "The recorded actor wins over the current holder and the event's next assignee");
    for (const index of [0, 1, 2, 4, 5, 6, 7, 8]) assert.ok(lines[index]!.startsWith("Agent が"), `Missing or malformed actor ${index} must not name the current assignee`);
    assert.ok(lines[9]!.startsWith("あなた が"), "Non-MCP activity keeps the existing human attribution");
    checks.push(`${width}: activity uses recorded actors, safely falls back to Agent and keeps Web actions attributed to you`);
    assert.equal(await gallery.locator("input").count(), 0);
    assert.equal(await gallery.getByRole("button", { name: "削除", exact: true }).count(), 0);
    assert.equal(await page.locator(".a4-sheet").count(), 0);
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    assert.equal(originals.length, 0);
    await page.screenshot({ path: resolve(output, `inline-decision-${width}.png`), fullPage: true });
    const open = gallery.locator("button").filter({ has: page.locator("img") }).first(); await open.click();
    await page.locator("dialog.a4-image-viewer").waitFor(); await page.keyboard.press("Escape");
    assert.equal(await open.evaluate(node => node.matches(":focus")), true);
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    assert.equal(await page.evaluate("document.documentElement.scrollWidth > innerWidth"), false);
    assert.deepEqual(writes, []); assert.equal(originals.length, 0);
    checks.push(`${width}: actual AFA decision shows source attachments, one-tap viewer, focus restoration and no implicit approval/write`);
    if (width === 390) {
      const decision = page.locator(".a4-dec");
      await decision.getByRole("button", { name: "直してほしい", exact: true }).click();
      const cancel = decision.getByRole("button", { name: "承認する", exact: true });
      await decision.locator("textarea").fill("Cancelled correction");
      // Place the cancel action in the strip just above the bottom navigation.
      await cancel.evaluate(node => {
        const box = node.getBoundingClientRect();
        const view = node.ownerDocument.defaultView!;
        view.scrollBy({ top: box.top + box.height / 2 - (view.innerHeight - 115), behavior: "instant" });
      });
      assert.ok(await cancel.evaluate(node => {
        const box = node.getBoundingClientRect();
        return node.contains(node.ownerDocument.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      }), "The task shortcut must not intercept Guild reply actions");
      await cancel.click();
      await page.locator("[data-rp-switch-confirm]").click();
      assert.equal(await decision.locator("textarea").inputValue(), "");
      assert.equal(await decision.locator('input[type="checkbox"]').isChecked(), false);
      const add = page.getByRole("button", { name: "タスクを追加", exact: true });
      await add.click();
      await page.locator(".a4-add-dialog[open]").waitFor();
      await page.keyboard.press("Escape");
      assert.deepEqual(writes, []);
      checks.push("Guild reply controls remain tappable above mobile navigation, with one working add action");
    }
    await context.close();
  }
  for (const width of [390, 1440]) {
    const appOrigin = width === 390 ? origin : "https://app.guilduo.com";
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    // Exercise the official-root alias locally; no request reaches the public app.
    if (appOrigin !== origin) {
      await context.grantPermissions(["local-network-access"], { origin: appOrigin });
      await context.route(`${appOrigin}/**`, async route => {
        const local = new URL(route.request().url()); const server = new URL(origin);
        local.protocol = server.protocol; local.host = server.host;
        await route.fulfill({ response: await route.fetch({ url: local.href }) });
      });
    }
    const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
    const visit = async (artifact: string) => {
      const params = new URLSearchParams({ api: fixture.baseUrl, quest: fixture.first.quest.id, peer: peer.quest.id, surface: "decision", theme: "dark", lang: "ja", artifact });
      params.append("peer", fixture.first.quest.id);
      await page.goto(`${appOrigin}/tests/browser/quest-images.html?${params}#guild`);
      await page.locator(".a4-dec .a4-dec-title").filter({ hasText: "Review first" }).waitFor({ timeout: 10_000 }).catch(async error => {
        console.log(JSON.stringify({ appOrigin, artifact, errors, body: (await page.locator("body").textContent())?.slice(0, 600) }));
        await page.screenshot({ path: resolve(output, `artifact-failure-${width}.png`), fullPage: true }); throw error;
      });
    };
    const resultLink = page.getByRole("link", { name: "成果物を開く", exact: true });
    const navigation: string[] = [], popups: string[] = [], writes: string[] = [];
    page.on("request", request => { if (request.isNavigationRequest()) navigation.push(request.url()); if (!["GET", "HEAD"].includes(request.method())) writes.push(request.method()); });
    page.on("popup", popup => popups.push(popup.url()));
    await visit(`${appOrigin}/next/all-for-adhd/#today`);
    await page.getByRole("button", { name: "直してほしい", exact: true }).click();
    await page.locator(".a4-dec textarea").fill("Keep this reply and its image.");
    await page.locator('.a4-dec input[type="checkbox"]').check();
    await page.locator('.a4-dec input[type="file"]').setInputFiles({ name: "unsent-response.png", mimeType: "image/png", buffer: png });
    const timeOrigin = await page.evaluate(() => performance.timeOrigin);
    navigation.length = 0;
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      assert.equal(await resultLink.evaluate((node, init) => {
        let prevented = false;
        node.addEventListener("click", (event: { defaultPrevented: boolean; preventDefault(): void }) => { prevented = event.defaultPrevented; event.preventDefault(); }, { once: true });
        node.dispatchEvent(new node.ownerDocument.defaultView.MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
        return prevented;
      }, modifiers), false, JSON.stringify(modifiers));
    }
    await resultLink.focus(); await page.keyboard.press("Enter");
    await page.locator('.a4-main[data-view="plan"]').waitFor();
    await page.locator('a[data-view="guild"]').click();
    assert.equal(await page.locator(".a4-dec .a4-dec-title").textContent(), "Review first");
    assert.equal(await page.locator(".a4-dec textarea").inputValue(), "Keep this reply and its image.");
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    assert.equal(await page.locator(".a4-dec .a4-image-row").filter({ hasText: "unsent-response.png" }).count(), 1);
    await page.screenshot({ path: resolve(output, `artifact-retained-${width}.png`), fullPage: true });
    checks.push(`${width}: internal artifact keyboard navigation preserves selected decision, reply and unsent image, resets confirmation; modifiers stay native`);
    await page.getByRole("button", { name: "元のタスク", exact: true }).click();
    await page.locator('.a4-sheet [name="title"]').fill("Unsaved task title");
    await resultLink.evaluate(node => node.click());
    await page.locator(".a4-discard-dialog").waitFor();
    await page.getByRole("button", { name: "編集を続ける", exact: true }).click();
    await page.locator(".a4-discard-dialog").waitFor({ state: "detached" });
    assert.equal(await page.locator('.a4-sheet [name="title"]').inputValue(), "Unsaved task title");
    assert.equal(await page.locator('.a4-main[data-view="guild"]').count(), 1);
    await resultLink.evaluate(node => node.click());
    await page.getByRole("button", { name: "破棄する", exact: true }).click();
    await page.locator('.a4-main[data-view="plan"]').waitFor();
    await page.locator('a[data-view="guild"]').click();
    assert.equal(await page.locator(".a4-dec textarea").inputValue(), "Keep this reply and its image.");
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin);
    assert.deepEqual(navigation, []); assert.deepEqual(popups, []); assert.deepEqual(writes, []);
    checks.push(`${width}: internal artifact uses the draft discard/cancel guard without popup, document navigation, runtime restart or write`);
    await visit(`${appOrigin}/next/all-for-adhd/?quest=${peer.quest.id}#guild`);
    await page.locator('.a4-dec input[type="checkbox"]').check();
    const peerTimeOrigin = await page.evaluate(() => performance.timeOrigin); navigation.length = 0;
    const firstUrl = page.url();
    await page.getByRole("button", { name: "元のタスク", exact: true }).click();
    await page.locator('.a4-sheet [name="title"]').fill("Keep the guarded Quest draft");
    await resultLink.evaluate(node => node.click());
    await page.locator(".a4-discard-dialog").waitFor();
    assert.equal(page.url(), firstUrl);
    await page.getByRole("button", { name: "編集を続ける", exact: true }).click();
    await page.locator(".a4-discard-dialog").waitFor({ state: "detached" });
    assert.equal(await page.locator('.a4-sheet [name="title"]').inputValue(), "Keep the guarded Quest draft");
    await resultLink.evaluate(node => node.click());
    await page.getByRole("button", { name: "破棄する", exact: true }).click();
    assert.equal(await page.locator(".a4-dec .a4-dec-title").textContent(), "Review artifact-peer");
    assert.equal(new URL(page.url()).searchParams.get("quest"), peer.quest.id);
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    await page.goBack();
    await page.locator(".a4-dec .a4-dec-title").filter({ hasText: "Review first" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("quest"), fixture.first.quest.id);
    assert.equal(await page.locator(".a4-dec .a4-dec-title").textContent(), "Review first");
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    await page.goForward();
    await page.locator(".a4-dec .a4-dec-title").filter({ hasText: "Review artifact-peer" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("quest"), peer.quest.id);
    assert.equal(await page.locator('.a4-dec input[type="checkbox"]').isChecked(), false);
    await page.getByRole("button", { name: "次の判断へ", exact: true }).click();
    assert.equal(await page.locator(".a4-dec .a4-dec-title").textContent(), "Review first");
    assert.equal(new URL(page.url()).searchParams.get("quest"), fixture.first.quest.id);
    await page.goBack();
    await page.locator(".a4-dec .a4-dec-title").filter({ hasText: "Review artifact-peer" }).waitFor();
    assert.equal(await page.evaluate(() => performance.timeOrigin), peerTimeOrigin);
    assert.deepEqual(navigation, []); assert.deepEqual(popups, []);
    checks.push(`${width}: quest-specific clicks/back/forward and next-decision selection keep URL, exact decision and per-Quest confirmation aligned without document navigation`);
    await page.reload();
    await page.locator(".a4-dec .a4-dec-title").filter({ hasText: "Review artifact-peer" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("quest"), peer.quest.id);
    assert.ok((await page.locator(".a4-guild-at").textContent())?.includes("/ 2"));
    checks.push(`${width}: reloading a quest-specific artifact URL restores the targeted pending decision`);
    for (const artifact of [`${appOrigin}/next/all-for-adhd/#guild`, `${appOrigin}/next/all-for-adhd/?quest=${fixture.first.quest.id}#guild`, ...(appOrigin !== origin ? ["https://app.guilduo.com/#guild"] : [])]) {
      await visit(artifact);
      assert.equal(await page.getByRole("link", { name: /成果物を開く/ }).count(), 0, artifact);
    }
    checks.push(`${width}: redundant same-screen and same-decision artifact links are omitted${appOrigin !== origin ? ", including the reported official #guild URL" : ""}`);
    for (const artifact of ["https://example.test/result", `${appOrigin}/next/relay-forge/#guild`, `${appOrigin}/unknown/#guild`, `${appOrigin}/next/all-for-adhd/#unknown`, `${appOrigin}/next/all-for-adhd/?quest=missing#guild`, `${appOrigin}/next/all-for-adhd/?quest=${fixture.first.source.id}#guild`, `${appOrigin}/next/all-for-adhd/?quest=${peer.quest.id}#plan`, `${appOrigin}/next/all-for-adhd/?quest=#guild`, `${appOrigin}/next/all-for-adhd/?quest=${peer.quest.id}&quest=missing#guild`, `${appOrigin}/next/all-for-adhd/?lang=en#guild`, ...(appOrigin === origin ? ["https://app.guilduo.com/#guild", `${origin}/#guild`] : [])]) {
      await visit(artifact);
      const external = page.getByRole("link", { name: "成果物を開く ↗", exact: true });
      assert.equal(await external.getAttribute("href"), artifact);
      assert.equal(await external.getAttribute("target"), "_blank", artifact);
      assert.equal(await external.getAttribute("rel"), "noopener noreferrer", artifact);
    }
    checks.push(`${width}: external/other-surface/unknown routes and unresolved or ambiguous Quest/query targets retain exact safe external links`);
    await visit("https://example.test/result");
    await context.route("https://example.test/result", route => route.fulfill({ contentType: "text/html", body: "External result fixture" }));
    navigation.length = 0;
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("link", { name: "成果物を開く ↗", exact: true }).click();
    const popup = await popupPromise; await popup.waitForLoadState();
    assert.equal(popup.url(), "https://example.test/result");
    assert.equal(await popup.evaluate("window.opener === null"), true);
    assert.equal(await page.locator(".a4-dec .a4-dec-title").textContent(), "Review first");
    assert.deepEqual(navigation, []); assert.deepEqual(writes, []);
    checks.push(`${width}: a real external click opens its own safe tab and leaves the AFA document intact`);
    await context.close();
  }
  await fixture.web(`/v1/quests/${fixture.first.quest.id}/review-response`, "POST", { action: "approve", response: "OK", confirmed: true, expectedUpdatedAt: fixture.first.quest.updatedAt, dryRun: false });
  const source = await fixture.web(`/v1/quests/${fixture.first.source.id}`);
  const review = await fixture.mcp("request_human_review", { questId: source.quest.id, requestKey: "image-feedback", title: "Check attached image", reason: "Image feedback", checkTarget: "Inspect the reference", completionCriteria: "Send image feedback", attachmentIds: [images.images[0]!.id], expectedUpdatedAt: source.quest.updatedAt, dryRun: false });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${origin}/tests/browser/quest-images.html?api=${encodeURIComponent(fixture.baseUrl)}&quest=${review.quest.id}&surface=decision&theme=light&lang=ja#guild`);
  await page.locator(".a4-images-gallery img").waitFor();
  assert.equal(await page.locator(".a4-images-gallery img").count(), 1, "Explicit selection stays authoritative");
  assert.equal(await page.locator(".a4-dec .a4-images:not(.a4-images-gallery) img").count(), 0, "Incoming images do not duplicate into the reply draft");
  checks.push("explicit requested attachments stay selected and separate from the response draft");
  await page.goto(`${origin}/tests/browser/quest-images.html?api=${encodeURIComponent(fixture.baseUrl)}&quest=${review.quest.id}&context=response`);
  await page.locator(".a4-images input[type=file]").setInputFiles({ name: "human-correction.png", mimeType: "image/png", buffer: png });
  const before = await fixture.mcp("list_quest_images", { questId: source.quest.id }) as unknown as { images: QuestImage[] }; assert.equal(before.images.length, 8);
  await page.getByRole("button", { name: "Save fixture" }).click(); await page.locator("#fixture-status").filter({ hasText: "Saved" }).waitFor();
  const after = await fixture.mcp("list_human_requests", { sourceQuestId: source.quest.id, status: "answered" });
  assert.ok(after.quests.some(q => q.humanRequest?.responseAttachmentIds?.length === 1 && q.humanRequest.response === "Please use the marked image."));
  checks.push("Web image correction persists and is returned to the MCP Agent only with the saved response");
  await context.close();
  await fixture.mcp("transition_quest_handoff", { questId: source.quest.id, state: "review_required", expectedState: "working", dryRun: false });
  const agentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const agentPage = await agentContext.newPage(); agentPage.on("pageerror", error => errors.push(error.message));
  await agentPage.goto(`${origin}/tests/browser/quest-images.html?api=${encodeURIComponent(fixture.baseUrl)}&quest=${source.quest.id}&surface=decision&theme=dark&lang=ja#guild`);
  await agentPage.locator(".a4-images-gallery img").first().waitFor();
  assert.equal(await agentPage.locator(".a4-images-gallery img").count(), 8, "Ordinary Agent reports show references/results and exclude response images");
  assert.equal(await agentPage.locator('.a4-dec input[type="file"]').count(), 0);
  checks.push("ordinary Agent result cards also display the inline read-only gallery");
  await fixture.web(`/v1/quest-images/${images.images[7]!.id}`, "DELETE", { dryRun: false });
  await agentPage.evaluate("window.dispatchEvent(new Event('focus'))");
  await agentPage.waitForFunction("document.querySelectorAll('.a4-images-gallery img').length === 7");
  checks.push("workspace refresh removes a deleted image from the existing decision card");
  let releasePreviews!: () => void;
  const previewsHeld = new Promise<void>(resolve => { releasePreviews = resolve; });
  await agentPage.route("**/v1/quest-images/*?variant=preview", async route => { await previewsHeld; await route.continue(); });
  await agentPage.reload();
  await agentPage.locator(".a4-images-gallery img").first().waitFor();
  await agentPage.locator('a[data-view="now"]').click();
  releasePreviews();
  await agentPage.waitForLoadState("networkidle");
  await agentPage.unroute("**/v1/quest-images/*?variant=preview");
  await agentPage.locator('a[data-view="guild"]').click();
  await agentPage.waitForFunction("document.querySelector('.a4-images-gallery img')?.naturalWidth > 0");
  checks.push("returning after a preview finishes off-screen reloads the image successfully");
  await agentContext.close();
  const appContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ja-JP" });
  const app = await appContext.newPage(); app.on("pageerror", error => errors.push(error.message));
  await app.goto(`${origin}/interaction-lab/all-for-adhd/?demo&workspace=classic`);
  await app.locator(".a4-focus-title .a4-row-title").first().click();
  await app.locator(".a4-sheet-chips .a4-chip").first().click(); // Repeat lives in the date pane.
  await app.getByRole("combobox", { name: "繰り返し", exact: true }).selectOption("daily");
  await app.locator('.a4-sheet button[form="a4-sheet-form"]').click();
  await app.locator(".a4-sheet").waitFor({ state: "detached" });
  await app.locator(".a4-focus-title .a4-row-title").first().click();
  await app.locator(".a4-sheet-chips .a4-chip").first().click(); // Repeat lives in the date pane.
  assert.equal(await app.getByRole("combobox", { name: "繰り返し", exact: true }).inputValue(), "daily");
  await app.screenshot({ path: resolve(output, "afa-detail-390.png"), fullPage: true });
  checks.push("actual AFA task detail saves and restores the recurring value without losing the sheet");
  await appContext.close();
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, "browser.json"), JSON.stringify({ status: "LOCAL_HTTP_BROWSER_PASS", checks, physicalDevice: "not_run", production: "not_run" }, null, 2));
  console.log(JSON.stringify({ status: "LOCAL_HTTP_BROWSER_PASS", checks: checks.length, output }));
} finally { await browser.close(); await fixture.close(); }
