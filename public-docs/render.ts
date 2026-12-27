import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BookmarkPlus,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  ClipboardCheck,
  CodeXml,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Expand,
  Globe,
  Inbox,
  Info,
  Languages,
  Link,
  ListChecks,
  Menu,
  MessagesSquare,
  Monitor,
  Moon,
  PanelRight,
  Play,
  Plug,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  SquarePen,
  Sun,
  X,
} from "lucide";
import { docsPath, groups, languageNames, locales, read, shotPath } from "./catalog.ts";
import type { DocPage, DocsContent, DocsLocale, Group, Section, Strings } from "./catalog.ts";

export const escapeHtml = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const e = escapeHtml;
const serialized = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");
const icons = {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BookmarkPlus,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  ClipboardCheck,
  CodeXml,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Expand,
  Globe,
  Inbox,
  Info,
  Languages,
  Link,
  ListChecks,
  Menu,
  MessagesSquare,
  Monitor,
  Moon,
  PanelRight,
  Play,
  Plug,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  SquarePen,
  Sun,
  X,
};
type Glyph = keyof typeof icons;
const glyphs: Record<Group, Glyph> = {
  start: "Compass",
  work: "ListChecks",
  review: "Inbox",
  team: "MessagesSquare",
  memory: "BookOpen",
  "agents-group": "Bot",
  prefs: "Settings2",
  help: "CircleHelp",
  dev: "CodeXml",
};
const glyphByPage: Record<string, Glyph> = {
  "getting-started": "SquarePen",
  "human-relay": "ClipboardCheck",
  "mcp-connection": "Plug",
  "chat-memory": "BookmarkPlus",
  sharing: "ShieldCheck",
  appearance: "Languages",
  agents: "Bot",
  inbox: "Inbox",
};
const art = read("./guide.svg");
function icon(n: Glyph, size = 18): string {
  const svg = icons[n]
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${e(String(v))}"`)
          .join(" ")}/>`,
    )
    .join("");
  return `<svg aria-hidden="true" class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>`;
}
function label(s: string): string {
  return e(s).replace(
    /「([^」]{1,54})」|“([^”]{1,70})”|«([^»]{1,68})»|‘([^’]{1,65})’|„([^“]{1,70})“/g,
    (match) => `<strong>${match}</strong>`,
  );
}
const button = (action: string, title: string, glyph: Glyph, extra = "", size = 18) =>
  `<button type="button" data-action="${action}" aria-label="${e(title)}" title="${e(title)}" ${extra}>${icon(glyph, size)}</button>`;
export function originUrl(origin: string) {
  const url = new URL(origin);
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Docs origin must be an http(s) origin");
  return url.origin;
}
function meta(lang: DocsLocale, p: DocPage, content: DocsContent, origin: string) {
  const canonical = origin + docsPath(lang, p.slug),
    home = origin + docsPath(lang, ""),
    title = `${p.title} | Guilduo Docs`;
  const review = p.reviewedAt ?? content.reviewedAt;
  const crumbs = [
    { name: "Guilduo", item: origin + "/" },
    { name: "Guilduo Docs", item: home },
    ...(p.slug ? [{ name: p.title, item: canonical }] : []),
  ];
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((v, i) => ({ "@type": "ListItem", position: i + 1, ...v })),
      },
      {
        "@type": "TechArticle",
        headline: p.title,
        description: p.description,
        inLanguage: lang,
        url: canonical,
        mainEntityOfPage: canonical,
        author: { "@type": "Organization", name: "Guilduo", url: origin + "/" },
        publisher: { "@type": "Organization", name: "Guilduo", url: origin + "/" },
        dateModified: review,
        isAccessibleForFree: true,
        isPartOf: { "@type": "WebSite", name: "Guilduo Docs", url: home },
        citation: p.sources.map((src) => sourceUrl(content, p, src.path)),
      },
      ...(p.slug === "faq"
        ? [
            {
              "@type": "FAQPage",
              inLanguage: lang,
              mainEntity: p.sections.map((s) => ({
                "@type": "Question",
                name: s.title,
                acceptedAnswer: { "@type": "Answer", text: s.paragraphs.join("\n\n") },
              })),
            },
          ]
        : []),
    ],
  };
  return `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title><meta name="description" content="${e(p.description)}"><link rel="canonical" href="${e(canonical)}">
