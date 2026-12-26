import { useRef, useState } from "react";
import { firstRunCopy } from "./welcome-copy.ts";
import { Compare, Versions } from "./MemoryVersions.tsx";
import type { NoteRecord, RecordPage } from "../../shared/productivity.ts";
import type {
  KnowledgeSearch,
  KnowledgeItem,
  KnowledgeConnection,
  KnowledgeSettings,
  NoteShareState,
  KnowledgeGrant,
} from "../../shared/knowledge.ts";
import type { QuestForgeRepository } from "../repository.ts";
import type { FromPost } from "./Quests.tsx";
import { useFocus, useDraft, useLoad, normalize, short, stamp, work, active, questTitle, download } from "./model.ts";
import {
  Title,
  Line,
  Icon,
  Empty,
  Hint,
  Notice,
  Group,
  Btn,
  Bar,
  Ghost,
  Primary,
  Check,
  Tool,
  Field,
  Pairs,
  End,
  Tabs,
  Wait,
  Badge,
  Bookmark,
} from "./ui.tsx";

type Grants = KnowledgeSettings & { availableConnections: KnowledgeConnection[] };
function authorizedReaders(settings: Grants) {
  return settings.enabled ? settings.availableConnections.filter(
    c => c.scopes.includes("knowledge:read") &&
      settings.grants.some(g => g.agentId === c.agentId && g.clientId === c.clientId),
  ) : [];
}
function sharingSummary(settings?: Grants) {
  if (!settings) return "記憶を読めるのは、あなたと閲覧を許可した接続だけです。";
  const count = authorizedReaders(settings).length;
  return count ? "あなたと承認済みの " + count + " 件の接続が閲覧できます。" : "現在、この記憶を読めるのはあなただけです。";
}
// Preserve the original audit text in the editor, export and API. Check the
// referenced revision before replacing a restore message with a localized label.
function reasonLabel(item: KnowledgeItem, history?: KnowledgeItem[]) {
  if (item.actor !== "human" || item.revision < 2) return item.reason;
  const restored = /^Restore revision ([1-9]\d*)$/.exec(item.reason);
  if (restored && Number(restored[1]) < item.revision) {
    if (!history) return "復元元を確認しています…";
    const source = history.find(v => v.revision === Number(restored[1]));
    if (source?.title === item.title && source.content === item.content) {
      return `v${source.revision} の内容を復元しました。`;
    }
  }
  const resolved = /^Resolved conflict; selected ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(item.reason);
  if (resolved) {
    if (resolved[1] === item.id) return "矛盾を解消し、この記録を採用しました。";
    if (item.status === "superseded") return "別の記録を採用し、この記録を旧版にしました。";
  }
  return item.reason;
}
type Result = { knowledge: KnowledgeItem };
const loaders = new WeakMap<QuestForgeRepository, Promise<NoteRecord[]>>();
function allNotes(repo: QuestForgeRepository) {
  const prior = loaders.get(repo);
  if (prior) return prior;
  const task = (async () => {
    const result: NoteRecord[] = [];
    let next = "?limit=150&archived=true";
    while (next) {
      const page: RecordPage<NoteRecord> = await repo.productivity("/notes" + next);
      result.push(...page.items);
      next = page.nextCursor
        ? "?limit=150&archived=true&revision=" + page.revision + "&cursor=" + encodeURIComponent(page.nextCursor)
        : "";
    }
    return result;
  })().finally(() => loaders.delete(repo));
  loaders.set(repo, task);
  return task;
}
export function NotesIndex() {
  const { repo, route, navigate, drafts } = useFocus();
  const { value: items, error, reload } = useLoad(() => allNotes(repo), "notes");
  const [q, search] = useState(""),
    [archived, choose] = useState(false);
  const shown =
    items?.filter((n) => n.archived === archived && normalize(n.title + " " + n.body).includes(normalize(q))) ?? [];
  return (
    <>
      <input
        className="wNoteSearch"
        aria-label="個人メモを検索"
        type="search"
        placeholder="個人メモを検索"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      <Tabs
        value={archived ? "archived" : "all"}
        choices={[
          ["all", "メモ"],
          ["archived", "保管済み"],
        ]}
        onChange={(v) => choose(v === "archived")}
      />
      {drafts.has("note-new") && (
        <Ghost to="editNote" icon="Pencil">
          下書きを再開
        </Ghost>
      )}
      {!items ? (
        <Wait error={error} reload={reload} />
      ) : !shown.length ? (
        <Empty
          icon="NotebookPen"
          action={
            <Btn to="editNote" icon="Plus">
              メモを追加
            </Btn>
          }
        >
          {q ? "検索結果はありません。" : "メモはありません。"}
        </Empty>
      ) : (
        shown.map((n) => (
          <button
            key={n.id}
            className="wNoteRow"
            aria-current={route.id === n.id || undefined}
            onClick={() => navigate("notes", n.id)}
          >
            <strong>{n.title}</strong>
            <small className="cut">{short(n.body, 80)}</small>
            <small>
              {stamp(n.updatedAt)}
              {drafts.has("note-" + n.id) ? "　未保存" : ""}
            </small>
          </button>
        ))
      )}
    </>
  );
}
function EditNote({ note }: { note?: NoteRecord }) {
  const { repo, quests, run, refresh, replace, back, confirm } = useFocus();
  const [d, set, clear, dirty] = useDraft("note-" + (note?.id || "new"), () => ({
    title: note?.title || "",
    body: note?.body || "",
    questId: note?.questId || "",
    updatedAt: note?.updatedAt,
    operationId: crypto.randomUUID(),
  }));
  const patch = (update: Partial<typeof d>) => set({ ...d, ...update, operationId: crypto.randomUUID() });
  const cancel = async () => {
    if (dirty && !(await confirm("編集を破棄しますか？", "保存していない変更は失われます。", "破棄する"))) return;
    clear();
    back();
  };
  return (
    <>
      <Title desc="本人だけが読めます。本文を更新しても、すでに共有した抜粋は変わりません。">
        {note ? "メモを編集" : "メモを追加"}
      </Title>
      <form
        id="form-notes"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            async () => {
              const { updatedAt, ...record } = d;
              const result = await repo.productivity<{ note: NoteRecord }>(
                note ? "/notes/" + note.id : "/notes",
                { ...record, expectedUpdatedAt: updatedAt },
                note ? "PATCH" : "POST",
              );
              if (!result.note?.id) throw Error("保存結果を確認できません。");
              await refresh();
              return result.note;
            },
            (n) => {
              clear();
              replace("notes", n.id);
            },
            "メモを保存しました",
          );
        }}
      >
        <Field label="タイトル">
          <input required maxLength={120} value={d.title} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <Field label="本文">
          <textarea rows={12} maxLength={50000} value={d.body} onChange={(e) => patch({ body: e.target.value })} />
        </Field>
        <Field label="関連するQuest">
          <select value={d.questId} onChange={(e) => patch({ questId: e.target.value })}>
            <option value="">なし</option>
            {quests
              .filter((q) => work(q) && (active(q) || q.id === d.questId))
              .map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
          </select>
        </Field>
        <End cancel={() => void cancel()} dirty={dirty} disabled={!d.title.trim()}>
          保存する
        </End>
      </form>
    </>
  );
}
function Excerpt({ note }: { note: NoteRecord }) {
  const { repo, runtime, run, confirm } = useFocus();
  const [content, set] = useState(""),
    [title, change] = useState(""),
    [scope, choose] = useState("global");
  const [editing, edit] = useState(false);
  const path = "/note-shares/" + note.id;
  const { value, error, reload } = useLoad(
    () => Promise.all([repo.knowledge<NoteShareState>(path), repo.knowledge<Grants>("/settings")]),
    path + note.updatedAt,
  );
  if (!value) return <Wait error={error} reload={reload} />;
  const [state, settings] = value;
  const readers = authorizedReaders(settings);
  const names = readers.map(
    (g) => (runtime.agents.find((a) => a.agentId === g.agentId)?.displayName || g.agentId) + "（" + g.clientName + "）",
  );
  async function revoke() {
    if (
      !(await confirm(
        "共有を停止しますか？",
        "今後の取得を停止します。すでに接続先へ渡った内容は回収できません。",
        "停止する",
      ))
    )
      return;
    void run(
      () => repo.knowledge(path, { requestId: crypto.randomUUID(), expectedRevision: state.revision }, "DELETE"),
      () => {
        reload();
        edit(false);
      },
      "共有を停止しました",
    );
  }
  const eligible =
    title.trim() && content.trim() && note.body.replace(/\r\n?/g, "\n").includes(content) && readers.length;
  async function publish() {
    if (
      !eligible ||
      !(await confirm(
        "この抜粋を共有しますか？",
        "閲覧先　" + names.join("、") + "\n\n" + title + "\n" + content,
        "抜粋を共有",
      ))
    )
      return;
    void run(
      async () => {
        const latest = await repo.knowledge<Grants>("/settings");
        if (
          latest.revision !== settings.revision ||
          !latest.enabled ||
          JSON.stringify(latest.grants) !== JSON.stringify(settings.grants)
        )
          throw Error("閲覧先が変わりました。再読み込みしてから確認してください。");
        await repo.knowledge(
          path,
          {
            expectedRevision: state.revision,
            expectedSettingsRevision: settings.revision,
            requestId: crypto.randomUUID(),
            title: title.trim(),
            content,
            kind: "note",
            sourceVersion: note.updatedAt,
            scope,
            ...(scope === "quest" ? { questId: note.questId } : {}),
          },
          "PUT",
        );
      },
      () => {
        reload();
        edit(false);
        set("");
        change("");
      },
      "選択した抜粋を共有しました",
    );
  }
  return (
    <Group
      title="共有する抜粋"
      action={
        <Ghost icon="ShieldCheck" to="sharing">
          共有先を管理
        </Ghost>
      }
    >
      {state.knowledge ? (
        <>
          <Line title={state.knowledge.title} detail={state.knowledge.content} />
          <Hint>
            確認した版　{stamp(state.sourceVersion ?? "")}　·　
            {state.sourceVersion === note.updatedAt ? "現在の原本" : "原本に新しい変更があります"}
          </Hint>
          <Ghost className="wGhost wDanger" onClick={() => void revoke()}>
            共有を停止
          </Ghost>
        </>
      ) : (
        <Hint>共有していません。選択した本文と共有用のタイトルだけをRelay Memoryに追加できます。</Hint>
      )}
      {!note.archived && !readers.length && (
        <Notice icon="ShieldCheck">抜粋を共有するには、先に「共有先を管理」で閲覧を許可する接続を選んでください。</Notice>
      )}
      {!note.archived && readers.length > 0 &&
        (!editing ? (
          <Bar>
            <Btn icon="TextQuote" onClick={() => edit(true)}>
              {state.knowledge ? "共有版を更新" : "抜粋を選ぶ"}
            </Btn>
          </Bar>
        ) : (
          <>
            <Notice icon="ShieldCheck">
              閲覧先　{names.join("、")}。今後許可した接続も閲覧できます。
            </Notice>
            <Field label="共有用のタイトル">
              <input required maxLength={160} value={title} onChange={(e) => change(e.target.value)} />
            </Field>
            <Field label="共有する範囲" hint="保存済みの本文をドラッグまたは長押しで選択してください。">
              <textarea
                rows={5}
                readOnly
                value={note.body}
                onSelect={(e) => {
                  const a = e.currentTarget;
                  if (a.selectionEnd > a.selectionStart) set(a.value.slice(a.selectionStart, a.selectionEnd));
                }}
              />
            </Field>
            <Field label="抜粋の確認" hint="本文と一致する連続した一節だけを共有できます。">
              <textarea rows={4} maxLength={6000} value={content} onChange={(e) => set(e.target.value)} />
            </Field>
            {note.questId && (
              <Field label="適用範囲（閲覧権限には影響しません）">
                <select value={scope} onChange={(e) => choose(e.target.value)}>
                  <option value="global">全体</option>
                  <option value="quest">関連するQuest</option>
                </select>
              </Field>
            )}
            <Bar>
              <Btn onClick={() => edit(false)}>キャンセル</Btn>
              <Primary disabled={!eligible || content.length > 6000} onClick={() => void publish()}>
                共有内容を確認
              </Primary>
            </Bar>
          </>
        ))}
    </Group>
  );
}
export function Notes() {
  const { repo, runtime, route, quests, confirm, refresh, run, replace } = useFocus();
  const { value, error, reload } = useLoad(() => allNotes(repo), "notes");
  if (route.page === "editNote" && !route.id) return <EditNote />;
  if (!value) return <Wait error={error} reload={reload} />;
  const note = route.id ? value.find((x) => x.id === route.id) : value.find((n) => !n.archived);
  if (!note)
    return (
      <Empty
        action={
          <Primary icon="Plus" to="editNote">
            メモを追加
          </Primary>
        }
      >
        {route.id ? "メモが見つかりません。" : "最初のメモを残しましょう。"}
      </Empty>
    );
  if (route.page === "editNote") return <EditNote note={note} />;
  return (
    <>
      <Title
        action={
          !note.archived && (
            <Btn to="editNote" arg={note.id} icon="Pencil">
              編集
            </Btn>
          )
        }
        desc={stamp(note.updatedAt) + "　·　本人のみ"}
      >
        {note.title}
      </Title>
      <p className="wProse">{note.body || "本文はまだありません。"}</p>
      {note.questId && <Line title={questTitle(quests, note.questId)} to="task" arg={note.questId} icon="ListChecks" />}
      {runtime.knowledgePort ? <Excerpt note={note} /> : <Hint>このアカウントでは個人メモだけを利用できます。</Hint>}
      <Bar>
        <Ghost
          icon={note.archived ? "ArchiveRestore" : "Archive"}
          onClick={async () => {
            if (
              !(await confirm(
                note.archived ? "メモを元に戻しますか？" : "メモを保管しますか？",
                "保管しても共有済みの抜粋は残ります。共有をやめる場合は「共有を停止」を選びます。",
                note.archived ? "戻す" : "保管する",
              ))
            )
              return;
            void run(
              async () => {
                await repo.productivity(
                  "/notes/" + note.id,
                  { operationId: crypto.randomUUID(), expectedUpdatedAt: note.updatedAt, archived: !note.archived },
                  "PATCH",
                );
                await refresh();
              },
              () => replace("notes", note.archived ? note.id : undefined),
              "メモを更新しました",
            );
          }}
        >
          {note.archived ? "元に戻す" : "保管する"}
        </Ghost>
      </Bar>
    </>
  );
}

