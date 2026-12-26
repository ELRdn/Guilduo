import { useState } from "react";
import type { Quest } from "../../types/questforge.ts";
import type { RelayLeg } from "../all-for-adhd/app.ts";
import { normalizeAgentConnections } from "../relay-forge/production.ts";
import { useFocus, useDraft, useLoad } from "./model.ts";
import { Avatar, Bar, Badge, Btn, Check, Field, Ghost, Group, Hint, Line, Notice, Primary, Tool, Wait } from "./ui.tsx";

type Plan = { version: string; legs: RelayLeg[] };
type Progress = { quest: Quest; reviewRequired?: boolean; changesRequested?: boolean; request?: Quest };
export function Relay({ q }: { q: Quest }) {
  const { port, run, refresh, runtime, repo, quests, confirm, navigate, busy } = useFocus();
  const relay = q.relay;
  const [plan, revise, clear, dirty] = useDraft<Plan>("relay:" + q.id, () => ({
    version: q.updatedAt,
    legs: relay
      ? relay.legs.map(({ agentId, ask, check }) => ({ agentId, ask, check }))
      : [{ agentId: q.assignee.type === "agent" ? q.assignee.id : "", ask: q.nextAction || "", check: true }],
  }));
  const [editing, edit] = useState(dirty);
  const [report, write, reset] = useDraft("advance:" + q.id + ":" + relay?.at, () => ({
    note: "",
    operationId: crypto.randomUUID(),
    version: q.updatedAt,
  }));
  const links = useLoad(() => repo.listAgentConnections().then(normalizeAgentConnections), "links:" + q.id);
  if (!port.relay) return null;
  const current = relay?.legs[relay.at],
    next = relay?.legs[relay.at + 1];
  const review = quests.find((x) => x.id === current?.reviewQuestId);
  const approved = review?.humanRequest?.outcome === "approved",
    changes = review?.humanRequest?.outcome === "changes_requested";
  const frozen = relay ? relay.at + 1 : 0;
  const label = (id: string) => runtime.agents.find((a) => a.agentId === id)?.displayName ?? id;
  const allowed = (id: string) =>
    !!runtime.agents.some(
      (a) =>
        a.agentId === id &&
        a.status === "active" &&
        (!a.questProjects?.length || a.questProjects.includes(q.category)) &&
        a.allowedScopes?.includes("quests:write"),
    ) &&
    !!links.value?.some(
      (c) =>
        c.authorized &&
        !c.revokedAt &&
        !c.linkRevokedAt &&
        (!runtime.agents.find((a) => a.agentId === id)?.questProjects?.length ||
          (c.allowedAgentIds?.length ?? 1) === 1) &&
        (c.linkedAgentId === id || c.allowedAgentIds?.includes(id)) &&
        c.scopes.includes("quests:write"),
    );
  const patch = (i: number, p: Partial<RelayLeg>) =>
    revise({ ...plan, legs: plan.legs.map((l, n) => (i === n ? { ...l, ...p } : l)) });
  const locked =
    busy ||
    !links.value ||
    !plan.legs.length ||
    plan.version !== q.updatedAt ||
    plan.legs.slice(frozen).some((l) => !allowed(l.agentId) || !l.ask.trim());
  async function save() {
    if (!port.relay || locked) return;
    const summary = plan.legs.map((l, i) => i + 1 + ". " + label(l.agentId) + "　" + (l.ask || q.title)).join("\n");
    if (
      !(await confirm(
        "引き継ぎ順を保存しますか？",
        summary + "\n最後の工程は必ず人が確認します。登録後の作業は接続先で開始してください。",
        "順番を保存",
      ))
    )
      return;
    void run(
      async () => {
        await port.relay!.set(q, plan.legs);
        await refresh();
      },
      () => {
        clear();
        edit(false);
      },
      "引き継ぎ順を保存しました",
    );
  }
  async function advance() {
    if (!current || !relay || busy || (!approved && (!report.note.trim() || report.version !== q.updatedAt))) return;
    const path = "/v1/quests/" + encodeURIComponent(q.id) + "/relay/advance";
    const args = {
      operationId: report.operationId,
      legId: current.id,
      expectedUpdatedAt: q.updatedAt,
      ...(approved ? {} : { note: report.note.trim() }),
    };
    const call = (dryRun: boolean) =>
      repo.request<Progress>(path, { method: "POST", body: JSON.stringify({ ...args, dryRun }) });
    void run(
      async () => {
        const preview = await call(true);
        const verb = preview.reviewRequired ? "確認を依頼" : next ? "次の担当へ渡す" : "成果を受領";
        const details = preview.reviewRequired
          ? "確認依頼を別のQuestとして追加します。"
          : next
            ? "次の担当　" + label(next.agentId) + "\n" + next.ask
            : "元のQuestの完了は別の操作です。";
        if (
          !(await confirm(
            verb + "しますか？",
            label(current.agentId) + "\n" + (approved ? current.note || "" : report.note) + "\n\n" + details,
            verb,
          ))
        )
          return null;
        const result = await call(false);
        await refresh();
        return result;
      },
      (result) => {
        if (result) {
          reset();
          if (result.request) navigate("request", result.request.id);
        }
      },
    );
  }
  if (!relay && !editing)
    return (
      <Bar>
        <Ghost
          icon="ListPlus"
          onClick={() => {
            clear();
            edit(true);
          }}
        >
          引き継ぎ順を設定
        </Ghost>
      </Bar>
    );
  return (
    <Group
      title="引き継ぎ順"
      action={
        !editing &&
        current && (
          <Btn
            icon="Pencil"
            onClick={() => {
              clear();
              edit(true);
            }}
          >
            次の工程を編集
          </Btn>
        )
      }
    >
      {editing ? (
        <form
          className="fxRelay"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Hint>最大6工程。開始済みの工程は変更できません。</Hint>
          {!links.value && <Wait error={links.error} reload={links.reload} />}
          {plan.legs.map((leg, i) =>
            i < frozen ? (
              <Line key={i} title={i + 1 + ". " + label(leg.agentId)} detail={leg.ask} />
            ) : (
              <section key={i}>
                <div className="row between">
                  <h3>工程 {i + 1}</h3>
                  <Bar>
                    <Tool
                      icon="ArrowUp"
                      label={"工程" + (i + 1) + "を上へ"}
                      disabled={i <= frozen}
                      onClick={() => {
                        const legs = plan.legs.slice();
                        legs.splice(i, 1);
                        legs.splice(i - 1, 0, leg);
                        revise({ ...plan, legs });
                      }}
                    />
                    <Tool
                      icon="X"
                      label={"工程" + (i + 1) + "を外す"}
                      disabled={plan.legs.length === 1}
                      onClick={() => revise({ ...plan, legs: plan.legs.filter((_, n) => n !== i) })}
                    />
                  </Bar>
                </div>
                <Field label="担当AI">
                  <select required value={leg.agentId} onChange={(e) => patch(i, { agentId: e.target.value })}>
                    <option value="">接続済みのAIを選択</option>
                    {runtime.agents
                      .filter((a) => a.status === "active" || a.agentId === leg.agentId)
                      .map((a) => (
                        <option key={a.agentId} value={a.agentId} disabled={!allowed(a.agentId)}>
                          {a.displayName}
                          {allowed(a.agentId) ? "" : "（接続・権限を確認）"}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="依頼すること">
                  <textarea
                    required
                    rows={2}
                    maxLength={500}
                    value={leg.ask}
                    onChange={(e) => patch(i, { ask: e.target.value })}
                  />
                </Field>
                {i === plan.legs.length - 1 ||
                runtime.agents.some((a) => a.agentId === leg.agentId && a.reviewRequired) ? (
                  <Hint>この工程の後に人の確認が必要です。</Hint>
                ) : (
                  <Check checked={leg.check} onChange={(check) => patch(i, { check })}>
                    次の担当に渡す前に確認する
                  </Check>
                )}
              </section>
            ),
          )}
          {links.value && !runtime.agents.some((a) => allowed(a.agentId)) && (
            <Line title="MCP 接続とQuestの更新権限を確認" to="connections" />
          )}
          {plan.version !== q.updatedAt && (
            <Notice>Questが更新されました。入力を控え、編集を開き直してください。</Notice>
          )}
          <Bar>
            <Btn
              disabled={plan.legs.length >= 6}
              icon="Plus"
              onClick={() => revise({ ...plan, legs: [...plan.legs, { agentId: "", ask: "", check: true }] })}
            >
              工程を追加
            </Btn>
            <Btn
              onClick={async () => {
                if (dirty && !(await confirm("編集を破棄しますか？", "保存済みの順番は変わりません。", "破棄する")))
                  return;
                clear();
                edit(false);
              }}
            >
              キャンセル
            </Btn>
            <Primary type="submit" disabled={locked}>
              引き継ぎ順を保存
            </Primary>
          </Bar>
        </form>
      ) : (
        <>
          {relay?.legs.map((leg, i) => (
            <Line
              key={leg.id}
              lead={<Avatar id={leg.agentId} />}
              title={i + 1 + ". " + label(leg.agentId)}
              detail={[leg.ask, leg.note].filter(Boolean).join("　·　")}
              action={<Badge gold={i === relay.at}>{leg.completedAt ? "済" : i === relay.at ? "現在" : "待ち"}</Badge>}
            />
          ))}
          {review && (
            <Line
              title={approved ? "確認済み" : changes ? "修正の依頼" : "人の回答待ち"}
              detail={review.humanRequest?.response || review.title}
              to="request"
              arg={review.id}
              icon="Inbox"
            />
          )}
          {current && (!current.reviewQuestId || changes || approved) && (
            <>
              {!approved && (
                <Field label="今回の成果" hint="あなたが代理で報告する場合だけ入力してください。">
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={report.note}
                    onChange={(e) =>
                      write({ operationId: crypto.randomUUID(), version: q.updatedAt, note: e.target.value })
                    }
                  />
                </Field>
              )}
              {next && !allowed(next.agentId) && links.value && (
                <Line title="次の担当の接続を確認" to="connections" arg={next.agentId} />
              )}
              <Bar>
                <Primary
                  disabled={
                    busy ||
                    (!!next && !allowed(next.agentId)) ||
                    (!approved && (!report.note.trim() || report.version !== q.updatedAt))
                  }
                  onClick={() => void advance()}
                >
                  {approved ? (next ? "次の担当へ渡す" : "成果を受領") : "報告内容を確認"}
                </Primary>
              </Bar>
            </>
          )}
        </>
      )}
    </Group>
  );
}
