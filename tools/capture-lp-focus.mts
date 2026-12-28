// Generate product stills from an isolated local Focus demo, never a user account.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { locales, type Language, type views } from "../lp/locales.ts";

const url = new URL(process.argv[2] || "http://127.0.0.1:5173/interaction-lab/all-for-adhd/");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
url.search = "?demo=1";
const output = "assets/lp/focus";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.QF_CHROME_PATH ||
  (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "/usr/bin/google-chrome") });

async function capture(lang: Language, phone: boolean) {
  const context = await browser.newContext({
    locale: lang, timezoneId: "Asia/Tokyo", colorScheme: "light", reducedMotion: "reduce",
    viewport: phone ? { width: 390, height: 810 } : { width: 1360, height: 860 },
    isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1.25, serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await context.route("**/*", route => {
    const target = new URL(route.request().url());
    return target.origin === url.origin && route.request().method() === "GET" && !/^\/(api|v1|mcp)\//.test(target.pathname)
      ? route.continue() : route.abort();
  });
  const shot = async (view: typeof views[number]) => {
    await page.evaluate("document.fonts.ready");
    await page.waitForTimeout(200);
    assert.equal(await page.locator("html").getAttribute("lang"), lang);
    assert.ok(await page.locator(".fxDemoBar").isVisible());
    await sharp(await page.screenshot({ animations: "disabled", caret: "hide" }))
      .webp({ quality: 87, smartSubsample: true }).toFile(output + "/" + lang + "-" + view + (phone ? "-phone" : "") + ".webp");
  };
  const navigate = async (name: string) => {
    if (phone) {
      await page.goto(url.href, { waitUntil: "networkidle" });
      await page.locator(".wTop .smallScreen:visible").first().click();
    }
    await page.locator(".rail [data-a=" + name + "]").click();
  };
  try {
    await page.clock.setFixedTime(new Date("2026-12-27T02:30:00Z"));
    await page.goto(url.href, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator(".wReview").first().waitFor();
    await shot("home");
    await page.locator(".wReview").first().click();
    await page.locator("button.primary:visible").last().click();
    await page.locator(".fxResponse").waitFor();
    await shot("review");
    await navigate("chat");
    await page.locator("#chatText").waitFor();
    await shot("chat");
    await navigate("knowledge");
    await page.locator("[data-page=knowledge]").waitFor();
    await shot("memory");
    console.log(lang, phone ? "mobile" : "desktop");
  } finally {
    await context.close();
  }
}
try {
  for (const lang of locales.filter(l => !process.argv[3] || l === process.argv[3])) {
    await Promise.all([capture(lang, false), capture(lang, true)]);
  }
} finally { await browser.close(); }
