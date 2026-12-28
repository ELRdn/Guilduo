import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import test from "node:test";
import {
  buildDocsAssets,
  renderDocsPage,
  readDocsContent,
  locales,
  docsPath as pathFor,
  verifyImages,
  type DocsLocale,
} from "../public-docs/build.ts";
import { createSearch, validIndex, type Hit } from "../public-docs/search.ts";
import { applyPublicHostRewrite, OFFICIAL_SITE_ORIGIN } from "../site-routing.ts";

type DocPage = Parameters<typeof renderDocsPage>[1];
const root = resolve(import.meta.dirname, "..");
const content = readDocsContent();
const assets = buildDocsAssets();
const decode = (value: string): string =>
  value.replace(
    /&#(?:x([\da-f]+)|(\d+));|&(amp|lt|gt|quot|apos);/gi,
    (_, hex: string, decimal: string, named: string) =>
      hex || decimal
        ? String.fromCodePoint(parseInt(hex || decimal, hex ? 16 : 10))
        : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[named.toLowerCase()] ?? ""),
  );
const text = (html: string): string =>
  decode(
    html
      .replace(/<\/?strong>/g, "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
const attributes = (tag: string): Record<string, string> =>
  Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((match) => [
      match[1].toLowerCase(),
      decode(match[2] ?? match[3]),
    ]),
  );
const tags = (html: string, name: string): Record<string, string>[] =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((match) => attributes(match[0]));
const scripts = (html: string): unknown[] =>
  [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => attributes(match[1]).type === "application/ld+json")
    .map((match) => JSON.parse(match[2]));
function structuredNodes(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(structuredNodes);
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [record, ...Object.values(record).flatMap(structuredNodes)];
}
function htmlFor(locale: DocsLocale, page: DocPage): string {
  const key = `${pathFor(locale, page.slug).slice(1)}index.html`;
  const html = assets.get(key);
  assert.ok(html, `missing static page: ${key}`);
  return html;
}
function mainFor(html: string): string {
  const match = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(match, "indexable main landmark");
  return match[1];
}

test("public Docs emit the complete static tree in ten languages", () => {
  assert.ok(assets instanceof Map);
  assert.ok(content.ja.length > 1 && content.en.length > 1, "home and articles in both languages");
  assert.deepEqual(content.ja.map((page) => page.slug).sort(), content.en.map((page) => page.slug).sort());
  for (const locale of locales) {
    assert.deepEqual(
      content[locale].map((p) => p.slug),
      content.ja.map((p) => p.slug),
    );
    assert.ok(
      content[locale].some((page) => page.slug === ""),
      `${locale} Docs home`,
    );
    const slugs = content[locale].map((page) => page.slug);
    assert.equal(new Set(slugs).size, slugs.length, `${locale} unique paths`);
    for (const page of content[locale]) {
      assert.match(page.slug, /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/);
      const html = htmlFor(locale, page);
      assert.match(html, /^\s*<!doctype html>/i);
      assert.equal(tags(html, "html")[0]?.lang, locale);
      assert.equal((mainFor(html).match(/<h1\b/gi) ?? []).length, 1);
      assert.ok(text(mainFor(html)).includes(page.title), page.slug);
      assert.doesNotMatch(html, /__(?:GUILDUO|DOCS)_[A-Z_]+__/);
    }
  }
});

test("canonical, alternate languages and metadata identify each article uniquely", () => {
  for (const locale of locales) {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const page of content[locale]) {
      const html = htmlFor(locale, page);
      const url = OFFICIAL_SITE_ORIGIN + pathFor(locale, page.slug);
      const links = tags(html, "link");
      assert.deepEqual(
        links.filter((link) => link.rel === "canonical").map((link) => link.href),
        [url],
      );
      for (const alternate of [...locales, "x-default"] as const) {
        assert.deepEqual(
          links
            .filter((link) => link.rel === "alternate" && link.hreflang === alternate)
            .map((link) => link.href),
          [OFFICIAL_SITE_ORIGIN + pathFor(alternate === "x-default" ? "ja" : alternate, page.slug)],
        );
      }
      const title = text(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
      assert.ok(title.includes(page.title) && title.includes("Guilduo"));
      assert.ok(!titles.has(title), `duplicate title ${title}`);
      titles.add(title);
      const metadata = tags(html, "meta");
      const description = metadata.filter((meta) => meta.name === "description");
      assert.equal(description.length, 1);
      assert.equal(description[0].content, page.description);
      assert.ok(!descriptions.has(page.description), `duplicate description ${page.slug}`);
      descriptions.add(page.description);
      assert.equal(metadata.find((meta) => meta.property === "og:url")?.content, url);
      assert.equal(metadata.find((meta) => meta.property === "og:title")?.content, title);
      assert.equal(metadata.find((meta) => meta.property === "og:description")?.content, page.description);
      assert.ok(metadata.every((meta) => meta.name !== "robots" || !/noindex|nofollow/i.test(meta.content)));
    }
  }
});

test("parseable JSON-LD breadcrumbs end at the canonical article", () => {
  for (const locale of locales)
    for (const page of content[locale]) {
      const breadcrumbs = scripts(htmlFor(locale, page))
        .flatMap(structuredNodes)
        .filter((node) => node["@type"] === "BreadcrumbList");
      assert.equal(breadcrumbs.length, 1, `${locale}/${page.slug}`);
      const items = breadcrumbs[0].itemListElement as Record<string, unknown>[];
      assert.ok(Array.isArray(items) && items.length >= 2);
      assert.deepEqual(
        items.map((item) => item.position),
        items.map((_, index) => index + 1),
      );
      const last = items.at(-1)!;
      const item = typeof last.item === "string" ? last.item : (last.item as Record<string, unknown>)["@id"];
      assert.equal(item, OFFICIAL_SITE_ORIGIN + pathFor(locale, page.slug));
      if (page.slug) assert.equal(last.name, page.title);
      else assert.ok(typeof last.name === "string" && last.name.length > 0, "named Documentation root");
    }
});

test("the complete sourced article, sections, tables and code exist before JavaScript", () => {
  for (const locale of locales)
    for (const page of content[locale]) {
      const main = mainFor(htmlFor(locale, page));
      const body = text(main);
      assert.ok(body.includes(page.lead.replace(/\s+/g, " ")), `${locale}/${page.slug} lead`);
      const ids = tags(main, "[a-z][\\w:-]*")
        .map((tag) => tag.id)
        .filter(Boolean);
      assert.equal(new Set(ids).size, ids.length, `${locale}/${page.slug} duplicate main IDs`);
      for (const section of page.sections) {
        assert.ok(ids.includes(section.id), `${page.slug} anchor #${section.id}`);
        for (const value of [
          section.title,
          ...(section.paragraphs ?? []),
          ...(section.mobile ? [section.mobile] : []),
          ...(section.warning ? [section.warning] : []),
          ...(section.steps ?? []),
          ...(section.bullets ?? []),
          ...(section.table?.headers ?? []),
          ...(section.table?.rows.flat() ?? []),
        ]) {
          assert.ok(
            body.includes(value.replace(/\s+/g, " ")),
            `${locale}/${page.slug} missing source text: ${value.slice(0, 100)}`,
          );
        }
        if (section.steps?.length) assert.match(main, /<ol\b/);
        if (section.bullets?.length) assert.match(main, /<ul\b/);
        if (section.table) assert.match(main, /<table\b[\s\S]*?<th\b/);
        if (section.code) {
          assert.ok(
            tags(main, "pre").some((block) =>
              block.role === "group" && block.tabindex === "0" && block["aria-label"] === section.title
            ),
            `${locale}/${page.slug}#${section.id} named keyboard-accessible example`,
          );
          const code = [...main.matchAll(/<pre\b[^>]*>[\s\S]*?<code\b[^>]*>([\s\S]*?)<\/code>[\s\S]*?<\/pre>/gi)];
          assert.ok(
            code.some(
              (match) =>
                match[1].startsWith("<!--email_off-->") &&
                match[1].endsWith("<!--/email_off-->") &&
                decode(match[1].replace(/<[^>]*>/g, "")) === section.code!.text,
            ),
            `${page.slug} exact code with CDN rewrite exclusion`,
          );
        }
      }
      assert.ok(page.sources.length > 0, `${page.slug} source references`);
      for (const source of page.sources) {
        const path = resolve(root, source.path);
        assert.ok(path.startsWith(root + sep), `source stays in repository: ${source.path}`);
        assert.ok(statSync(path).isFile(), source.path);
        assert.ok(body.includes(source.label), `${page.slug} source label ${source.label}`);
        assert.ok(
          tags(main, "a").some(
            (link) =>
              link.href ===
              `https://github.com/ELRdn/Guilduo/blob/${page.sourceRevision ?? content.sourceRevision ?? "main"}/${source.path}`,
          ),
          `${page.slug} published source ${source.path}`,
        );
      }
      for (const related of page.related) {
        assert.ok(
          content[locale].some((candidate) => candidate.slug === related),
          `${page.slug} known related ${related}`,
        );
        assert.ok(
          tags(main, "a").some((link) => link.href === pathFor(locale, related)),
          `${page.slug} related article link`,
        );
      }
    }
});

test("all Docs links and fragments resolve and public service links retain their boundaries", () => {
  const allHrefs: string[] = [];
  const ids = new Map<string, Set<string>>();
  for (const locale of locales)
    for (const page of content[locale]) {
      const current = OFFICIAL_SITE_ORIGIN + pathFor(locale, page.slug);
      for (const anchor of tags(htmlFor(locale, page), "a")) {
        assert.ok(anchor.href, `${current} anchor with href`);
        assert.doesNotMatch(anchor.href, /^\s*(?:javascript|data|vbscript):/i);
        const url = new URL(anchor.href, current);
        allHrefs.push(url.href);
        // A pinned GitHub source citation is not a web entry route.
        const citation = page.sources.some(
          (source) =>
            url.href ===
            `https://github.com/ELRdn/Guilduo/blob/${page.sourceRevision ?? content.sourceRevision}/${source.path}`,
        );
        if (!citation)
          assert.doesNotMatch(
            url.href,
            /workers\.dev|appwrite\.(?:network|io)|docs\.guilduo\.com|\/interaction-lab\/|\/next\/(?:relay-forge|all-for-adhd)\//i,
          );
        if (url.origin === OFFICIAL_SITE_ORIGIN && url.pathname.startsWith("/docs/")) {
          const target = assets.get(`${url.pathname.slice(1)}index.html`);
          assert.ok(target, `${current} broken Docs link ${anchor.href}`);
          if (url.hash) {
            if (!ids.has(url.pathname))
              ids.set(url.pathname, new Set(tags(target, "[a-z][\\w:-]*").map((t) => t.id)));
            assert.ok(
              ids.get(url.pathname)!.has(decodeURIComponent(url.hash.slice(1))),
              `missing fragment ${url.href}`,
            );
          }
        }
        if (url.hostname === "app.guilduo.com") {
          assert.equal(url.pathname, "/", "public app entry");
          assert.ok(url.search === "" || url.search === "?demo=1", "use the app's own language preference");
        }
        if (url.hostname === "mcp.guilduo.com") assert.equal(url.pathname, "/mcp", "public MCP endpoint");
        if (url.hostname === "api.guilduo.com") assert.equal(url.pathname, "/v1", "Appwrite API endpoint");
      }
      assert.equal(applyPublicHostRewrite(current).href, current, "Docs bypass root host rewrite");
    }
  assert.ok(allHrefs.includes("https://app.guilduo.com/"), "official app CTA");
});

test("sitemap and robots expose every canonical Docs URL without private surfaces", () => {
  const sitemap = assets.get("sitemap.xml");
  const robots = assets.get("robots.txt");
  assert.ok(sitemap && robots);
  assert.match(sitemap, /<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/);
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => decode(match[1]));
  assert.equal(new Set(urls).size, urls.length, "sitemap unique URLs");
  for (const locale of locales)
    for (const page of content[locale])
      assert.ok(urls.includes(OFFICIAL_SITE_ORIGIN + pathFor(locale, page.slug)));
  assert.ok(urls.every((url) => new URL(url).origin === OFFICIAL_SITE_ORIGIN));
  assert.ok(urls.every((url) => !/\/next\/|\/interaction-lab\/|\/lpv2(?:-1)?\//.test(url)));
  assert.match(robots, /^User-agent:\s*\*/im);
  assert.match(robots, /^Sitemap:\s*https:\/\/guilduo\.com\/sitemap\.xml\s*$/im);
  assert.doesNotMatch(robots, /^Disallow:\s*\/(?:\s*$|docs(?:\/|\s*$))/im);
});

test("the search index parses and includes every localized article with no compatibility URL", () => {
  const serialized = assets.get("docs/search-index.json");
  assert.ok(serialized);
  const legacy = JSON.parse(serialized);
  for (const locale of locales) {
    const json = assets.get(`docs/search-${locale.toLowerCase()}.json`)!;
    const index = JSON.parse(json) as Hit[];
    assert.ok(validIndex(index, pathFor(locale, "")));
    if (locale === "ja" || locale === "en") assert.deepEqual(legacy[locale], index);
    assert.doesNotMatch(json, /workers\.dev|docs\.guilduo\.com|\/next\/(?:relay-forge|all-for-adhd)\//);
    assert.ok(Array.isArray(index));
    assert.equal(index.length, content[locale].length);
    assert.equal(new Set(index.map((entry) => entry.path)).size, index.length, "unique localized search entries");
    for (const page of content[locale]) {
      const entry = index.find((candidate) => candidate.path === pathFor(locale, page.slug));
      assert.ok(entry, `${locale}/${page.slug} indexed article URL`);
      assert.equal(entry.title, page.title);
      assert.equal(entry.description, page.description);
      assert.ok(entry.text.includes(page.lead), "search includes the article lead");
      for (const section of page.sections)
        assert.ok(entry.text.includes(section.title), "search includes section content");
    }
  }
  assert.doesNotMatch(serialized, /workers\.dev|docs\.guilduo\.com|\/next\/(?:relay-forge|all-for-adhd)\//);
});

test("renderer escapes hostile text in metadata, article fields, code and JSON-LD", () => {
  const hostile = `QA <img src=x onerror="alert(1)"> & ' </script><script>alert(2)</script>`;
  const template = content.ja.find((page) => page.slug !== "")!;
  const page: DocPage = {
    ...template,
    title: hostile,
    description: hostile,
    lead: hostile,
    sections: [
      {
        id: "escaping",
        title: hostile,
        paragraphs: [hostile],
        steps: [hostile],
        bullets: [hostile],
        code: { language: "text", text: hostile },
        table: { headers: [hostile], rows: [[hostile]] },
      },
    ],
    sources: [{ ...template.sources[0], label: hostile }],
  };
  const html = renderDocsPage("ja", page, {
    ...content,
    ja: content.ja.map((candidate) => (candidate.slug === page.slug ? page : candidate)),
  });
  assert.doesNotMatch(html, /<img\s+src=x|<script>alert\(2\)<\/script>/i);
  assert.ok(
    tags(html, "[a-z][\\w:-]*").every((tag) => !Object.keys(tag).some((name) => /^on/i.test(name))),
    "no injected event attributes",
  );
  assert.equal(tags(html, "meta").find((meta) => meta.name === "description")?.content, hostile);
  assert.ok(text(mainFor(html)).includes(hostile));
  assert.ok(scripts(html).length > 0, "escaped JSON-LD remains parseable");
  assert.ok(
    scripts(html)
      .flatMap(structuredNodes)
      .some((node) => node.name === hostile),
  );
});

test("custom origin updates metadata and discovery consistently", () => {
  const origin = "https://docs-preview.example";
  const preview = buildDocsAssets(origin);
  const page = content.en.find((candidate) => candidate.slug !== "")!;
  const html = renderDocsPage("en", page, content, origin);
  assert.equal(
    tags(html, "link").find((link) => link.rel === "canonical")?.href,
    origin + pathFor("en", page.slug),
  );
  for (const locale of locales)
    for (const article of content[locale]) {
      const document = preview.get(`${pathFor(locale, article.slug).slice(1)}index.html`)!;
      assert.equal(
        tags(document, "link").find((link) => link.rel === "canonical")?.href,
        origin + pathFor(locale, article.slug),
      );
    }
  assert.ok(preview.get("sitemap.xml")?.includes(origin + "/docs/"));
  assert.ok(preview.get("robots.txt")?.includes(`Sitemap: ${origin}/sitemap.xml`));
});

test("FAQ structured answers match the visible questions and answers exactly", () => {
  for (const locale of locales)
    for (const page of content[locale]) {
      const faqNodes = scripts(htmlFor(locale, page))
        .flatMap(structuredNodes)
        .filter((node) => node["@type"] === "FAQPage");
      assert.equal(faqNodes.length, page.slug === "faq" ? 1 : 0);
      if (page.slug !== "faq") continue;
      const questions = faqNodes[0].mainEntity as { name: string; acceptedAnswer: { text: string } }[];
      const sections = page.sections.filter((section) => section.paragraphs?.length);
      assert.equal(questions.length, sections.length);
      questions.forEach((question, index) => {
        assert.equal(question.name, sections[index].title);
        assert.equal(question.acceptedAnswer.text, sections[index].paragraphs!.join("\n\n"));
      });
    }
});

test("review provenance is visible and machine navigation covers all canonical guides", () => {
  assert.match(content.reviewedAt ?? "", /^\d{4}-\d{2}-\d{2}$/);
  const navigation = assets.get("llms.txt");
  assert.ok(navigation);
  assert.ok(navigation.startsWith("# Guilduo\n"));
  assert.ok(navigation.includes(content.sourceRevision!));
  for (const locale of locales)
    for (const page of content[locale]) {
      const html = htmlFor(locale, page);
      assert.ok(tags(html, "time").some((tag) => tag.datetime === (page.reviewedAt ?? content.reviewedAt)));
      const article = scripts(html)
        .flatMap(structuredNodes)
        .find((node) => node["@type"] === "TechArticle");
      assert.equal(article?.dateModified, page.reviewedAt ?? content.reviewedAt);
      assert.equal(article?.isAccessibleForFree, true);
      assert.ok(navigation.includes(OFFICIAL_SITE_ORIGIN + pathFor(locale, page.slug)));
    }
});

test("published deep links, article order and translated sections remain stable", () => {
  const published: Record<string, string> = {
    "": "choose-a-guide work-model first-relay beta-scope",
    "getting-started": "open-and-sign-in save-first-quest add-your-agent finish-and-recover",
    "mcp-connection": "prerequisites oauth-setup link-agent read-only-test connection-diagnosis",
    codex: "prerequisites install first-read verified-scope companion hook verify-permission update-remove",
    claude:
      "requirements install authenticate claude-agent-link verify update-and-stop disconnect-and-remove claude-connector claude-troubleshooting acceptance",
    dsh: "requirements install authenticate agent-and-permissions read-only-check update-and-stop disconnect-and-remove acceptance",
    opencode:
      "requirements install authenticate agent-and-permissions verify optional-phase-sync update-and-stop disconnect-and-remove acceptance",
    openclaw:
      "requirements install configure-mcp authenticate agent-and-permissions verify update-and-stop disconnect-and-remove acceptance",
    quests: "quest-types planning-and-views trees-and-dependencies complete-and-archive quest-diagnosis",
    agents: "register-agent link-agent-client preview-assignment handoff-states agent-diagnosis",
    "human-relay": "when-to-ask request-review human-answer read-feedback-and-resume review-diagnosis",
    permissions: "scope-intersection link-management safe-mutations human-and-private-data",
    troubleshooting:
      "authentication-errors missing-tools-or-skill link-and-scope-errors conflicts-and-uncertain-writes sync-and-reporting",
    faq: "does-guilduo-run-ai where-is-my-quest what-does-approval-complete external-services paid-plans mcp-skills-and-plugin legacy-name",
    api: "api-endpoints api-authentication first-api-read operation-map writes-and-errors",
    openai: "package connect verify-permission stop-update-remove acceptance",
    grok: "package installation verify-permission stop-update-remove acceptance",
    muse: "install oauth verify-permission update-remove acceptance",
  };
  assert.deepEqual(
    content.ja.map((p) => p.slug),
    content.en.map((p) => p.slug),
  );
  for (const [i, page] of content.ja.entries()) {
    const ids = page.sections.map((s) => s.id);
    assert.deepEqual(
      ids,
      content.en[i].sections.map((s) => s.id),
      page.slug,
    );
    assert.equal(page.group, content.en[i].group);
  }
  for (const [slug, fragments] of Object.entries(published)) {
    const page = content.ja.find((p) => p.slug === slug);
    assert.ok(page);
    for (const id of fragments.split(" "))
      assert.ok(
        page.sections.some((s) => s.id === id),
        slug + "#" + id,
      );
  }
});

test("published app labels, localized figures, and MCP directory match their sources", () => {
  const contract = JSON.parse(readFileSync(resolve(root, "api/mcp-tools.json"), "utf8")) as {
    tools: { name: string }[];
  };
  const labels = [
    ["getting-started", "Questを追加", "Add Quest"],
    ["agents", "エージェントを登録", "Register"],
    ["mcp-connection", "MCP 接続", "MCP connections"],
    ["human-relay", "修正あり", "Request changes"],
    ["human-relay", "回答内容を確認", "Review"],
    ["sharing", "抜粋を共有", "Share excerpt"],
  ];
  assert.equal(locales.length, 10);
  assert.equal(content.ja.length, 56);
  verifyImages(content);
  for (const locale of locales) {
    const html = (slug: string) => assets.get(pathFor(locale, slug).slice(1) + "index.html")!;
    if (locale === "ja" || locale === "en")
      for (const [slug, ja, en] of labels) {
        assert.ok(text(mainFor(html(slug))).includes(locale === "ja" ? ja : en), locale + "/" + slug);
      }
    for (const page of content[locale])
      for (const section of page.sections)
        if (section.figure) {
          assert.ok(
            html(page.slug).includes(`src="/assets/docs/focus/${locale}/${section.figure.name}-pc-dark-`),
          );
          assert.equal(section.figure.frames.length, 4);
          assert.ok(section.figure.caption.trim());
        }
    const directory = html("tools");
    for (const tool of contract.tools)
      assert.ok(directory.includes(`<th scope="row">${tool.name}</th>`), tool.name);
  }
});

test("local search discovers exact commands and keeps the selected language", () => {
  for (const locale of locales) {
    const home = pathFor(locale, "");
    const index = JSON.parse(assets.get(`docs/search-${locale.toLowerCase()}.json`)!);
    const find = createSearch(index);
    for (const [i, id] of ["inbox", "mcp-connection", "sharing"].entries()) {
      const value = content.ui[locale].samples[i];
      assert.equal(find(value)[0]?.item.path, pathFor(locale, id), locale + " " + value);
    }
    for (const term of index.find((h: Hit) => h.tools)?.tools) {
      assert.equal(find(term)[0]?.tool, term, locale + " " + term);
    }
    for (const p of content[locale]) {
      assert.equal(find(p.title)[0]?.item.path, pathFor(locale, p.slug), locale + " " + p.title);
    }
    assert.ok(find("ＭＣＰ").length > 0);
    assert.ok(find("Quest", "work").every((r) => r.item.group === "work"));
    assert.equal(find("zzq-not-a-doc-47201").length, 0);
    for (const path of [
      "//example.org/foo/",
      home + "../x/",
      home + "slug/?external=1",
      "https://example.org/",
    ]) {
      assert.equal(validIndex([{ ...index[0], path }], home), false);
    }
  }
  const search = createSearch(JSON.parse(assets.get("docs/search-ja.json")!));
  for (const [term, slug] of Object.entries({
    タスクを追加: "getting-started",
    中身を確認しました: "human-relay",
    これで良い: "human-relay",
    直してほしい: "human-relay",
    ノート: "notes",
    "ＭＣＰ　接続": "mcp-connection",
    えーじぇんとを登録: "agents",
    ギルド: "guild",
  }))
    assert.equal(search(term)[0]?.item.path, pathFor("ja", slug), term);
});

test("a missing or stale translation review blocks the release", async () => {
  const { checkSources, verifyReviews } = await import("../public-docs/catalog.ts");
  const { expected } = checkSources();
  const stale = structuredClone(expected);
  stale.sharing.es = stale.sharing.ja;
  assert.throws(() => verifyReviews(expected, stale), /review required for sharing \(es\)/);
  const missing = structuredClone(expected);
  delete missing._ui["pt-BR"];
  assert.throws(() => verifyReviews(expected, missing), /locale missing/);
  const incomplete = structuredClone(expected);
  delete incomplete["memory-history"];
  assert.throws(() => verifyReviews(expected, incomplete), /inventory/);
});

test("quoted Focus controls keep their actual screen labels across translations", async () => {
  const { pages, navName, chromeText } = await import("../interaction-lab/focus/navigation-copy.ts");
  const chrome = [
    "search",
    "project",
    "received",
    "personal",
    "team",
    "environment",
    "back",
    "newQuest",
    "today",
    "pending",
    "todayWork",
    "recent",
    "conversations",
    "open",
    "settingsSearch",
    "close",
    "menu",
    "light",
    "dark",
    "refresh",
  ] as const;
  const source = JSON.parse(readFileSync(resolve(root, "public-docs/locales/ja.json"), "utf8"));
  for (const locale of locales.filter((l) => l !== "ja")) {
    const messages = await import(`../interaction-lab/focus/messages/${locale}.ts`);
    const dictionary: Record<string, string> = { ...messages.default };
    // For labels with counts, compare the visible part before the first value.
    for (const source of [
      "登録済みの端末　{0}台",
      "AIの発言　{0} / {1}件",
      "予算の目安　{0} / {1}",
      "確認した版　{0}　·{1}",
    ]) {
      const label = dictionary[source]?.split("{")[0].replace(/[\s·:]+$/u, "");
      assert.ok(label, `${locale} missing dynamic label ${source}`);
      dictionary[source.split("　")[0]] = label;
    }
    for (const id of Object.keys(pages) as (keyof typeof pages)[]) dictionary[pages[id][0]] = navName(id, locale);
    for (const id of chrome) dictionary[chromeText(id, "ja")] = chromeText(id, locale);
    const target = JSON.parse(readFileSync(resolve(root, `public-docs/locales/${locale}.json`), "utf8"));
    let checked = 0;
    const mismatches = new Set<string>();
    const walk = (a: unknown, b: unknown, path: string) => {
      if (typeof a === "string" && typeof b === "string") {
        for (const [, label] of a.matchAll(/「([^」]+)」/gu)) {
          const expected = dictionary[label];
          if (typeof expected !== "string") continue;
          checked++;
          if (!b.includes(expected)) mismatches.add(`${path} · ${label} → ${expected}`);
        }
      } else if (a && b && typeof a === "object" && typeof b === "object") {
        for (const [k, v] of Object.entries(a))
          if (k !== "keywords") walk(v, (b as Record<string, unknown>)[k], path + "/" + k);
      }
    };
    walk(source.articles, target.articles, locale);
    assert.ok(checked > 500, `${locale} checked only ${checked} UI references`);
    assert.deepEqual([...mismatches], []);
  }
});
