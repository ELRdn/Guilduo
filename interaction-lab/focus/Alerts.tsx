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
              throw Error("メンションの既読状態を確認できません。");
            await refresh(false);
          },
          () => reload?.(),
        )
      }
    >
      {read ? "メンションを既読にする" : "メンションを未読に戻す"}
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
      title="未読のメンション"
      action={
        <Ghost icon="AtSign" onClick={() => navigate("chat", undefined, "mentions")}>
          すべて見る
        </Ghost>
      }
    >
      {items.map((p) => (
        <div key={p.id} className="fxMentionRow">
          <Line
            title={short(p.content || p.file?.name || "添付は削除されました", 96)}
            detail={
              p.label +
              "　·　# " +
              (focus.channels.find((c) => c.id === p.channel)?.name || "会話") +
              "　·　" +
              stamp(p.sentAt)
            }
            onClick={() => navigate("chat", p.channel, p.id)}
          />
          <MentionAction post={p} />
        </div>
      ))}
      {!items.length && (
        <Hint>{query ? "表示中のメンションに該当するものはありません。" : "未読のメンションはありません。"}</Hint>
      )}
      {focus.moreMentions && <Hint>最新の6件を表示しています。過去のメンションは「すべて見る」から確認できます。</Hint>}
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
        title="アプリ内の通知"
        action={<Tool label="通知を見る" to="alerts" icon="Bell" />}
        desc="変更はすぐに保存されます。"
      >
        <Check
          toggle
          disabled={disabled}
          checked={a.mentions}
          onChange={(mentions) => void set({ mentions })}
          detail="通知と受信トレイに表示します。オフでもチャットの履歴は残ります。"
        >
          自分宛てのメンション
        </Check>
        <Check
          toggle
          disabled={disabled}
          checked={a.sound !== "off"}
          onChange={(enabled) => void set({ sound: enabled ? "low" : "off" })}
          detail="タイマーを停止して記録できたときに鳴ります。"
        >
          記録時の通知音
        </Check>
        {a.sound !== "off" && (
          <Pairs>
            <Field label="通知音の大きさ">
              <select
                disabled={disabled}
                value={a.sound}
                onChange={(e) => void set({ sound: e.target.value as typeof a.sound })}
              >
                <option value="low">小</option>
                <option value="medium">中</option>
                <option value="high">大</option>
              </select>
            </Field>
            <div className="wActions">
              <Btn
                icon="Play"
                onClick={() =>
                  void sampleTone(a, true).then((ok) =>
                    notice(ok ? "通知音を再生しました" : "ブラウザの音声設定を確認してください。"),
                  )
                }
              >
                試しに鳴らす
              </Btn>
            </div>
          </Pairs>
        )}
      </Group>
      <Group title="おやすみ時間">
        <Check
          toggle
          disabled={disabled}
          checked={a.quiet}
          onChange={(quiet) => {
            void set({ quiet }).then((ok) => {
              if (ok) reset();
            });
          }}
          detail="自動プッシュ通知、メンションの件数表示、記録音を停止します。手動のテスト通知と試聴は対象外です。"
        >
          時間を指定して通知を止める
        </Check>
        {a.quiet && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (range)
                void set(range).then((ok) => {
                  if (ok) {
                    reset();
                    notice("おやすみ時間を保存しました");
                  }
                });
            }}
          >
            <Pairs>
              {(["from", "until"] as const).map((k) => (
                <Field key={k} label={k === "from" ? "停止する時刻" : "再開する時刻"}>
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
            <Field label="おやすみ時間のタイムゾーン">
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
              <Notice icon="Bell">開始と終了が同じ場合は終日停止します。</Notice>
            )}
            {range && (
              <div className="wActions">
                <Btn disabled={disabled} onClick={() => reset()}>
                  キャンセル
                </Btn>
                <Btn type="submit" disabled={disabled} className="primary">
                  時間を保存
                </Btn>
              </div>
            )}
          </form>
        )}
      </Group>
    </>
  );
}
