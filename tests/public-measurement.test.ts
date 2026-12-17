import test from "node:test";
import assert from "node:assert/strict";
import { classifyPublicSource, publicPageLabel, validPublicEvent } from "../shared/public-measurement.ts";
import { buildDocsAssets, readDocsContent } from "../public-docs/build.ts";

test("only known public pages have finite labels", () => {
  // New guides remain outside the existing telemetry allowlist.
  const unmeasured = new Set(["before-you-start", "demo", "first-relay", "today", "task-views", "task-details", "routines",
    "notes", "images", "guild", "sharing", "account", "review-help", "sync-help", "tools", "cli", "self-hosting"]);
  for (const locale of ["ja", "en"] as const) for (const page of readDocsContent()[locale]) {
    const label = publicPageLabel(`/docs/${locale === "en" ? "en/" : ""}${page.slug ? page.slug + "/" : ""}`);
    assert.equal(label, unmeasured.has(page.slug) ? undefined : `docs_${page.slug || "index"}`);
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
  assert.equal(entries.length, 8 + content.ja.length + content.en.length);
  for (const locale of ["ja", "en"] as const) for (const page of content[locale]) {
    const path = `docs/${locale === "en" ? "en/" : ""}${page.slug ? page.slug + "/" : ""}`;
    const entry = entries.find(m => m[1].includes(`<loc>https://guilduo.com/${path}</loc>`));
    assert.ok(entry);
    assert.ok(assets.get(path + "index.html")!.includes(`datetime="${page.reviewedAt ?? content.reviewedAt}"`));
    assert.equal(entry[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1], page.reviewedAt);
  }
  assert.ok(!assets.get("robots.txt")!.includes("Disallow: /next/"));
});
