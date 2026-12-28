/**
 * Run against Vite dev or a preview of the production build:
 *   DOCS_BASE_URL=http://127.0.0.1:5173 node --import tsx tools/verify-public-docs.mts
 * QF_CHROME_PATH follows verify-lp.mts. Screenshots: .qa-artifacts/public-docs/.
 * Reads public pages only; never signs in or invokes inference/MCP/API writes.
 */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, type BrowserContext, type Frame, type Page } from "playwright-core";

import { readDocsContent, docsPath, locales, type DocPage, type DocsLocale } from "../public-docs/build.ts";
const root = resolve(import.meta.dirname, "..");
const content = readDocsContent();
const base = new URL(process.argv[2] ?? process.env.DOCS_BASE_URL ?? "http://127.0.0.1:5173");
assert.ok(
  ["http:", "https:"].includes(base.protocol) && !base.username && !base.password,
  "DOCS_BASE_URL must be an HTTP(S) URL without credentials",
);
const normalize = (value: string): string => value.replace(/\s+/g, " ").trim();
const output = resolve(root, ".qa-artifacts/public-docs");
await mkdir(output, { recursive: true });
const chromePath =
  process.env.QF_CHROME_PATH ??
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : "/usr/bin/google-chrome");
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const results: string[] = [];
const errors: string[] = [];
const badResponses: string[] = [];
const forbiddenRequests: string[] = [];
let failures = 0;
let blockedHostTelemetry = 0;
let blockedHostChecks = 0;
async function guardRequests(context: BrowserContext): Promise<void> {
  const edgeFrames = new WeakSet<Frame>();
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // The public edge also injects a browser check in a blank child frame.
    // Require its script in this same frame. A main-frame POST must still fail.
    const edge = base.origin === "https://guilduo.com" && url.origin === base.origin;
    if (edge && request.method() === "GET" && request.resourceType() === "script" &&
        url.pathname === "/cdn-cgi/challenge-platform/scripts/jsd/main.js") {
      const frame = request.frame();
      if (frame.url() === "about:blank" && frame.parentFrame() === frame.page().mainFrame()) edgeFrames.add(frame);
    }
    if (url.origin === base.origin && url.pathname === "/cdn-cgi/rum" && request.method() === "POST") {
      // The production edge injects Cloudflare RUM independently of Docs code.
      // Stub its upload before sending anything; report it separately below.
      blockedHostTelemetry += 1;
      await route.fulfill({ status: 204, body: "" });
    } else if (edge && request.method() === "POST" && request.resourceType() === "xhr" &&
               url.pathname.startsWith("/cdn-cgi/challenge-platform/h/g/jsd/oneshot/") &&
               edgeFrames.has(request.frame()) && request.frame().url() === "about:blank") {
      blockedHostChecks += 1;
      await route.fulfill({ status: 204, body: "" });
    } else if (!["GET", "HEAD"].includes(request.method())) {
      const path = url.pathname.startsWith("/cdn-cgi/") ? "/cdn-cgi/…" : url.pathname;
      forbiddenRequests.push(`${request.method()} ${url.origin}${path}`);
      await route.fulfill({ status: 403, body: "Read-only Docs verification" });
    } else await route.continue();
  });
}
function watch(page: Page): void {
  page.on("pageerror", (error) => errors.push(`${new URL(page.url()).pathname}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${new URL(page.url()).pathname}: ${message.text()}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
  });
}
async function scenario(name: string, run: () => Promise<void>, page?: Page): Promise<void> {
  try {
    await run();
    results.push(`PASS ${name}`);
    console.log(results.at(-1));
  } catch (error) {
    failures += 1;
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    console.error(results.at(-1));
    if (page && !page.isClosed()) {
      await page
        .screenshot({ path: resolve(output, `failure-${name.replace(/[^a-z0-9-]/gi, "-")}.png`), fullPage: true })
        .catch(() => undefined);
    }
  }
}
async function fits(page: Page): Promise<void> {
  const sizes = (await page.evaluate(
    "({viewport:innerWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth})",
  )) as { viewport: number; document: number; body: number };
  assert.ok(
    sizes.document <= sizes.viewport + 1 && sizes.body <= sizes.viewport + 1,
    `horizontal overflow ${JSON.stringify(sizes)}`,
  );
}
async function visit(page: Page, locale: DocsLocale, article: DocPage) {
  const path = docsPath(locale, article.slug);
  const navigate = () => page.goto(new URL(path, base).href, { waitUntil: "load" });
  const response = await navigate().catch(async (error: unknown) => {
    if (isLocal || !(error instanceof Error) || !error.message.includes("net::ERR_NAME_NOT_RESOLVED")) throw error;
    console.warn(`DNS lookup failed, retrying once for ${path}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return navigate();
  });
  await page.evaluate("document.fonts.ready.then(()=>true)");
  assert.equal(response?.status(), 200, path);
  assert.equal(new URL(page.url()).pathname, path);
  assert.equal(await page.locator("html").getAttribute("lang"), locale);
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://guilduo.com" + path);
  assert.equal(await page.locator("main h1").count(), 1);
  assert.equal(normalize(await page.locator("main h1").innerText()), normalize(article.title));
  const main = normalize(await page.locator("main").innerText());
  assert.ok(main.includes(normalize(article.lead)), `${path} lead`);
  const ids = await page
    .locator(".doc-section")
    .evaluateAll((elements) => elements.map((el) => (el as unknown as { id: string }).id));
  assert.deepEqual(
    ids,
    article.sections.map((s) => s.id),
    path,
  );
  for (const section of article.sections)
    assert.ok(main.includes(normalize(section.title)), `${path}#${section.id}`);
  await fits(page);
}
const bySlug = (lang: DocsLocale, key: string) => content[lang].find((article) => article.slug === key)!;
const viewports = [320, 768, 1440];
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
async function staticReader(lang: DocsLocale, width: number) {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width, height: 864 },
    reducedMotion: "reduce",
  });
  try {
    await guardRequests(context);
    const page = await context.newPage();
    watch(page);
    const list = content[lang];
    // CI reads the complete static tree. Hosted smoke uses representative pages;
    // URL and hash checks on all published pages are separate from the browser run.
    const pages = isLocal
      ? list
      : list.filter((p) => ["", "getting-started", "tools", "sharing"].includes(p.slug));
    await scenario(
      `static-${lang}-${width}`,
      async () => {
        for (const item of pages) {
          await visit(page, lang, item);
          const example = page.locator("details.example[open] img").first();
          if (await example.count()) {
            await example.scrollIntoViewIfNeeded();
            await example.evaluate((el) => (el as unknown as { decode(): Promise<void> }).decode());
            await fits(page);
          }
          const raw = await page.locator("main pre code").allTextContents();
          for (const step of item.sections)
            if (step.code) assert.ok(raw.includes(step.code.text), `${item.slug} exact example`);
          assert.equal(await page.locator(".doc-main .sources a").count(), item.sources.length);
          assert.equal(await page.locator("a[data-language-switch]").count(), locales.length);
          if (item.slug) assert.ok(await page.locator(".tree a[aria-current]").count());
        }
      },
      page,
    );
  } finally {
    await context.close();
  }
}

