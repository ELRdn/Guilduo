import { msg } from "./text.ts";
import { useEffect, useRef, useState } from "react";
import type { KnowledgeItem } from "../../shared/knowledge.ts";
import type { MemoryRef, MemoryRefInput } from "../../shared/focus.ts";
import { useDraft, useFocus, useLoad, stamp } from "./model.ts";
import { Title, Group, Hint, Notice, Pairs, Btn, Field, Bar, Primary, Line, Tool, Wait, Ghost, Check } from "./ui.tsx";

// Compare by characters so a single Japanese sentence does not appear to
// have changed in full. Keep the unchanged prefix and suffix readable.
export function Compare({
  before,
  after,
  left,
  right,
}: {
  before: string;
  after: string;
  left: string;
  right: string;
}) {
  const a = Array.from(before),
    b = Array.from(after);
  const n = Math.min(a.length, b.length);
  let start = 0,
    end = 0;
  while (start < n && a[start] === b[start]) start++;
  while (end < n - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
  const render = (s: string[], plus: boolean) => {
    const middle = s.slice(start, s.length - end).join("");
    return (
      <p className="wProse">
        {s.slice(0, start).join("")}
        {middle && (plus ? <ins>{middle}</ins> : <del>{middle}</del>)}
        {s.slice(s.length - end).join("")}
      </p>
    );
  };
  return (
    <div className="fxCompare">
      <Pairs>
        <div>
          <h3>{left}</h3>
          {render(a, false)}
        </div>
        <div>
          <h3>{right}</h3>
          {render(b, true)}
        </div>
      </Pairs>
    </div>
  );
}
type Draft = {
  mode: "pin" | "branch" | "edit" | "merge";
  id: string;
  version: number;
  name: string;
  content: string;
  reason: string;
  base: number;
  expected: number;
  requestId: string;
};
type Props = { current: KnowledgeItem; history: KnowledgeItem[]; initial: number; afterMerge: () => void };
export function Versions({ current, history, initial, afterMerge }: Props) {
  const { request, confirm, busy, run } = useFocus();
  const id = current.id;
  const load = useLoad(
    () => request<{ refs: MemoryRef[] }>("/memory", { action: "list", knowledgeId: id }),
    "refs:" + id + ":" + current.revision,
  );
  const [compare, pick] = useState(0);
  const [base, choose] = useState(initial || current.revision);
  const seed = (mode: Draft["mode"], branch?: MemoryRef): Draft => ({
    mode,
    id: branch?.id ?? crypto.randomUUID(),
    version: branch?.version ?? 0,
    name: branch?.name ?? "",
    content: branch?.content ?? history.find((v) => v.revision === base)?.content ?? current.content,
    reason: "",
    base: branch?.baseRevision ?? base,
    expected: current.revision,
    requestId: crypto.randomUUID(),
  });
  const [value, update, reset, editing] = useDraft<Draft>("branch:" + id, () => seed("pin"));
  const field = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!editing) return;
    field.current?.querySelector<HTMLElement>("input,textarea")?.focus({ preventScroll: true });
    field.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);
  const replace = (patch: Partial<Draft>) => update({ ...value, ...patch, requestId: crypto.randomUUID() });
  const active = load.value?.refs.find((v) => v.id === value.id);
  const pin = value.mode === "pin",
    merge = value.mode === "merge",
    create = value.mode === "branch" || pin;
  const stale =
    !create &&
    (!active ||
      active.version !== value.version ||
      !!active.mergedRevision ||
      (merge && value.expected !== current.revision));
  const old = history.find((v) => v.revision === compare);
  const submit = (command: MemoryRefInput) => request<{ savedRevision?: number }>("/memory", command);
  async function save() {
    if (busy || stale || !value.name.trim() || (!pin && !value.content.trim())) return;
    if (merge) {
      if (
        !value.reason.trim() ||
        !(await confirm(
          msg("別案を現在の記憶に統合しますか？"),
          msg("{0}　v{1} → v{2}\n\n{3}\n\n理由　{4}\n承認済みの接続から新しい版を閲覧できます。", current.title, current.revision, (current.revision + 1), value.content.trim(), value.reason.trim()),
          msg("統合する"),
        ))
      )
        return;
      void run(
        () =>
          submit({
            action: "merge",
            knowledgeId: id,
            refId: value.id,
            requestId: value.requestId,
            version: value.version,
            expectedRevision: value.expected,
            content: value.content,
            reason: value.reason,
          }),
        () => {
          reset();
          afterMerge();
        },
        msg("統合した内容を新しい版に保存しました"),
      );
      return;
    }
    void run(
      () =>
        submit(
          create
            ? {
                action: "create",
                knowledgeId: id,
                refId: value.id,
                kind: pin ? "pin" : "branch",
                name: value.name,
                baseRevision: value.base,
                content: pin ? undefined : value.content,
              }
            : { action: "edit", knowledgeId: id, refId: value.id, version: value.version, content: value.content },
        ),
      () => {
        reset();
        load.reload();
      },
      pin ? msg("この版を固定しました") : msg("本人だけが読める別案を保存しました"),
    );
  }
  async function remove(r: MemoryRef) {
    if (
      !(await confirm(
        r.kind === "pin" ? msg("固定を解除しますか？") : msg("別案を削除しますか？"),
        msg("{0}\n共有版と変更履歴は残ります。", r.name),
        r.kind === "pin" ? msg("解除する") : msg("削除する"),
      ))
    )
      return;
    void run(
      () => submit({ action: "remove", knowledgeId: id, refId: r.id, version: r.version }),
      load.reload,
      msg("更新しました"),
    );
  }
  if (!load.value) return <Wait error={load.error} reload={load.reload} />;
  if (editing)
    return (
      <form
        ref={field}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        inert={busy}
      >
        <Group
          title={pin ? msg("版を固定") : merge ? msg("内容を比較して統合") : create ? msg("別案を作成") : msg("別案を編集")}
          desc={msg("元の版　v{0}　·　現在　v{1}", value.base, current.revision)}
        >
          {create ? (
            <Field label={pin ? msg("固定名") : msg("別案の名前")}>
              <input required maxLength={64} value={value.name} onChange={(e) => replace({ name: e.target.value })} />
            </Field>
          ) : (
            <h3>{value.name}</h3>
          )}
          {pin ? (
            <p className="wProse">{history.find((v) => v.revision === value.base)?.content}</p>
          ) : (
            <>
              {merge && (
                <>
                  {value.base !== current.revision && (
                    <Notice>{msg("別案を作成した後に共有版が変わりました。両方の内容を確認してください。")}</Notice>
                  )}
                  <Compare
                    before={current.content}
                    after={active?.content ?? value.content}
                    left={msg("現在　v{0}", current.revision)}
                    right={msg("別案")}
                  />
                </>
              )}
              <Field
                label={merge ? msg("統合後の本文") : msg("別案の本文")}
                hint={merge ? msg("出典と適用範囲は現在の版を引き継ぎます。") : msg("統合するまで本人だけが読めます。")}
              >
                <textarea
                  rows={5}
                  maxLength={6000}
                  required
                  value={value.content}
                  onChange={(e) => replace({ content: e.target.value })}
                />
              </Field>
              {merge && (
                <Field label={msg("統合の理由")}>
                  <input
                    required
                    maxLength={500}
                    value={value.reason}
                    onChange={(e) => replace({ reason: e.target.value })}
                  />
                </Field>
              )}
            </>
          )}
          {stale && <Notice>{msg("別の画面で変更されました。入力内容をコピーしてから、最新の版を開き直してください。")}</Notice>}
          <Bar>
            <Btn onClick={() => reset()}>{msg("キャンセル")}</Btn>
            <Primary
              type="submit"
              disabled={
                stale ||
                !value.name.trim() ||
                (!pin && !value.content.trim()) ||
                (merge && (!value.reason.trim() || value.content.trim() === current.content))
              }
            >
              {pin ? msg("固定する") : merge ? msg("統合内容を確認") : msg("別案を保存")}
            </Primary>
          </Bar>
        </Group>
      </form>
    );
  return (
    <>
      <Group
        title={msg("版の固定と別案")}
        desc={msg("固定名と別案は本人だけに表示します。元の記憶を削除すると、固定と別案も削除されます。")}
      >
        <Field label={msg("元にする版")}>
          <select value={base} onChange={(e) => choose(Number(e.target.value))}>
            {history.map((k) => (
              <option key={k.revision} value={k.revision}>
                v{k.revision}　{stamp(k.updatedAt)}　{k.actor === "human" ? msg("あなた") : k.actor}
              </option>
            ))}
          </select>
        </Field>
        <Bar>
          <Btn icon="Bookmark" onClick={() => update(seed("pin"))}>
            {msg("この版を固定")}
          </Btn>
          <Btn icon="Plus" onClick={() => update(seed("branch"))}>
            {msg("別案を作成")}
          </Btn>
        </Bar>
      </Group>
      {load.value.refs.map((r) => (
        <section className="fxRef" key={r.id}>
          <Line
            title={r.name}
            detail={
              (r.kind === "pin" ? msg("固定　v") : msg("別案　v")) +
              r.baseRevision +
              (r.mergedRevision ? msg(" → v{0} に統合済み", r.mergedRevision) : "") +
              "　·　" +
              stamp(r.changedAt)
            }
            action={
              <Tool
                icon={r.kind === "pin" ? "X" : "Trash2"}
                label={r.name + (r.kind === "pin" ? msg(" の固定を解除") : msg(" を削除"))}
                onClick={() => void remove(r)}
              />
            }
          />
          {r.kind === "branch" && <p className="wProse">{r.content}</p>}
          <Bar>
            <Ghost onClick={() => pick(compare === r.baseRevision ? 0 : r.baseRevision)}>
              {r.kind === "pin" ? msg("この版を比較") : msg("元の版を比較")}
            </Ghost>
            {r.kind === "branch" && !r.mergedRevision && (
              <>
                <Btn onClick={() => update(seed("edit", r))}>{msg("別案を編集")}</Btn>
                <Btn onClick={() => update(seed("merge", r))}>{msg("統合する")}</Btn>
              </>
            )}
          </Bar>
          {old && compare === r.baseRevision && (
            <Compare
              before={old.content}
              after={current.content}
              left={"v" + old.revision}
              right={msg("現在　v{0}", current.revision)}
            />
          )}
        </section>
      ))}
    </>
  );
}
