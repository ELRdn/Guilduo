import { getLocale, type SupportedLocale } from "../../i18n.ts";
import { IntlMessageFormat } from "intl-messageformat";

// The Japanese source is the message key. Other languages are separate chunks.
export type MessageKey = keyof typeof import("./messages/en.ts").default;
export type MessageTable = Readonly<Record<MessageKey, string>>;
type Slot = string | number | null | undefined;
let table: MessageTable | undefined;
let language: SupportedLocale = "ja";
const formatters = new Map<string, IntlMessageFormat>();

// Called before importing components. Some option labels are built at module scope.
export async function loadFocusMessages(locale: SupportedLocale = getLocale()): Promise<void> {
  const next = locale === "ja" ? undefined : (await import(`./messages/${locale}.ts`)).default as MessageTable;
  language = locale;
  table = next;
  formatters.clear();
}

// Treat slots as text. A title containing braces must never be interpolated twice.
export function msg(source: MessageKey, ...values: Slot[]): string {
  const template = table ? table[source] : source;
  if (!values.length) return template;
  if (template.includes(", plural,")) {
    let formatter = formatters.get(template);
    if (!formatter) {
      formatter = new IntlMessageFormat(template, language);
      formatters.set(template, formatter);
    }
    return String(formatter.format(Object.fromEntries(values.entries())));
  }
  return template.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)] ?? ""));
}

export class DisplayError extends Error {}

export function confirmAction(action: string): string {
  return language === "ja" ? action + "？" : msg("{0}しますか？", action);
}

export const listSeparator = () =>
  language === "ja" || language.startsWith("zh") ? "、" : ", ";

// Stored wall times and form input values remain HH:mm, independent of the OS zone.
const wallTimeFormats = new Map<SupportedLocale, Intl.DateTimeFormat>();
export function wallTime(value: string): string {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return value;
  let format = wallTimeFormats.get(language);
  if (!format) {
    format = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
    wallTimeFormats.set(language, format);
  }
  return format.format(new Date("2024-01-01T" + value + ":00Z"));
}

const units = new Map<string, Intl.NumberFormat>();
function unit(value: number, name: "hour" | "minute") {
  const key = language + name;
  let formatter = units.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(language, { style: "unit", unit: name, unitDisplay: "short" });
    units.set(key, formatter);
  }
  const label = formatter.format(value);
  return language === "ja" ? label.replace(/\s+/gu, "") : label;
}

export function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? unit(hours, "hour") : "", rest || !hours ? unit(rest, "minute") : ""]
    .filter(Boolean).join(language === "ja" ? "" : " ");
}

// Budgets are always stored in yen, even where ¥ could also mean yuan.
export function yen(amount: number): string {
  return new Intl.NumberFormat(language, {
    style: "currency", currency: "JPY", currencyDisplay: language === "ja" ? "symbol" : "code",
  }).format(amount);
}

export function rating(score: number): string {
  return score.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
