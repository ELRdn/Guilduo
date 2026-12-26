import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Quest, PrivateReviewDraft, HandoffState } from "../../types/questforge.ts";
import { isRecurringQuest, occursOnDate, completedOn } from "../../shared/quest-schedule.ts";
import { validateReviewAnswer } from "../../shared/review-form.ts";
import { questImageEditor, type LocalImageDraft } from "../all-for-adhd/images.ts";
import { QuestForgeApiError } from "../repository.ts";
import { runHandoff, canTransition } from "../relay-forge/adapter.ts";
import {
  useFocus,
  useDraft,
  active,
  work,
  status,
  stamp,
  dayLabel,
  duration,
  normalize,
  awaiting,
  clock,
  short,
  questTitle,
  useLoad,
} from "./model.ts";
import { QuestNetwork, Assignment, canSuggest } from "./Planning.tsx";
import { MentionSummary } from "./Alerts.tsx";
import { Relay } from "./Relay.tsx";
import { Ask, Stage } from "./Home.tsx";
import {
  Bar,
  Tool,
  Btn,
  Ghost,
  Primary,
  Title,
  Group,
  Line,
  Empty,
  Notice,
  Hint,
  Wait,
  Avatar,
  Field,
  End,
  Pairs,
  Check,
  Tabs,
  Bookmark,
  Icon,
  Badge,
  toggleId,
} from "./ui.tsx";

type Editor = ReturnType<typeof questImageEditor>;
function Attachments({
  q,
  kind,
  holder,
  ids,
  local,
}: {
  q: Quest;
  kind: "reference" | "review" | "response";
  holder?: RefObject<Editor | null>;
  ids?: string[];
  local?: { state?: LocalImageDraft; onEdit: (state: LocalImageDraft) => void };
}) {
  const { port } = useFocus();
  const changes = useRef(local);
  changes.current = local;
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current || !port.images) return;
    const control = questImageEditor(
      port.images,
      q,
      kind,
      ids,
      local && { state: local.state, onEdit: (state) => changes.current?.onEdit(state) },
    );
    if (holder) holder.current = control;
    host.current.replaceChildren(control.element);
    return () => {
      control.dispose();
      if (holder) holder.current = null;
    };
  }, [q.id, kind, port]);
  return <div className="fxImages" ref={host} />;
}
function Artifact({ url }: { url?: string }) {
  if (!url) return null;
  try {
    const value = new URL(url);
    if (value.protocol === "https:" && !value.username && !value.password)
      return (
        <a className="fxArtifact" href={value.href} target="_blank" rel="noreferrer noopener">
          成果物を開く　{value.hostname}
          <Icon name="ArrowUpRight" />
        </a>
      );
  } catch {
    /* Leave an invalid reference inert. */
  }
  return <p className="wProse">{url}</p>;
}

