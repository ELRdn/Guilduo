import { readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
import { navName, chromeText, type Page } from "../interaction-lab/focus/navigation-copy.ts";

export const locales = ["ja", "en", "es", "pt-BR", "fr", "de", "ko", "zh-Hans", "zh-Hant", "ru"] as const;
export type DocsLocale = (typeof locales)[number];
export const languageNames: Record<DocsLocale, string> = {
  ja: "日本語",
  en: "English",
  es: "Español",
  "pt-BR": "Português (Brasil)",
  fr: "Français",
  de: "Deutsch",
  ko: "한국어",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  ru: "Русский",
};
export const groups = [
  "start",
  "work",
  "review",
  "team",
  "memory",
  "agents-group",
  "prefs",
  "help",
  "dev",
] as const;
export type Group = (typeof groups)[number];
export const docsPath = (locale: DocsLocale, slug: string): string =>
  `/docs/${locale === "ja" ? "" : locale.toLowerCase() + "/"}${slug ? slug + "/" : ""}`;
export const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const data = (file: string): unknown => JSON.parse(read(file));
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("base64url");
// Object key order and platform line endings are not editorial changes.
export const fingerprint = (value: unknown) =>
  hash(
    JSON.stringify(value, (_key, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : v,
    ),
  );
const word = z.string().trim().min(1);
const key = z.string().regex(/^[a-z][a-z0-9-]*$/);
const date = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const source = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/)
  .refine((s) => !s.split("/").some((v) => v.startsWith(".")));
const sectionSpec = z
  .object({
    id: key,
    code: word.optional(),
    figure: key.optional(),
    link: key.optional(),
  })
  .strict();
const catalogSchema = z
  .object({
    sourceRevision: z.string().regex(/^[a-f0-9]{40}$/),
    articles: z
      .array(
        z
          .object({
            key,
            group: z.enum(groups),
            reviewedAt: date,
            sources: z.array(source).min(1),
            related: z.array(key).min(1),
            sections: z.array(sectionSpec).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
const articleSchema = z
  .object({
    title: word,
    nav: word,
    lead: word,
    path: word,
    keywords: z.array(word).min(1),
    sections: z.record(
      key,
      z.object({ title: word, body: word, mobile: word.optional(), warning: word.optional() }).strict(),
    ),
    done: word,
    tip: word,
  })
  .strict();
const localeSchema = z
  .object({
    ui: z.record(z.string(), z.unknown()),
    articles: z.record(key, articleSchema),
  })
  .strict();
export type Strings = Record<string, string> & {
  groups: Record<Group, [string, string]>;
  starters: [string, string][];
  samples: string[];
};
const pixel = z.number().int().positive();
const coordinate = z.tuple([pixel, pixel, z.string().regex(/^[\w-]{43}$/), pixel, pixel]);
const screenshots = z.record(z.string(), z.record(key, z.array(coordinate).length(4)));
export type Capture = z.infer<typeof coordinate>;
export function shotPath(lang: DocsLocale, id: string, variant: number, item: Capture) {
  return `/assets/docs/focus/${lang}/${id}-${variant < 2 ? "pc" : "phone"}-${variant % 2 ? "light" : "dark"}-${item[2].slice(0, 12)}.webp`;
}
export interface Section {
  id: string;
  title: string;
  paragraphs: string[];
  mobile?: string;
  warning?: string;
  link?: string;
  figure?: { name: string; caption: string; frames: Capture[] };
  code?: { language: string; text: string };
  table?: { headers: string[]; rows: string[][] };
  steps?: string[];
  bullets?: string[];
}
export interface DocPage {
  slug: string;
  group: Group;
  reviewedAt: string;
  sourceRevision?: string;
  title: string;
  navTitle: string;
  lead: string;
  description: string;
  path: string;
  mobilePath?: string;
  keywords: string[];
  sections: Section[];
  related: string[];
  sources: { path: string; label: string }[];
  done: string;
  tip: string;
}
export type DocsContent = Record<DocsLocale, DocPage[]> & {
  sourceRevision: string;
  reviewedAt: string;
  ui: Record<DocsLocale, Strings>;
};
type Review = Record<string, Record<string, string>>;
function insist(value: unknown, reason: string): asserts value {
  if (!value) throw new Error("Docs: " + reason);
}
function shape(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(shape);
  if (x && typeof x === "object")
    return Object.fromEntries(
      Object.entries(x)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, shape(v)]),
    );
  if (typeof x === "string" && x.trim()) return x.match(/\{[a-z]+\}/g)?.sort() ?? "string";
  throw new Error("Missing UI translation");
}
const comparable = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s.,，。!?！？、«»「」“”]/gu, "");
const fields = (obj: object) => Object.keys(obj).sort().join(" ");
const asSlug = (s: string) => (s === "index" ? "" : s);

// The phone dock has five entries. The remaining destinations are in More
// or in its Settings screen. Use the labels the visitor will actually see.
const mobileRoutes: Record<string, Page[]> = {
  "before-you-start": ["more", "settings", "billing"],
  setup: ["more", "setup"],
  projects: ["more", "projects"],
  activity: ["more", "activity"],
  guild: ["more", "guild"],
  channels: ["more", "channels"],
  meetings: ["more", "meetings"],
  files: ["more", "files"],
  notes: ["more", "notes"],
  memory: ["more", "knowledge"],
  "memory-history": ["more", "knowledge", "memory"],
  sharing: ["more", "notes"],
  agents: ["more", "agents"],
  "mcp-connection": ["more", "connections"],
  permissions: ["more", "agents"],
  autonomy: ["more", "autonomy"],
  account: ["more", "settings", "account"],
  appearance: ["more", "settings", "appearance"],
  benefits: ["more", "benefits"],
  notifications: ["more", "settings", "notifications"],
  integrations: ["more", "integrations"],
  data: ["more", "settings", "data"],
  troubleshooting: ["more", "connections"],
  developer: ["more", "settings", "developer"],
  api: ["more", "settings", "developer"],
  inbox: ["inbox"],
  "human-relay": ["inbox", "request"],
  "review-help": ["inbox", "request"],
  "first-relay": ["board", "inbox"],
};
function phoneLocation(id: string, lang: DocsLocale) {
  if (id === "saved") return [chromeText("search", lang), navName("saved", lang)].join(" › ");
  return mobileRoutes[id]
    ?.map((key) => (key === "inbox" ? chromeText("received", lang) : navName(key, lang)))
    .join(" › ");
}
// Every translation is reviewed against the same source, order, visible actions,
// examples and code snippets. A changed source invalidates all ten receipts.
export function readDocsContent(): DocsContent {
  const review = data("./reviews.json") as Review;
  const { content, expected } = checkSources();
  verifyReviews(expected, review);
  return content;
}
export function verifyReviews(expected: Review, review: Review) {
  insist(fields(review) === fields(expected), "review inventory changed");
  for (const id of Object.keys(expected)) {
    insist(review[id] && fields(review[id]) === fields(expected[id]), "locale missing from review for " + id);
    for (const lang of locales)
      insist(review[id][lang] === expected[id][lang], "review required for " + id + " (" + lang + ")");
  }
}
export function checkSources(): { content: DocsContent; expected: Review } {
  const catalog = catalogSchema.parse(data("./content.json"));
  const tools = z
    .object({
      tools: z.array(z.object({ name: word, inputSchema: z.object({ required: z.array(word).optional() }) })),
    })
    .parse(data("../api/mcp-tools.json")).tools;
  const photos = screenshots.parse(data("./figures.json"));
  const expected: Review = { _ui: {} };
  const authored = (lang: DocsLocale) => localeSchema.parse(data(`./locales/${lang}.json`));
  const ja = authored("ja");
  const articleKeys = new Set(catalog.articles.map((a) => a.key));
  insist(
    articleKeys.size === catalog.articles.length && articleKeys.has("index"),
    "missing home or duplicate page",
  );
  const figures = new Set<string>();
  const legacy = data("./anchors.json") as Record<string, string[]>;
  for (const [k, anchors] of Object.entries(legacy)) {
    const p = catalog.articles.find((a) => a.key === k);
    insist(
      p && anchors.every((id) => p.sections.some((s) => s.id === id)),
      "lost published article or anchor in " + k,
    );
  }
  for (const a of catalog.articles) {
    insist(!locales.some((l) => l.toLowerCase() === a.key), "reserved path " + a.key);
    insist(
      a.related.every((k) => articleKeys.has(k) && k !== a.key),
      "bad related page in " + a.key,
    );
    insist(new Set(a.sections.map((s) => s.id)).size === a.sections.length, "duplicate anchor in " + a.key);
    for (const s of a.sections) {
      if (s.figure) figures.add(s.figure);
      if (s.link) insist(articleKeys.has(s.link), "invalid cross-reference in " + a.key);
    }
    for (const path of a.sources) insist(statSync(new URL("../" + path, import.meta.url)).isFile(), path);
  }
  const all: DocsContent = {
    sourceRevision: catalog.sourceRevision,
    reviewedAt: catalog.articles
      .map((p) => p.reviewedAt)
      .sort()
      .at(-1)!,
    ui: {},
  } as DocsContent;
  const primary = JSON.stringify(shape(ja.ui));
  for (const lang of locales) {
    const localized = lang === "ja" ? ja : authored(lang);
    insist(JSON.stringify(shape(localized.ui)) === primary, "UI key or placeholder drift in " + lang);
    expected._ui[lang] = fingerprint([ja.ui, localized.ui]);
    const ui = (all.ui[lang] = localized.ui as Strings);
    insist(fields(localized.articles) === [...articleKeys].sort().join(" "), "incomplete locale " + lang);
    const pictures = photos[lang];
    insist(pictures && fields(pictures) === [...figures].sort().join(" "), "wrong image set in " + lang);
    const titles = new Set<string>(),
      descriptions = new Set<string>();
    all[lang] = catalog.articles.map((meta) => {
      const id = meta.key,
        ref = ja.articles[id],
        a = localized.articles[id],
        context = lang + "/" + id;
      insist(
        fields(a.sections) ===
          meta.sections
            .map((s) => s.id)
            .sort()
            .join(" "),
        "section drift in " + context,
      );
      insist(!titles.has(a.title) && !descriptions.has(a.lead), "duplicate metadata in " + context);
      titles.add(a.title);
      descriptions.add(a.lead);
      const frames = meta.sections.map((s) => (s.figure ? pictures[s.figure] : null));
      const mobilePath = phoneLocation(id, lang);
      (expected[id] ??= {})[lang] = fingerprint([
        catalog.sourceRevision,
        meta,
        ref,
        a,
        frames,
        ...(mobilePath ? [mobilePath] : []),
        id === "tools" ? tools : null,
      ]);
      const sections: Section[] = meta.sections.map((spec) => {
        const c = a.sections[spec.id];
        insist(
          fields(c) === fields(ref.sections[spec.id]),
          "missing instruction or warning in " + context + "#" + spec.id,
        );
        if (lang !== "ja") {
          for (const text of Object.values(c)) {
            insist(
              !/[ぁ-んァ-ン]/u.test(text) && (lang.startsWith("zh-") || !/[\u4e00-\u9fff]/u.test(text)),
              "untranslated instruction in " + context,
            );
          }
          insist(
            comparable(c.body) !== comparable(ref.sections[spec.id].body),
            "untranslated text in " + context,
          );
        }
        const section: Section = {
          id: spec.id,
          title: c.title,
          paragraphs: [c.body],
          mobile: c.mobile,
          warning: c.warning,
          link: spec.link,
        };
        if (spec.figure) section.figure = { name: spec.figure, caption: c.title, frames: pictures[spec.figure] };
        if (spec.code) {
          const example = spec.code.replace(/\{(sampleTitle|samplePlugin|sampleSearch)\}/g, (_, k: string) => {
            const s = ui[k];
            insist(typeof s === "string" && !/["`$\\\r\n]/.test(s), "unsafe example text in " + context);
            return s;
          });
          if (example.startsWith("{")) JSON.parse(example);
          section.code = { language: "text", text: example };
        }
        if (id === "tools" && spec.id === "tool-list")
          section.table = {
            headers: [ui.tool, ui.inputs],
            rows: tools
              .map((tool) => [tool.name, tool.inputSchema.required?.join(", ") || "—"])
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          };
        return section;
      });
      return {
        slug: asSlug(id),
        group: meta.group,
        reviewedAt: meta.reviewedAt,
        title: a.title,
        navTitle: a.nav,
        description: a.lead,
        lead: a.lead,
        path: a.path,
        mobilePath,
        keywords: a.keywords,
        done: a.done,
        tip: a.tip,
        sections,
        related: meta.related.map(asSlug),
        sources: meta.sources.map((path) => ({ path, label: path })),
      };
    });
  }
  return { content: all, expected };
}
export function verifyImages(content: DocsContent): void {
  const seen = new Map<string, string>();
  for (const lang of locales)
    for (const page of content[lang])
      for (const section of page.sections) {
        const figure = section.figure;
        if (!figure) continue;
        figure.frames.forEach((frame, i) => {
          const src = shotPath(lang, figure.name, i, frame);
          if (seen.has(src)) return;
          const bytes = readFileSync(new URL(".." + src, import.meta.url));
          insist(
            hash(bytes) === frame[2] && bytes.toString("ascii", 8, 12) === "WEBP",
            "unexpected image bytes " + src,
          );
          const [w, h] = i < 2 ? [1440, 900] : [390, 844];
          insist(frame[0] < w && frame[1] < h && frame[3] <= w && frame[4] <= h, "invalid preview bounds " + src);
          seen.set(src, frame[2]);
        });
      }
}