function Sharing() {
  const { repo, runtime, run, confirm } = useFocus();
  const { value, error, reload } = useLoad(() => repo.knowledge<Grants>("/settings"), "sharing");
  const [next, change] = useState<KnowledgeGrant[]>();
  if (!value) return <Wait error={error} reload={reload} />;
  const chosen = next ?? (value.enabled ? value.grants : []);
  const available = value.availableConnections.filter((x) => x.scopes.length);
  return (
    <>
      <Title desc="確認したエージェントと接続の組み合わせだけに共有します。">記憶の共有</Title>
      <Notice>
        閲覧先に追加すると、過去の記憶と共有済みの個人メモの抜粋も対象になります。プロジェクトやQuestの指定は、検索時の適用範囲です。
      </Notice>
      <Group title="接続ごとの許可">
        {!available.length && (
          <Empty action={<Btn to="connections">MCP 接続を確認</Btn>}>記憶へのアクセス権がある接続はありません。</Empty>
        )}
        {available.map((c) => {
          const same = (v: KnowledgeGrant) => c.clientId === v.clientId && c.agentId === v.agentId;
          return (
            <Check
              key={c.clientId + c.agentId}
              checked={chosen.some(same)}
              onChange={(b) =>
                change(b ? [...chosen, { agentId: c.agentId, clientId: c.clientId }] : chosen.filter((x) => !same(x)))
              }
              detail={c.clientName + "　·　" + c.scopes.map((s) => (s.endsWith("read") ? "閲覧" : "保存")).join("・")}
            >
              {runtime.agents.find((a) => a.agentId === c.agentId)?.displayName ?? c.agentId}
            </Check>
          );
        })}
        <Bar>
          {value.enabled && <Ghost onClick={() => change([])}>すべて外す</Ghost>}
          <Primary
            disabled={!next}
            onClick={async () => {
              if (
                !(await confirm(
                  "共有先を変更しますか？",
                  chosen.length
                    ? chosen.map((c) => c.agentId + " / " + c.clientId).join("\n")
                    : "すべてのAIへの共有を停止します。",
                  "共有先を更新",
                ))
              )
                return;
              void run(
                () =>
                  repo.knowledge(
                    "/settings",
                    {
                      enabled: !!chosen.length,
                      grants: chosen,
                      agentIds: [...new Set(chosen.map((c) => c.agentId))],
                      expectedRevision: value.revision,
                    },
                    "PUT",
                  ),
                () => {
                  change(undefined);
                  reload();
                },
                "共有先を更新しました",
              );
            }}
          >
            共有先を確認
          </Primary>
        </Bar>
      </Group>
    </>
  );
}

