import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { docsPath } from "../public-docs/catalog.ts";
import {
  ArrowRight, ArrowUp, ArrowUpRight, BookOpen, Check, ChevronDown, Copy, Globe, House,
  Inbox, Mail, Menu, MessagesSquare, Moon, Pause, Play, Plus, Sun, X, ZoomIn, ZoomOut,
} from "lucide";
import { landingPath, languages, locales, views, type Language } from "./locales.ts";

const line = z.string().trim().min(1);
const pair = z.tuple([line, line]);
const view = z.tuple([line, line, line]);
const story = z.tuple([line, line, line, line]);
const choice = z.strictObject({ text: line, reply: line, letter: line, reason: line, outcome: line });
const teamSchema = z.strictObject({
  nav: line, memoryNav: line, cta: line, openDemo: line, headline: pair, scene: line,
  survey: line, proposal: line, legend: line, speakers: z.tuple([pair, pair, pair]),
  choices: z.tuple([choice, choice]), readLetter: line, from: line, keep: line, reset: line,
  noScript: line, fine: line, memoryTitle: pair, memoryBody: line, example: line, edit: line,
  placeholder: line, restore: line, local: line, shareTitle: line, shareBody: line,
  show: line, hide: line, recipientView: line, shareFine: line,
});
const copySchema = z.strictObject({
  title: line, description: line, skip: line, menu: line, close: line, language: line, features: line, uses: line,
  login: line, start: line, demo: line, hero: pair, intro: line, pricing: line, views: z.tuple([view, view, view, view]),
  preview: line, sample: line, useTitle: line, cases: z.tuple([story, story]), connectTitle: line,
  connectText: line, copy: line, copied: line, copyFail: line, guide: line, toolCount: line, faq: line,
  questions: z.tuple([pair, pair, pair]), permissions: line, final: pair, motto: line, privacy: line, terms: line,
  contact: line, back: line, team: teamSchema,
  clients: z.strictObject({ intro: line, show: line, scroll: line, note: line, candidate: line, steps: view }),
  bookshop: z.strictObject({ night: line, day: line, alt: line, failed: line }),
});
type CopyText = z.infer<typeof copySchema>;

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const app = "https://app.guilduo.com/";
const origin = "__GUILDUO_PUBLIC_ORIGIN__";
const glyphs = { ArrowRight, ArrowUp, ArrowUpRight, BookOpen, Check, ChevronDown, Copy, Globe, House,
  Inbox, Mail, Menu, MessagesSquare, Moon, Pause, Play, Plus, Sun, X, ZoomIn, ZoomOut };
