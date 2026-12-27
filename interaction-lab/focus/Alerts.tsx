import { DisplayError, msg } from "./text.ts";
import { inQuietPeriod } from "../../shared/focus-values.ts";
import type { FocusSnapshot, Post, Preferences } from "../../shared/focus.ts";
import { Btn, Ghost, Hint, Group, Line, Check, Field, Pairs, Notice, Tool } from "./ui.tsx";
import { useFocus, useDraft, stamp, normalize, short } from "./model.ts";
import { sampleTone } from "./tone.ts";

export function alertCount(data: FocusSnapshot) {
  return data.preferences.alerts.mentions && !inQuietPeriod(data.preferences.alerts) && data.unreadMentions.length
    ? data.unreadMentions.length + (data.moreMentions ? "+" : "")
    : "";
}
export function MentionAction({ post, reload }: { post: Post; reload?: () => void }) {
  const { request, refresh, run, busy } = useFocus();
  if (!post.mentionedMe) return null;
  const read = !post.mentionRead;
  return (
    <Ghost
      disabled={busy}
      className="wGhost fxMentionMark"
      icon={read ? "Check" : "AtSign"}
      onClick={() =>
        void run(
          async () => {
            const response = await request<{ message: string; read: boolean }>(
              "/mentions",
              { message: post.id, read },
              "PUT",
            );
            if (response.message !== post.id || response.read !== read)
              throw new DisplayError(msg("メンションの既読状態を確認できません。"));
            await refresh(false);
          },
          () => reload?.(),
        )
      }
    >
      {read ? msg("メンションを既読にする") : msg("メンションを未読に戻す")}
    </Ghost>
  );
}
export function MentionSummary({ query = "" }: { query?: string }) {
  const { focus, prefs, navigate } = useFocus();
  const items = focus.unreadMentions.filter((p) =>
    normalize(p.content + " " + p.label + " " + (p.file?.name ?? "")).includes(normalize(query)),
  );
  if (!prefs.alerts.mentions) return null;
  return (
    <Group
      title={msg("未読のメンション")}
      action={
        <Ghost icon="AtSign" onClick={() => navigate("chat", undefined, "mentions")}>
          {msg("すべて見る")}
        </Ghost>
      }
    >
      {items.map((p) => (
        <div key={p.id} className="fxMentionRow">
          <Line
            title={short(p.content || p.file?.name || msg("添付は削除されました"), 96)}
            detail={
              p.label +
              "　·　# " +
              (focus.channels.find((c) => c.id === p.channel)?.name || msg("会話")) +
              "　·　" +
              stamp(p.sentAt)
            }
            onClick={() => navigate("chat", p.channel, p.id)}
          />
          <MentionAction post={p} />
        </div>
      ))}
      {!items.length && (
        <Hint>{query ? msg("表示中のメンションに該当するものはありません。") : msg("未読のメンションはありません。")}</Hint>
      )}
      {focus.moreMentions && <Hint>{msg("最新の6件を表示しています。過去のメンションは「すべて見る」から確認できます。")}</Hint>}
    </Group>
  );
}

export function AlertSettings() {
  const { prefs, updatePrefs, run, busy, notice, unavailable } = useFocus();
  const a = prefs.alerts;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [range, edit, reset] = useDraft<Pick<typeof a, "from" | "until" | "timezone"> | undefined>(
    "notification-quiet",
    () => undefined,
  );
  const set = (patch: Partial<Preferences["alerts"]>) => run(() => updatePrefs({ alerts: { ...a, ...patch } }));
  const disabled = busy || unavailable;
  return (
    <>
      <Group
        title={msg("アプリ内の通知")}
        action={<Tool label={msg("通知を見る")} to="alerts" icon="Bell" />}
        desc={msg("変更はすぐに保存されます。")}
      >
        <Check
          toggle
          disabled={disabled}
          checked={a.mentions}
          onChange={(mentions) => void set({ mentions })}
          detail={msg("通知と受信トレイに表示します。オフでもチャットの履歴は残ります。")}
        >
          {msg("自分宛てのメンション")}
        </Check>
        <Check
          toggle
          disabled={disabled}
          checked={a.sound !== "off"}
          onChange={(enabled) => void set({ sound: enabled ? "low" : "off" })}
          detail={msg("タイマーを停止して記録できたときに鳴ります。")}
        >
          {msg("記録時の通知音")}
        </Check>
        {a.sound !== "off" && (
          <Pairs>
            <Field label={msg("通知音の大きさ")}>
              <select
                disabled={disabled}
                value={a.sound}
                onChange={(e) => void set({ sound: e.target.value as typeof a.sound })}
              >
                <option value="low">{msg("小")}</option>
                <option value="medium">{msg("中")}</option>
                <option value="high">{msg("大")}</option>
              </select>
            </Field>
            <div className="wActions">
              <Btn
                icon="Play"
                onClick={() =>
                  void sampleTone(a, true).then((ok) =>
                    notice(ok ? msg("通知音を再生しました") : msg("ブラウザの音声設定を確認してください。")),
                  )
                }
              >
                {msg("試しに鳴らす")}
              </Btn>
            </div>
          </Pairs>
        )}
      </Group>
      <Group title={msg("おやすみ時間")}>
        <Check
          toggle
          disabled={disabled}
          checked={a.quiet}
          onChange={(quiet) => {
            void set({ quiet }).then((ok) => {
              if (ok) reset();
            });
          }}
          detail={msg("自動プッシュ通知、メンションの件数表示、記録音を停止します。手動のテスト通知と試聴は対象外です。")}
        >
          {msg("時間を指定して通知を止める")}
        </Check>
        {a.quiet && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (range)
                void set(range).then((ok) => {
                  if (ok) {
                    reset();
                    notice(msg("おやすみ時間を保存しました"));
                  }
                });
            }}
          >
            <Pairs>
              {(["from", "until"] as const).map((k) => (
                <Field key={k} label={k === "from" ? msg("停止する時刻") : msg("再開する時刻")}>
                  <input
                    disabled={disabled}
                    type="time"
                    required
                    value={(range ?? a)[k]}
                    onChange={(e) =>
                      edit({ from: a.from, until: a.until, timezone: a.timezone, ...range, [k]: e.target.value })
                    }
                  />
                </Field>
              ))}
            </Pairs>
            <Field label={msg("おやすみ時間のタイムゾーン")}>
              <select
                disabled={disabled}
                value={(range ?? a).timezone}
                onChange={(e) => edit({ from: a.from, until: a.until, ...range, timezone: e.target.value })}
              >
                {[...new Set([a.timezone, deviceZone, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((zone) => (
                  <option key={zone}>{zone}</option>
                ))}
              </select>
            </Field>
            {(range ?? a).from === (range ?? a).until && (
              <Notice icon="Bell">{msg("開始と終了が同じ場合は終日停止します。")}</Notice>
            )}
            {range && (
              <div className="wActions">
                <Btn disabled={disabled} onClick={() => reset()}>
                  {msg("キャンセル")}
                </Btn>
                <Btn type="submit" disabled={disabled} className="primary">
                  {msg("時間を保存")}
                </Btn>
              </div>
            )}
          </form>
        )}
      </Group>
    </>
  );
}
