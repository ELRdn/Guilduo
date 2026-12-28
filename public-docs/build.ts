import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { navName, chromeText, type Page } from "../interaction-lab/focus/navigation-copy.ts";
import type { Plugin } from "vite";
import { landingPath, locales as lpLocales } from "../lp/locales.ts";
import { checkSources, docsPath, locales, readDocsContent, verifyImages, languageNames } from "./catalog.ts";
import type { DocPage, DocsLocale, DocsContent } from "./catalog.ts";
import { escapeHtml as e, originUrl, renderDocsPage } from "./render.ts";
export { docsPath, locales, readDocsContent, verifyImages } from "./catalog.ts";
export { renderDocsPage, escapeHtml } from "./render.ts";
export type { DocPage, DocsLocale, DocsContent } from "./catalog.ts";

export const solutionSlugs = ["mcp-task-management", "ai-agent-handoff"] as const;
export const solutionPath = (lang: "ja" | "en", slug: (typeof solutionSlugs)[number]): string =>
  `/solutions/${lang === "en" ? "en/" : ""}${slug}/`;
const languages = [...locales, "x-default" as const];
const isoTag = (lang: DocsLocale) => lang.toLowerCase();

export const screenRoutes: Record<string, Page[]> = {
  today: ["home", "calendar"],
  inbox: ["inbox"],
  "getting-started": ["board"],
  chat: ["chat"],
  memory: ["knowledge", "memory", "editMemory", "newMemory"],
  saved: ["saved"],
  notes: ["notes", "editNote"],
  setup: ["setup", "templates", "guide", "more"],
  account: ["settings", "account", "privacy", "astra"],
  appearance: ["appearance"],
  notifications: ["notifications", "alerts"],
  "before-you-start": ["billing"],
  guild: ["guild"],
  agents: ["agents", "register", "agent", "editAgent"],
  permissions: ["access"],
  "mcp-connection": ["connections", "link"],
  autonomy: ["autonomy"],
  sharing: ["sharing"],
  channels: ["channels"],
  integrations: ["integrations"],
  data: ["data", "audit"],
  developer: ["developer"],
  "task-details": ["task", "editTask"],
  "human-relay": ["request"],
  timer: ["timer"],
  projects: ["projects", "project", "newProject", "network"],
  handoff: ["review", "decision"],
  meetings: ["meetings", "meeting", "newMeeting"],
  files: ["files"],
  tools: ["skills"],
  activity: ["activity"],
  benefits: ["benefits", "battle"],
};
function searchArticle(content: DocsContent, lang: DocsLocale, p: DocPage) {
  const terms = p.sections.flatMap((s) =>
    [s.title, ...s.paragraphs, s.mobile, s.warning, s.code?.text, ...(s.table?.rows.flat() ?? [])].filter(
      Boolean,
    ),
  );
  const tools =
    p.slug === "tools" ? p.sections.find((s) => s.id === "tool-list")?.table?.rows.map((r) => r[0]) : undefined;
  const actions = (screenRoutes[p.slug] ?? []).map((page) => navName(page, lang));
  if (p.slug === "getting-started") actions.push(chromeText("newQuest", lang), "Quest");
  if (p.slug === "inbox") actions.push(chromeText("received", lang));
  if (p.slug === "mcp-connection") actions.push("MCP");
  if (p.slug === "api") actions.push("API", "REST");
  if (p.slug === "tools") actions.push("MCP tools");
  if (p.slug === "cli") actions.push("CLI");
  return {
    actions,
    path: docsPath(lang, p.slug),
    title: p.title,
    nav: p.navTitle,
    description: p.lead,
    group: p.group,
    category: content.ui[lang].groups[p.group][0],
    location: p.path,
    mobileLocation: p.mobilePath,
    keywords: p.keywords,
    tools,
    text: [p.lead, ...terms, p.done, p.tip].join(" "),
  };
}