function icon(id: keyof typeof glyphs, cls = "") {
  const shapes = glyphs[id].map(([tag, props]) =>
    `<${tag} ${Object.entries(props).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
  return `<svg aria-hidden="true" class="icon${cls ? " " + cls : ""}" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
}
const mark = '<img class="brand-mark" src="/assets/brand/guilduo-mark-gold.svg" width="30" height="40" alt="">';
const paths = ["ai-agent-handoff", "mcp-task-management"];
const layout = ["build", "edit"];
const directory = resolve(import.meta.dirname, "..");
const clientIndex = "https://github.com/ELRdn/Guilduo#ai-clients";

// The first row links to setup guides. The second row explicitly marks unverified candidates.
const clients = [
  [
    ["opencode", "OpenCode", "opencode/", "opencode", "opencode-text"],
    ["openclaw", "OpenClaw", "openclaw/", "openclaw-color", "openclaw-text"],
    ["codex", "Codex", "codex/", "codex-color", "codex-text"],
    ["claudecode", "Claude Code", "claude/", "claudecode-color", "claudecode-text"],
    ["deepseek", "DeepSeek Harness", "dsh/", "deepseek-color"],
  ],
  [
    ["geminicli", "Gemini CLI", clientIndex, "geminicli-color", "geminicli-text"],
    ["githubcopilot", "GitHub Copilot CLI", clientIndex, "githubcopilot"],
    ["muse", "Muse Code", "muse/", "muse-color"],
    ["antigravity", "Google Antigravity", "https://antigravity.google/docs/mcp/", "antigravity-color", "antigravity-text"],
    ["grokbot", "Grok Bot", "grok/", "grokbot", "grokbot-text"],
    ["chatgpt", "ChatGPT", "openai/", "openai"],
  ],
] as const;

function clientStrip(lang: Language, t: CopyText["clients"], docs: string) {
  const symbol = /^(ja|zh|ko)/.test(lang) ? "※" : "*";
  const logo = (name: string, cls: string) =>
    `<img vite-ignore alt="" class="${cls}" src="/assets/lp/clients/${name}.svg" decoding="async">`;
  const rows = clients.map((row, index) => {
    const links = row.map(([key, name, guide, image, word]) => {
      const href = guide.startsWith("https:") ? guide : docs + guide;
      const dest = guide.startsWith("https:") ? "en" : lang;
      const label = name + (index ? " · " + t.candidate : "") + (dest !== lang ? " (EN)" : "");
      return `<a class="client" data-client="${key}" href="${href}" hreflang="${dest}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}">${logo(image, "symbol")}${word ? logo(word, "type") : `<span lang="en">${name}</span>`}${index ? `<sup aria-hidden="true">${symbol}</sup>` : ""}</a>`;
    }).join("\n");
    const notice = index ? `<p class="candidate-note">${symbol} ${t.note}</p>` : "";
    return `<div class="lane">${notice}<div class="train"><div class="batch">${links}</div></div></div>`;
  }).join("\n");
  return `<div class="partners" id="client-list">
<p class="client-intro">${t.intro}</p>
<div class="stream">${rows}</div>
<div class="client-key">
<button type="button" class="list-toggle" aria-controls="client-list" data-show="${t.show}" data-move="${t.scroll}" hidden>${icon("Pause","pause")}${icon("Play","play")}<span>${t.show}</span></button>
</div></div>
<ol class="setup wrap">${t.steps.map(s => `<li>${s}</li>`).join("")}</ol>`;
}

function phrase(lang: Language, parts: [string, string]) {
  return parts.map(p => `<span>${p.replace(/\*([^*]+)\*/, "<em>$1</em>")}</span>`).join(/^(ja|zh)/.test(lang) ? "" : " ");
}

function workshop(lang: Language, t: CopyText["team"]) {
  const [cyan, rei, noa] = t.speakers;
  const message = (role: string, [name, job]: [string, string], text: string) =>
    `<div class="message"><span class="cast ${role}" aria-hidden="true"></span><div><strong>${name}　${job}</strong><p>${text}</p></div></div>`;
  // Localized data lives on the controls. No runtime fetch or extra locale bundle.
  const options = t.choices.map((c, i) =>
    `<button type="button" data-vote="${i}" aria-pressed="false" data-reply="${c.reply}" data-letter="${c.letter}" data-reason="${c.reason}" data-outcome="${c.outcome}" disabled>${c.text}</button>`).join("\n");
  const first = t.choices[0];
  const scene = lang === "ja" ? t.scene.replace("、","、<br>") : t.scene;
  return `<section id="intro" class="workshop" aria-labelledby="team-heading"><div id="experience" class="wrap">
<h2 id="team-heading" class="phrase">${phrase(lang, t.headline)}</h2>
<p class="preface">${scene}</p>
<div class="desk">
${message("noa", noa, t.survey)}
${message("rei", rei, t.proposal)}
<fieldset id="vote"><legend>${t.legend}</legend>
${options}
</fieldset>
<div id="result" role="status" aria-atomic="true"><div hidden>${message("cyan", cyan, "")}</div></div>
<div id="follow" hidden>
<details class="thanks">
<summary>${icon("Mail")}<span>${t.readLetter}</span>${icon("ChevronDown","caret")}</summary>
<figure class="letter"><blockquote id="letter-copy"></blockquote><figcaption>${t.from}</figcaption></figure>
</details>
<a class="btn primary" href="#memory">${t.keep}${icon("ArrowRight")}</a>
<button type="button" class="text reset">${t.reset}</button></div>
<noscript><p>${t.noScript}</p></noscript>
</div>
<p class="fine">${t.fine}</p>
</div></section>
<section id="memory" aria-labelledby="memory-heading"><div class="wrap">
<h2 id="memory-heading" class="phrase">${phrase(lang, t.memoryTitle)}</h2>
<p class="preface">${t.memoryBody}</p>
<div class="folio">
<div class="note-page"><strong>${t.example}</strong><h3 id="decision">${first.text}</h3><p id="why">${first.reason}</p>
<div id="reason-editor" hidden><label for="reason">${t.edit}</label>
<textarea id="reason" rows="3" maxlength="240" autocomplete="off" spellcheck="false" aria-describedby="reason-local" placeholder="${t.placeholder}"></textarea>
<button class="text" type="button" id="restore">${t.restore}</button>
<small id="reason-local">${t.local}</small></div></div>
<div class="sharing"><h3>${t.shareTitle}</h3><p>${t.shareBody}</p>
<button type="button" class="text preview" aria-expanded="false" aria-controls="preview" data-show="${t.show}" data-hide="${t.hide}" hidden><span>${t.show}</span>${icon("ArrowRight")}</button>
<div id="preview">
<strong>${t.recipientView}</strong>
<blockquote><b id="shared-decision">${first.text}</b><span id="shared-reason" dir="auto">${first.reason}</span></blockquote>
<p id="outcome">${first.outcome}</p><small>${t.shareFine}</small>
</div>
</div>
</div>
</div></section>`;
}

export function renderLanding(lang: Language): string {
  const canonical = landingPath(lang);
  const docs = docsPath(lang, "");
  const english = lang !== "ja" && lang !== "en" ? ' <span class="outside" lang="en">(EN)</span>' : "";
  const t = copySchema.parse(JSON.parse(readFileSync(resolve(directory, "lp/copy", lang + ".json"), "utf8"),
    (_k, value: unknown) => typeof value === "string" ? escape(value) : value));
  const wordmark = `<a class="wordmark" href="${canonical}" aria-label="Guilduo">${mark}Guilduo</a>`;
  const join = (style: string, label = t.start) => `<a class="${style}" data-join-cta href="${app}">${label}</a>`;
  const demo = (hero = false) => `<a class="btn ${hero ? "secondary" : "primary"}" data-demo href="${app}?demo=1&amp;lang=${lang}">${hero ? t.team.openDemo : t.demo + icon("ArrowRight")}</a>`;
  const faqLabel = ["en", "de", "es", "fr", "pt-BR"].includes(lang) ? "FAQ" : t.faq;
  const hLinks = `<a href="#intro">${t.team.nav}</a><a href="#memory">${t.team.memoryNav}</a><a href="#features">${t.features}</a><a href="#mcp">MCP</a><a href="#faq">${faqLabel}</a><a href="${docs}">Docs ${icon("ArrowUpRight")}</a>`;
  const alternate = [...locales, "x-default" as const].map(code => `<link rel="alternate" hreflang="${code}" href="${origin}${landingPath(code === "x-default" ? "ja" : code)}">`).join("\n");
  const nav = locales.map(code => `<a href="${landingPath(code)}" lang="${code}" hreflang="${code}"${lang === code ? ' aria-current="page"' : ""}>${languages[code][0]}${lang === code ? icon("Check") : ""}</a>`).join("\n");
  const proof = views.map((id, n) => {
    const [label, title, detail] = t.views[n];
    const src = "/assets/lp/focus/" + lang + "-" + id;
    return `<div data-view="${id}" id="view-${id}" class="view" role="region" aria-labelledby="title-${id}">
<h2 id="title-${id}">${title}</h2>
<p>${detail}</p>
<a class="capture" data-zoom href="${src}.webp" aria-label="${t.preview} · ${label}">
<picture>
<source vite-ignore media="(max-width: 42.5em)" srcset="${src}-phone.webp" width="780" height="1620">
<img vite-ignore src="${src}.webp" width="1700" height="1075" loading="lazy" alt="Guilduo Focus · ${label}">
</picture><span>${icon("ZoomIn")}${t.preview}</span></a>
</div>`;
  }).join("\n");
  const tabIcons = ["House", "Inbox", "MessagesSquare", "BookOpen"] as const;
  const tabs = views.map((id,n) => `<button type="button" id="tab-${id}" role="tab" aria-controls="view-${id}" aria-selected="${n === 0}" tabindex="${n === 0 ? 0 : -1}">${icon(tabIcons[n])}${t.views[n][0]}</button>`).join("\n");
  const examples = t.cases.map(([label, title, detail, link], n) => `<article aria-label="${label}">
<img vite-ignore src="/assets/lp/team/${layout[n]}-flat.webp" width="1120" height="630" loading="lazy" alt="">
<h3>${title}</h3>
<p>${detail}</p>
<a class="text guide" href="/solutions/${lang === "ja" ? "" : "en/"}${paths[n]}/">${link}${english}${icon("ArrowUpRight")}</a>
</article>`).join("\n");
  const questions = t.questions.map(([q,a],i) => `<details${i === 0 ? " open" : ""}>
<summary><span class="q" aria-hidden="true">Q.</span><span>${q}</span>${icon("Plus")}</summary>
<div class="answer"><p>${a}</p>${i === 2 ? `<a class="text guide" href="${docs}sharing/">${t.permissions}${icon("ArrowUpRight")}</a>` : ""}</div>
</details>`).join("\n");
  const intro = lang === "ja" ? t.intro.split(/(?<=、)/).map(part => `<span>${part}</span>`).join("") : t.intro;
  return `<!doctype html>
<!-- Generated from lp/render.ts and lp/copy/${lang}.json via node --import tsx tools/generate-lp.mts -->
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ffffff">
<meta name="guilduo:canonical-path" content="${canonical}">
<title>${t.title}</title>
<meta name="description" content="${t.description}">
<link rel="canonical" href="${origin}${canonical}">
${alternate}
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${origin}${canonical}">
<meta property="og:locale" content="${languages[lang][1]}">
${locales.filter(code => code !== lang).map(code => `<meta property="og:locale:alternate" content="${languages[code][1]}">`).join("\n")}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Guilduo">
<meta property="og:image" content="${origin}/assets/brand/og-guilduo.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:url" content="${origin}${canonical}">
<meta name="twitter:image" content="${origin}/assets/brand/og-guilduo.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/apple-touch-icon-180.png">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/icons/favicon-32.png">
<link rel="icon" type="image/png" sizes="48x48" href="/assets/icons/favicon-48.png">
${/^(zh|ko)/.test(lang) ? "" : '<link rel="preload" href="/lp/fonts/display.woff2" as="font" type="font/woff2" crossorigin>'}
<link rel="stylesheet" href="/lp/styles.css">
</head>
<body id="top">
<a class="skip-link" href="#main">${t.skip}</a>
<header class="site-nav"><div class="head wrap">
${wordmark}
<nav class="desktop" aria-label="${t.menu}">${hLinks}</nav>
<div class="tools">
<details class="lang-switch">
<summary aria-label="${t.language} · ${languages[lang][0]}">${icon("Globe")}<span>${languages[lang][0]}</span>${icon("ChevronDown")}</summary>
<div class="popover">${nav}</div>
</details>
${join("login",t.login)}${join("btn gold")}
<details class="mobile-menu">
<summary aria-label="${t.menu}">${icon("Menu")}</summary>
<nav class="popover" aria-label="${t.menu}">${hLinks}${join("signin",t.login)}${join("signup")}</nav>
</details></div></div>
</header>
<main id="main">
<section class="hero wrap" aria-labelledby="hero-title">
<div class="copy">
<h1 id="hero-title">${phrase(lang,t.hero)}</h1>
<p>${intro}</p>
<div class="hero-actions"><a class="btn primary" href="#intro">${t.team.cta}${icon("ArrowRight")}</a>${demo(true)}</div>
</div>
<div class="lead-visual"><img vite-ignore fetchpriority="high" src="/assets/lp/team/relay.webp" width="2021" height="778" alt=""></div>
</section>
${workshop(lang,t.team)}
<section id="features" aria-label="${t.features}">
<div class="wrap tour">
<div class="tabs" role="tablist" aria-label="${t.features}" hidden>
${tabs}
</div>
${proof}
<p class="caption">${t.sample}</p>
${demo()}
</div></section>
<dialog class="viewer" aria-label="${t.preview}">
<div class="viewer-bar">
<button type="button" data-enlarge aria-label="${t.preview}" aria-pressed="false">${icon("ZoomIn","up")}${icon("ZoomOut","down")}</button>
<button type="button" data-close autofocus>${t.close}${icon("X")}</button>
</div>
<div class="viewer-scroll" tabindex="0"></div>
</dialog>
<section id="solutions" class="wrap" aria-labelledby="solutions-title">
<h2 id="solutions-title">${t.useTitle}</h2>
<div class="examples" id="guild">${examples}</div>
</section>
<section id="mcp" aria-labelledby="linkTitle">
<h2 class="wrap" id="linkTitle">${t.connectTitle}</h2>
${clientStrip(lang,t.clients,docs)}
<div class="wrap connection">
<div><p>${t.connectText}</p>
<a class="text guide" href="${docs}mcp-connection/">${t.guide}${icon("ArrowUpRight")}</a>
</div>
<div class="endpoint">
<div class="copy-row">
<code tabindex="0">https://mcp.guilduo.com/mcp</code>
<button type="button" data-copy hidden aria-label="${t.copy}" title="${t.copy}">${icon("Copy")}</button>
</div>
<span role="status" data-success="${t.copied}" data-error="${t.copyFail}"></span>
<div class="support"><a href="${docs}tools/"><span data-tool-count>__GUILDUO_MCP_COUNT__</span> ${t.toolCount}${icon("ArrowUpRight")}</a></div>
</div></div>
</section>
<section id="faq" class="wrap faq" aria-labelledby="faq-title">
<h2 id="faq-title">${t.faq}</h2>
<div class="questions">${questions}</div>
</section>
<section id="start" class="wrap" aria-labelledby="final-title">
<h2 id="final-title" class="phrase">${phrase(lang,t.final)}</h2>
<p>${t.motto}</p>
<div class="hero-actions">${demo()}${join("btn secondary")}</div>
<small class="price-note">${t.pricing}</small>
<div class="closing-art"><img vite-ignore src="/assets/lp/team/book-flat.webp" alt="" width="1855" height="848" loading="lazy"></div>
</section>
<div id="bookshop" class="storefront is-night" data-day-src="/assets/lp/team/street-flat.webp">
<img vite-ignore src="/assets/lp/team/pixel.webp" width="2061" height="763" alt="${t.bookshop.alt}" class="night" loading="lazy">
<span class="scene-status" role="status" data-failed="${t.bookshop.failed}"></span>
<button class="toggle" type="button" data-night="${t.bookshop.night}" data-day="${t.bookshop.day}" hidden>${icon("Sun","sun")}${icon("Moon","moon")}<span>${t.bookshop.day}</span></button>
</div>
</main>
<footer class="site-footer"><div class="wrap links">
<div class="foot-top">
${wordmark}
<div><strong>Guilduo</strong><a href="#features">${t.features}</a><a href="#solutions">${t.uses}</a><a href="#faq">${t.faq}</a></div>
<div><strong>MCP</strong><a href="${docs}mcp-connection/">${t.guide}</a><a href="${docs}tools/">${t.toolCount}</a><a href="${docs}sharing/">${t.permissions}</a></div>
<div><strong>${t.contact}</strong><a href="${docs}">Docs</a><a href="https://github.com/ELRdn/Guilduo">GitHub</a><a href="mailto:el2radon2official@gmail.com">${t.contact}</a></div>
</div>
<div class="legal"><small>© 2026 Guilduo · AGPL-3.0-only</small><a href="/terms/">${t.terms}</a><a href="/privacy/">${t.privacy}</a>
<a class="back" href="#top" aria-label="${t.back}">${icon("ArrowUp")}</a></div>
</div></footer>
<script type="module" src="/lp/main.ts"></script>
</body>
</html>
`;
}