${[...locales, "x-default" as const].map((code) => `<link rel="alternate" hreflang="${code}" href="${e(origin + docsPath(code === "x-default" ? "ja" : code, p.slug))}">`).join("")}
<meta property="og:site_name" content="Guilduo"><meta property="og:type" content="article"><meta property="og:url" content="${e(canonical)}">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(p.description)}"><meta property="og:image" content="${e(origin)}/assets/brand/og-guilduo.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${e(title)}"><meta name="twitter:description" content="${e(p.description)}"><meta name="twitter:image" content="${e(origin)}/assets/brand/og-guilduo.png">
<link rel="icon" href="/assets/icons/favicon-32.png" type="image/png"><link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon-180.png">
<link rel="sitemap" href="/sitemap.xml" type="application/xml"><link rel="stylesheet" href="/public-docs/styles.css">
<script>try{const t=localStorage.getItem("guilduo-docs-theme");document.documentElement.dataset.theme=(t==="light"||t==="system"&&matchMedia("(prefers-color-scheme: light)").matches)?"light":"dark"}catch{}</script>
<script type="application/ld+json">${serialized(data)}</script><script type="module" src="/public-docs/client.ts"></script>`;
}
const sourceUrl = (c: DocsContent, p: DocPage, path: string) =>
  `https://github.com/ELRdn/Guilduo/blob/${p.sourceRevision ?? c.sourceRevision}/${path}`;
