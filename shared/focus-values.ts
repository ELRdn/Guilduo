import type { Preferences } from "./focus.ts";

export const defaultAlerts = () => ({
  mentions: true,
  quiet: false,
  from: "22:00",
  until: "07:00",
  timezone: "Asia/Tokyo",
  sound: "off" as "off" | "low" | "medium" | "high",
});

export function inQuietPeriod(alerts: ReturnType<typeof defaultAlerts>, when = Date.now()) {
  if (!alerts.quiet) return false;
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: alerts.timezone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(when);
  return alerts.from < alerts.until
    ? local >= alerts.from && local < alerts.until
    : local >= alerts.from || local < alerts.until;
}

export const defaultPreferences = (): Preferences => ({
  guild: "個人ギルド",
  leader: "",
  tone: "dark",
  font: "normal",
  density: "normal",
  alerts: defaultAlerts(),
  motion: true,
  start: "home",
  send: "enter",
  sources: [],
  saved: [],
  seen: [],
  projects: [],
  agents: [],
  lessons: [],
  controls: {
    paused: false,
    daily: 50,
    consecutive: 8,
    from: "00:00",
    until: "00:00",
    timezone: "Asia/Tokyo",
    budget: 300,
    unit: 2,
    byMention: true,
    participants: 3,
    idle: "wait",
  },
});
export const reactionChoices = ["👍", "🙌", "❤️", "👀", "✅", "🙏", "🎉", "💡", "👏", "😄", "🔥", "🤔"] as const;
export const fileTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
] as const;
export const fileLimit = 524288;