type Draft = {
  mode: "approve" | "revise" | "";
  comment: string;
  selectedIds: string[];
  answerText: string;
  attachmentIds?: string[];
  local?: LocalImageDraft;
  version: string;
};
export function RequestDetail({ q, foot }: { q: Quest; foot?: HTMLElement | null }) {
  const { port, repo, quests, run, confirm, refresh, busy, drafts, navigate, back } = useFocus(),
    rq = q.humanRequest!;
  const [tab, select] = useState("成果物"),
    [editing, edit] = useState(false),
    [checked, check] = useState(false);
  const [d, set, clear, dirty] = useDraft<Draft>("answer-" + q.id, () => ({
    mode: "",
    comment: "",
    selectedIds: [],
    answerText: "",
    version: q.updatedAt,
  }));
  const [problem, setProblem] = useState("");
  const field = useRef<HTMLFormElement>(null),
    images = useRef<Editor>(null),
    response = useRef<Editor>(null);
  const done = rq.status === "answered",
    held = rq.status === "deferred",
    source = quests.find((x) => x.id === rq.sourceQuestId);
  const approval = !rq.form || rq.form.kind === "approval" || !!rq.form.requireApproval;
  const change = (x: Partial<Draft>) => {
    set((old) => ({ ...old, version: dirty ? old.version : q.updatedAt, ...x }));
    check(false);
    setProblem("");
  };
  const changeImages = (local: LocalImageDraft) => change({ local });
  const editVersion = useRef(d);
  editVersion.current = d;
  async function changeMode(mode: Draft["mode"]) {
    if (busy || mode === d.mode) return;
    if (
      d.mode &&
      (d.comment.trim() || response.current?.hasAttachments()) &&
      !(await confirm(
        "回答を切り替えますか？",
        "今のコメントと回答用の添付を外します。選択した候補は残ります。",
        "切り替える",
      ))
    )
      return;
    if (d.mode) {
      response.current?.discardAttachments();
      change({ mode, comment: "", attachmentIds: [], local: undefined });
    } else change({ mode });
  }
  const focusAnswer = () => {
    edit(true);
    requestAnimationFrame(() => {
      const form = field.current;
      if (!form) return;
      form.scrollIntoView({ block: "nearest" });
      form.querySelector<HTMLElement>("[aria-pressed=true],.wHeading h2")?.focus({ preventScroll: true });
    });
  };
  async function submit(action: "answer" | "approve" | "revise" | "resume" | "defer" | "seen") {
    const answer = ["answer", "approve", "revise"].includes(action);
    if (answer) {
      if (!checked || (approval && !d.mode)) return;
      if (action === "revise" && !d.comment.trim()) return setProblem("修正してほしい内容を記入してください。");
      try {
        validateReviewAnswer(
          rq.form,
          {
            selectedIds: d.selectedIds.length ? d.selectedIds : undefined,
            answerText: d.answerText.trim() || undefined,
          },
          rq.attachmentIds || [],
        );
      } catch {
        return setProblem("選択肢または回答欄を確認してください。");
      }
      if (rq.form?.kind === "image" && !images.current?.canCompare())
        return setProblem("すべての比較画像の読み込みを確認してください。");
      const text = [
        action === "approve" ? "修正なし" : action === "revise" ? "修正あり" : "回答のみ",
        ...(rq.form?.options ?? []).filter((o) => d.selectedIds.includes(o.id)).map((o) => o.label),
        d.answerText,
        d.comment,
        ...(response.current?.attachmentNames() || []),
      ]
        .filter(Boolean)
        .join("\n");
      if (
        !(await confirm("回答を記録しますか？", text + "\n\n元のQuestの完了と成果の受領は別の操作です。", "回答を記録"))
      )
        return;
    }
    if (dirty && d.version !== q.updatedAt && action !== "resume") {
      setProblem("依頼が更新されています。入力を控え、下書きを破棄して最新の依頼をご確認ください。");
      return;
    }
    await run(
      async () => {
        if (action === "seen") {
          const params = { action, expectedUpdatedAt: q.updatedAt };
          await repo.respondHumanReview(q.id, { ...params, dryRun: true });
          await repo.respondHumanReview(q.id, { ...params, dryRun: false });
          await refresh();
          return;
        }
        if (answer && q.requester?.type === "agent") {
          const check = await repo.listAgents(false);
          if (
            !Array.isArray(check.agents) ||
            !check.agents.some((a) => a.agentId === q.requester!.id && a.status === "active")
          )
            throw Error("依頼元のエージェントの参加状態を確認してください。");
        }
        if (answer && editVersion.current !== d) throw Error("回答内容が変更されました。もう一度ご確認ください。");
        if (action === "defer" && d.local && !response.current)
          throw Error("回答を開いて画像を確認してから保留してください。");
        const attachmentIds = response.current ? await response.current.save() : (d.attachmentIds ?? []);
        const saved: PrivateReviewDraft = {
          mode: d.mode,
          comment: d.comment,
          selectedIds: d.selectedIds,
          answerText: d.answerText,
          attachmentIds,
        };
        let restored: PrivateReviewDraft | undefined;
        const next = await port.answer(
          q,
          action,
          answer ? d.comment.trim() : "",
          answer ? attachmentIds : [],
          action === "defer" && !dirty && !attachmentIds.length ? undefined : saved,
          (v) => {
            restored = v;
          },
          () => !answer || (!!field.current?.isConnected && editVersion.current === d),
        );
        return { restored, version: next.updatedAt };
      },
      (result) => {
        if (action === "seen") {
          if (dirty) change({ version: port.quests().find((x) => x.id === q.id)?.updatedAt || q.updatedAt });
          return;
        }
        if (action === "resume") {
          const restore = result?.restored;
          if (restore) set({ ...restore, version: result!.version });
          else clear({ ...d, version: result!.version });
          check(false);
          focusAnswer();
        } else {
          edit(false);
          clear();
          check(false);
          drafts.delete("answer-" + q.id);
        }
      },
      action === "resume"
        ? undefined
        : action === "seen"
          ? "既読にしました"
          : action === "defer"
            ? "保留しました"
            : "回答を記録しました",
    );
  }
  const controls = (
    <div className="foot">
      <span className="fill">
        <Badge gold={!held}>{held ? "保留中" : "判断待ち"}</Badge>
      </span>
      {!held && (
        <Btn icon="Clock3" onClick={() => void submit("defer")} disabled={busy}>
          保留する
        </Btn>
      )}
      <Primary onClick={held ? () => void submit("resume") : focusAnswer} disabled={busy}>
        {held || dirty ? "回答を再開" : "回答する"}
      </Primary>
    </div>
  );
  return (
    <>
      {foot ? <h1 tabIndex={-1}>{q.title}</h1> : <Title action={<Bookmark item={"quest:" + q.id} />}>{q.title}</Title>}
      <div className="byline">
        <Avatar id={q.requester?.id} />
        <b>{q.requester?.label || "依頼者"}</b>からの確認依頼<time>{stamp(q.createdAt)}</time>
        {!rq.seenAt && !editing && (
          <Ghost disabled={busy} onClick={() => void submit("seen")}>
            既読にする
          </Ghost>
        )}
      </div>
      <div className="tabs">
        {["成果物", "議論", "関連する記憶"].map((s, i) => (
          <Btn
            key={s}
            className=""
            icon={["FileText", "MessagesSquare", "BookOpen"][i]}
            disabled={editing}
            aria-pressed={s === tab}
            onClick={() => select(s)}
          >
            {s}
          </Btn>
        ))}
      </div>
      {tab === "成果物" && (
        <>
          <Group title="確認してほしいこと">
            <p className="wProse">{rq.checkTarget}</p>
            {rq.reason && <p className="wProse">{rq.reason}</p>}
            <Artifact url={rq.artifactUrl} />
            {q.completionCriteria && <Hint>完了条件　{q.completionCriteria}</Hint>}
            {!!rq.attachmentIds?.length && <Attachments q={q} kind="review" holder={images} />}
          </Group>
          {source && <Line title={source.title} detail="元のQuest" icon="ListChecks" to="task" arg={source.id} />}
          {done ? (
            <Group title="記録した回答">
              <Notice icon="CircleCheckBig">
                {rq.outcome === "approved" ? "修正なし" : rq.outcome === "changes_requested" ? "修正あり" : "回答済み"}
                　{stamp(rq.respondedAt)}
              </Notice>
              <p className="wProse">
                {[
                  ...(rq.form?.options || []).filter((x) => rq.selectedIds?.includes(x.id)).map((x) => x.label),
                  rq.answerText,
                  rq.response,
                ]
                  .filter(Boolean)
                  .join("\n")}
              </p>
            </Group>
          ) : !editing ? (
            <>
              {foot ? createPortal(controls, foot) : controls}
              {d.local && (
                <div hidden>
                  <Attachments
                    q={q}
                    kind="response"
                    holder={response}
                    ids={d.attachmentIds}
                    local={{ state: d.local, onEdit: changeImages }}
                  />
                </div>
              )}
            </>
          ) : (
            <form
              ref={field}
              className="fxResponse"
              inert={busy}
              onSubmit={(e) => {
                e.preventDefault();
                if (!approval || d.mode) void submit(approval && d.mode ? d.mode : "answer");
              }}
            >
              <Group
                title="あなたの回答"
                action={
                  <Tool
                    label="下書きを残して閉じる"
                    icon="X"
                    disabled={busy}
                    onClick={() => {
                      edit(false);
                      check(false);
                    }}
                  />
                }
              >
                {approval && (
                  <Bar>
                    {(["approve", "revise"] as const).map((m) => (
                      <Btn key={m} aria-pressed={d.mode === m} onClick={() => void changeMode(m)}>
                        {m === "approve" ? "修正なし" : "修正あり"}
                      </Btn>
                    ))}
                  </Bar>
                )}
                {rq.form?.options?.map((o) => (
                  <Check
                    key={o.id}
                    checked={d.selectedIds.includes(o.id)}
                    onChange={(b) =>
                      change({
                        selectedIds:
                          rq.form?.kind === "multiple" || (rq.form?.kind === "image" && (rq.form.max ?? 1) > 1)
                            ? toggleId(d.selectedIds, o.id, b)
                            : b
                              ? [o.id]
                              : [],
                      })
                    }
                  >
                    {o.label}
                  </Check>
                ))}
                {rq.form?.kind === "text" && (
                  <Field label="回答">
                    <textarea
                      required
                      rows={3}
                      maxLength={2000}
                      value={d.answerText}
                      onChange={(e) => change({ answerText: e.target.value })}
                    />
                  </Field>
                )}
                <Field label={d.mode === "revise" ? "修正してほしい内容" : "コメント（任意）"}>
                  <textarea
                    value={d.comment}
                    rows={3}
                    maxLength={2000}
                    required={d.mode === "revise"}
                    onChange={(e) => change({ comment: e.target.value })}
                  />
                </Field>
                <Attachments
                  kind="response"
                  q={q}
                  holder={response}
                  ids={d.attachmentIds}
                  local={{ state: d.local, onEdit: changeImages }}
                />
                <Check checked={checked} disabled={busy || (approval && !d.mode)} onChange={check}>
                  内容を確認し、この回答を記録します
                </Check>
              </Group>
              <Bar>
                <Btn disabled={busy} onClick={() => void submit("defer")}>
                  保留する
                </Btn>
                <Primary disabled={busy || !checked || (approval && !d.mode)} type="submit">
                  回答内容を確認
                </Primary>
              </Bar>
            </form>
          )}
          {!!problem && (
            <p role="alert" className="wError">
              {problem}
            </p>
          )}
          {dirty && !held && !done && (
            <Ghost
              disabled={busy}
              onClick={async () => {
                if (await confirm("下書きを破棄しますか？", "この回答の入力を消します。", "破棄する")) {
                  clear();
                  setProblem("");
                  edit(false);
                  check(false);
                }
              }}
            >
              下書きを破棄
            </Ghost>
          )}
        </>
      )}
      {tab === "議論" && <Discussion q={source ?? q} />}
      {tab === "関連する記憶" && <Related q={source ?? q} />}
    </>
  );
}