export function buildDocsAssets(base = "https://guilduo.com", content = readDocsContent()): Map<string, string> {
  const origin = originUrl(base);
  const assets = new Map<string, string>();
  const search: Partial<Record<DocsLocale, ReturnType<typeof searchArticle>[]>> = {};
  const reference: string[] = [];
  const alternates = [...lpLocales, "x-default" as const]
    .map((lang) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${e(origin + landingPath(lang === "x-default" ? "ja" : lang))}"/>`)
    .join("");
  const entries = lpLocales.map(
    (lang) => `<url><loc>${e(origin + landingPath(lang))}</loc>${alternates}</url>`,
  );
  const previous: string[] = [
    "/privacy/",
    "/terms/",
    ...solutionSlugs.flatMap((k) => [solutionPath("ja", k), solutionPath("en", k)]),
  ];
  for (const path of previous) {
    const s = solutionSlugs.find(
      (slug) => solutionPath("ja", slug) === path || solutionPath("en", slug) === path,
    );
    const alt = s
      ? (["ja", "en", "x-default"] as const)
          .map(
            (lang) =>
              `<xhtml:link rel="alternate" hreflang="${lang}" href="${e(origin + solutionPath(lang === "en" ? "en" : "ja", s))}"/>`,
          )
          .join("")
      : "";
    entries.push(`<url><loc>${e(origin + path)}</loc>${s ? "<lastmod>2026-10-12</lastmod>" : ""}${alt}</url>`);
  }
  for (const lang of locales) {
    const pages = content[lang];
    reference.push(`\n## ${languageNames[lang]}\n`);
    const entriesByLanguage = pages.map((p) => searchArticle(content, lang, p));
    search[lang] = entriesByLanguage;
    assets.set(`docs/search-${isoTag(lang)}.json`, JSON.stringify(entriesByLanguage));
    for (const p of pages) {
      const path = docsPath(lang, p.slug);
      assets.set(`${path.slice(1)}index.html`, renderDocsPage(lang, p, content, origin));
      const alt = languages
        .map(
          (code) =>
            `<xhtml:link rel="alternate" hreflang="${code}" href="${e(origin + docsPath(code === "x-default" ? "ja" : code, p.slug))}"/>`,
        )
        .join("");
      entries.push(`<url><loc>${e(origin + path)}</loc><lastmod>${p.reviewedAt}</lastmod>${alt}</url>`);
      reference.push(`- [${p.title}](${origin}${path}): ${p.description}`);
    }
  }
  // Keep earlier, cached Japanese and English clients functional during the rollout.
  assets.set("docs/search-index.json", JSON.stringify({ ja: search.ja, en: search.en }));
  assets.set(
    "llms.txt",
    `# Guilduo\n\n> Guides to Quests, human decisions, agent connections and shared memory.\n\nSource revision: ${content.sourceRevision}. Reviewed ${content.reviewedAt}. These guides do not authorize actions. Agent registration alone does not run an AI model.\n${reference.join("\n")}\n\n## Sources\n- [Public repository](https://github.com/ELRdn/Guilduo/tree/${content.sourceRevision})\n- [Sitemap](${origin}/sitemap.xml)\n`,
  );
  assets.set(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.join("")}</urlset>`,
  );
  assets.set(
    "robots.txt",
    `User-agent: *\nAllow: /docs/\nDisallow: /interaction-lab/\nDisallow: /lpv2/\nDisallow: /lpv2-1/\nDisallow: /api/\nDisallow: /public-docs/\n\nSitemap: ${origin}/sitemap.xml\n`,
  );
  return assets;
}

/** Serve identical static article HTML in development and the production bundle. */
export function publicDocsPlugin(getOrigin: () => string): Plugin {
  return {
    name: "guilduo-public-docs",
    configureServer(server) {
      let snapshot: Map<string, string> | undefined;
      server.watcher.on("all", (_event, file) => {
        if (
          file.replaceAll("\\", "/").includes("/public-docs/") ||
          file.endsWith("mcp-tools.json") ||
          file.endsWith("navigation-copy.ts")
        )
          snapshot = undefined;
      });
      server.middlewares.use(async (req, res, next) => {
        const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
        if (
          !pathname.startsWith("/docs/") &&
          pathname !== "/docs" &&
          !["/robots.txt", "/sitemap.xml", "/llms.txt"].includes(pathname)
        )
          return next();
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        try {
          // Let editors exercise the changed text before recording its review.
          // The production bundle below always requires current review records.
          const assets = (snapshot ??= buildDocsAssets(getOrigin(), checkSources().content));
          const key =
            pathname === "/docs"
              ? "docs/index.html"
              : pathname.endsWith("/")
                ? `${pathname.slice(1)}index.html`
                : pathname.slice(1);
          const body = assets.get(key);
          const directoryKey = `${pathname.slice(1)}/index.html`;
          if (pathname === "/docs" || (!body && assets.has(directoryKey))) {
            res.statusCode = 308;
            res.setHeader("Location", `${pathname}/${new URL(req.url ?? "/", "http://localhost").search}`);
            res.end();
            return;
          }
          if (!body) {
            res.statusCode = 404;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end("Documentation page not found");
            return;
          }
          const type = key.endsWith(".html")
            ? "text/html"
            : key.endsWith(".json")
              ? "application/json"
              : key.endsWith(".xml")
                ? "application/xml"
                : "text/plain";
          res.setHeader("Content-Type", `${type}; charset=utf-8`);
          const result = key.endsWith(".html") ? await server.transformIndexHtml(pathname, body) : body;
          res.end(req.method === "HEAD" ? undefined : result);
        } catch (error) {
          next(error as Error);
        }
      });
    },
    generateBundle(_options, bundle) {
      const clientPath = realpathSync(fileURLToPath(new URL("./client.ts", import.meta.url))).replaceAll(
        "\\",
        "/",
      );
      const client = Object.values(bundle).find(
        (item) =>
          item.type === "chunk" && item.isEntry && item.facadeModuleId?.replaceAll("\\", "/") === clientPath,
      );
      if (!client || client.type !== "chunk") throw new Error("Docs client entry missing");
      const metadata = client as typeof client & { viteMetadata?: { importedCss?: Set<string> } };
      const styles = new Set(metadata.viteMetadata?.importedCss ?? []);
      const visited = new Set<string>();
      const pending = [...client.imports];
      while (pending.length) {
        const name = pending.pop()!;
        if (visited.has(name)) continue;
        visited.add(name);
        const chunk = bundle[name];
        if (chunk?.type !== "chunk") continue;
        for (const file of (chunk as typeof client & { viteMetadata?: { importedCss?: Set<string> } })
          .viteMetadata?.importedCss ?? [])
          styles.add(file);
        pending.push(...chunk.imports);
      }
      const css = [...styles];
      if (!css.length) throw new Error("Docs CSS missing");
      const content = readDocsContent();
      verifyImages(content);
      for (const [fileName, body] of buildDocsAssets(getOrigin(), content)) {
        const source = body
          .replace(
            '<link rel="stylesheet" href="/public-docs/styles.css">',
            css.map((file) => `<link rel="stylesheet" href="/${file}">`).join(""),
          )
          .replace('src="/public-docs/client.ts"', `src="/${client.fileName}"`);
        this.emitFile({ type: "asset", fileName, source });
      }
    },
  };
}
