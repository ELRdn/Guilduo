// Public URL slugs stay lowercase; content and hreflang use the app's BCP 47 tags.
export const languages = {
  ja: ["日本語", "ja_JP"], en: ["English", "en_US"], es: ["Español", "es_ES"],
  "pt-BR": ["Português (Brasil)", "pt_BR"], fr: ["Français", "fr_FR"], de: ["Deutsch", "de_DE"],
  ko: ["한국어", "ko_KR"], "zh-Hans": ["简体中文", "zh_CN"], "zh-Hant": ["繁體中文", "zh_TW"], ru: ["Русский", "ru_RU"],
} as const;
export type Language = keyof typeof languages;
export const locales = Object.keys(languages) as Language[];
export const landingPath = (lang: Language) => lang === "ja" ? "/" : "/lp/" + lang.toLowerCase() + "/";
export const sourcePath = (lang: Language) => lang === "ja" ? "lp/index.html" : landingPath(lang).slice(1) + "index.html";
export const views = ["home", "review", "chat", "memory"] as const;
