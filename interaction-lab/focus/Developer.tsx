import { useRef, useState, type ReactNode } from "react";
import { extensionUrl, webhookEvents } from "../../shared/extensions.ts";
import { stamp, useFocus, useLoad } from "./model.ts";
import { Badge, Bar, Btn, Check, Dialog, Field, Ghost, Group, Hint, Line, Notice, Pairs, Primary, Tabs, Title, Wait } from "./ui.tsx";

const sections = [["tools", "MCP"], ["webhooks", "Webhook"], ["plugins", "プラグイン"]] as const;

export default function Developer({ children }: { children: ReactNode }) {
  const [tab, select] = useState<(typeof sections)[number][0]>("tools");
  return (
    <>
      <Title>開発者向け</Title>
      <Tabs choices={sections} value={tab} onChange={select} />
      {tab === "tools" ? children : tab === "webhooks" ? <Webhooks /> : <Plugins />}
    </>
  );
}

type Hook = { id: string; url: string; enabled: boolean; events: string[]; lastDeliveredAt?: string; failures: number };
type EventName = keyof typeof webhookEvents;
const labels = (keys: readonly string[]) => keys.map(k => webhookEvents[k as EventName] || k).join("、");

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
      "この配信先に送信しますか？",
      target.href + "\n\n" + labels(events) + "\n\n選んだイベントが発生すると、該当するQuestや作業の情報をこのサービスに自動で送信します。",
      "配信先を登録",
    ))) return;
    void run(async () => {
      const { webhook } = await repo.request<{ webhook: Hook & { secret: string } }>(path, {
        method: "POST", body: JSON.stringify({ url: target.href, events }),
      });
      if (!webhook?.secret || !webhook.id) throw Error("登録結果を確認できません。一覧を再読み込みしてください。");
      return webhook;
    }, ({ secret, ...hook }) => {
      reveal(secret);
      add([hook, ...added]);
      pick([]);
      set("");
    });
  }
  async function remove(h: Hook) {
    if (!await confirm("この配信先を削除しますか？", h.url + "\n\n送信済みのデータは取り消せません。", "削除する")) return;
    void run(() => repo.request(path + "/" + encodeURIComponent(h.id), { method: "DELETE" }),
      () => hide([...removed, h.id]), "配信先を削除しました");
  }
  if (!value) return <Wait error={error} reload={reload} />;
  const list = [...new Map([...added, ...value.webhooks].map(h => [h.id, h])).values()].filter(h => !removed.includes(h.id));
  return (
    <>
      <div ref={top} />
      <Group title="配信先" action={<Ghost icon="RefreshCw" onClick={reload} disabled={busy}>更新</Ghost>}>
        {!list.length && <Hint>配信先はまだありません。</Hint>}
        {list.map(h => (
          <Line key={h.id} title={extensionUrl(h.url)?.host || h.id} icon="PlugZap"
            detail={[labels(h.events), h.enabled ? (h.lastDeliveredAt ? "前回 " + stamp(h.lastDeliveredAt) : "配信待ち") : "停止中",
              h.failures ? "連続失敗 " + h.failures + "回" : ""].filter(Boolean).join("　·　")}
            action={<Ghost className="wGhost wDanger" disabled={busy} onClick={() => void remove(h)}>削除</Ghost>} />
        ))}
      </Group>
      <Group title="Webhookを追加" desc="外部に送信するイベントだけを選びます。受信側で署名を検証してください。">
        <Field label="配信先URL" hint="管理しているサービスのHTTPS URLを入力してください。">
          <input type="url" autoComplete="off" spellCheck={false} maxLength={2048} required value={url}
            aria-invalid={!!url && !target} placeholder="https://example.com/hooks" onChange={e => set(e.target.value)} />
        </Field>
        {url && !target && <Notice>認証情報やフラグメントを含まない公開HTTPS URLを入力してください。</Notice>}
        <Pairs>
          {(Object.keys(webhookEvents) as EventName[]).map(k => (
            <Check key={k} checked={events.includes(k)} detail={k}
              onChange={yes => pick(yes ? [...events, k] : events.filter(v => v !== k))}>{webhookEvents[k]}</Check>
          ))}
        </Pairs>
        <Bar><Primary disabled={busy || !target || !events.length} onClick={() => void register()}>配信内容を確認</Primary></Bar>
      </Group>
      {secret && (
        <Dialog title="署名キーを保存" close={() => { reveal(""); top.current?.scrollIntoView(); }}>
          <Notice>キーの表示は今回だけです。受信サービスの安全な場所に保存してください。</Notice>
          <Field label="署名キー">
            <input readOnly value={secret} autoComplete="off" onFocus={e => e.currentTarget.select()} />
          </Field>
          <Bar>
            <Btn icon="Copy" onClick={async () => {
              try { await navigator.clipboard.writeText(secret); notice("署名キーをコピーしました"); }
              catch { notice("署名キーを選択してコピーしてください"); }
            }}>コピー</Btn>
            <Primary onClick={() => { reveal(""); top.current?.scrollIntoView(); }}>保存しました</Primary>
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
    if (!await confirm("プラグインの登録を解除しますか？", p.manifest.name + "\n" + p.id, "登録を解除")) return;
    void run(() => repo.request(path + "/" + encodeURIComponent(p.id), { method: "DELETE" }),
      () => set(new Map(updates).set(p.id, null)), "登録を解除しました");
  }
  function validate() {
    report("");
    let data: Manifest;
    try { data = JSON.parse(raw); } catch { report("JSONの形式を確認してください。"); return; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return report("マニフェストをJSONオブジェクトで入力してください。");
    void run(() => repo.request<{ valid: boolean; errors: string[] }>(path + "/validate", { method: "POST", body: JSON.stringify(data) }),
      r => r.valid ? preview(data) : report("登録できない項目があります。 " + r.errors.join(" ")));
  }
  async function register(m: Manifest) {
    if (!await confirm(list.has(m.id) ? "登録済みの内容を置き換えますか？" : "プラグインを登録しますか？",
      m.name + "\n" + m.id + "\n\n要求権限　" + (m.permissions?.join("、") || "なし"), "登録する")) return;
    void run(() => repo.request<{ plugin: Plugin }>(path, { method: "POST", body: JSON.stringify(m) }), ({ plugin }) => {
      set(new Map(updates).set(m.id, plugin));
      edit("");
      preview(undefined);
    }, "プラグインを登録しました");
  }
  return (
    <>
      <Group title="登録済み">
        {!list.size && <Hint>プラグインの登録はありません。</Hint>}
        {[...list.values()].map(p => (
          <Line key={p.id} title={p.manifest.name} detail={p.id + "　·　" + stamp(p.installedAt)} icon="Puzzle"
            action={<Ghost className="wGhost wDanger" disabled={busy} onClick={() => void remove(p)}>解除</Ghost>} />
        ))}
      </Group>
      <Group title="プラグインを追加" desc="マニフェストを検証し、登録します。ここで外部コードを実行したり、AIに権限を追加したりすることはありません。">
        <Field label="マニフェスト（JSON）" hint="バージョン0.1の定義を貼り付けます。秘密鍵やトークンは含めないでください。">
          <textarea rows={6} maxLength={50000} value={raw} disabled={busy} spellCheck={false}
            onChange={e => { edit(e.target.value); report(""); preview(undefined); }} />
        </Field>
        {problem && <div role="alert"><Notice>{problem}</Notice></div>}
        {checked ? (
          <>
            <Line title={checked.name} detail={checked.id} action={<Badge gold>検証済み</Badge>} />
            <Line title="要求権限" detail={checked.permissions?.join("、") || "なし"} />
            <Line title="イベント" detail={labels(checked.events ?? []) || "なし"} />
            {checked.uiSlots?.map((slot, i) => <Line key={i} title={slot.slot} detail={slot.entry} />)}
            <Bar><Primary disabled={busy} onClick={() => void register(checked)}>登録内容を確認</Primary></Bar>
          </>
        ) : (
          <Bar><Primary disabled={busy || !raw.trim()} onClick={validate}>形式を検証</Primary></Bar>
        )}
      </Group>
    </>
  );
}
