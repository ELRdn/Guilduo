import { DisplayError, msg } from "./text.ts";
import { useState } from "react";
import type { Companion, Suggestion } from "../../shared/focus.ts";
import type { Quest } from "../../types/questforge.ts";
import { isRecurringQuest } from "../../shared/quest-schedule.ts";
import { questRef } from "../relay-forge/model.ts";
import { normalizeAgentConnections } from "../relay-forge/production.ts";
import { assigneeName, active, work, status, useFocus, useLoad, useDraft } from "./model.ts";
import {
  Avatar,
  Bar,
  Btn,
  Check,
  Empty,
  End,
  Field,
  Ghost,
  Glyph,
  Group,
  Hint,
  Line,
  Notice,
  Pairs,
  Primary,
  Title,
  Wait,
  toggleId,
} from "./ui.tsx";

const roles: Record<Companion["role"], string> = {
  sentinel: msg("センチネル"),
  archivist: msg("アーキビスト"),
  operator: msg("オペレーター"),
  alchemist: msg("アルケミスト"),
  ranger: msg("レンジャー"),
  artificer: msg("アーティフィサー"),
};
export function CompanionProfile() {
  const { request } = useFocus();
  const { value, error, reload } = useLoad(() => request<Companion>("/companion"), "companion");
  return (
    <>
      <Title desc={msg("あなたのプロフィールに表示する相棒です。エージェントの権限や担当は持ちません。")}>Astra</Title>
      {!value ? <Wait error={error} reload={reload} /> : <ProfileForm initial={value} reload={reload} />}
      <Line title={msg("実績と報酬")} to="benefits" icon="Award" />
    </>
  );
}
function ProfileForm({ initial, reload }: { initial: Companion; reload: () => void }) {
  const { run, confirm, request, busy, back } = useFocus();
  const [draft, set, reset, dirty] = useDraft("companion", () => initial);
  const d = dirty ? draft : initial;
  const changed = dirty && d.expected !== initial.expected;
  const disabled = changed || !dirty || !d.name.trim() || !Object.hasOwn(roles, d.role);
  return (
    <form
      inert={busy}
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled) return;
        if (
          d.role !== initial.role &&
          !(await confirm(
            msg("相棒の役割を変更しますか？"),
            msg("バトルで使えるスキルが変わります。レベルと実績はそのままです。"),
            msg("変更する"),
          ))
        )
          return;
        void run(
          async () => {
            const next = await request<Companion>("/companion", d, "PUT");
            if (
              next.name !== d.name.trim() ||
              next.role !== d.role ||
              next.variant !== d.variant ||
              next.personality !== d.personality.trim()
            )
              throw new DisplayError(msg("保存内容を確認できません。"));
            return next;
          },
          () => {
            reset();
            reload();
          },
          msg("相棒の設定を保存しました"),
        );
      }}
    >
      {changed && (
        <Notice>
          {msg("相棒の設定が別の画面で変更されました。")}<Btn onClick={() => reset()}>{msg("最新の設定を読み込む")}</Btn>
        </Notice>
      )}
      <Field label={msg("相棒の名前")}>
        <input
          autoComplete="off"
          required
          maxLength={32}
          value={d.name}
          onChange={(e) => set({ ...d, name: e.target.value })}
        />
      </Field>
      <Pairs>
        <Field label={msg("役割")}>
          <select value={d.role} onChange={(e) => set({ ...d, role: e.target.value as Companion["role"] })}>
            {Object.entries(roles).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label={msg("スタイル")}>
          <select value={d.variant} onChange={(e) => set({ ...d, variant: e.target.value as Companion["variant"] })}>
            <option value="femme">{msg("スタイル A")}</option>
            <option value="masc">{msg("スタイル B")}</option>
          </select>
        </Field>
      </Pairs>
      <Field label={msg("性格")} hint={msg("キャラクターを参照できる接続にも表示されます。")}>
        <textarea
          maxLength={200}
          rows={3}
          value={d.personality}
          onChange={(e) => set({ ...d, personality: e.target.value })}
        />
      </Field>
      <End
        disabled={disabled}
        dirty={dirty}
        cancel={async () => {
          if (dirty && !(await confirm(msg("変更を破棄しますか？"), msg("未保存の入力を消して戻ります。"), msg("破棄する")))) return;
          reset();
          back();
        }}
      >
        {msg("変更を保存")}
      </End>
    </form>
  );
}