function localizedLink(lang: DocsLocale, page: string, content: string, cl = "") {
  return `<a class="${cl}" href="${docsPath(lang, page)}">${content}</a>`;
}
function header(lang: DocsLocale, p: DocPage, u: Strings) {
  const home = docsPath(lang, "");
  const app = lang === "ja" ? "https://app.guilduo.com/" : `https://app.guilduo.com/?lang=${lang}`;
  return `<a class="doc-skip" href="#main">${e(u.skip)}</a><header class="top"><div class="topInside">
 ${p.slug ? `<a class="small-menu square" href="#directory" aria-label="${e(u.menu)}">${icon("Menu", 20)}</a>` : ""}
 <a class="brand" href="${home}"><img alt="" src="/assets/brand/guilduo-mark-gold.svg" width="30" height="40"><span>Guilduo</span><em>Docs</em></a>
 <nav class="global" aria-label="${e(u.mainNav)}"><a href="${home}" ${!p.slug ? 'aria-current="page"' : ""}>${e(u.guides)}</a>
 <a href="${home}#directory">${e(u.all)}</a><a href="${home}#group-dev">${e(u.groups.dev[0])}</a></nav>
 <div class="fill"></div>
 ${p.slug ? button("open-search", u.search, "Search", 'class="narrow-find square js" aria-expanded="false" aria-controls="finder"') : ""}
 <details class="langs pop"><summary aria-label="${e(u.language)} · ${e(languageNames[lang])}" title="${e(u.language)}">${icon("Globe", 17)}<span>${e(languageNames[lang])}</span>${icon("ChevronDown", 13)}</summary>
 <nav class="popover" aria-label="${e(u.language)}">${locales.map((code) => `<a data-language-switch href="${docsPath(code, p.slug)}" lang="${code}" hreflang="${code}" ${code === lang ? 'aria-current="page"' : ""}>${e(languageNames[code])}${code === lang ? icon("Check", 15) : ""}</a>`).join("")}</nav></details>
 <details class="tones pop js"><summary class="square" aria-label="${e(u.theme)}" title="${e(u.theme)}">${icon("Moon")}${icon("Sun")}</summary>
 <div class="popover">${(["light", "dark", "system"] as const).map((k, i) => `<button data-tone="${k}" type="button">${icon((["Sun", "Moon", "Monitor"] as const)[i], 16)}${e(u[k])}${icon("Check", 16)}</button>`).join("")}</div></details>
 <a class="openapp" href="${app}" target="_blank" rel="noopener noreferrer">${e(u.open)}${icon("ArrowUpRight", 15)}</a></div></header>`;
}
function search(u: Strings, hero = false) {
  return `<div id="finder" class="searchPanel js${hero ? " heroSearch" : ""}" ${hero ? "" : "hidden"}>
 ${hero ? "" : `<div class="resultHead"><button data-action="to-tree">${icon("ArrowLeft", 15)}${e(u.index)}</button>${button("close-search", u.close, "X", 'class="square"')}</div>`}
 <div class="searchbox">${icon("Search", hero ? 22 : 17)}<input type="search" id="docs-search" maxlength="100" aria-label="${e(u.search)}" placeholder="${e(hero ? u.placeholder : u.search)}" spellcheck="false" autocomplete="off" aria-controls="docs-search-results"><kbd>/</kbd>${button("clear", u.clear, "X", 'hidden class="square"', 16)}</div>
 <div class="matches" ${hero ? "hidden" : ""}><div class="filters"><select id="scope" aria-label="${e(u.filter)}"><option value="">${e(u.any)}</option>${groups.map((g) => `<option value="${g}">${e(u.groups[g][0])}</option>`).join("")}</select><span role="status" id="docs-search-status"></span></div>
 <div class="hitScroll" id="docs-search-results"></div></div></div>`;
}
function tree(lang: DocsLocale, p: DocPage, pages: DocPage[], u: Strings, home = false) {
  return groups
    .map(
      (
        g,
      ) => `<details class="topic-group" id="group-${g}" ${p.group === g || home ? "open" : ""}><summary>${icon(glyphs[g], 16)}<span class="fill">${e(u.groups[g][0])}</span>${icon("ChevronDown", 14)}</summary>
 ${pages
   .filter((v) => v.group === g)
   .map(
     (v) =>
       `<a href="${docsPath(lang, v.slug)}" ${v.slug === p.slug ? 'aria-current="page"' : ""}>${e(v.navTitle)}</a>`,
   )
   .join("")}</details>`,
    )
    .join("");
}
function intro(lang: DocsLocale, p: DocPage, pages: DocPage[], u: Strings) {
  const article = (slug: string) => pages.find((v) => v.slug === slug)!;
  const starter = ["getting-started", "agents", "mcp-connection"];
  return `<div class="band"><div class="limit landing"><div class="welcome">
 <h1>${e(p.title)}</h1><p>${e(u.intro)}</p>${search(u, true)}
 <div class="hot js"><span>${e(u.suggestions)}</span>${u.samples.map((s) => `<button type="button" data-query="${e(s)}">${e(s)}</button>`).join("")}</div></div>${art}</div></div>
 <div class="limit contents"><div class="begin"><section>
 <div class="pair"><h2>${e(u.start)}</h2>${localizedLink(lang, "demo", icon("Play", 14) + e(u.tryDemo), "plain")}</div>
 ${starter.map((s, i) => localizedLink(lang, s, `<span class="accentIcon">${icon(glyphByPage[s], 21)}</span><span class="fill"><b>${e(u.starters[i][0])}</b><small>${e(u.starters[i][1])}</small></span>${icon("ArrowRight", 19)}`, "beginLink")).join("")}</section>
 <section class="familiar"><h2>${e(u.frequent)}</h2>${["inbox", "human-relay", "chat-memory", "sharing", "appearance"].map((s) => localizedLink(lang, s, icon(glyphByPage[s]) + `<span class="fill">${e(article(s).title)}</span>` + icon("ChevronRight", 15), "lineLink")).join("")}</section></div>
 <section class="topics"><div class="pair"><h2>${e(u.topics)}</h2><a class="plain" href="#directory">${e(u.all)}${icon("ArrowRight", 15)}</a></div>
 <div class="topicgrid">${groups
   .slice(1)
   .map(
     (g) =>
       `<a class="topic" href="#group-${g}">${icon(glyphs[g], 20)}<span class="fill"><b>${e(u.groups[g][0])}</b><small>${e(u.groups[g][1])}</small></span>${icon("ChevronRight", 16)}</a>`,
   )
   .join("")}</div></section>
 <nav class="allTopics" id="directory" aria-label="${e(u.all)}"><h2>${e(u.all)}</h2><div>${tree(lang, p, pages, u, true)}</div></nav></div>`;
}