export function Requests() {
  const { quests, route } = useFocus();
  const [filter, change] = useState(route.id === "deferred" ? "deferred" : "all");
  const [query, search] = useState("");
  const req = quests.find((q) => q.id === route.id && q.humanRequest);
  if (route.page === "request" && req) return <RequestDetail q={req} />;
  const items = quests.filter(
    (q) =>
      q.humanRequest &&
      active(q) &&
      normalize(q.title + " " + q.requester?.label).includes(normalize(query)) &&
      (filter === "all" || (filter === "unread" && !q.humanRequest.seenAt) || filter === q.humanRequest.status),
  );
  const alerts = route.page === "alerts";
  return (
    <>
      <Title action={<Tool icon="Bell" to="notifications" label="通知設定" />}>{alerts ? "通知" : "受信トレイ"}</Title>
      <div className="directoryFinder">
        <Icon name="Search" />
        <input
          type="search"
          aria-label="確認依頼を検索"
          placeholder="確認依頼を検索"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <Tabs
        value={filter}
        onChange={change}
        choices={[
          ["all", "すべて"],
          ["pending", "判断待ち"],
          ["unread", "未読"],
          ["deferred", "保留中"],
          ["answered", "回答済み"],
        ]}
      />
      <Group title={"確認依頼　" + items.length + "件"}>
        {items.map((q) => (
          <Btn className="item" key={q.id} to="request" arg={q.id}>
            <span className="row">
              <Avatar id={q.requester?.id} />
              <span className="itemname">{q.requester?.label || "依頼者"}</span>
              <time>{stamp(q.createdAt)}</time>
              {!q.humanRequest?.seenAt && <i className="flag" role="img" aria-label="未読" />}
            </span>
            <strong>{q.title}</strong>
            <span className="row">
              <Icon name="Inbox" />
              {awaiting(q) ? "判断待ち" : q.humanRequest?.status === "deferred" ? "保留中" : "回答済み"}
            </span>
          </Btn>
        ))}
        {!items.length && <Empty>該当する依頼はありません。</Empty>}
      </Group>
      {(filter === "all" || filter === "unread") && <MentionSummary query={query} />}
      {filter === "all" && !query && (
        <>
          <Group title="作業報告">
            {quests
              .filter((q) => active(q) && !q.done && q.assignee.handoffState === "review_required")
              .map((q) => (
                <Line key={q.id} title={q.title} detail={q.assignee.label} to="task" arg={q.id} />
              ))}
            <Line title="引き継ぎとレビュー" to="review" icon="ClipboardCheck" />
          </Group>
        </>
      )}
    </>
  );
}

