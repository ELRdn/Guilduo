/**
 * Acceptance for the official LP. Use a clean browser and stop at external links.
 * npm run lp:verify -- http://127.0.0.1:4173
 * npm run lp:capture -- http://127.0.0.1:4173 also exports the entire gallery.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { docsPath } from "../public-docs/catalog.ts";
import { chromium, type Locator, type Page } from "playwright-core";
import { locales, landingPath, views, type Language } from "../lp/locales.ts";

const base = new URL(process.argv[2] || "http://127.0.0.1:5173");
assert.ok(["http:", "https:"].includes(base.protocol) && !base.username && !base.password && base.pathname === "/");
const output = resolve(".qa-artifacts/lp");
const expectedOrigin = process.env.PUBLIC_SITE_URL || "https://guilduo.com";
const count = JSON.parse(await readFile("api/mcp-tools.json", "utf8")).tools.length;
const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
await mkdir(output, { recursive: true });

async function fits(page: Page) {
  const width = await page.evaluate("document.documentElement.scrollWidth - innerWidth") as number;
  assert.ok(width <= 1, "horizontal overflow: " + width);
  const targets = await page.evaluate(`Array.from(document.querySelectorAll(
    '.site-nav summary,.site-nav a,.hero-actions a,.tabs button,.faq summary,.links a,.support a,.guide,.copy-row button,.viewer button,#intro button,.thanks summary,#follow a,#memory button,.toggle,.list-toggle'
  )).filter(e=>e.getClientRects().length && e.offsetWidth && (e.offsetHeight<44 || e.offsetWidth<44)).map(e=>e.outerHTML.slice(0,100))`);
  assert.deepEqual(targets, [], "tap target size");
}

async function loaded(image: Locator) {
  await image.scrollIntoViewIfNeeded();
  await image.evaluate(el => (el as { decode(): Promise<void> }).decode());
  assert.ok(await image.evaluate(el => (el as { naturalWidth: number }).naturalWidth > 0));
}

export async function verifyLanding(capture = false) {
  const browser = await chromium.launch({
    executablePath: process.env.QF_CHROME_PATH || (process.platform === "win32" ?
      "C:/Program Files/Google/Chrome/Application/chrome.exe" : "/usr/bin/google-chrome"),
    headless: true,
  });
  const results: string[] = [];
  const failures: string[] = [];
  async function run(lang: Language, width: number, js = true) {
    const phone = width <= 680;
    const label = lang + "-" + width + (js ? "" : "-noscript");
    const context = await browser.newContext({
      locale: lang, isMobile: phone, hasTouch: phone, javaScriptEnabled: js,
      viewport: { width, height: width === 320 ? 568 : phone ? 844 : 900 },
      reducedMotion: width === 320 ? "reduce" : "no-preference", serviceWorkers: "block",
    });
    await context.route("**/*", route => {
      const req = route.request();
      if (new URL(req.url()).origin !== base.origin || !["GET", "HEAD"].includes(req.method())) {
        failures.push(label + ": unexpected " + req.method() + " " + req.url().split("?")[0]);
        return route.abort();
      }
      return route.continue();
    });
    // Exercise both clipboard paths without changing the tester's clipboard.
    const rejectCopy = js && width === 320;
    if (js) await context.addInitScript(`Object.defineProperty(navigator, "clipboard", {value: {
      writeText: async value => {
        if (${rejectCopy}) throw new DOMException("Blocked", "NotAllowedError");
        window.lastCopiedValue = value;
      }
    }})`);
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    page.on("pageerror", error => failures.push(label + ": " + error.message));
    page.on("response", response => { if (response.status() >= 400) failures.push(label + ": " + response.url()); });
    const press = (locator: Locator) => phone ? locator.tap() : locator.click();
    try {
      const path = lang === "ja" && local ? "/lp/" : landingPath(lang);
      const response = await page.goto(new URL(path, base).href, { waitUntil: "load", timeout: 25000 });
      assert.equal(response?.status(), 200);
      await page.evaluate("document.fonts.ready");
      assert.equal(await page.locator("html").getAttribute("lang"), lang);
      assert.equal(await page.locator("main h1").count(), 1);
      assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), expectedOrigin + landingPath(lang));
      assert.equal(await page.locator('link[hreflang]').count(), locales.length + 1);
      assert.equal(await page.locator('meta[property="og:image"]').getAttribute("content"), expectedOrigin + "/assets/brand/og-guilduo.png");
      assert.equal(await page.locator("[data-tool-count]").textContent(), String(count));
      assert.equal(await page.locator("[data-demo]").count(), 3);
      for (const anchor of await page.locator("[data-demo]").all()) {
        assert.equal(await anchor.getAttribute("href"), "https://app.guilduo.com/?demo=1&lang=" + lang);
      }
      for (const anchor of await page.locator("[data-join-cta]").all()) {
        assert.equal(await anchor.getAttribute("href"), "https://app.guilduo.com/");
      }
      assert.ok(await page.locator(".caption").isVisible());
      const docs = docsPath(lang, "");
      assert.equal(await page.locator(".site-footer a[href='" + docs + "']").count(), 1);
      assert.equal(await page.locator(".site-nav a[href='" + docs + "']").count(), 2);
      const source = await page.locator(".lead-visual img").evaluate(img => (img as { currentSrc: string }).currentSrc);
      assert.match(source, /team\/relay\.webp$/);
      await loaded(page.locator(".lead-visual img"));
      assert.ok(await page.locator(".hero .primary").isVisible());
      await fits(page);
      if (js) {
        await press(page.locator(".hero .primary"));
        assert.equal(new URL(page.url()).hash, "#intro");
        const options = page.locator("[data-vote]");
        const letter = page.locator(".thanks");
        const follow = page.locator("#follow");
        const reason = page.locator("#reason");
        const replies = new Set<string>();
        const letters = new Set<string>();
        assert.equal(await options.count(), 2);
        assert.ok(await follow.isHidden());
        for (const option of await options.all()) {
          await press(option);
          assert.equal(await option.getAttribute("aria-pressed"), "true");
          assert.equal(await page.locator("#result p").innerText(), await option.getAttribute("data-reply"));
          assert.equal(await page.locator("#decision").innerText(), await option.innerText());
          assert.equal(await reason.inputValue(), await option.getAttribute("data-reason"));
          assert.ok(await letter.locator("figure").isHidden());
          await press(letter.locator("summary"));
          assert.equal(await letter.locator("blockquote").innerText(), await option.getAttribute("data-letter"));
          replies.add(await page.locator("#result p").innerText());
          letters.add(await letter.locator("blockquote").innerText());
          await fits(page);
          await press(follow.locator("a"));
          assert.equal(new URL(page.url()).hash, "#memory");
          const draft = "LP test · 例 <b>draft</b>";
          await reason.fill(draft);
          assert.ok(!decodeURIComponent(page.url()).includes("LP test"));
          await press(page.locator(".preview"));
          const excerpt = page.locator("#shared-reason");
          assert.equal(await page.locator("#shared-decision").textContent(), await option.textContent());
          assert.equal(await excerpt.textContent(), draft);
          assert.equal(await excerpt.locator("*").count(), 0);
          assert.ok(await page.locator("#outcome").isHidden());
          await reason.fill("  ");
          assert.ok(await excerpt.isHidden());
          await press(page.locator("#restore"));
          assert.equal(await reason.inputValue(), await option.getAttribute("data-reason"));
          assert.equal(await excerpt.innerText(), await reason.inputValue());
          assert.equal(await page.locator("#outcome").innerText(), await option.getAttribute("data-outcome"));
          await press(page.locator(".preview"));
          assert.ok(await page.locator("#preview").isHidden());
          await press(follow.locator(".reset"));
          assert.ok(await follow.isHidden());
          assert.ok(await reason.isHidden());
          assert.equal(await page.locator('[data-vote][aria-pressed="true"]').count(), 0);
        }
        assert.equal(letters.size, 2);
        assert.equal(replies.size, 2);
        const rail = page.locator(".partners");
        const list = rail.locator(".list-toggle");
        await rail.scrollIntoViewIfNeeded();
        if (width === 320) assert.ok(await list.isHidden());
        else {
          await page.mouse.move(0, 0);
          await page.waitForFunction("document.querySelector('.partners')?.classList.contains('on-screen')");
          const before = await rail.locator(".train").evaluateAll(rows => rows.map(e => (e as { getBoundingClientRect(): { left: number } }).getBoundingClientRect().left));
          await page.waitForFunction(`(() => {
            const rows = document.querySelectorAll(".train");
            return rows[0].getBoundingClientRect().left < ${before[0]} && rows[1].getBoundingClientRect().left > ${before[1]};
          })()`);
          await press(list);
          assert.equal(await page.locator(".partners.moving").count(), 0);
        }
        assert.equal(await rail.locator(".client:visible").count(), 11);
        assert.equal(await rail.locator(".client:visible sup").count(), 6);
        await fits(page);
        if (width !== 320) await press(list);
        const shop = page.locator("#bookshop");
        await loaded(shop.locator(".night"));
        assert.ok(await shop.locator(".night").isVisible());
        assert.equal(await shop.locator(".day").count(), 0);
        assert.ok(await page.evaluate("performance.getEntriesByType('resource').every(e => !e.name.includes('/street-flat.webp'))"));
        await press(shop.locator(".toggle"));
        await shop.locator(".day").waitFor({ state: "visible" });
        await loaded(shop.locator(".day"));
        assert.ok(await shop.locator(".day").isVisible());
        assert.ok(await shop.locator(".night").isHidden());
        await press(shop.locator(".toggle"));
        assert.ok(await shop.locator(".night").isVisible());
        await press(page.locator(".lang-switch summary"));
        assert.equal(await page.locator(".lang-switch a:visible").count(), locales.length);
        await page.keyboard.press("Escape");
        assert.equal(await page.locator(".lang-switch[open]").count(), 0);
        if (await page.locator(".mobile-menu summary").isVisible()) await press(page.locator(".mobile-menu summary"));
        await press(page.locator(".site-nav a[href='#features']:visible"));
        assert.ok(page.url().endsWith("#features"));
        for (const view of views) {
          await press(page.locator("#tab-" + view));
          const panel = page.locator("#view-" + view);
          assert.equal(await page.locator(".view:visible").count(), 1);
          assert.equal(await page.locator("#tab-" + view).getAttribute("aria-selected"), "true");
          await loaded(panel.locator("img"));
          const shot = await panel.locator("img").evaluate(el => (el as { currentSrc: string }).currentSrc);
          assert.ok(shot.endsWith(lang + "-" + view + (phone ? "-phone" : "") + ".webp"), shot);
          await fits(page);
        }
        await page.locator("#tab-memory").focus();
        await page.keyboard.press("Home");
        assert.equal(await page.evaluate("document.activeElement.id"), "tab-home");
        await page.keyboard.press("ArrowLeft");
        assert.equal(await page.evaluate("document.activeElement.id"), "tab-memory");
        await page.keyboard.press("ArrowRight");
        assert.equal(await page.evaluate("document.activeElement.id"), "tab-home");
        await page.keyboard.press("ArrowRight");
        await page.locator("#view-review").waitFor();
        await press(page.locator(".capture:visible"));
        const viewer = page.locator("dialog[open]");
        await loaded(viewer.locator("img"));
        assert.equal(await viewer.locator("img").evaluate(el => (el as { currentSrc: string }).currentSrc),
          await page.locator("#view-review img").evaluate(el => (el as { currentSrc: string }).currentSrc));
        await press(viewer.locator("[data-enlarge]"));
        assert.equal(await viewer.locator("[data-enlarge]").getAttribute("aria-pressed"), "true");
        assert.ok(await viewer.locator(".viewer-scroll").evaluate(e => (e as { scrollWidth: number }).scrollWidth > (e as { clientWidth: number }).clientWidth));
        await fits(page);
        await press(viewer.locator("[data-enlarge]"));
        assert.equal(await viewer.locator("[data-enlarge]").getAttribute("aria-pressed"), "false");
        if (phone) await press(viewer.locator("[data-close]"));
        else await page.keyboard.press("Escape");
        assert.equal(await page.locator("dialog[open]").count(), 0);
        await press(page.locator("#tab-home"));
        await press(page.locator("[data-copy]"));
        await page.waitForFunction("!!document.querySelector('.endpoint [role=status]').textContent");
        const endpoint = "https://mcp.guilduo.com/mcp";
        assert.equal(await page.locator(".endpoint code").innerText(), endpoint);
        const feedback = page.locator('.endpoint [role="status"]');
        assert.equal(await feedback.innerText(), await feedback.getAttribute(rejectCopy ? "data-error" : "data-success"));
        assert.equal(await page.evaluate(rejectCopy ? "window.getSelection().toString()" : "window.lastCopiedValue"), endpoint);
      } else {
        assert.ok(await page.locator(".desk noscript").isVisible());
        assert.equal(await page.locator("[data-vote]:disabled").count(), 2);
        assert.ok(await page.locator("#preview").isVisible());
        assert.ok(await page.locator(".night").isVisible());
        assert.equal(await page.locator(".client:visible").count(), 11);
        assert.equal(await page.locator(".view:visible").count(), 4);
        assert.ok(await page.locator(".tabs").isHidden());
        assert.ok(await page.locator("[data-copy]").isHidden());
        for (const image of await page.locator(".view img").all()) await loaded(image);
      }
      for (const image of await page.locator(".examples img, .brand-mark").all()) await loaded(image);
      const questions = await page.locator(".faq details").all();
      assert.equal(questions.length, 3);
      for (const [index, question] of questions.entries()) {
        const summary = question.locator("summary");
        const answer = question.locator("p");
        assert.equal(await answer.isVisible(), index === 0);
        await press(summary);
        assert.equal(await answer.isVisible(), index !== 0);
        await fits(page);
        await press(summary);
        assert.equal(await answer.isVisible(), index === 0);
      }
      await press(page.locator(".back"));
      await page.waitForFunction("scrollY < 2");
      if (capture || (lang === "ja" && js)) {
        // Export the resting page, without focus, clipboard feedback or touch highlight.
        await page.reload({ waitUntil: "load" });
        // The two client rows move continuously. Decode assets without trying to scroll to each moving logo.
        const images = page.locator("main img:visible");
        const decoded = await images.evaluateAll(async nodes => Promise.all(nodes.map(async node => {
          const img = node as { loading: string; decode(): Promise<void>; naturalWidth: number };
          img.loading = "eager";
          await img.decode();
          return img.naturalWidth;
        })));
        assert.ok(decoded.length && decoded.every(width => width > 0), label + " image decode");
        await page.evaluate("document.fonts.ready");
        await page.evaluate("window.scrollTo(0, 0)");
        await page.mouse.move(0, 0);
        await page.screenshot({ path: resolve(output, label + ".png"), fullPage: true, animations: "disabled" });
      }
      if (js) {
        const next = locales[(locales.indexOf(lang) + 1) % locales.length];
        await press(page.locator(".lang-switch summary"));
        await press(page.locator(".lang-switch a[lang='" + next + "']"));
        await page.locator("html[lang='" + next + "']").waitFor({ state: "attached" });
        assert.equal(await page.locator('.lang-switch [aria-current="page"]').getAttribute('lang'), next);
        assert.equal(await page.locator('.hero [data-demo]').getAttribute('href'), "https://app.guilduo.com/?demo=1&lang=" + next);
      }
      results.push(label);
    } catch (error) {
      failures.push(label + ": " + String(error).slice(0, 700));
      await page.screenshot({ path: resolve(output, "failure-" + label + ".png") }).catch(() => undefined);
    } finally { await context.close(); }
  }
  try {
    for (const lang of locales) {
      await Promise.all([run(lang, 390), run(lang, 1440)]);
      console.log(lang, results.length, failures.length);
    }
    for (const width of [320, 768, 1024]) await run("ja", width);
    for (const lang of locales) await run(lang, 320, false);
    for (const lang of locales) {
      const path = docsPath(lang, "");
      const response = await fetch(new URL(path, base));
      assert.equal(response.status, 200);
      assert.match(await response.text(), /<main\b[^>]*class="doc-main"/);
    }
  } finally {
    await browser.close();
    await writeFile(resolve(output, "results.json"), JSON.stringify({ results, failures }, null, 2));
  }
  assert.deepEqual(failures, []);
  console.log("Passed", results.length, "LP scenarios.");
}