function screenshot(lang: DocsLocale, s: Section, u: Strings, first: boolean) {
  const f = s.figure!;
  const frames = f.frames.map((a, i) => [shotPath(lang, f.name, i, a), a[0], a[1], a[3], a[4]]);
  const src = String(frames[0][0]);
  const phone = String(frames[2][0]);
  return `<details class="example" name="examples"${first ? " open" : ""}><summary>${icon("PanelRight", 15)}<span>${e(u.showExample)}</span><span>${e(u.closeExample)}</span>${icon("ChevronDown", 14)}</summary>
 <figure class="doc-figure" data-example="${s.id}">
 <a class="capture" href="${src}" data-frames="${e(JSON.stringify(frames))}" aria-label="${e(u.expand)} · ${e(s.title)}">
 <picture><source media="(max-width:800px)" srcset="${phone}"><img width="1440" height="900" loading="lazy" decoding="async" src="${src}" alt="${e(s.title)}"></picture>
 <span aria-hidden="true" class="magnify">${icon("Expand", 16)}</span></a>
 <figcaption>${icon("Info", 13)}${e(u.sample)}</figcaption></figure></details>`;
}
function renderCode(s: Section, u: Strings) {
  if (!s.code) return "";
  const text = s.code.text;
  const commands = !text.startsWith("{") && text.includes("\n");
  const controls = commands
    ? text
        .split("\n")
        .map((line, i) =>
          line.trim()
            ? `<button type="button" class="js" data-copy data-line="${i}" title="${e(line)}">${icon("Copy", 13)}${e(u.copy)} ${i + 1}</button>`
            : "",
        )
        .join("")
    : `<button type="button" class="js" data-copy>${icon("Copy", 14)}${e(u.copy)}</button>`;
  return `<div class="doc-code">${controls}<pre tabindex="0" aria-label="${e(s.title)}"><code><!--email_off-->${e(text)}<!--/email_off--></code></pre></div>`;
}
function renderTable(s: Section, u: Strings) {
  if (!s.table) return "";
  const tool = s.id === "tool-list";
  return `${tool ? `<label class="tool-search js">${e(u.toolFind)}<input type="search" id="tool-find" autocomplete="off" maxlength="100" spellcheck="false"><span role="status"></span></label>` : ""}
 <div class="doc-table" role="region" aria-label="${e(s.title)}" tabindex="0"><table><thead><tr>${s.table.headers.map((h) => `<th scope="col">${e(h)}</th>`).join("")}</tr></thead>
 <tbody>${s.table.rows.map((row) => `<tr${tool ? ` id="tool-${e(row[0])}"` : ""}>${row.map((val, i) => (i ? `<td>${e(val)}</td>` : `<th scope="row">${e(val)}</th>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function sectionHtml(
  lang: DocsLocale,
  s: Section,
  idx: number,
  first: boolean,
  u: Strings,
  pages: DocPage[],
  numbered: boolean,
) {
  const reference = s.link ? pages.find((x) => x.slug === (s.link === "index" ? "" : s.link)) : undefined;
  const mark = numbered ? `<span aria-hidden="true" class="number">${idx + 1}</span>` : "";
  const titleTag = `<h2>${s.figure ? `<button class="linkStep" type="button" data-pick="${s.id}">${e(s.title)}${icon("PanelRight", 14)}</button>` : ""}<span>${e(s.title)}</span><a class="anchor" href="#${s.id}" aria-label="${e(s.title)}">${icon("Link", 15)}</a></h2>`;
  const langBody = `${s.paragraphs.map((text) => `<p${s.mobile ? ' class="desktop-text"' : ""}>${label(text)}</p>`).join("")}${s.mobile ? `<p class="phone-text">${label(s.mobile)}</p>` : ""}`;
  return `<section class="doc-section" id="${s.id}">${mark}<div class="fill">${titleTag}
 ${s.warning ? `<p class="warning">${icon("Info", 17)}<span>${label(s.warning)}</span></p>` : ""}${langBody}
 ${s.steps ? `<ol>${s.steps.map((v) => `<li>${e(v)}</li>`).join("")}</ol>` : ""}
 ${s.bullets ? `<ul>${s.bullets.map((v) => `<li>${e(v)}</li>`).join("")}</ul>` : ""}
 ${renderCode(s, u)}
 ${renderTable(s, u)}
 ${s.figure ? screenshot(lang, s, u, first) : ""}
 ${reference ? localizedLink(lang, reference.slug, e(reference.title) + icon("ArrowRight", 14), "inline-link") : ""}
 </div></section>`;
}
function aside(p: DocPage, u: Strings) {
  const shown = p.sections.filter((s) => s.figure);
  const toc = `<nav class="toc" aria-label="${e(u.toc)}"><b>${e(u.toc)}</b>${p.sections.map((s) => `<a href="#${s.id}" data-ref="${s.id}">${e(s.title)}</a>`).join("")}<a href="#outcome">${e(u.outcome)}</a><a href="#related">${e(u.more)}</a></nav>`;
  return `<aside class="guide" aria-label="${e(u.toc)}">${toc}
 ${
   shown.length
     ? `<div class="rightGuide js"><div class="guideTitle"><b>${e(u.examples)}</b><span id="position"></span>
 ${button("prev", u.prevExample, "ChevronLeft", 'class="square"') + button("next", u.nextExample, "ChevronRight", 'class="square"')}</div>
 <div id="example-holder"></div><nav class="stepLinks" aria-label="${e(u.onPage)}">
 ${p.sections.map((s, i) => `<a href="#${s.id}" data-ref="${s.id}"><span>${i + 1}</span>${e(s.title)}</a>`).join("")}</nav>
 <div class="subJumps"><a href="#outcome">${e(u.outcome)}</a><a href="#related">${e(u.more)}</a></div></div>`
     : ""
 }</aside>`;
}
function article(lang: DocsLocale, p: DocPage, c: DocsContent) {
  const pages = c[lang],
    u = c.ui[lang],
    n = pages.indexOf(p),
    root = docsPath(lang, ""),
    home = !p.slug;
  const first = p.sections.findIndex((s) => s.figure);
  const illustrated = first !== -1;
  const modes = illustrated || p.sections.some((s) => s.mobile) || (p.mobilePath && p.path !== p.mobilePath);
  const demo = [
    "demo",
    "getting-started",
    "inbox",
    "human-relay",
    "chat",
    "agents",
    "today",
    "memory",
    "task-views",
    "appearance",
  ].includes(p.slug);
  const demoLink = demo
    ? `<a class="demo" href="https://app.guilduo.com/?demo=1&amp;lang=${lang}" target="_blank" rel="noopener noreferrer">${e(u.demo)}${icon("ArrowUpRight", 15)}</a>`
    : "";
  const rendered = p.sections
    .map((s, i) => sectionHtml(lang, s, i, i === first, u, pages, p.slug !== "faq" && !home))
    .join("");
  const jump = (dir: number) => {
    const v = pages[n + dir];
    if (!v) return "";
    return `<a rel="${dir < 0 ? "prev" : "next"}" href="${docsPath(lang, v.slug)}"><small>${dir < 0 ? icon("ArrowLeft", 13) + e(u.prev) : e(u.next) + icon("ArrowRight", 13)}</small>${e(v.navTitle)}</a>`;
  };
  return `<article class="article">
 ${
   home
     ? `<p class="lead">${e(p.lead)}</p>`
     : `<a class="mobileReturn" href="#finder" hidden>${icon("ArrowLeft", 16)}<span></span></a>
 <nav class="crumbs" aria-label="${e(u.breadcrumb)}"><a href="${root}">${e(u.guides)}</a>${icon("ChevronRight", 13)}<a href="${root}#group-${p.group}">${e(u.groups[p.group][0])}</a></nav>
 <h1>${e(p.title)}</h1><p class="lead">${label(p.lead)}</p>
 <div class="readingTools">
 ${modes ? `<div class="devices js" role="group" aria-label="${e(u.device)}"><button data-device="pc">${icon("Monitor", 16)}${e(u.pc)}</button><button data-device="phone">${icon("Smartphone", 15)}${e(u.phone)}</button></div>` : ""}
 <span class="place">${p.mobilePath && p.mobilePath !== p.path ? `<span class="desktop-text">${e(p.path)}</span><span class="phone-text">${e(p.mobilePath)}</span>` : e(p.path)}</span>
 ${illustrated ? `<button class="toggleExamples js" type="button" data-action="examples" aria-pressed="true">${icon("EyeOff", 15)}${icon("Eye", 15)}<span>${e(u.hideExamples)}</span></button>` : ""}
 ${demoLink}</div>
 <details class="local-toc"><summary>${e(u.toc)}${icon("ChevronDown", 14)}</summary>${p.sections.map((s) => `<a href="#${s.id}">${e(s.title)}</a>`).join("")}</details>`
 }
 <div class="steps">${rendered}</div>
 <section class="outcome" id="outcome"><h2>${icon("CircleCheck", 19)}${e(u.outcome)}</h2><p><strong>${label(p.done)}</strong></p><p>${label(p.tip)}</p></section>
 ${demoLink}<nav id="related" class="related" aria-label="${e(u.more)}"><h2>${e(u.more)}</h2>
 ${p.related
   .map((k) => pages.find((r) => r.slug === k))
   .map((r) => (r ? localizedLink(lang, r.slug, e(r.title) + icon("ArrowRight", 15), "lineLink") : ""))
   .join("")}</nav>
 <div class="sources"><p>${e(u.date)} <time datetime="${p.reviewedAt}">${e(p.reviewedAt)}</time></p>
 <details><summary>${e(u.source)} · ${e((p.sourceRevision ?? c.sourceRevision).slice(0, 7))}${icon("ChevronDown", 13)}</summary>
 ${p.sources.map((src) => `<a href="${e(sourceUrl(c, p, src.path))}">${e(src.label)}${icon("ArrowUpRight", 13)}</a>`).join("")}</details></div>
 ${home ? "" : `<nav class="neighbors">${jump(-1) + jump(1)}</nav>`}
 </article>`;
}
export function renderDocsPage(
  lang: DocsLocale,
  p: DocPage,
  c: DocsContent,
  base = "https://guilduo.com",
): string {
  const u = c.ui[lang],
    pages = c[lang],
    origin = originUrl(base);
  const text = serialized(Object.fromEntries(Object.entries(u).filter(([, value]) => typeof value === "string")));
  const reader = `<div class="readerA${p.sections.some((s) => s.figure) ? " illustrated" : ""}"><div class="leftRail">
 <details class="directory doc-nav" id="directory" open><summary>${icon("Menu", 16)}${e(u.all)}${icon("ChevronDown", 15)}</summary>
 <nav class="tree" aria-label="${e(u.all)}">
 <button class="railSearch js" data-action="open-search" aria-expanded="false" aria-controls="finder">${icon("Search", 16)}<span class="fill">${e(u.search)}</span><kbd>/</kbd></button>
 ${tree(lang, p, pages, u)}</nav></details>${search(u)}</div>
 <main id="main" class="doc-main" tabindex="-1">${article(lang, p, c)}</main>${aside(p, u)}</div>`;
  return `<!doctype html><html lang="${lang}" data-theme="dark"><head>${meta(lang, p, c, origin)}</head><body>
 ${header(lang, p, u)}
 ${p.slug ? reader : `<main id="main" class="doc-main" tabindex="-1" data-home>${intro(lang, p, pages, u)}${article(lang, p, c)}</main>`}
 <footer class="doc-footer"><a href="/">Guilduo</a><a href="https://app.guilduo.com/" rel="noopener noreferrer">${e(u.open)}${icon("ArrowUpRight", 14)}</a><a href="/privacy/">${e(u.privacy)}</a><a href="/terms/">${e(u.terms)}</a><a href="https://github.com/ELRdn/Guilduo/issues">${e(u.issues)}${icon("ArrowUpRight", 14)}</a></footer>
 <dialog class="doc-zoom" aria-label="${e(u.expand)}"><form method="dialog"><button autofocus>${icon("X", 16)}${e(u.close)}</button></form><img alt=""></dialog>
 <div class="feedback" id="docs-copy-status" role="status" aria-live="polite"></div><script type="application/json" id="docs-strings">${text}</script></body></html>`;
}