// Native menus handle keyboard, screen readers and the phone's system picker.
// Their closed value is a single line, so render the full selection beside it.
function QuestChoice({ label, value, options, onChange }: {
  label: string; value: Quest; options: readonly Quest[]; onChange: (id: string) => void;
}) {
  return (
    <label className="wField">
      <span className="wCaption">{label}</span>
      <span className="fxQuestChoice">
        <span aria-hidden="true"><bdi>{value.title}</bdi> <code>{questRef(value.id)}</code></span>
        <Glyph name="ChevronDown" />
        <select value={value.id} aria-label={label} onChange={e => onChange(e.target.value)}>
          {options.map(t => (
            <option key={t.id} value={t.id}>{t.title} · {questRef(t.id)}</option>
          ))}
        </select>
      </span>
    </label>
  );
}

export function QuestNetwork({ tree }: { tree: () => void }) {
  const { quests, route, navigate } = useFocus();
  const list = quests.filter((q) => work(q) && active(q));
  const parents = new Set(list.map((q) => q.parentQuestId));
  const q = list.find((t) => t.id === route.id) ?? list.find((t) => parents.has(t.id)) ?? list[0];
  if (!q)
    return (
      <>
        <Title>{msg("Questの関連図")}</Title>
        <Empty action={<Btn to="editTask">{msg("Questを作成")}</Btn>}>{msg("表示できるQuestがありません。")}</Empty>
      </>
    );
  function group(label: string, items: Quest[]) {
    return (
      <section>
        <h3>{label}</h3>
        {items.length ? (
          items.map((t) => (
            <Line key={t.id} title={t.title} detail={status(t) + "　·　" + assigneeName(t)} to="network" arg={t.id} />
          ))
        ) : (
          <Hint>{msg("なし")}</Hint>
        )}
      </section>
    );
  }
  return (
    <>
      <Title
        action={
          <Ghost icon="ListTree" onClick={tree}>
            {msg("ツリーを見る")}
          </Ghost>
        }
      >
        {msg("Questの関連図")}
      </Title>
      <QuestChoice label={msg("中心にするQuest")} value={q} options={list} onChange={id => navigate("network", id)} />
      <div className="wMap">
        <div>
          {group(
            msg("親Quest"),
            list.filter((t) => t.id === q.parentQuestId),
          )}
          {group(
            msg("先に終える仕事"),
            list.filter((t) => q.dependencyIds?.includes(t.id)),
          )}
        </div>
        <Glyph name="ArrowRight" />
        <div className="wCenter">
          <Avatar id={q.assignee.type === "agent" ? q.assignee.id : undefined} />
          <h2>{q.title}</h2>
          <Hint>
            {assigneeName(q)}　·　{status(q)}
          </Hint>
          <Ghost icon="ArrowRight" to="task" arg={q.id}>
            {msg("詳細を開く")}
          </Ghost>
        </div>
        <Glyph name="ArrowRight" />
        <div>
          {group(
            msg("子Quest"),
            list.filter((t) => t.parentQuestId === q.id),
          )}
          {group(
            msg("この作業を待つ仕事"),
            list.filter((t) => t.dependencyIds?.includes(q.id)),
          )}
        </div>
      </div>
    </>
  );
}

export function canSuggest(q: Quest) {
  return work(q) && active(q) && !q.done && !q.relay && q.assignee.type === "self" && !isRecurringQuest(q);
}

