import type { IntroductionState } from "../../shared/focus.ts";
import { useDraft, useFocus, useLoad } from "./model.ts";
import { Bar, Btn, Check, End, Field, Group, Hint, Notice, Wait } from "./ui.tsx";

export function useIntroduction() {
  const { request } = useFocus();
  return useLoad(() => request<IntroductionState>("/introduction"), "introduction");
}
export function IntroductionEditor() {
  const { value, error, reload } = useIntroduction();
  return (
    <Group title="自己紹介" desc="初期状態では自分だけが読めます。公開プロフィールやMCPには含めません。">
      {value ? <Editor info={value} reload={reload} /> : <Wait error={error} reload={reload} />}
    </Group>
  );
}
function Editor({ info, reload }: { info: IntroductionState; reload: () => void }) {
  const { confirm, run, request, refresh, busy } = useFocus();
  const [draft, edit, reset, dirty] = useDraft("private-intro", () => info.current);
  const data = dirty ? draft : info.current;
  const mine = info.team?.id;
  const stale = data.version !== info.current.version || (!!data.team && data.team !== mine);
  const disabled = !dirty || stale || (!!data.team && !data.body.trim());
  async function save() {
    if (disabled) return;
    if (
      data.team &&
      !(await confirm(
        "チームに自己紹介を表示しますか？",
        data.body.trim() + "\n\n「" + info.team?.name + "」の現在と今後のメンバーが読めます。",
        "表示する",
      ))
    )
      return;
    void run(
      async () => {
        const result = await request<IntroductionState>("/introduction", data, "PUT");
        if (
          result.current.version !== data.version + 1 ||
          result.current.body !== data.body.trim() ||
          result.current.team !== data.team
        )
          throw Error("自己紹介の保存を確認できません。");
        await refresh(false);
      },
      () => {
        reset();
        reload();
      },
      data.team ? "チームに表示しました" : "非公開で保存しました",
    );
  }
  return (
    <form
      inert={busy}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {stale && (
        <Notice>
          自己紹介または所属チームが更新されました。
          <Bar>
            <Btn onClick={() => reset()}>最新の内容を読み込む</Btn>
          </Bar>
        </Notice>
      )}
      <Field label="自己紹介の本文">
        <textarea
          maxLength={160}
          rows={3}
          placeholder="得意なことや担当している仕事"
          value={data.body}
          onChange={(e) => edit({ ...data, body: e.target.value })}
        />
      </Field>
      {mine ? (
        <Check
          toggle
          checked={data.team === mine}
          onChange={(on) => edit({ ...data, team: on ? mine : null })}
          detail={"チーム「" + info.team?.name + "」から退出すると自動的に非公開になります。"}
        >
          チーム内に表示する
        </Check>
      ) : (
        <Hint>チームに参加すると、共有するかどうかを選べます。</Hint>
      )}
      {dirty && (
        <End dirty disabled={disabled} cancel={() => reset()}>
          自己紹介を保存
        </End>
      )}
    </form>
  );
}