function Related({ q }: { q: Quest }) {
  const { runtime, repo } = useFocus();
  const { value, error, reload } = useLoad(
    () =>
      runtime.knowledgePort
        ? repo.knowledge<import("../../shared/knowledge.ts").KnowledgeSearch>("/search", { questId: q.id, limit: 20 })
        : Promise.resolve(null),
    q.id,
  );
  return (
    <Group
      title="関連する記憶"
      action={
        runtime.knowledgePort && (
          <Ghost to="newMemory" arg={"quest:" + q.id} icon="Plus">
            記憶を追加
          </Ghost>
        )
      }
    >
      {value === null ? (
        <Line title="記憶の利用状況を確認" to="sharing" />
      ) : !value ? (
        <Wait error={error} reload={reload} />
      ) : value.items.length ? (
        value.items.map((k) => <Line key={k.id} title={k.title} detail={short(k.content)} to="memory" arg={k.id} />)
      ) : (
        <Hint>関連する記憶はまだありません。</Hint>
      )}
    </Group>
  );
}
function Discussion({ q }: { q: Quest }) {
  const { prefs, focus, navigate, drafts } = useFocus(),
    link = prefs.sources.find((s) => s.questId === q.id);
  const [channel, set] = useState("");
  return (
    <Group title="議論" desc="送信前に共有先と本文を確認できます。">
      {link && (
        <Line
          title={link.post ? "元の投稿を開く" : "元の会議を開く"}
          icon="MessageSquare"
          onClick={() => navigate("chat", link.channel, link.post)}
        />
      )}
      <Field label="相談するチャンネル">
        <select value={channel} onChange={(e) => set(e.target.value)}>
          <option value="">選択してください</option>
          {focus.channels
            .filter((c) => c.status === "open" && !c.meeting)
            .map((c) => (
              <option key={c.id} value={c.id}>
                # {c.name}
                {c.shared ? "（チーム）" : ""}
              </option>
            ))}
        </select>
      </Field>
      <Bar>
        <Btn
          disabled={!channel}
          icon="MessagesSquare"
          onClick={() => {
            drafts.set("from-quest:" + channel, { title: q.title, questId: q.id });
            navigate("chat", channel);
          }}
        >
          チャットで下書き
        </Btn>
        <Ghost to="channels" icon="Plus">
          チャンネルを作成
        </Ghost>
      </Bar>
    </Group>
  );
}

