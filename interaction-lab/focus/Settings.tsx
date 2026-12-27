import { DisplayError, msg } from "./text.ts";
import { lazy, useState } from "react";
import { IntroductionEditor } from "./Introduction.tsx";
import { CompanionProfile } from "./Planning.tsx";
import { AlertSettings } from "./Alerts.tsx";

import { resizeAvatarImage } from "../relay-forge/primitives/image-resize.ts";
import { getLocale, LOCALE_METADATA, resolveLocale, SUPPORTED_LOCALES, setLocale } from "../../i18n.ts";
import { tx } from "../all-for-adhd/copy.ts";
import { loadToolCopy, toolCopy } from "../tool-copy.ts";
import { navName } from "./navigation-copy.ts";
import { normalizeBattleModel } from "../relay-forge/screens/battle-model.ts";
import type { BattleSession } from "../../types/questforge.ts";
import type { NotifySettings } from "../all-for-adhd/app.ts";
import { pushHint, pushSupport } from "../all-for-adhd/push-support.ts";
import type { ProductivityData } from "../../shared/productivity.ts";
import type { Preferences } from "../../shared/focus.ts";
import { ANALYTICS_POLICY_VERSION } from "../../server/launch-analytics.ts";
import { switchWorkspace } from "./mode.ts";
import { useFocus, useDraft, useLoad, normalize, stamp, download } from "./model.ts";
import {
  Btn,
  Tool,
  Ghost,
  Primary,
  Bar,
  Notice,
  Hint,
  Empty,
  Wait,
  Title,
  Group,
  Line,
  Destination,
  Avatar,
  Field,
  Pairs,
  End,
  Check,
  Icon,
  Badge,
} from "./ui.tsx";

