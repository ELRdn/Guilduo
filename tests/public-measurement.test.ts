import test from "node:test";
import assert from "node:assert/strict";
import { classifyPublicSource, publicPageLabel, validPublicEvent } from "../shared/public-measurement.ts";
import { landingPath, locales as lpLocales } from "../lp/locales.ts";
import { docsPath, locales as docsLocales, buildDocsAssets, readDocsContent } from "../public-docs/build.ts";

test("only known public pages have finite labels", () => {
  // New guides remain outside the existing telemetry allowlist.
  const existing = new Set(["", "getting-started", "mcp-connection", "codex", "claude", "dsh", "opencode",
    "openclaw", "quests", "agents", "human-relay", "permissions", "troubleshooting", "faq", "api", "openai", "grok", "muse"]);
  const pages = readDocsContent();
  for (const locale of docsLocales) for (const page of pages[locale]) {
    const label = publicPageLabel(docsPath(locale,page.slug));
    const known = existing.has(page.slug) && (locale === "ja" || locale === "en");
    assert.equal(label, known ? `docs_${page.slug || "index"}` : undefined);
  }
  assert.equal(publicPageLabel("/lp/en/"), "home");
  assert.equal(publicPageLabel("/solutions/en/ai-agent-handoff/"), "solution_ai-agent-handoff");
  for (const path of ["/next/", "/private/", "/docs/secret/", "/api/"]) assert.equal(publicPageLabel(path), undefined);
});

test("classifies known sources without labeling paid campaigns as organic", () => {
  const base = "https://guilduo.com/docs/";
  for (const [referrer, source] of [
    ["https://www.google.co.jp/search?q=private", "organic_search"],
    ["https://chatgpt.com/c/private", "ai_referral"],
    ["https://www.perplexity.ai/search/private", "ai_referral"],
    ["https://google.com.attacker.example/", "referral"],
    ["https://guilduo.com/", "direct_unknown"],
    ["", "direct_unknown"],
  ]) assert.equal(classifyPublicSource(base, referrer), source);
  for (const query of ["?gclid=secret", "?utm_source=google&utm_medium=cpc", "?utm_source=chatgpt&utm_medium=paid", "?utm_source=arbitrary-private-text"]) {
    assert.equal(classifyPublicSource(base + query, "https://google.com/"), "campaign");
  }
  assert.equal(classifyPublicSource(base + "?utm_source=google&utm_medium=organic", ""), "organic_search");
  assert.equal(classifyPublicSource(base + "?utm_source=chatgpt&utm_medium=referral", ""), "ai_referral");
});

test("Worker public event validation rejects arbitrary labels and mismatched surfaces", () => {
  const good = { kind: "docs_codex", source: "ai_referral", status: "ja", surface: "public_docs" };
  assert.ok(validPublicEvent(good));
  for (const patch of [{kind:"private-quest"}, {source:"https://secret.example"}, {status:"uid"}, {surface:"relay-forge"}]) {
    assert.equal(validPublicEvent({...good,...patch}), false);
  }
});

test("only reviewed articles get refreshed dates; crawlers can read App noindex", () => {
  const assets = buildDocsAssets();
  const content = readDocsContent();
  const entries = [...assets.get("sitemap.xml")!.matchAll(/<url>([\s\S]*?)<\/url>/g)];
  assert.equal(entries.length, 6 + lpLocales.length + docsLocales.reduce((n, lang) => n + content[lang].length, 0));
  for (const lang of lpLocales) {
    const entry = entries.find(m => m[1].includes(`<loc>https://guilduo.com${landingPath(lang)}</loc>`));
    assert.ok(entry, lang);
    assert.equal([...entry[1].matchAll(/<xhtml:link /g)].length, lpLocales.length + 1);
    for (const code of [...lpLocales, "x-default" as const]) {
      const path = landingPath(code === "x-default" ? "ja" : code);
      assert.ok(entry[1].includes(`hreflang="${code}" href="https://guilduo.com${path}"`));
    }
  }
  for (const locale of docsLocales) for (const page of content[locale]) {
    const path = docsPath(locale,page.slug).slice(1);
    const entry = entries.find(m => m[1].includes(`<loc>https://guilduo.com/${path}</loc>`));
    assert.ok(entry);
    assert.ok(assets.get(path + "index.html")!.includes(`datetime="${page.reviewedAt ?? content.reviewedAt}"`));
    assert.equal(entry[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1], page.reviewedAt);
  }
  assert.ok(!assets.get("robots.txt")!.includes("Disallow: /next/"));
});