export interface FromPost {
  title: string;
  content: string;
  channel: string;
  post: string;
}
function Edit({ q }: { q?: Quest }) {
  const {
    port,
    route,
    runtime,
    run,
    quests,
    today,
    prefs,
    updatePrefs,
    refresh,
    confirm,
    drafts,
    replace,
    notice,
    back,
  } = useFocus();
  const id = route.id || "",
    seed = drafts.get("quest-source:" + id) as FromPost | undefined;
  const [problem, describe] = useState(""),
    [uncertain, hold] = useState(false);
  const [d, set, reset, dirty] = useDraft("edit-quest:" + id, () => ({
    title: q?.title || seed?.title.slice(0, 80) || "",
    notes: q?.notes || seed?.content.slice(0, 180) || "",
    category: q?.category ?? (id.startsWith("project:") ? id.slice(8) : ""),
    scheduledDate: q?.scheduledDate ?? (/^\d{4}-\d{2}-\d{2}$/.test(id) ? id : today),
    scheduledTime: q?.scheduledTime ?? route.sub?.split("|")[0] ?? "",
    dueDate: q?.dueDate ?? "",
    estimatedMinutes: String(q?.estimatedMinutes ?? route.sub?.split("|")[1] ?? 30),
    repeat: q?.repeat ?? "none",
    kind: q?.kind ?? "todo",
    planningMode: q?.planningMode ?? "on_date",
    owner:
      q?.assignee.type === "agent"
        ? q.assignee.id
        : q?.assignee.type === "human"
          ? "member:" + q.assignee.id
          : id.startsWith("assign:")
            ? id.slice(7)
            : "self",
    parentQuestId: q?.parentQuestId ?? (id.startsWith("parent:") ? id.slice(7) : ""),
    dependencyIds: q?.dependencyIds ?? [],
    completionCriteria: q?.completionCriteria ?? "",
    nextAction: q?.nextAction ?? "",
    tags: (q?.tags || []).join("、"),
    updatedAt: q?.updatedAt,
  }));
  const patch = (value: Partial<typeof d>) => {
    describe("");
    set({ ...d, ...value });
  };
  const others = quests.filter((x) => x.id !== q?.id && work(x) && active(x));
  const agents = runtime.agents.filter((a) => a.status === "active");
  const { value: links } = useLoad(() => port.mcp.connections(), "assign-links");
  const owner = agents.find((x) => x.agentId === d.owner);
  const changedOwner =
    (!q && d.owner !== "self") ||
    (q &&
      (q.assignee.type === "self"
        ? "self"
        : q.assignee.type === "human"
          ? "member:" + q.assignee.id
          : q.assignee.id) !== d.owner);
  async function save() {
    if (!d.title.trim()) return describe("Questのタイトルを入力してください。");
    if (d.scheduledTime && !d.scheduledDate) return describe("時刻を設定するには予定日も指定してください。");
    if (d.dueDate && d.scheduledDate > d.dueDate) return describe("期限は予定日以降にしてください。");
    if (q && q.updatedAt !== d.updatedAt)
      return describe("編集中に更新がありました。現在の入力を控えて、最新の内容をご確認ください。");
    if (q?.relay && changedOwner) return describe("進行中の引き継ぎは詳細画面で次の工程を編集してください。");
    if (owner?.questProjects?.length && !owner.questProjects.includes(d.category.trim()))
      return describe("このAIの対象プロジェクトに変更するか、担当者を選び直してください。");
    if (changedOwner && d.owner !== "self") {
      if (
        !owner ||
        !owner.allowedScopes?.includes("quests:write") ||
        !links?.some((c) => c.authorized && c.agentIds.includes(owner.agentId))
      )
        return describe("担当AIの接続とQuestの更新権限を確認してください。");
      if (
        !(await confirm(
          "仕事を割り当てますか？",
          owner.displayName + "　·　" + d.title + "\n引き継ぎ待ちで登録します。",
          "割り当てる",
        ))
      )
        return;
    }
    const input: Record<string, unknown> = {
      title: d.title.trim(),
      notes: d.notes,
      category: d.category.trim(),
      scheduledDate: d.scheduledDate,
      scheduledTime: d.scheduledTime,
      dueDate: d.dueDate,
      estimatedMinutes: Number(d.estimatedMinutes),
      repeat: d.repeat,
      planningState: d.scheduledDate ? "scheduled" : "backlog",
      planningMode: d.planningMode,
      parentQuestId: d.parentQuestId,
      dependencyIds: d.dependencyIds,
      completionCriteria: d.completionCriteria,
      nextAction: d.nextAction,
      tags: d.tags
        .split(/[,、]/)
        .map((t) => t.trim())
        .filter(Boolean),
    };
    if (!q) input.kind = d.kind;
    if (changedOwner)
      input.assignee = owner
        ? { type: "agent", id: owner.agentId, label: owner.displayName, handoffState: "ready" }
        : { type: "self", id: "self", label: "自分", handoffState: "none" };
    void run(
      async () => {
        let next: Quest;
        try {
          next = q ? await port.update(q, input) : await port.create(input);
        } catch (e) {
          if (!(e instanceof QuestForgeApiError) || e.status >= 500 || e.status === 0 || e.status === 409) hold(true);
          throw e;
        }
        let linked = true;
        if (seed?.channel)
          try {
            await updatePrefs({
              sources: [...prefs.sources, { questId: next.id, channel: seed.channel, post: seed.post || undefined }],
            });
          } catch {
            linked = false;
          }
        return { next, linked };
      },
      ({ next, linked }) => {
        reset();
        drafts.delete("quest-source:" + id);
        replace("task", next.id);
        notice(
          !linked
            ? "Questを保存しました。出典の紐付けは未完了です。"
            : q
              ? "Questを更新しました"
              : "Questを追加しました",
        );
      },
    );
  }
  async function cancel() {
    if (dirty && !(await confirm("変更を破棄しますか？", "入力した内容を消して戻ります。", "破棄する"))) return;
    reset();
    drafts.delete("quest-source:" + id);
    back();
  }
  return (
    <>
      <Title>{q ? "Questを編集" : "Questを追加"}</Title>
      {seed?.channel && (
        <Notice>
          確認した投稿の内容をQuestに保存します。担当AIにも表示されるため、共有する範囲を調整してください。
        </Notice>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!uncertain) void save();
        }}
      >
        <Field label="タイトル">
          <input
            name="title"
            required
            maxLength={80}
            placeholder="何をしますか？"
            value={d.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </Field>
        <Field label="説明">
          <textarea rows={3} maxLength={180} value={d.notes} onChange={(e) => patch({ notes: e.target.value })} />
        </Field>
        <Pairs>
          <Field label="担当">
            <select disabled={!!q?.relay} value={d.owner} onChange={(e) => patch({ owner: e.target.value })}>
              <option value="self">自分</option>
              {q?.assignee.type === "human" && <option value={"member:" + q.assignee.id}>{q.assignee.label}</option>}
              {q?.assignee.type === "agent" && !agents.some((a) => a.agentId === q.assignee.id) && (
                <option value={q.assignee.id}>{q.assignee.label}</option>
              )}
              {agents.map((a) => (
                <option key={a.agentId} value={a.agentId}>
                  {a.displayName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="プロジェクト">
            <input
              maxLength={40}
              list="fxProjects"
              placeholder="未設定"
              value={d.category}
              onChange={(e) => patch({ category: e.target.value })}
            />
            <datalist id="fxProjects">
              {[...new Set([...prefs.projects, ...others.map((x) => x.category).filter(Boolean)])].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </Pairs>
        {!!owner?.questProjects?.length && (
          <Hint>このAIが担当できるプロジェクト　{owner.questProjects.join("、")}</Hint>
        )}
        {!!owner && !links?.some((c) => c.agentIds.includes(d.owner)) && (
          <Notice>
            このAIの接続を確認してください。
            <Ghost to="connections" arg={d.owner}>
              MCP 接続へ
            </Ghost>
          </Notice>
        )}
        <Group title="予定と期限">
          <Pairs>
            <Field label="予定日">
              <input
                type="date"
                value={d.scheduledDate}
                onChange={(e) =>
                  patch({ scheduledDate: e.target.value, ...(!e.target.value ? { scheduledTime: "" } : {}) })
                }
              />
            </Field>
            <Field label="開始時刻">
              <input type="time" value={d.scheduledTime} onChange={(e) => patch({ scheduledTime: e.target.value })} />
            </Field>
            <Field label="見積もり（分）">
              <input
                type="number"
                min="0"
                max="1440"
                required
                value={d.estimatedMinutes}
                onChange={(e) => patch({ estimatedMinutes: e.target.value })}
              />
            </Field>
            <Field label="期限">
              <input type="date" value={d.dueDate} onChange={(e) => patch({ dueDate: e.target.value })} />
            </Field>
            <Field label="繰り返し">
              <select value={d.repeat} onChange={(e) => patch({ repeat: e.target.value as Quest["repeat"] })}>
                {Object.entries({ none: "なし", daily: "毎日", weekdays: "平日", weekly: "毎週", monthly: "毎月" }).map(
                  ([key, t]) => (
                    <option value={key} key={key}>
                      {t}
                    </option>
                  ),
                )}
              </select>
            </Field>
            <Field label="表示する日">
              <select
                value={d.planningMode}
                onChange={(e) => patch({ planningMode: e.target.value as Quest["planningMode"] })}
              >
                <option value="on_date">予定日のみ</option>
                <option value="until_due">期限まで</option>
              </select>
            </Field>
          </Pairs>
        </Group>
        <details>
          <summary>完了条件と関連する仕事</summary>
          <Field label="完了条件">
            <textarea
              rows={2}
              maxLength={300}
              value={d.completionCriteria}
              onChange={(e) => patch({ completionCriteria: e.target.value })}
            />
          </Field>
          <Field label="次にやること">
            <input maxLength={180} value={d.nextAction} onChange={(e) => patch({ nextAction: e.target.value })} />
          </Field>
          <Field label="タグ" hint="読点で区切って6件まで">
            <input value={d.tags} onChange={(e) => patch({ tags: e.target.value })} />
          </Field>
          <Field label="親Quest">
            <select value={d.parentQuestId} onChange={(e) => patch({ parentQuestId: e.target.value })}>
              <option value="">なし</option>
              {others.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </Field>
          <Group title="先に終える仕事">
            {others.map((x) => (
              <Check
                key={x.id}
                checked={d.dependencyIds.includes(x.id)}
                onChange={(v) => patch({ dependencyIds: toggleId(d.dependencyIds, x.id, v) })}
              >
                {x.title}
              </Check>
            ))}
          </Group>
        </details>
        {problem && (
          <p className="wError" role="alert">
            {problem}
          </p>
        )}
        {uncertain && (
          <Notice>
            再送を止めました。入力を控え、保存状況を確認してください。
            <Btn onClick={() => void refresh()}>最新の状態を確認</Btn>
            <Btn to="board">Quest一覧</Btn>
          </Notice>
        )}
        <End cancel={cancel} dirty={dirty} disabled={uncertain}>
          {q ? "変更を保存" : "Questを追加"}
        </End>
      </form>
    </>
  );
}
function Handoff({ q }: { q: Quest }) {
  const { port, runtime, run, refresh, confirm, repo } = useFocus();
  const [note, write] = useState("");
  const state = q.assignee.handoffState;
  const next: [HandoffState, string][] = [
    ["ready", "引き継ぎ待ちにする"],
    ["working", state === "review_required" ? "修正を依頼" : "作業中にする"],
    ["blocked", "作業を保留"],
    ["review_required", "レビューを依頼"],
    ["accepted", "成果を受領"],
  ];
  async function transfer(target: HandoffState, label: string) {
    if (
      !(await confirm(
        label + "？",
        q.title + "\n" + q.assignee.label + "　·　" + status(q) + "\n" + (note || "元のQuestは完了しません。"),
        label,
      ))
    )
      return;
    void run(
      async () => {
        const current = (await repo.getQuest(q.id)) as { quest: Quest };
        if (current.quest.updatedAt !== q.updatedAt) throw Error("最新のQuestを確認してください。");
        if (state === "review_required" && (target === "accepted" || target === "working"))
          return port.review(q, target === "accepted", note);
        const response = await runHandoff(runtime.handoffPort, {
          questId: q.id,
          state: target,
          expectedState: state,
          note,
          dryRun: false,
        });
        if (!response.ok) throw Error("引き継ぎ状態を変更できませんでした。更新後の状態をご確認ください。");
        await refresh();
        return response.quest;
      },
      () => write(""),
      "引き継ぎを更新しました",
    );
  }
  return (
    <Group title="引き継ぎとレビュー">
      <Line
        title={q.assignee.label}
        detail={q.handoff?.note || status(q)}
        lead={<Avatar id={q.assignee.id} />}
        to="agent"
        arg={q.assignee.id}
      />
      <Artifact url={q.handoff?.artifactUrl} />
      {state !== "accepted" && (
        <>
          <Field label="引き継ぎコメント">
            <textarea rows={2} value={note} maxLength={500} onChange={(e) => write(e.target.value)} />
          </Field>
          <Bar>
            {next
              .filter(([s]) => canTransition(state, s))
              .map(([s, label]) => (
                <Btn
                  key={s}
                  disabled={
                    (!!q.relay && s === "accepted") || (state === "review_required" && s === "working" && !note.trim())
                  }
                  onClick={() => void transfer(s, label)}
                >
                  {label}
                </Btn>
              ))}
          </Bar>
        </>
      )}
    </Group>
  );
}

function Detail({ q }: { q: Quest }) {
  const { quests, run, port, refresh, today, confirm, navigate, busy } = useFocus();
  const recurring = isRecurringQuest(q),
    [date, setDate] = useState(today),
    [mode, set] = useState("詳細");
  const images = useRef<Editor>(null);
  const children = quests.filter((x) => x.parentQuestId === q.id && active(x));
  const requests = quests.filter((x) => x.humanRequest?.sourceQuestId === q.id);
  const open = active(q) && !q.done,
    available = !q.assignee || q.assignee.type !== "agent" || q.assignee.handoffState === "accepted";
  const completed = recurring && completedOn(q, date),
    due = recurring && occursOnDate(q, date);
  async function finish() {
    const remaining = children.filter((x) => !x.done);
    const label = recurring ? (completed ? "この日の完了を取り消す" : "この日を完了") : "Questを完了";
    if (
      !(await confirm(
        label + "しますか？",
        q.title +
          (recurring ? "\n" + dayLabel(date) : "") +
          (remaining.length ? "\n子Questは未完了のまま残ります。" : ""),
        label,
      ))
    )
      return;
    void run(
      async () => {
        if (recurring) await port.occurrence(q, date, !completed);
        else if (remaining.length) await port.finishParent(q, remaining, "only");
        else await port.complete(q);
      },
      undefined,
      completed ? "完了を取り消しました" : "完了を記録しました",
    );
  }
  return (
    <>
      <Title
        action={
          <Bar>
            <Bookmark item={"quest:" + q.id} />
            {active(q) && (
              <Btn to="editTask" arg={q.id} icon="Pencil">
                編集
              </Btn>
            )}
          </Bar>
        }
      >
        {q.title}
      </Title>
      <div className="byline">
        <Avatar id={q.assignee.type === "agent" ? q.assignee.id : undefined} />
        {q.assignee.label || "自分"}
        <span>{q.category}</span>
        <Stage q={q} />
      </div>
      <Tabs
        value={mode}
        onChange={set}
        choices={[
          ["詳細", "詳細"],
          ["議論", "議論"],
          ["記憶", "関連する記憶"],
        ]}
      />
      {mode === "詳細" && (
        <>
          {q.notes && <p className="wProse">{q.notes}</p>}
          {q.nextAction && <Notice>{q.nextAction}</Notice>}
          <Group title="予定">
            <Line
              icon="CalendarDays"
              title={q.scheduledDate ? dayLabel(q.scheduledDate) + "　" + q.scheduledTime : "予定なし"}
              detail={[
                q.estimatedMinutes ? duration(q.estimatedMinutes) : "",
                q.dueDate ? "期限　" + dayLabel(q.dueDate) : "",
              ]
                .filter(Boolean)
                .join("　")}
              action={
                <Ghost to="timer" arg={q.id} icon="Timer">
                  時間を記録
                </Ghost>
              }
            />
            {q.completionCriteria && <Line title="完了条件" detail={q.completionCriteria} />}
          </Group>
          {canSuggest(q) && (
            <Ghost icon="WandSparkles" to="decision" arg={q.id}>
              担当の提案
            </Ghost>
          )}
          {q.assignee.type === "agent" && open && !q.relay && <Handoff q={q} />}
          {open && (q.relay || available || q.assignee.type === "agent") && (
            <Relay key={q.id + ":" + (q.relay?.at ?? "none")} q={q} />
          )}
          {!!requests.length && (
            <Group title="確認依頼">
              {requests.map((x) => (
                <Line
                  key={x.id}
                  title={x.title}
                  detail={awaiting(x) ? "判断待ち" : x.humanRequest?.status === "deferred" ? "保留中" : "回答済み"}
                  to="request"
                  arg={x.id}
                />
              ))}
            </Group>
          )}
          {q.assignee.type === "self" && recurring && active(q) && (
            <Field label="完了を記録する日" hint={!due ? "この日は繰り返しの対象外です。" : undefined}>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          )}
          {active(q) && ((recurring && q.assignee.type === "self") || (open && !recurring && available)) && (
            <div className="fxFinish">
              <Bar>
                <Primary icon="Check" disabled={busy || (recurring && !due)} onClick={() => void finish()}>
                  {recurring ? (completed ? "この日の完了を取り消す" : "この日を完了") : "Questを完了"}
                </Primary>
              </Bar>
            </div>
          )}
          <Group
            title="関連する仕事"
            action={
              active(q) && (
                <Ghost icon="Plus" to="editTask" arg={"parent:" + q.id}>
                  子Quest
                </Ghost>
              )
            }
          >
            {q.parentQuestId && (
              <Line title={questTitle(quests, q.parentQuestId)} detail="親Quest" to="task" arg={q.parentQuestId} />
            )}
            {children.map((x) => (
              <Line key={x.id} title={x.title} detail={"子Quest　·　" + status(x)} to="task" arg={x.id} />
            ))}
            {q.dependencyIds?.map((id) => (
              <Line key={id} title={questTitle(quests, id)} detail="先に終える仕事" to="task" arg={id} />
            ))}
            {!children.length && !q.parentQuestId && !q.dependencyIds?.length && (
              <Hint>関連する仕事はありません。</Hint>
            )}
            {active(q) && (
              <Ghost to="network" arg={q.id} icon="Network">
                関連図を見る
              </Ghost>
            )}
          </Group>
          <details>
            <summary>添付画像</summary>
            <Attachments kind="reference" q={q} holder={images} />
            <Btn
              onClick={() =>
                void run(
                  async () => {
                    await images.current?.save();
                  },
                  undefined,
                  "画像を保存しました",
                )
              }
            >
              画像を保存
            </Btn>
          </details>
          <Bar>
            <Ghost
              icon={active(q) ? "Archive" : "ArchiveRestore"}
              onClick={async () => {
                if (
                  await confirm(
                    active(q) ? "Questを保管しますか？" : "保管から戻しますか？",
                    q.title,
                    active(q) ? "保管する" : "元に戻す",
                  )
                )
                  void run(
                    () => port.update(q, { lifecycleState: active(q) ? "archived" : q.done ? "completed" : "active" }),
                    undefined,
                    active(q) ? "保管しました" : "元に戻しました",
                  );
              }}
            >
              {active(q) ? "保管する" : "保管から戻す"}
            </Ghost>
          </Bar>
        </>
      )}
      {mode === "議論" && <Discussion q={q} />}
      {mode === "記憶" && <Related q={q} />}
    </>
  );
}

export function QuestView({ tree }: { tree: () => void }) {
  const { route, quests, prefs, updatePrefs, run, replace, navigate, port, confirm } = useFocus();
  const [name, set] = useState("");
  const q = quests.find((x) => x.id === route.id);
  if (route.page === "task" && q?.humanRequest) return <RequestDetail q={q} />;
  if (route.page === "task")
    return q ? <Detail q={q} /> : <Empty action={<Btn to="board">Questを開く</Btn>}>仕事を選んでください。</Empty>;
  if (route.page === "editTask") return <Edit q={q} />;
  const tasks = quests.filter(work);
  if (route.page === "newProject")
    return (
      <>
        <Title>プロジェクトを作成</Title>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim())
              void run(
                () => updatePrefs({ projects: [...prefs.projects, name.trim()] }),
                () => replace("project", name.trim()),
                "プロジェクトを作成しました",
              );
          }}
        >
          <Field label="プロジェクト名">
            <input required maxLength={40} value={name} onChange={(e) => set(e.target.value)} />
          </Field>
          <End
            disabled={
              !name.trim() ||
              [...prefs.projects, ...tasks.map((t) => t.category)].some((x) => normalize(x) === normalize(name))
            }
          >
            作成する
          </End>
        </form>
      </>
    );
  if (route.page === "projects")
    return (
      <>
        <Title
          action={
            <Primary icon="Plus" to="newProject">
              作成する
            </Primary>
          }
        >
          プロジェクト
        </Title>
        {[...new Set([...prefs.projects, ...tasks.map((x) => x.category).filter(Boolean)])].map((p) => (
          <Line
            key={p}
            title={p}
            icon="Diamond"
            detail={tasks.filter((x) => x.category === p && active(x)).length + "件のQuest"}
            to="project"
            arg={p}
          />
        ))}
      </>
    );
  if (route.page === "network") return <QuestNetwork tree={tree} />;
  const project = route.page === "project",
    proposal = route.page === "decision";
  const items = tasks.filter(
    (x) =>
      active(x) && (project ? x.category === route.id : proposal ? x.proposal : !x.done && x.assignee.type === "agent"),
  );
  return (
    <>
      {proposal ? (
        <>
          <Assignment />
          {items.length > 0 && <Group title="予定の提案" />}
        </>
      ) : (
        <Title
          action={
            project ? (
              <Primary icon="Plus" to="editTask" arg={"project:" + route.id}>
                Questを追加
              </Primary>
            ) : undefined
          }
        >
          {project ? route.id : "引き継ぎとレビュー"}
        </Title>
      )}
      {!project && !proposal && (
        <>
          <Group
            title="あなたの判断待ち"
            action={
              <Ghost to="inbox" icon="Inbox">
                受信トレイ
              </Ghost>
            }
          >
            {quests.filter(awaiting).map((task) => (
              <Ask key={task.id} q={task} />
            ))}
            {!quests.some(awaiting) && <Hint>判断待ちの依頼はありません。</Hint>}
          </Group>
          <Group title="担当AIからの引き継ぎ" desc="受領と元のQuestの完了は別々に記録します。" />
        </>
      )}
      {items.length
        ? items.map((x) => {
            const p = x.proposal;
            return (
              <div key={x.id}>
                <Line
                  title={x.title}
                  detail={x.assignee.label}
                  lead={<Avatar id={x.assignee.type === "agent" ? x.assignee.id : undefined} />}
                  to="task"
                  arg={x.id}
                  action={<Stage q={x} />}
                />
                {proposal && p && (
                  <>
                    <p className="wProse">
                      {p.date}　{p.time}　{duration(p.minutes)}　{p.note}
                    </p>
                    <Bar>
                      <Btn
                        onClick={async () => {
                          if (
                            await confirm(
                              "この予定を採用しますか？",
                              x.title + "\n" + p.date + " " + p.time,
                              "採用する",
                            )
                          )
                            void run(
                              () =>
                                port.update(x, {
                                  scheduledDate: p.date,
                                  scheduledTime: p.time,
                                  estimatedMinutes: p.minutes,
                                  planningState: "scheduled",
                                  proposal: null,
                                }),
                              undefined,
                              "予定を更新しました",
                            );
                        }}
                      >
                        採用
                      </Btn>
                      <Ghost
                        onClick={() =>
                          void run(() => port.update(x, { proposal: null }), undefined, "提案を見送りました")
                        }
                      >
                        見送る
                      </Ghost>
                    </Bar>
                  </>
                )}
              </div>
            );
          })
        : !proposal && (
            <Empty
              icon="ListChecks"
              action={
                project ? (
                  <Btn onClick={() => navigate("editTask", "project:" + route.id)}>仕事を追加する</Btn>
                ) : (
                  <Btn to="board">Quest一覧へ</Btn>
                )
              }
            >
              該当する仕事はありません。
            </Empty>
          )}
    </>
  );
}