async function activeReader(lang: DocsLocale, width: number) {
  const compact = width <= 950;
  const u = content.ui[lang];
  const context = await browser.newContext({
    viewport: { width, height: 880 },
    reducedMotion: "reduce",
    locale: lang,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await guardRequests(context);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(isLocal ? 6500 : 15000);
    if (!isLocal) page.setDefaultNavigationTimeout(30000);
    watch(page);
    const label = lang + "-" + width;
    const jump = async (slug: string) => {
      await visit(page, lang, bySlug(lang, slug));
      await page.waitForSelector("html.enhanced");
    };
    const field = page.locator("#docs-search");
    const open = async () => {
      if (!(await field.isVisible())) await page.locator(compact ? ".narrow-find" : ".railSearch").press("Enter");
      assert.ok(await field.isVisible());
    };
    const match = async (text: string, slug: string) => {
      await field.fill(text);
      const expected = docsPath(lang, slug);
      await page.waitForFunction(
        `document.querySelector('a.hit')?.getAttribute('href')===${JSON.stringify(expected)}`,
      );
      assert.equal(await page.locator("a.hit").first().getAttribute("href"), expected);
    };
    await scenario(
      `search-keyboard-${label}`,
      async () => {
        await jump("");
        await match("MCP", "mcp-connection");
        await field.press("ArrowDown");
        await page.locator(".hit:focus").waitFor();
        await page.keyboard.press("Escape");
        assert.equal(await page.locator(".matches").isVisible(), false);
        assert.equal(await page.locator("#docs-search:focus").count(), 1);
        assert.equal(await field.inputValue(), "MCP");
        await page.keyboard.press("ArrowDown");
        await page.locator(".hit:focus").waitFor();
        await page.keyboard.press("Escape");
        await jump("getting-started");
        await page.keyboard.press("/");
        await page.locator("#docs-search:focus").waitFor();
        await page.keyboard.press("Escape");
        assert.equal(await page.locator(compact ? ".narrow-find:focus" : ".railSearch:focus").count(), 1);
      },
      page,
    );
    await scenario(
      `navigation-${label}`,
      async () => {
        await jump("getting-started");
        if (compact) {
          await page.locator(".small-menu").press("Enter");
          assert.ok(await page.locator(".tree").isVisible());
          await page.keyboard.press("Escape");
          assert.equal(await page.locator(".directory").getAttribute("open"), null);
          assert.ok(
            await page
              .locator(".small-menu")
              .evaluate((el) => (el as unknown as { matches(s: string): boolean }).matches(":focus")),
          );
        }
        await open();
        assert.equal(await page.locator('#docs-search-status[role="status"]').count(), 1);
        for (const [i, slug] of ["inbox", "mcp-connection", "sharing"].entries()) await match(u.samples[i], slug);
        if (lang === "ja" || lang === "en") {
          const old =
            lang === "ja"
              ? [
                  ["ギルド", "guild"],
                  ["タスクを追加", "getting-started"],
                  ["直してほしい", "human-relay"],
                  ["中身を確認しました", "human-relay"],
                  ["これで良い", "human-relay"],
                  ["ノート", "notes"],
                  ["ＭＣＰ接続", "mcp-connection"],
                ]
              : [
                  ["Add task", "getting-started"],
                  ["Guild", "guild"],
                  ["Request changes", "human-relay"],
                  ["Notes", "notes"],
                ];
          for (const [term, target] of old) await match(term, target);
        }
        await field.fill("zzgdu-empty-74002");
        await page.waitForSelector(".empty");
        assert.ok(normalize(await page.locator("#docs-search-status").innerText()));
        await match(u.samples[1], "mcp-connection");
        const guide = bySlug(lang, "mcp-connection");
        const pathLabel = width <= 800 ? guide.mobilePath : guide.path;
        assert.ok(pathLabel);
        assert.equal(normalize(await page.locator("a.hit small").first().innerText()), normalize(pathLabel));
        const links = await page
          .locator(".hit")
          .evaluateAll((items) =>
            items.map((item) =>
              (item as unknown as { getAttribute(s: string): string | null }).getAttribute("href"),
            ),
          );
        assert.ok(links.length > 0);
        for (const href of links) {
          assert.ok(href);
          assert.ok(
            content[lang].some((a) => docsPath(lang, a.slug) === href),
            href,
          );
        }
        await field.press("ArrowDown");
        await Promise.all([
          page.waitForURL((url) => url.pathname === docsPath(lang, "mcp-connection")),
          page.keyboard.press("Enter"),
        ]);
        assert.equal(new URL(page.url()).search, "");
        await page.locator("html.enhanced").waitFor();
        const place = page.locator(".place");
        assert.equal(normalize(await place.innerText()), normalize(pathLabel));
        if (!compact) {
          await page.locator('button[data-device="phone"]').click();
          assert.equal(normalize(await place.innerText()), normalize(guide.mobilePath!));
          assert.equal(
            normalize(await page.locator("a.hit[aria-current] small").innerText()),
            normalize(guide.mobilePath!),
          );
          await page.locator('button[data-device="pc"]').click();
          assert.equal(normalize(await place.innerText()), normalize(guide.path));
        }
        if (compact) await page.locator(".mobileReturn").click();
        assert.equal(await field.inputValue(), u.samples[1]);
        await field.fill("request_human_review");
        const tool = page.locator('a.hit[href$="#tool-request_human_review"]');
        await tool.click();
        await page.waitForSelector("tr#tool-request_human_review");
        assert.equal(new URL(page.url()).hash, "#tool-request_human_review");
        await fits(page);
      },
      page,
    );
    await scenario(
      `examples-${label}`,
      async () => {
        await jump("first-relay");
        const steps = bySlug(lang, "first-relay").sections.filter((s) => s.figure);
        assert.equal(steps.length, 2);
        const verifyStep = async (index: number) => {
          assert.equal(
            await page.locator("figure[data-example]:visible").getAttribute("data-example"),
            steps[index].id,
          );
          if (!compact) {
            assert.equal(await page.locator("#position").innerText(), index + 1 + " / 2");
            assert.equal(
              await page.locator('[data-pick][aria-pressed="true"]').getAttribute("data-pick"),
              steps[index].id,
            );
          }
        };
        for (const index of [0, 1]) {
          if (index === 1)
            await page
              .locator(compact ? ".example:not([open]) summary" : '[data-action="next"]')
              .first()
              .click();
          const link = page.locator(".capture:visible").first();
          await link.waitFor();
          await verifyStep(index);
          assert.ok((await link.getAttribute("href"))?.startsWith("/assets/docs/focus/" + lang + "/"));
          await link.press("Enter");
          await page
            .locator("dialog[open] img")
            .evaluate((el) => (el as unknown as { decode(): Promise<void> }).decode());
          await page.keyboard.press("Escape");
          await page.locator("dialog").waitFor({ state: "hidden" });
          await verifyStep(index);
          assert.equal(
            await link.evaluate((el) => (el as unknown as { matches(s: string): boolean }).matches(":focus")),
            true,
          );
        }
        if (!compact) {
          await page.locator('[data-action="prev"]').press("Enter");
          await verifyStep(0);
          await page.locator("[data-pick]").nth(1).press("Enter");
          await verifyStep(1);
        }
        await page.locator('button[data-device="pc"]').click();
        assert.match((await page.locator(".capture:visible").first().getAttribute("href")) ?? "", /-pc-dark-/);
        await fits(page);
      },
      page,
    );
    await scenario(
      `copy-${label}`,
      async () => {
        await jump("api");
        const example = bySlug(lang, "api").sections.find((s) => s.code)?.code;
        assert.ok(example);
        await page.locator("[data-copy]").first().press("Enter");
        await page.waitForFunction(
          `navigator.clipboard.readText().then(text=>text.replaceAll("\\\\r\\\\n","\\\\n")===${JSON.stringify(example.text)})`,
        );
        assert.equal(
          (await page.evaluate<string>("navigator.clipboard.readText()")).replaceAll("\r\n", "\n"),
          example.text,
        );
        assert.equal(await page.locator("#docs-copy-status").textContent(), u.copied);
        await jump("mcp-connection");
        await page.locator("#oauth-setup [data-copy]").click();
        await page.waitForFunction(
          "navigator.clipboard.readText().then(text=>text==='https://mcp.guilduo.com/mcp')",
        );
        await jump("codex");
        const lines = bySlug(lang, "codex")
          .sections.find((s) => s.id === "install")!
          .code!.text.split("\n");
        const commands = page.locator("#install .command");
        assert.deepEqual(await commands.locator("code").allTextContents(), lines);
        for (const [i, line] of lines.entries()) {
          await commands.nth(i).locator("button").click();
          await page.waitForFunction(`navigator.clipboard.readText().then(text=>text===${JSON.stringify(line)})`);
        }
        await fits(page);
      },
      page,
    );
    await scenario(
      `language-and-theme-${label}`,
      async () => {
        await jump("sharing");
        await page.locator(".tones summary").click();
        await page.locator('[data-tone="light"]').click();
        await page.reload({ waitUntil: "domcontentloaded" });
        assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
        const other = lang === "ja" ? "en" : "ja";
        await page.locator('a[href="#excerpt"].anchor').first().press("Enter");
        await page.locator(".langs summary").press("Enter");
        await page.locator(`[data-language-switch][lang="${other}"]`).press("Enter");
        await page.waitForURL((url) => url.pathname === docsPath(other, "sharing") && url.hash === "#excerpt");
        assert.equal(await page.locator("html").getAttribute("lang"), other);
        assert.equal(
          normalize(await page.locator("main h1").innerText()),
          normalize(bySlug(other, "sharing").title),
        );
        assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
        await fits(page);
        await page.locator(".tones summary").click();
        await page.locator('[data-tone="dark"]').click();
        assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
        if (width !== 768) await page.screenshot({ path: resolve(output, "verified-" + label + ".png") });
      },
      page,
    );
  } finally {
    await context.close();
  }
}

async function recover() {
  const context = await browser.newContext({ viewport: { width: 320, height: 900 }, reducedMotion: "reduce" });
  await guardRequests(context);
  try {
    const page = await context.newPage();
    page.on("pageerror", (err) => errors.push(err.message));
    page.setDefaultTimeout(isLocal ? 6000 : 15000);
    if (!isLocal) page.setDefaultNavigationTimeout(30000);
    let attempts = 0;
    await page.route("**/docs/search-ja.json", async (route) => {
      if (++attempts === 1) await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      else await route.continue();
    });
    await page.addInitScript(
      "Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('denied'))}})",
    );
    await scenario(
      "search-transport-fallback",
      async () => {
        await visit(page, "ja", bySlug("ja", ""));
        await page.locator("#docs-search").fill("MCP");
        await page.locator(".empty button").waitFor();
        assert.ok(await page.locator("#directory a").first().isVisible());
        await page.locator("#docs-search").fill("ＭＣＰ接続");
        await page.locator('a.hit[href="/docs/mcp-connection/"]').waitFor();
        assert.equal(attempts, 2);
      },
      page,
    );
    await scenario(
      "keyboard-during-index-load",
      async () => {
        await visit(page, "ja", bySlug("ja", ""));
        let release!: () => void;
        const wait = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route(
          "**/docs/search-ja.json",
          async (route) => {
            await wait;
            await route.continue();
          },
          { times: 1 },
        );
        const field = page.locator("#docs-search");
        try {
          await field.fill("MCP");
          await field.press("ArrowDown");
        } finally {
          release();
        }
        await page.locator('a.hit[href="/docs/mcp-connection/"]:focus').waitFor();
      },
      page,
    );
    await scenario(
      "clipboard-fallback",
      async () => {
        const item = bySlug("ja", "api");
        await visit(page, "ja", item);
        await page.locator("button[data-copy]").first().click();
        await page.waitForSelector("#docs-copy-status:not(:empty)");
        assert.equal(await page.locator("#docs-copy-status").textContent(), content.ui.ja.copyError);
        assert.equal(
          await page.locator("main pre code").first().textContent(),
          item.sections.find((s) => s.code)!.code!.text,
        );
        assert.equal(await page.locator("main pre").first().getAttribute("tabindex"), "0");
      },
      page,
    );
  } finally {
    await context.close();
  }
}

try {
  // Parallelize only static pages. The clipboard scenarios require foreground focus.
  const pending = locales.flatMap((l) => viewports.map((w) => [l, w] as const));
  await Promise.all(
    Array.from({ length: isLocal ? 3 : 1 }, async () => {
      for (let job = pending.shift(); job; job = pending.shift()) await staticReader(...job);
    }),
  );
  for (const l of locales) for (const width of viewports) await activeReader(l, width);
  await recover();
  await scenario("no-console-or-page-errors", async () => assert.deepEqual([...new Set(errors)], []));
  await scenario("no-failed-page-or-asset-responses", async () =>
    assert.deepEqual([...new Set(badResponses)], []),
  );
  await scenario("no-write-requests", async () => assert.deepEqual([...new Set(forbiddenRequests)], []));
} finally {
  await browser.close();
}
console.log(
  `Docs browser checks ${results.length}, failed ${failures}, blocked host telemetry ${blockedHostTelemetry}, blocked host checks ${blockedHostChecks}`,
);
if (failures) process.exitCode = 1;