type Projects = { projects: { id: string; name: string }[] };
const kindLabels = { decision: "決定", constraint: "制約", finding: "知見", question: "質問", note: "共有メモ" };
function MemoryForm({ item }: { item?: KnowledgeItem }) {
  const { repo, quests, focus, route, drafts, confirm, run, replace, back } = useFocus();
  const sharing = useLoad(() => repo.knowledge<Grants>("/settings"), "capture-sharing");
  const source = drafts.get("memory-source:" + route.id) as FromPost | undefined;
  const quest = route.id?.startsWith("quest:") ? route.id.slice(6) : "";
  const [d, set, reset, dirty] = useDraft("memory-" + (route.id || "new"), () => ({
    title: item?.title || source?.title || "",
    content: item?.content || source?.content || "",
    reason: item?.reason || "",
    kind: item?.kind || "finding",
    scope: item?.scope ?? (quest ? "quest" : "global"),
    questId: item?.questId || quest,
    projectId: item?.projectId || "",
    reference:
      item?.sources[0]?.reference ||
      (source ? "guild:" + source.channel + (source.post ? "/" + source.post : "") : "本人の記録"),
    requestId: crypto.randomUUID(),
    version: item?.revision,
    confirmReview: false,
  }));
  const { value: projects, reload } = useLoad(() => repo.knowledge<Projects>("/projects"), "memory-projects");
  const [project, name] = useState("");
  const [editingSource, changeSource] = useState(false);
  const linkedId = /^guild:([a-f0-9-]{36})(?:\/[a-f0-9-]{36})?$/.exec(d.reference)?.[1];
  const linkedRoom = focus.channels.find(c => c.id === linkedId);
  const patch = (change: Partial<typeof d>) => set({ ...d, ...change, requestId: crypto.randomUUID() });
  async function save() {
    if (!sharing.value) return;
    const title = d.title.trim(), content = d.content.trim();
    const record = !title || content.startsWith(title.replace(/…$/, "")) ? content : title + "\n" + content;
    if (
      !(await confirm(
        "Relay Memoryに保存しますか？",
        record + "\n\n理由　" + d.reason.trim() + "\n\n" + sharingSummary(sharing.value) +
          "\n今後許可する接続も対象です。仕事の承認は別に行います。",
        "保存する",
      ))
    )
      return;
    void run(
      async () => {
        const result = await repo.knowledge<Result>("/capture", {
          requestId: d.requestId,
          title: d.title.trim(),
          content: d.content.trim(),
          reason: d.reason.trim(),
          kind: d.kind,
          scope: d.scope,
          questId: d.scope === "quest" ? d.questId : undefined,
          projectId: d.scope === "project" ? d.projectId : undefined,
          epistemic: "human_statement",
          knowledgeId: item?.id,
          expectedRevision: d.version,
          change: item ? "explicit" : undefined,
          ...(d.confirmReview ? { confirmReview: true } : {}),
          sources: [
            {
              reference: d.reference.trim(),
              version: item?.sources[0]?.version ?? "",
              excerpt: item?.sources[0]?.excerpt ?? "",
              availability: "reported",
            },
            ...(item?.sources.slice(1) ?? []),
          ],
        });
        if (!result.knowledge?.id) throw Error("保存結果を確認できません。");
        return result.knowledge;
      },
      (k) => {
        reset();
        drafts.delete("memory-source:" + route.id);
        replace("memory", k.id);
      },
      "記憶を保存しました",
    );
  }
  return (
    <>
      <Title desc={sharing.value || sharing.error ? sharingSummary(sharing.value) : "閲覧できる接続を確認しています…"}>
        {item ? "記憶を編集" : "記憶を追加"}
      </Title>
      {sharing.error && (
        <Notice icon="ShieldCheck">
          <span role="alert">閲覧範囲を確認できませんでした。入力内容を残したまま再試行できます。</span>
          <Ghost onClick={sharing.reload}>閲覧範囲を再確認</Ghost>
        </Notice>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="タイトル">
          <input required maxLength={160} value={d.title} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <Field label="内容">
          <textarea
            required
            rows={6}
            maxLength={6000}
            value={d.content}
            onChange={(e) => patch({ content: e.target.value })}
          />
        </Field>
        <Field label="理由">
          <input
            required
            maxLength={1000}
            value={d.reason}
            placeholder="次に参照する人へ、判断の背景を残します"
            onChange={(e) => patch({ reason: e.target.value })}
          />
        </Field>
        <Pairs>
          <Field label="種類">
            <select value={d.kind} onChange={(e) => patch({ kind: e.target.value as typeof d.kind })}>
              {Object.entries(kindLabels)
                .filter(([k]) => k !== "note")
                .map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="適用範囲" hint="検索で優先する範囲です。閲覧できる人は変わりません。">
            <select value={d.scope} onChange={(e) => patch({ scope: e.target.value as typeof d.scope })}>
              <option value="global">全体</option>
              <option value="project">プロジェクト</option>
              <option value="quest">Quest</option>
            </select>
          </Field>
        </Pairs>
        {d.scope === "quest" && (
          <Field label="Quest">
            <select required value={d.questId} onChange={(e) => patch({ questId: e.target.value })}>
              <option value="">選んでください</option>
              {quests.filter(work).map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {d.scope === "project" && (
          <>
            <Field label="記憶のプロジェクト">
              <select required value={d.projectId} onChange={(e) => patch({ projectId: e.target.value })}>
                <option value="">選んでください</option>
                {projects?.projects.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Bar>
              <input
                placeholder="新しいプロジェクト"
                maxLength={120}
                aria-label="記憶のプロジェクト名"
                value={project}
                onChange={(e) => name(e.target.value)}
              />
              <Btn
                disabled={!project.trim()}
                onClick={() =>
                  void run(
                    () => repo.knowledge<{ project: { id: string } }>("/projects", { name: project.trim() }),
                    (p) => {
                      patch({ projectId: p.project.id });
                      name("");
                      reload();
                    },
                  )
                }
              >
                追加
              </Btn>
            </Bar>
          </>
        )}
        {linkedRoom && !editingSource ? (
          <Group title="出典">
            <Line icon="MessagesSquare" title={"# " + linkedRoom.name} detail="保存した記憶から元の会話に戻れます。"
              action={<Ghost onClick={() => changeSource(true)}>変更</Ghost>} />
          </Group>
        ) : (
          <Field label="出典">
            <input required maxLength={1000} value={d.reference} onChange={(e) => patch({ reference: e.target.value })} />
          </Field>
        )}
        {item?.reviewRequired && (
          <Check checked={d.confirmReview} onChange={(confirmReview) => patch({ confirmReview })}>
            内容を確認して有効にする
          </Check>
        )}
        <End
          dirty={dirty}
          cancel={async () => {
            if (dirty && !(await confirm("記憶の編集を破棄しますか？", "未保存の変更を消します。", "破棄する"))) return;
            reset();
            drafts.delete("memory-source:" + route.id);
            back();
          }}
          disabled={!sharing.value || !d.title.trim() || !d.content.trim() || !d.reason.trim()}
        >
          保存内容を確認
        </End>
      </form>
    </>
  );
}
function MemoryDetail({ item: k, reload }: { item: KnowledgeItem; reload: () => void }) {
  const { repo, run, confirm, quests, navigate, replace, prefs, drafts, updatePrefs, busy, notice } = useFocus();
  async function remove() {
    if (k.origin === "private_note" || !(await confirm(
      "この記憶を削除しますか？",
      "「" + k.title + "」の本文・履歴・固定した版・別案を削除します。元に戻せません。すでに接続先へ渡った内容は回収できません。",
      "削除する",
    ))) return;
    void run(async () => {
      const result = await repo.knowledge<{ deleted: boolean }>("/" + k.id, { expectedRevision: k.revision }, "DELETE");
      if (!result.deleted) throw Error("削除を確認できません。一覧で最新の状態を確認してください。");
      const saved = prefs.saved.filter(v => v !== "memory:" + k.id);
      if (saved.length !== prefs.saved.length) {
        try { await updatePrefs({ saved }); }
        catch { return "記憶は削除しました。保存済みの一覧からリンクを外してください。"; }
      }
      return "記憶を削除しました";
    }, message => {
      drafts.delete("memory-" + k.id);
      replace("knowledge");
      notice(message);
    });
  }
  const [tab, choose] = useState("内容"),
    [at, pick] = useState(0);
  const history = useLoad(
    async () => {
      const list: KnowledgeItem[] = [];
      let cursor: number | null = 0;
      while (cursor !== null) {
        const response: { revisions: KnowledgeItem[]; nextCursor: number | null } = await repo.knowledge(
          "/" + k.id + "/history?cursor=" + cursor,
        );
        list.push(...response.revisions);
        cursor = response.nextCursor;
      }
      return list;
    },
    "history:" + k.id + ":" + k.revision,
  );
  const old = history.value?.find((x) => x.revision === at);
  const loadOther = useLoad(async () => {
    const items: KnowledgeItem[] = [];
    // Conflicting records can be beyond the first page, especially with long excerpts.
    for (const id of k.conflicts) {
      const result = await repo.knowledge<KnowledgeSearch>("/search", { knowledgeId: id, includeSuperseded: true });
      items.push(...result.items);
    }
    return items;
  }, "conflicts:" + k.id + ":" + k.revision);
  const shared = k.origin === "private_note";
  return (
    <>
      <Title
        action={
          <Bar>
            <Bookmark item={"memory:" + k.id} />
            {!shared && (
              <Btn to="editMemory" arg={k.id} icon="Pencil">
                編集
              </Btn>
            )}
          </Bar>
        }
        desc={
          kindLabels[k.kind] +
          "　·　v" +
          k.revision +
          "　·　" +
          stamp(k.updatedAt) +
          "　·　" +
          (k.actor === "human" ? "あなた" : k.actor)
        }
      >
        {k.title}
      </Title>
      {shared && (
        <Notice>
          本人が選択した抜粋です。更新と共有停止は元の個人メモから行えます。<Ghost to="notes">個人メモへ</Ghost>
        </Notice>
      )}
      <Tabs
        value={tab}
        onChange={choose}
        choices={
          shared
            ? [["内容", "内容"]]
            : [
                ["内容", "内容"],
                ["履歴", "履歴と差分"],
                ["別案", "固定と別案"],
              ]
        }
      />
      {tab === "内容" ? (
        <>
          <p className="wProse">{k.content}</p>
          {k.reason && (
            <Group title="理由">
              <p className="wProse">{reasonLabel(k, history.error ? [] : history.value)}</p>
            </Group>
          )}
          <Group title="出典">
            {k.sources.map((s, i) => {
              const match = /^guild:([a-f0-9-]{36})(?:\/([a-f0-9-]{36}))?$/.exec(s.reference);
              return (
                <Line
                  key={i}
                  title={shared ? "個人メモから共有した抜粋" : match ? "会話の出典を開く" : s.reference}
                  detail={s.excerpt}
                  icon="Link"
                  onClick={match ? () => navigate("chat", match[1], match[2]) : undefined}
                />
              );
            })}
            {k.questId && <Line title={questTitle(quests, k.questId) || "関連するQuest"} to="task" arg={k.questId} />}
          </Group>
          {!!k.conflicts.length && (
            <Group title="矛盾する記憶" desc="採用した記録を有効にし、もう一方を旧版にします。">
              {k.conflicts.map((id) => {
                const other = loadOther.value?.find((v) => v.id === id);
                if (!other) return <Line key={id} title="相手の記録を確認" to="memory" arg={id} />;
                return (
                  <div key={id}>
                    <Line title={other.title} detail={other.content} to="memory" arg={id} />
                    <Bar>
                      {[k, other].map((w) => (
                        <Btn
                          key={w.id}
                          onClick={async () => {
                            if (!(await confirm("採用する記録を確認", w.title + "\n" + w.content, "採用する"))) return;
                            void run(
                              () =>
                                repo.knowledge("/" + k.id + "/resolve", {
                                  rightId: id,
                                  winnerId: w.id,
                                  expectedRevision: k.revision,
                                  expectedRightRevision: other.revision,
                                }),
                              reload,
                              "矛盾を解決しました",
                            );
                          }}
                        >
                          {short(w.title, 22)} を採用
                        </Btn>
                      ))}
                    </Bar>
                  </div>
                );
              })}
            </Group>
          )}
          {!shared && (
            <Bar>
              <Ghost className="wGhost wDanger" disabled={busy} onClick={() => void remove()}>記憶を削除</Ghost>
            </Bar>
          )}
        </>
      ) : tab === "別案" ? (
        history.value ? (
          <Versions
            current={k}
            history={history.value}
            initial={at}
            afterMerge={() => {
              choose("内容");
              reload();
            }}
          />
        ) : (
          <Wait error={history.error} reload={history.reload} />
        )
      ) : (
        <Group title="変更履歴">
          {!history.value ? (
            <Wait error={history.error} reload={history.reload} />
          ) : (
            history.value.map((v) => (
              <Line
                key={v.revision}
                title={"v" + v.revision + "　" + v.title}
                detail={stamp(v.updatedAt) + "　·　" + (v.actor === "human" ? "あなた" : v.actor)}
                onClick={() => pick(v.revision)}
                icon="History"
              />
            ))
          )}
          {old && (
            <>
              <Compare
                before={old.content}
                after={k.content}
                left={"v" + old.revision}
                right={"現在　v" + k.revision}
              />
              <Bar>
              <Btn icon="Bookmark" onClick={() => choose("別案")}>
                この版を固定・別案を作成
              </Btn>
              {old.revision < k.revision && (
                <Btn
                  icon="RotateCcw"
                  onClick={async () => {
                    if (
                      !(await confirm(
                        "この内容に戻しますか？",
                        "v" + old.revision + " の内容を新しい版として保存します。",
                        "復元する",
                      ))
                    )
                      return;
                    void run(
                      () =>
                        repo.knowledge("/" + k.id + "/restore", {
                          expectedRevision: k.revision,
                          restoreRevision: old.revision,
                          requestId: crypto.randomUUID(),
                        }),
                      () => {
                        pick(0);
                        choose("内容");
                        reload();
                      },
                      "新しい版として復元しました",
                    );
                  }}
                >
                  この版を復元
                </Btn>
              )}
              </Bar>
            </>
          )}
        </Group>
      )}
    </>
  );
}
function MemoryRead({ id }: { id: string }) {
  const { repo, route } = useFocus();
  const { value, error, reload } = useLoad(
    () => repo.knowledge<KnowledgeSearch>("/search", { knowledgeId: id, includeSuperseded: true }),
    id,
  );
  if (!value) return <Wait error={error} reload={reload} />;
  const k = value.items.find((x) => x.id === id);
  if (!k) return <Empty action={<Btn to="knowledge">記憶一覧</Btn>}>記憶を参照できません。</Empty>;
  if (route.page === "editMemory" && k.origin !== "private_note") return <MemoryForm item={k} />;
  return <MemoryDetail item={k} reload={reload} />;
}
function MemoryList() {
  const { repo } = useFocus();
  const sharing = useLoad(() => repo.knowledge<Grants>("/settings"), "list-sharing");
  const [q, set] = useState(""),
    [filter, pick] = useState("all"),
    [kind, selectKind] = useState("");
  const { value, error, reload } = useLoad(async () => {
    const list: KnowledgeItem[] = [];
    let query = "?includeSuperseded=true&limit=50";
    while (query) {
      const result = await repo.knowledge<KnowledgeSearch>(query);
      list.push(...result.items);
      query =
        result.nextCursor !== null && result.pageVersion
          ? "?includeSuperseded=true&limit=50&cursor=" +
            result.nextCursor +
            "&pageVersion=" +
            encodeURIComponent(result.pageVersion)
          : "";
    }
    return list;
  }, "knowledge");
  const items =
    value?.filter(
      (k) =>
        normalize(k.title + " " + k.content + " " + k.reason).includes(normalize(q)) &&
        (!kind || k.kind === kind) &&
        (filter === "old"
          ? k.status === "superseded"
          : k.status === "active" && (filter === "all" || k.reviewRequired || k.conflicts.length)),
    ) ?? [];
  return (
    <>
      <Title
        desc={sharingSummary(sharing.value)}
        action={
          <Bar>
            <Tool icon="ShieldCheck" label="共有設定" to="sharing" />
            <Primary icon="Plus" to="newMemory">
              記憶を追加
            </Primary>
          </Bar>
        }
      >
        Relay Memory
      </Title>
      <div className="directoryFinder">
        <Icon name="Search" />
        <input
          type="search"
          aria-label="記憶を検索"
          placeholder="内容や理由で検索"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
        {q && <Tool icon="X" label="検索をクリア" className="directoryClear" onClick={() => set("")} />}
      </div>
      <div className="fxMemoryFilters">
        <Tabs value={filter} onChange={pick} choices={[["all", "すべて"], ["check", "要確認"], ["old", "旧版"]]} />
        <select aria-label="記憶の種類" value={kind} onChange={e => selectKind(e.target.value)}>
          <option value="">全種類</option>
          {Object.entries(kindLabels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </div>
      {!value ? (
        <Wait error={error} reload={reload} />
      ) : !items.length ? (
        <Empty icon="BookOpen">
          {!value.length ? "決めたことや調べたことを、理由や出典と一緒に残せます。個人メモやチャットが自動で追加されることはありません。"
            : "条件に一致する記憶がありません。"}
        </Empty>
      ) : (
        items.map((k) => (
          <Line
            key={k.id}
            title={k.title}
            detail={
              short(k.content, 100) + "\n" + kindLabels[k.kind] + "　·　v" + k.revision + "　·　" + stamp(k.updatedAt)
            }
            to="memory"
            arg={k.id}
            action={k.reviewRequired || !!k.conflicts.length ? <Badge gold>要確認</Badge> : null}
          />
        ))
      )}
    </>
  );
}
export function Memory() {
  const { runtime, route } = useFocus();
  if (!runtime.knowledgePort)
    return (
      <>
        <Title>Relay Memory</Title>
        <Empty icon="LockKeyhole" action={<Btn to="notes">{firstRunCopy().openNotes}</Btn>}>
          {firstRunCopy().memoryUnavailable}
        </Empty>
      </>
    );
  if (route.page === "sharing") return <Sharing />;
  if (route.page === "newMemory") return <MemoryForm />;
  if (route.id && ["memory", "editMemory"].includes(route.page)) return <MemoryRead id={route.id} />;
  return <MemoryList />;
}
