// The web form and gateway use the same supported event names.
export const webhookEvents = {
  "quest.created": "作成",
  "quest.updated": "更新",
  "quest.scored": "完了・評価",
  "quest.failed": "失敗",
  "quest.reopened": "再開",
  "quest.archived": "保管",
  "quest.external_linked": "外部サービスとの紐付け",
  "quest.rolled_over": "翌日への繰り越し",
  "integration.sync_completed": "同期完了",
  "integration.sync_failed": "同期失敗",
  "reward.purchased": "報酬の交換",
};

export function extensionUrl(input: unknown): URL | null {
  if (typeof input !== "string" || !input.startsWith("https://") || input.length > 2048) return null;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.username || url.password || url.hash || !host.includes(".") || /(?:^|\.)(localhost|local|internal)$/.test(host)) return null;
    // Hosted integration endpoints must use a service name, not a literal address.
    if (/^[0-9.]+$/.test(host) || host.startsWith("[")) return null;
    return url;
  } catch {
    return null;
  }
}