export function Assignment() {
  const { quests, route } = useFocus();
  const jobs = quests.filter(canSuggest);
  const [id, select] = useState(route.id);
  const chosen = jobs.find((q) => q.id === id) ?? jobs[0];
  return (
    <>
      <Title desc={msg("選んだ候補の担当件数を比べます。外部のAIには送信せず、クレジットも消費しません。")}>{msg("担当の提案")}</Title>
      {!chosen ? (
        <Empty action={<Btn to="editTask">{msg("Questを作成")}</Btn>}>
          {msg("自分が担当する、繰り返しのない未完了の仕事を追加してください。")}
        </Empty>
      ) : (
        <>
          <QuestChoice label={msg("対象のQuest")} value={chosen} options={jobs} onChange={select} />
          <Choose key={chosen.id + chosen.updatedAt} task={chosen} />
        </>
      )}
    </>
  );
}
function Choose({ task: q }: { task: Quest }) {
  const { runtime, repo, request, refresh, run, confirm, busy, navigate } = useFocus();
  const {
    value: links,
    error,
    reload,
  } = useLoad(() => repo.listAgentConnections().then(normalizeAgentConnections), "suggest-links");
  const [selection, set] = useState<string[]>();
  const [preview, show] = useState<Suggestion>();
  const agents = runtime.agents.filter((a) => a.status === "active");
  const eligible = (scope: readonly string[] | undefined) =>
    scope?.includes("quests:write") && scope.includes("quests:read");
  const available = agents
    .filter(
      (a) =>
        eligible(a.allowedScopes) &&
        (!a.questProjects?.length || a.questProjects.includes(q.category)) &&
        links?.some((l) => {
          const ids = l.allowedAgentIds?.length ? l.allowedAgentIds : [l.linkedAgentId];
          return (
            l.authorized &&
            !l.revokedAt &&
            !l.linkRevokedAt &&
            ids.includes(a.agentId) &&
            eligible(l.scopes) &&
            !(
              ids.length > 1 &&
              runtime.agents.some((other) => other.questProjects?.length && ids.includes(other.agentId))
            )
          );
        }),
    )
    .map((a) => a.agentId);
  const candidates = (selection ?? available).filter((id) => available.includes(id));
  const pool = { questId: q.id, expectedUpdatedAt: q.updatedAt, candidates };
  if (!links) return <Wait error={error} reload={reload} />;
  async function apply(choice: Suggestion) {
    if (
      !candidates.includes(choice.agentId) ||
      !(await confirm(
        msg("仕事を割り当てますか？"),
        msg("{0}\n担当　{1}\n引き継ぎ待ちで登録します。接続先で作業を開始してください。", q.title, choice.displayName),
        msg("割り当てる"),
      ))
    )
      return;
    void run(
      async () => {
        const res = await request<{ quest: Quest }>("/assignee", {
          ...pool,
          action: "assign",
          agentId: choice.agentId,
          expected: choice.expected,
        });
        if (res.quest?.id !== q.id || res.quest.assignee.id !== choice.agentId)
          throw new DisplayError(msg("割り当て結果を確認してください。"));
        await refresh();
      },
      () => navigate("task", q.id),
      msg("担当を変更しました"),
    );
  }
  return (
    <>
      <Group title={msg("候補")} desc={msg("参加中で、対象のQuestを閲覧・更新できる接続が必要です。")}>
        {agents.map((a) => (
          <Check
            key={a.agentId}
            checked={candidates.includes(a.agentId)}
            disabled={busy || !available.includes(a.agentId)}
            detail={available.includes(a.agentId) ? a.role : msg("権限、接続またはプロジェクトの制限を確認してください。")}
            onChange={(b) => {
              show(undefined);
              set(toggleId(candidates, a.agentId, b));
            }}
          >
            {a.displayName}
          </Check>
        ))}
        {!agents.length ? (
          <Btn to="register">{msg("登録する")}</Btn>
        ) : (
          <Ghost icon="Plug" to="connections">
            {msg("MCP 接続を確認")}
          </Ghost>
        )}
      </Group>
      <Bar>
        <Btn
          disabled={busy || !candidates.length}
          icon="WandSparkles"
          onClick={() => {
            show(undefined);
            void run(
              () => request<{ suggestion: Suggestion }>("/assignee", { ...pool, action: "preview" }),
              (r) => show(r.suggestion),
            );
          }}
        >
          {msg("担当候補を比較")}
        </Btn>
      </Bar>
      {preview && (
        <Group title={msg("提案")}>
          <Line
            lead={<Avatar id={preview.agentId} />}
            title={preview.displayName}
            detail={msg("担当中の仕事が最少です。未完了 {0}件。", preview.openCount)}
          />
          <Bar>
            <Primary disabled={busy || !candidates.includes(preview.agentId)} onClick={() => void apply(preview)}>
              {msg("割り当てを確認")}
            </Primary>
          </Bar>
        </Group>
      )}
    </>
  );
}
