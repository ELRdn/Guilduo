import { listSeparator, DisplayError, msg } from "./text.ts";
import { useRef, useState, type ReactNode } from "react";
import { extensionUrl, webhookEvents } from "../../shared/extensions.ts";
import { stamp, useFocus, useLoad } from "./model.ts";
import { Badge, Bar, Btn, Check, Dialog, Field, Ghost, Group, Hint, Line, Notice, Pairs, Primary, Tabs, Title, Wait } from "./ui.tsx";

const sections = [["tools", "MCP"], ["webhooks", "Webhook"], ["plugins", msg("プラグイン")]] as const;

export default function Developer({ children }: { children: ReactNode }) {
  const [tab, select] = useState<(typeof sections)[number][0]>("tools");
  return (
    <>
      <Title>{msg("開発者向け")}</Title>
      <Tabs choices={sections} value={tab} onChange={select} />
      {tab === "tools" ? children : tab === "webhooks" ? <Webhooks /> : <Plugins />}
    </>
  );
}

type Hook = { id: string; url: string; enabled: boolean; events: string[]; lastDeliveredAt?: string; failures: number };
type EventName = keyof typeof webhookEvents;
const eventNames: Record<EventName, string> = {
  "quest.created": msg("作成"),
  "quest.updated": msg("更新"),
  "quest.scored": msg("完了・評価"),
  "quest.failed": msg("失敗"),
  "quest.reopened": msg("再開"),
  "quest.archived": msg("保管"),
  "quest.external_linked": msg("外部サービスとの紐付け"),
  "quest.rolled_over": msg("翌日への繰り越し"),
  "integration.sync_completed": msg("同期完了"),
  "integration.sync_failed": msg("同期失敗"),
  "reward.purchased": msg("報酬の交換"),
};
const labels = (keys: readonly string[]) => keys.map(k =>
  Object.hasOwn(eventNames, k) ? eventNames[k as EventName] : k,
).join(listSeparator());

function manifestIssue(issue: string) {
  switch (issue) {
    case "Manifest must be an object.": return msg("マニフェストをJSONオブジェクトで入力してください。");
    case "manifestVersion must be 0.1.": return msg("manifestVersion は 0.1 を指定してください。");
    case "id is invalid.": return msg("id の形式を確認してください。");
    case "name is required.": return msg("name を入力してください。");
    case "Unknown permission.": return msg("未対応の権限があります。");
    case "Unknown event.": return msg("未対応のイベントがあります。");
    case "Invalid UI slot.": return msg("UIスロットの形式を確認してください。");
  }
  const field = /^(permissions|events|uiSlots) must be an array\.$/.exec(issue);
  if (field) return msg("{0} は配列で指定してください。", field[1]);
  const slot = /^Unknown UI slot: (.*)$/u.exec(issue);
  if (slot) return msg("未対応のUIスロットです（{0}）。", slot[1]);
  const url = /^UI entry for (.*) must use HTTPS\.$/u.exec(issue);
  return url ? msg("{0} のURLにはHTTPSを使ってください。", url[1]) : issue;
}