const External = lazy(() => import("./Integrations.tsx").then((m) => ({ default: m.External })));
const Developer = lazy(() => import("./Developer.tsx"));
function Account() {
  const { repo, port, runtime, run, refresh, confirm, phone } = useFocus();
  const p = runtime.profile;
  const [d, set, clear, dirty] = useDraft("profile", () => ({
    displayName: p?.displayName ?? "",
    handle: p?.handle?.replace(/^@/, "") ?? "",
    bio: p?.bio ?? "",
  }));
  const [progress, show] = useState<number>();
  const upload = async (f: File) => {
    const image = await resizeAvatarImage(f);
    try {
      show(0);
      await repo.uploadProfileAvatar(image.blob, (v, n) => show(Math.round((v / n) * 100)));
      await refresh();
    } finally {
      show(undefined);
    }
  };
  return (
    <>
      <Title desc={msg("表示名・ユーザー名・画像は公開プロフィールに使われます。メールアドレスは本人だけに表示されます。")}>
        {msg("プロフィール")}
      </Title>
      {runtime.profileLoadError && (
        <Notice>
          {msg("プロフィールを取得できませんでした。")}<Btn onClick={() => void refresh()}>{msg("再読み込み")}</Btn>
        </Notice>
      )}
      <div className="wAvatarLine">
        <div className="wPhoto">
          <Avatar />
        </div>
        <div className="fill">
          <Bar>
            <label className="btn fxFile" aria-disabled={!p?.handle}>
              <Icon name="Camera" />
              {msg("画像を選択")}
              <input
                type="file"
                disabled={!p?.handle || progress !== undefined}
                accept=".png,.jpg,.jpeg,.webp"
                aria-label={msg("画像を選択")}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void run(() => upload(f), undefined, msg("画像を更新しました"));
                }}
              />
            </label>
            {p?.hasCustomAvatar && (
              <Ghost
                onClick={async () => {
                  if (await confirm(msg("画像を外しますか？"), msg("プロフィール画像を既定に戻します。"), msg("画像を外す")))
                    void run(async () => {
                      await repo.deleteProfileAvatar();
                      await refresh();
                    });
                }}
              >
                {msg("画像を外す")}
              </Ghost>
            )}
          </Bar>
          <Hint>
            {!p?.handle
              ? msg("プロフィールの保存後に画像を設定できます。")
              : progress !== undefined
                ? msg("アップロード中 {0}%", progress)
                : msg("PNG・JPEG・WebP、8 MBまで")}
          </Hint>
        </div>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            p?.handle &&
            p.handle.replace(/^@/, "") !== d.handle &&
            !(await confirm(msg("ユーザー名を変更しますか？"), msg("変更後は一定期間、再変更できません。"), msg("変更する")))
          )
            return;
          const changedBio = d.bio !== (p?.bio ?? "");
          if (
            changedBio &&
            !(await confirm(
              msg("公開プロフィール文を更新しますか？"),
              d.bio.trim()
                ? msg("{0}\n\n公開プロフィールを参照する人や接続が読めます。", d.bio.trim())
                : msg("掲載中の文章を取り下げます。"),
              msg("更新する"),
            ))
          )
            return;
          void run(
            async () => {
              const saved = await repo.updateProfile({
                handle: d.handle,
                ...(changedBio ? { bio: d.bio } : {}),
                displayName: d.displayName.trim(),
              });
              if (!saved.profile) throw new DisplayError(msg("プロフィールの反映を確認できませんでした。"));
              await refresh();
            },
            () => clear({ ...d, displayName: d.displayName.trim() }),
            msg("プロフィールを保存しました"),
          );
        }}
      >
        <Pairs>
          <Field label={msg("表示名")}>
            <input
              name="displayName"
              maxLength={60}
              required
              value={d.displayName}
              onChange={(e) => set({ ...d, displayName: e.target.value })}
            />
          </Field>
          <Field label={msg("ユーザー名")} hint={msg("半角英小文字、数字、_ で3〜20文字")}>
            <input
              required
              pattern="[a-z0-9_]{3,20}"
              maxLength={20}
              value={d.handle}
              onChange={(e) => set({ ...d, handle: e.target.value.replace(/^@/, "") })}
            />
          </Field>
        </Pairs>
        <Field label={msg("メールアドレス")}>
          <input readOnly value={runtime.email} />
        </Field>
        {(p?.bio || d.bio) && (
          <Field
            label={msg("従来の公開プロフィール文")}
            hint={msg("公開中です。空欄にして保存すると取り下げられます。下の自己紹介とは別に管理されます。")}
          >
            <textarea rows={3} maxLength={160} value={d.bio} onChange={(e) => set({ ...d, bio: e.target.value })} />
          </Field>
        )}
        <End dirty={dirty} disabled={!dirty || !d.displayName.trim() || !!runtime.profileLoadError} cancel={false}>
          {msg("変更を保存")}
        </End>
      </form>
      <IntroductionEditor />
      <Group title={msg("アカウント")}>
        <Destination to="astra" detail={msg("相棒のプロフィール")} />
        <Destination to="privacy" />
        <Destination to="appearance" />
        {port.signOut && (
          <Line
            title={msg("サインアウト")}
            icon="LogOut"
            onClick={async () => {
              if (await confirm(msg("サインアウトしますか？"), msg("保存していない入力は失われます。"), msg("サインアウト")))
                void run(() => port.signOut!());
            }}
          />
        )}
      </Group>
    </>
  );
}
function Appearance() {
  const { prefs, updatePrefs, run, busy, unavailable, port, drafts, confirm } = useFocus();
  async function changeLanguage(value: string) {
    const next = resolveLocale(value);
    if (!next || next === getLocale() || busy) return;
    if (port.demo || drafts.size) {
      const discard = await confirm(
        msg("表示言語を{0}に変更しますか？", LOCALE_METADATA[next].label),
        port.demo ? tx("デモでの変更は破棄されます。") : msg("保存していない入力は失われます。"),
        port.demo ? tx("最初から") : msg("変更する"),
      );
      if (!discard) return;
      drafts.clear();
    }
    setLocale(next);
    location.reload();
  }
  function save(p: Partial<Preferences>) {
    void run(() => updatePrefs(p), undefined, msg("表示と操作を更新しました"));
  }
  return (
    <>
      <Title>{msg("表示と操作")}</Title>
      <Group title={msg("テーマ")}>
        <div className="fxThemes">
          {(
            [
              ["light", msg("ライト")],
              ["dark", msg("ダーク")],
              ["system", msg("端末に合わせる")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className="fxSample"
              disabled={busy || unavailable}
              type="button"
              data-view={value}
              aria-pressed={prefs.tone === value}
              onClick={() => save({ tone: value })}
            >
              <span aria-hidden="true" className="fxMini">
                <i />
                <span>
                  <b />
                  <i />
                  <i />
                </span>
              </span>
              <span>
                {prefs.tone === value && <Icon name="Check" />}
                {label}
              </span>
            </button>
          ))}
        </div>
      </Group>
      <Group title={msg("読みやすさ")}>
        <Check toggle checked={prefs.font === "large"} onChange={(on) => save({ font: on ? "large" : "normal" })}>
          {msg("文字を大きくする")}
        </Check>
        <Check
          toggle
          checked={prefs.density === "compact"}
          onChange={(on) => save({ density: on ? "compact" : "normal" })}
        >
          {msg("行の間隔を詰める")}
        </Check>
        <Check toggle checked={!prefs.motion} onChange={(on) => save({ motion: !on })}>
          {msg("動きを減らす")}
        </Check>
      </Group>
      <Group title={msg("操作")}>
        <Pairs>
          <Field label={msg("起動時の画面")}>
            <select value={prefs.start} onChange={(e) => save({ start: e.target.value as Preferences["start"] })}>
              {Object.entries({
                home: msg("ホーム"),
                board: navName("board", getLocale()),
                calendar: msg("カレンダー"),
                chat: msg("チャット"),
                inbox: msg("受信トレイ"),
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label={msg("チャットの送信キー")} hint={msg("スマホでは送信ボタンで送ります。")}>
            <select value={prefs.send} onChange={(e) => save({ send: e.target.value as Preferences["send"] })}>
              <option value="enter">Enter</option>
              <option value="mod">Ctrl / ⌘ + Enter</option>
            </select>
          </Field>
        </Pairs>
        <Field label={msg("言語")}>
          <select
            disabled={busy}
            value={getLocale()}
            onChange={(e) => void changeLanguage(e.currentTarget.value)}
          >
            {SUPPORTED_LOCALES.map((locale) => (
              <option value={locale} key={locale} lang={locale}>
                {LOCALE_METADATA[locale].label}
              </option>
            ))}
          </select>
        </Field>
        {!port.demo && <Btn
          className="wRow wLink"
          title={msg("従来の画面に切り替える")}
          icon="ArrowRightLeft"
          onClick={() => switchWorkspace("classic", "settings")}
        >
          <span className="fill">
            <strong>{msg("従来の画面に切り替える")}</strong>
            <small>{msg("設定からいつでもFocusに戻せます。")}</small>
          </span>
          <Icon name="ChevronRight" />
        </Btn>}
      </Group>
    </>
  );
}
function NotificationSettings() {
  const { port, run, confirm, notice } = useFocus();
  const p = port.notifications;
  const support = pushSupport();
  const { value, error, reload } = useLoad(
    () =>
      Promise.all([
        p.load(),
        support === "ok" && Notification.permission === "granted" ? p.device().catch(() => null) : false,
      ]),
    "notifications",
  );
  const [draft, set, reset] = useDraft<NotifySettings | undefined>("notification-settings", () => undefined);
  if (!value) return <Wait error={error} reload={reload} />;
  const [{ devices, settings }, subscription] = value,
    device = support === "ok" && subscription === true && devices > 0,
    d = draft || settings;
  async function toggleDevice() {
    if (device && !(await confirm(msg("この端末の通知を停止しますか？"), msg("ほかの端末の通知は続きます。"), msg("停止する"))))
      return;
    void run(async () => {
      if (device) return p.disable();
      if (Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") {
        notice(msg("この端末の通知はオフのままです。"));
        return;
      }
      // The form below has its own explicit save action.
      await p.enable(settings);
    }, reload);
  }
  return (
    <>
      <Title>{msg("通知とレポート")}</Title>
      <AlertSettings />
      <Group title={msg("この端末")}>
        <Line
          title={
            subscription === null
              ? msg("この端末の通知状態を確認できません")
              : device ? msg("通知が有効です") : msg("この端末の通知はオフです")
          }
          icon="Bell"
          detail={msg("登録済みの端末　{0}台", devices)}
          action={
            support === "ok" && (
              subscription === null
                ? <Btn onClick={reload}>{msg("再読み込み")}</Btn>
                : <Btn onClick={toggleDevice}>{device ? msg("停止") : msg("通知を許可")}</Btn>
            )
          }
        />
        {support !== "ok" && <Hint>{pushHint(support)}</Hint>}
        {device && (
          <Btn
            onClick={() =>
              void run(
                () => p.test(),
                (count) => {
                  if (!count) throw new DisplayError(msg("送信先がありません。"));
                },
                msg("テスト通知を送信しました"),
              )
            }
          >
            {msg("テスト通知")}
          </Btn>
        )}
      </Group>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () => p.save(d),
            () => {
              reset();
              reload();
            },
            msg("通知設定を保存しました"),
          );
        }}
      >
        <Group title={msg("プッシュ通知の内容")} desc={msg("登録済みの端末に送ります。下の「保存する」で変更を反映します。")}>
          {(
            [
              ["review", msg("判断待ちの確認依頼")],
              ["proposal", msg("予定の提案")],
              ["report", msg("作業報告")],
              ["atStart", msg("予定の開始")],
            ] as const
          ).map(([key, label]) => (
            <Check key={key} toggle checked={d[key]} onChange={(on) => set({ ...d, [key]: on })}>
              {label}
            </Check>
          ))}
          <Field label={msg("予定の事前通知")}>
            <select value={d.before} onChange={(e) => set({ ...d, before: Number(e.target.value) })}>
              {[0, 5, 10, 15, 30, 60].map((n) => (
                <option value={n} key={n}>
                  {n ? msg("{0}分前", n) : msg("オフ")}
                </option>
              ))}
            </select>
          </Field>
          <Check
            toggle
            detail={msg("その日の予定がある日に通知します。")}
            checked={!!d.summary}
            onChange={(on) => set({ ...d, summary: on ? "08:00" : "" })}
          >
            {msg("朝のまとめ")}
          </Check>
          {d.summary && (
            <Field label={msg("毎日知らせる時刻")}>
              <input type="time" required value={d.summary} onChange={(e) => set({ ...d, summary: e.target.value })} />
            </Field>
          )}
        </Group>
        <End disabled={!draft} dirty={!!draft} cancel={false}>
          {msg("保存する")}
        </End>
      </form>
    </>
  );
}
function Privacy() {
  const { repo, run, confirm } = useFocus();
  const { value, error, reload } = useLoad(() => repo.getAnalyticsConsent(), "analytics");
  return (
    <>
      <Title>{msg("プライバシー")}</Title>
      <IntroductionEditor />
      <Group title={msg("記憶と会話")}>
        <Destination to="sharing" detail={msg("承認したエージェントと接続を確認します。")} />
        <Destination to="notes" detail={msg("共有済みの抜粋は元のメモから停止できます。")} />
        <Destination to="channels" detail={msg("参加者は過去の投稿も閲覧できます。")} />
      </Group>
      <Group title={msg("任意の利用計測")}>
        {!value ? (
          <Wait error={error} reload={reload} />
        ) : (
          <Line
            title={msg("利用計測")}
            detail={
              value.consent === "granted" ? msg("同意済み") : value.enabled ? msg("同意していません") : msg("現在、計測は無効です。")
            }
            action={
              value.consent === "granted" && (
                <Btn
                  onClick={async () => {
                    if (await confirm(msg("同意を取り消しますか？"), msg("任意の利用計測への同意を撤回します。"), msg("取り消す")))
                      void run(
                        () => repo.setAnalyticsConsent({ consent: "denied", policyVersion: ANALYTICS_POLICY_VERSION }),
                        reload,
                      );
                  }}
                >
                  {msg("同意を撤回")}
                </Btn>
              )
            }
          />
        )}
      </Group>
      <Group title={msg("アカウント")}>
        <Destination to="data" />
        <Destination to="connections" />
      </Group>
    </>
  );
}
function Data() {
  const { repo, quests, run, confirm, refresh, focus, notice, runtime, request } = useFocus();
  const [file, pick] = useState<File>();
  const [channel, choose] = useState("");
  const room = focus.channels.find((c) => c.own && c.id === channel);
  const backup = () => repo.productivity<ProductivityData & { format: string; schemaVersion: number }>("/export");
  const restore = async () => {
    if (!file) return;
    if (file.size > 1000000) throw new DisplayError(msg("1MB以内のバックアップを選択してください。"));
    const json = JSON.parse(await file.text()) as ProductivityData & { format: string };
    if (json?.format !== "guilduo-productivity" || !Array.isArray(json.notes) || !Array.isArray(json.entries))
      throw new DisplayError(msg("個人メモと作業時間のバックアップを選択してください。"));
    const current = await backup();
    if (
      !(await confirm(
        msg("個人データを復元しますか？"),
        msg("現在の個人メモと作業時間を置き換え、共有中の抜粋をすべて解除します。共有を再開するには、あらためて抜粋の確認が必要です。\nメモ {0}件、作業記録 {1}件", json.notes.length, json.entries.length),
        msg("復元する"),
      ))
    )
      return;
    const restored = await repo.productivity<{ restored: boolean }>("/import", {
      operationId: crypto.randomUUID(),
      expectedRevision: current.revision,
      backup: json,
    });
    if (!restored.restored) throw new DisplayError(msg("復元結果を確認できません。"));
    await refresh();
    pick(undefined);
    notice(msg("復元しました。メモの共有は解除されています。"));
  };
  return (
    <>
      <Title>{msg("データ管理")}</Title>
      <Group title={msg("書き出し")} desc={msg("保存したファイルには非公開の情報も含まれます。端末上で安全に保管してください。")}>
        <Line
          title={msg("個人メモと作業時間")}
          detail={msg("個人メモの全文を含みます。")}
          action={
            <Btn
              icon="Download"
              onClick={async () => {
                if (await confirm(msg("個人メモも保存しますか？"), msg("この端末に全文のバックアップを保存します。"), msg("保存する")))
                  void run(backup, (v) => download("guilduo-private.json", JSON.stringify(v, null, 2)));
              }}
            >
              {msg("書き出す")}
            </Btn>
          }
        />
        <Line
          title={msg("Quest一覧")}
          detail={msg("{0}件", quests.length)}
          action={
            <Btn icon="Download" onClick={() => download("guilduo-quests.json", JSON.stringify(quests, null, 2))}>
              {msg("書き出す")}
            </Btn>
          }
        />
        <Line
          title={msg("Focusの設定")}
          action={
            <Btn
              icon="Download"
              onClick={() => download("guilduo-focus.json", JSON.stringify(focus.preferences, null, 2))}
            >
              {msg("書き出す")}
            </Btn>
          }
        />
        {runtime.knowledgePort && (
          <Line
            title="Relay Memory"
            detail={msg("共有メモの抜粋と本人用の別案を除く記憶の最新版")}
            action={
              <Btn
                icon="Download"
                aria-label={msg("記憶を書き出す")}
                onClick={async () => {
                  if (
                    !(await confirm(
                      msg("記憶を書き出しますか？"),
                      msg("出典、理由、適用範囲を含むJSONを端末に保存します。"),
                      msg("書き出す"),
                    ))
                  )
                    return;
                  void run(
                    async () => (await import("./ExportData.ts")).exportKnowledge(repo),
                    (v) => download("guilduo-memory.json", JSON.stringify(v, null, 2)),
                  );
                }}
              >
                {msg("書き出す")}
              </Btn>
            }
          />
        )}
      </Group>
      <Group
        title={msg("会話の書き出し")}
        desc={msg("自分で作成したチャンネルや会議を選べます。返信とリアクションを含み、添付は名前、形式、サイズだけを出力します。")}
      >
        {focus.channels.some((c) => c.own) ? (
          <>
            <Field label={msg("書き出す会話")}>
              <select value={channel} onChange={(e) => choose(e.target.value)}>
                <option value="">{msg("選択してください")}</option>
                {focus.channels
                  .filter((c) => c.own)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {(c.meeting ? msg("会議　") : "# ") + c.name + (c.status === "closed" ? msg("（保管済み）") : "")}
                    </option>
                  ))}
              </select>
            </Field>
            <Btn
              icon="Download"
              disabled={!room}
              onClick={async () => {
                if (
                  !room ||
                  !(await confirm(
                    msg("会話を書き出しますか？"),
                    msg("{0}\n参加者の発言を含むJSONを端末に保存します。", room.name),
                    msg("書き出す"),
                  ))
                )
                  return;
                void run(
                  async () => (await import("./ExportData.ts")).exportConversation(request, room),
                  (v) => download("guilduo-chat.json", JSON.stringify(v, null, 2)),
                );
              }}
            >
              {msg("会話を書き出す")}
            </Btn>
          </>
        ) : (
          <Ghost to="chat">{msg("チャットを開く")}</Ghost>
        )}
      </Group>
      <Group title={msg("個人メモと作業時間の復元")}>
        <Field label={msg("バックアップファイル")}>
          <input type="file" accept=".json" onChange={(e) => pick(e.target.files?.[0])} />
        </Field>
        <Btn icon="Upload" disabled={!file} onClick={() => void run(restore)}>
          {msg("復元内容を確認")}
        </Btn>
      </Group>
    </>
  );
}
function Billing() {
  const { repo } = useFocus();
  const { value, error, reload } = useLoad(() => repo.getBilling(), "billing", false);
  return (
    <>
      <Title>{msg("プランと利用状況")}</Title>
      {!value ? (
        <Wait error={error} reload={reload} />
      ) : (
        <>
          <Line title={msg("現在のプラン")} action={<Badge gold>{value.plan === "pro" ? "Pro" : msg("無料")}</Badge>} />
          <Line
            title={msg("登録済みエージェント")}
            detail={msg("{0}件{1}", value.registeredAgentCount, (value.agentLimit ? msg(" / {0}件", value.agentLimit) : ""))}
          />
          {value.enabled && (
            <Line
              title={msg("請求と契約")}
              detail={value.periodEnd || msg("プラン管理")}
              onClick={() => switchWorkspace("classic", "billing")}
            />
          )}
          <Destination to="autonomy" detail={msg("AIの発言数と見積予算を確認します。")} />
        </>
      )}
    </>
  );
}
function Rewards() {
  const { repo, route, quests, runtime, confirm, run, refresh } = useFocus();
  const { value, error, reload } = useLoad(
    () => repo.getBattleSession() as Promise<{ session: BattleSession }>,
    "battle",
  );
  if (!value) return <Wait error={error} reload={reload} />;
  const state = normalizeBattleModel({ session: value.session });
  async function play(id: string, label: string) {
    const input = { command: id, expectedTurn: state.turn, commandId: crypto.randomUUID() };
    const preview = await runtime.battlePort.runCommand({ ...input, dryRun: true });
    if (!preview.ok) throw Error(preview.message);
    if (
      !(await confirm(
        msg("{0} を実行しますか？", label),
        msg("消費 {0} MP\n残り {1} MP", preview.cost, (preview.after?.mp ?? "")),
        msg("実行する"),
      ))
    )
      return;
    const outcome = await runtime.battlePort.runCommand({ ...input, dryRun: false });
    if (!outcome.ok) throw Error(outcome.message);
    reload();
  }
  if (route.page === "battle")
    return (
      <>
        <Title>{msg("バトル")}</Title>
        <Group title={state.bossName}>
          <Line
            title={state.bossLabel}
            detail={state.objective}
            action={
              <Badge>
                HP {state.bossHp} / {state.bossMaxHp}
              </Badge>
            }
          />
          <Line
            title={state.playerName}
            detail={msg("ターン {0}", state.turn)}
            action={
              <Badge gold>
                MP {state.mp} / {state.maxMp}
              </Badge>
            }
          />
          <Bar>
            {state.commands.map((c) => (
              <Btn key={c.id} disabled={!c.enabled} onClick={() => void run(() => play(c.id, c.label))}>
                {c.label}　{c.mpCost} MP
              </Btn>
            ))}
          </Bar>
        </Group>
      </>
    );
  return (
    <>
      <Title>{msg("実績と報酬")}</Title>
      <Line
        title={state.playerName}
        detail={state.playerRole}
        icon="Star"
        action={
          <Badge gold>
            MP {state.mp} / {state.maxMp}
          </Badge>
        }
      />
      <Line title={msg("完了したQuest")} action={<Badge>{msg("{0}件", quests.filter((x) => !x.humanRequest && x.done).length)}</Badge>} />
      <Destination to="astra" detail={msg("相棒のプロフィールを編集")} />
      <Destination to="battle" />
      <Destination to="agents" />
      <Destination to="activity" />
      <Group title={msg("報酬")}>
        {quests
          .filter((q) => q.kind === "reward" && !q.archivedAt)
          .map((q) => (
            <Line
              key={q.id}
              title={q.title}
              detail={q.notes}
              action={
                <Btn
                  onClick={async () => {
                    if (
                      !(await confirm(msg("報酬を受け取りますか？"), q.title + "　·　" + (q.cost ?? 0) + " Gem", msg("受け取る")))
                    )
                      return;
                    void run(
                      async () => {
                        await repo.scoreQuest(q.id, "up", q.updatedAt);
                        await refresh();
                      },
                      undefined,
                      msg("報酬を受け取りました"),
                    );
                  }}
                >
                  {msg("交換する")}
                </Btn>
              }
            />
          ))}
        {!quests.some((q) => q.kind === "reward" && !q.archivedAt) && <Hint>{msg("登録した報酬はまだありません。")}</Hint>}
      </Group>
    </>
  );
}
function Catalog() {
  const { repo, port } = useFocus();
  const [q, set] = useState("");
  const { value, error, reload } = useLoad(
    async () => {
      const [response, copy] = await Promise.all([repo.listMcpTools(), loadToolCopy()]);
      const { tools } = response as { tools: Array<{ name: string; description?: string }> };
      return tools.map(({ name, description = "" }) => {
        const [title, summary] = toolCopy(copy, name) ?? ["", description];
        return { name, title, description, summary: port.demo ? description : summary,
          search: normalize([name, title, summary, description].join(" ")) };
      });
    },
    "catalog",
    false,
  );
  const query = normalize(q);
  const matches = value?.filter((t) => t.search.includes(query));
  return (
    <>
      <Line title="MCP" detail={port.demo ? msg("デモ用のツール例です。AIは起動しません。") : port.mcp.url} to="connections" icon="Plug" />
      <div className="directoryFinder">
        <Icon name="Search" />
        <input
          type="search"
          placeholder={msg("ツールを検索")}
          aria-label={msg("ツールを検索")}
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      {!matches ? (
        <Wait error={error} reload={reload} />
      ) : !matches.length ? <Hint>{msg("検索結果はありません。")}</Hint> : matches.map((t) => (
        <details key={t.name} className="fxTool">
          <summary>{t.title || t.name}{t.title && <code>{t.name}</code>}</summary>
          <p className="wProse">{t.summary}</p>
          {t.description && t.description !== t.summary && (
            <details>
              <summary>{msg("MCPの原文（英語）")}</summary>
              <p className="wProse" lang="en">{t.description}</p>
            </details>
          )}
        </details>
      ))}
    </>
  );
}
export function Settings() {
  const { route, port } = useFocus();
  switch (route.page) {
    case "account":
    case "settings":
      return <Account />;
    case "appearance":
      return <Appearance />;
    case "notifications":
      if (port.demo) return <>
        <Title>{msg("通知とレポート")}</Title>
        <Notice>{msg("デモではアプリ内の設定を試せます。端末への通知はサインイン後に設定してください。")}</Notice>
        <AlertSettings />
      </>;
      return <NotificationSettings />;
    case "privacy":
      return <Privacy />;
    case "billing":
      return <Billing />;
    case "data":
      return <Data />;
    case "integrations":
      return <External />;
    case "astra":
      return <CompanionProfile />;
    case "battle":
    case "benefits":
      return <Rewards />;
    case "skills":
      return <><Title desc={msg("接続先が公開しているツールです。利用には個別の権限が必要です。")}>{msg("スキル")}</Title><Catalog /></>;
    case "developer":
      return <Developer><Catalog /></Developer>;
    default:
      return (
        <>
          <Title>{msg("使い方")}</Title>
          <Group title={msg("仕事を始める")}>
            <Destination to="setup" detail={msg("チャンネルをまとめて用意します。")} />
            <Destination to="register" detail={msg("名前と役割、必要な権限だけを登録します。")} />
            <Destination to="connections" detail={msg("利用するAIクライアントにMCPのURLを登録して認証します。")} />
            <Destination
              to="channels"
              detail={msg("参加するAIを選びます。AI同士の発言にも共有範囲と予算の制限が適用されます。")}
            />
          </Group>
          <Group title={msg("操作")}>
            <Line title={msg("全体検索")} action={<kbd>Ctrl / ⌘ K</kbd>} />
            <Line title={msg("メンション")} detail={msg("チャットで @ を入力して候補を選択します。")} />
            <Destination to="autonomy" />
          </Group>
        </>
      );
  }
}
