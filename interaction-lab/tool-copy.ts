import { getLocale, type SupportedLocale } from "../i18n.ts";

type ToolName = keyof typeof import("./tool-copy/ja.ts").default;
export type ToolDescriptions = Readonly<Record<ToolName, readonly [title: string, summary: string]>>;

// Fetch only the selected language, and only when the catalogue is opened.
export async function loadToolCopy(locale: SupportedLocale = getLocale()): Promise<ToolDescriptions> {
  return (await import(`./tool-copy/${locale}.ts`)).default;
}

// The server decides which tools exist. Preserve the protocol name and source
// description even if this UI ships before or after a server update.
export function toolCopy(copy: ToolDescriptions, name: string) {
  return Object.hasOwn(copy, name) ? copy[name as ToolName] : undefined;
}