function Webhooks() {
  const { repo, busy, confirm, run, notice } = useFocus();
  const path = "/v1/webhooks";
  const { value, error, reload } = useLoad(() => repo.request<{ webhooks: Hook[] }>(path), "webhooks", false);
  const [added, add] = useState<Hook[]>([]);
  const [removed, hide] = useState<string[]>([]);
  const [url, set] = useState("");
  const [events, pick] = useState<EventName[]>([]);
  const [secret, reveal] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const target = extensionUrl(url.trim());
  async function register() {
    if (!target || !events.length || !(await confirm(
      msg("この配信先に送信しますか？"),
      msg("{0}\n\n{1}\n\n選んだイベントが発生すると、該当するQuestや作業の情報をこのサービスに自動で送信します。", target.href, labels(events)),
      msg("配信先を登録"),
    ))) return;
    void run(async () => {
      const { webhook } = await repo.request<{ webhook: Hook & { secret: string } }>(path, {
        method: "POST", body: JSON.stringify({ url: target.href, events }),
      });
      if (!webhook?.secret || !webhook.id) throw new DisplayError(msg("登録結果を確認できません。一覧を再読み込みしてください。"));
      return webhook;
    }, ({ secret, ...hook }) => {
      reveal(secret);
      add([hook, ...added]);
      pick([]);
      set("");
    });
  }
  async function remove(h: Hook) {
    if (!await confirm(msg("この配信先を削除しますか？"), msg("{0}\n\n送信済みのデータは取り消せません。", h.url), msg("削除する"))) return;
    void run(() => repo.request(path + "/" + encodeURIComponent(h.id), { method: "DELETE" }),
      () => hide([...removed, h.id]), msg("配信先を削除しました"));
  }
  if (!value) return <Wait error={error} reload={reload} />;
  const list = [...new Map([...added, ...value.webhooks].map(h => [h.id, h])).values()].filter(h => !removed.includes(h.id));
  return (
    <>
      <div ref={top} />
      <Group title={msg("配信先")} action={<Ghost icon="RefreshCw" onClick={reload} disabled={busy}>{msg("更新")}</Ghost>}>
        {!list.length && <Hint>{msg("配信先はまだありません。")}</Hint>}
        {list.map(h => (
          <Line key={h.id} title={extensionUrl(h.url)?.host || h.id} icon="PlugZap"
            detail={[labels(h.events), h.enabled ? (h.lastDeliveredAt ? msg("前回 {0}", stamp(h.lastDeliveredAt)) : msg("配信待ち")) : msg("停止中"),
              h.failures ? msg("連続失敗 {0}回", h.failures) : ""].filter(Boolean).join("　·　")}
            action={<Ghost className="wGhost wDanger" disabled={busy} onClick={() => void remove(h)}>{msg("削除")}</Ghost>} />
        ))}
      </Group>
      <Group title={msg("Webhookを追加")} desc={msg("外部に送信するイベントだけを選びます。受信側で署名を検証してください。")}>
        <Field label={msg("配信先URL")} hint={msg("管理しているサービスのHTTPS URLを入力してください。")}>
          <input type="url" autoComplete="off" spellCheck={false} maxLength={2048} required value={url}
            aria-invalid={!!url && !target} placeholder="https://example.com/hooks" onChange={e => set(e.target.value)} />
        </Field>
        {url && !target && <Notice>{msg("認証情報やフラグメントを含まない公開HTTPS URLを入力してください。")}</Notice>}
        <Pairs>
          {(Object.keys(webhookEvents) as EventName[]).map(k => (
            <Check key={k} checked={events.includes(k)} detail={k}
              onChange={yes => pick(yes ? [...events, k] : events.filter(v => v !== k))}>{eventNames[k]}</Check>
          ))}
        </Pairs>
        <Bar><Primary disabled={busy || !target || !events.length} onClick={() => void register()}>{msg("配信内容を確認")}</Primary></Bar>
      </Group>
      {secret && (
        <Dialog title={msg("署名キーを保存")} close={() => { reveal(""); top.current?.scrollIntoView(); }}>
          <Notice>{msg("キーの表示は今回だけです。受信サービスの安全な場所に保存してください。")}</Notice>
          <Field label={msg("署名キー")}>
            <input readOnly value={secret} autoComplete="off" onFocus={e => e.currentTarget.select()} />
          </Field>
          <Bar>
            <Btn icon="Copy" onClick={async () => {
              try { await navigator.clipboard.writeText(secret); notice(msg("署名キーをコピーしました")); }
              catch { notice(msg("署名キーを選択してコピーしてください")); }
            }}>{msg("コピー")}</Btn>
            <Primary onClick={() => { reveal(""); top.current?.scrollIntoView(); }}>{msg("保存しました")}</Primary>
          </Bar>
        </Dialog>
      )}
    </>
  );
}

type Manifest = { id: string; name: string; permissions?: string[]; events?: string[]; uiSlots?: { slot: string; entry: string }[] };
type Plugin = { id: string; manifest: Manifest; installedAt: string };

