// Browser and Worker share the same language tags without loading UI catalogs.
export const SUPPORTED_LOCALES = Object.freeze(["ja", "en", "es", "pt-BR", "fr", "de", "ko", "zh-Hans", "ru", "zh-Hant"] as const);
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const LANGUAGE_NAMES = {
  "ja": "日本語",
  "en": "English",
  "es": "Español",
  "pt-BR": "Português (Brasil)",
  "fr": "Français",
  "de": "Deutsch",
  "ko": "한국어",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  "ru": "Русский",
} as const satisfies Readonly<Record<SupportedLocale, string>>;

const normalizedLocales = new Map<string, SupportedLocale>(SUPPORTED_LOCALES.map((locale) => [locale.toLowerCase(), locale]));
const localeAliases = new Map<string, SupportedLocale>([
  ["pt", "pt-BR"],
  ["zh", "zh-Hans"],
  ["zh-cn", "zh-Hans"],
  ["zh-sg", "zh-Hans"],
  ["zh-hans", "zh-Hans"],
]);

function normalizeLanguageTag(tag: unknown): string {
  return String(tag ?? "").trim().toLowerCase().replace(/_/g, "-");
}

export function resolveLocale(tag: unknown): SupportedLocale | null {
  const normalized = normalizeLanguageTag(tag);
  if (!normalized) return null;
  if (normalizedLocales.has(normalized)) return normalizedLocales.get(normalized) ?? null;
  if (localeAliases.has(normalized)) return localeAliases.get(normalized) ?? null;
  // An explicit script takes priority over region, including zh-Hans-TW.
  if (/^zh-(tw|hk|mo|hant)(-|$)/.test(normalized)) return "zh-Hant";
  const primary = normalized.split("-")[0];
  return normalizedLocales.get(primary) ?? localeAliases.get(primary) ?? null;
}