function Plugins() {
  const { repo, busy, confirm, run } = useFocus();
  const path = "/v1/plugins";
  const { value, error, reload } = useLoad(() => repo.request<{ plugins: Plugin[] }>(path), "plugins", false);
  const [updates, set] = useState<Map<string, Plugin | null>>(new Map());
  const [raw, edit] = useState("");
  const [problem, report] = useState("");
  const [checked, preview] = useState<Manifest>();
  if (!value) return <Wait error={error} reload={reload} />;
  const list = new Map(value.plugins.map(p => [p.id, p]));
  updates.forEach((p, id) => p ? list.set(id, p) : list.delete(id));
  async function remove(p: Plugin) {
    if (!await confirm(msg("プラグインの登録を解除しますか？"), p.manifest.name + "\n" + p.id, msg("登録を解除"))) return;
    void run(() => repo.request(path + "/" + encodeURIComponent(p.id), { method: "DELETE" }),
      () => set(new Map(updates).set(p.id, null)), msg("登録を解除しました"));
  }
  function validate() {
    report("");
    let data: Manifest;
    try { data = JSON.parse(raw); } catch { report(msg("JSONの形式を確認してください。")); return; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return report(msg("マニフェストをJSONオブジェクトで入力してください。"));
    void run(() => repo.request<{ valid: boolean; errors: string[] }>(path + "/validate", { method: "POST", body: JSON.stringify(data) }),
      r => r.valid ? preview(data) : report(msg("登録できない項目があります。 {0}", r.errors.map(manifestIssue).join(" "))));
  }
  async function register(m: Manifest) {
    if (!await confirm(list.has(m.id) ? msg("登録済みの内容を置き換えますか？") : msg("プラグインを登録しますか？"),
      msg("{0}\n{1}\n\n要求権限　{2}", m.name, m.id, (m.permissions?.join(listSeparator()) || msg("なし"))), msg("登録する"))) return;
    void run(() => repo.request<{ plugin: Plugin }>(path, { method: "POST", body: JSON.stringify(m) }), ({ plugin }) => {
      set(new Map(updates).set(m.id, plugin));
      edit("");
      preview(undefined);
    }, msg("プラグインを登録しました"));
  }
  return (
    <>
      <Group title={msg("登録済み")}>
        {!list.size && <Hint>{msg("プラグインの登録はありません。")}</Hint>}
        {[...list.values()].map(p => (
          <Line key={p.id} title={p.manifest.name} detail={p.id + "　·　" + stamp(p.installedAt)} icon="Puzzle"
            action={<Ghost className="wGhost wDanger" disabled={busy} onClick={() => void remove(p)}>{msg("解除")}</Ghost>} />
        ))}
      </Group>
      <Group title={msg("プラグインを追加")} desc={msg("マニフェストを検証し、登録します。ここで外部コードを実行したり、AIに権限を追加したりすることはありません。")}>
        <Field label={msg("マニフェスト（JSON）")} hint={msg("バージョン0.1の定義を貼り付けます。秘密鍵やトークンは含めないでください。")}>
          <textarea rows={6} maxLength={50000} value={raw} disabled={busy} spellCheck={false}
            onChange={e => { edit(e.target.value); report(""); preview(undefined); }} />
        </Field>
        {problem && <div role="alert"><Notice>{problem}</Notice></div>}
        {checked ? (
          <>
            <Line title={checked.name} detail={checked.id} action={<Badge gold>{msg("検証済み")}</Badge>} />
            <Line title={msg("要求権限")} detail={checked.permissions?.join(listSeparator()) || msg("なし")} />
            <Line title={msg("イベント")} detail={labels(checked.events ?? []) || msg("なし")} />
            {checked.uiSlots?.map((slot, i) => <Line key={i} title={slot.slot} detail={slot.entry} />)}
            <Bar><Primary disabled={busy} onClick={() => void register(checked)}>{msg("登録内容を確認")}</Primary></Bar>
          </>
        ) : (
          <Bar><Primary disabled={busy || !raw.trim()} onClick={validate}>{msg("形式を検証")}</Primary></Bar>
        )}
      </Group>
    </>
  );
}
