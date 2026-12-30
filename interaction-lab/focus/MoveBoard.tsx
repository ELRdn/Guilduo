import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Quest } from "../../types/questforge.ts";
import { useFocus, assigneeName } from "./model.ts";
import { msg, DisplayError } from "./text.ts";
import { Avatar, Icon, Btn, Dialog, Ghost, Tool } from "./ui.tsx";
import { canMove, canStart } from "./quest-flow.ts";

interface Lane {
  key: string;
  label: string;
  rows: Quest[];
}
interface Props {
  lanes: Lane[];
  byOwner: boolean;
  create: (owner: string) => void;
  tile: (q: Quest) => ReactNode;
  order: string[];
  reorder: (ids: string[]) => void;
  manual: boolean;
}
type Drag = {
  q: Quest;
  lane: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
  pointer: number;
};
type Drop = { target: string; before: string };
type Undo = { q: Quest; previous: Quest["assignee"]; order: string[] };

export function MoveBoard({ lanes, byOwner, create, tile, order, reorder, manual }: Props) {
  const { port, run, confirm, busy, runtime, notice, quests } = useFocus();
  const [pick, choose] = useState<Quest>();
  const [undo, remember] = useState<Undo>();
  const [drag, paint] = useState<Drag>();
  const [drop, mark] = useState<Drop>();
  const root = useRef<HTMLDivElement>(null);
  const press = useRef<Drag | null>(null);
  const suppress = useRef(false);
  const agents = runtime.agents.filter((a) => a.status === "active");
  function stop() {
    press.current = null;
    paint(undefined);
    mark(undefined);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", stop);
    };
  }, []);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => remember(undefined), 10000);
    return () => clearTimeout(timer);
  }, [undo]);
  const canDrop = (d: Drag, to: string) =>
    d.lane === to
      ? manual
      : byOwner
        ? to === "self" || agents.some((a) => a.agentId === to)
        : d.q.assignee.type === "self" && (to === "ready" || (to === "working" && canStart(d.q, quests)));
  const targetOf = (x: number, y: number): Drop | undefined => {
    const at = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-q-lane]");
    if (!at || !root.current?.contains(at)) return;
    const before = [...at.querySelectorAll<HTMLElement>("[data-q-card]")].find((el) => {
      const b = el.getBoundingClientRect();
      return b.height > 0 && y < b.top + b.height / 2;
    });
    return { target: at.dataset.qLane!, before: before?.dataset.qCard ?? "" };
  };
  function start(e: PointerEvent<HTMLElement>, q: Quest, lane: string) {
    if (
      busy ||
      !canMove(q) ||
      !e.isPrimary ||
      e.button !== 0 ||
      !(e.target instanceof Element) ||
      e.target.closest(".qMove") ||
      (e.pointerType === "touch" && !e.target.closest(".qHandle"))
    )
      return;
    const b = e.currentTarget.getBoundingClientRect();
    press.current = {
      q,
      lane,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dx: e.clientX - b.left,
      dy: e.clientY - b.top,
      width: b.width,
      height: b.height,
    };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = press.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!drag && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    paint({ ...d, x: e.clientX, y: e.clientY });
    const scroller = root.current?.closest(".wScroll");
    if (scroller) {
      const b = scroller.getBoundingClientRect();
      if (e.clientY > b.bottom - 40) scroller.scrollTop += 20;
      else if (e.clientY < b.top + 40) scroller.scrollTop -= 20;
    }
    mark(targetOf(e.clientX, e.clientY));
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = press.current;
    if (!d || d.pointer !== e.pointerId) return;
    stop();
    if (!drag) return;
    suppress.current = true;
    setTimeout(() => {
      suppress.current = false;
    }, 0);
    const dest = targetOf(e.clientX, e.clientY);
    if (!dest || !canDrop(d, dest.target)) return;
    const ids = lanes.flatMap((l) => l.rows.map((q) => q.id)).filter((id) => id !== d.q.id);
    ids.splice(dest.before ? ids.indexOf(dest.before) : ids.length, 0, d.q.id);
    if (d.lane === dest.target) {
      reorder(ids);
      remember({ q: d.q, previous: d.q.assignee, order });
      return;
    }
    void change(d.q, byOwner ? "owner" : "stage", dest.target, manual ? ids : order);
  }
  async function change(q: Quest, kind: "stage" | "owner", target: string, ids: string[], restore?: Undo) {
    choose(undefined);
    const original = q.assignee;
    if (busy || !canMove(q)) return;
    let assignee: Quest["assignee"];
    if (kind === "stage") {
      if (original.type !== "self" || (target === "working" && !canStart(q, quests))) return;
      assignee = { ...original, handoffState: target === "working" ? "working" : "none" };
    } else {
      const agent = agents.find((a) => a.agentId === target);
      if (target !== "self" && !agent) return;
      assignee = agent
        ? { type: "agent", id: agent.agentId, label: agent.displayName, handoffState: "ready" }
        : { type: "self", id: "self", label: msg("自分"), handoffState: "none" };
    }
    if (restore) assignee = restore.previous;
    if (
      kind === "owner" &&
      !(await confirm(
        msg("仕事を割り当てますか？"),
        q.title + "\n" + assigneeName(q) + " → " + (assignee.type === "self" ? msg("自分") : assignee.label),
        msg("変更する"),
      ))
    )
      return;
    await run(
      async () => {
        if (assignee.type === "agent") {
          const agent = agents.find((a) => a.agentId === assignee.id);
          if (agent?.questProjects?.length && !agent.questProjects.includes(q.category.trim()))
            throw new DisplayError(msg("このAIの対象プロジェクトに変更するか、担当者を選び直してください。"));
          if (
            !agent?.allowedScopes?.includes("quests:write") ||
            !(await port.mcp.connections()).some((c) => c.authorized && c.agentIds.includes(assignee.id))
          )
            throw new DisplayError(msg("担当AIの接続とQuestの更新権限を確認してください。"));
        }
        const latest = port.quests().find((t) => t.id === q.id);
        if (!latest || latest.updatedAt !== q.updatedAt || !canMove(latest))
          throw new DisplayError(msg("最新のQuestを確認してください。"));
        return port.update(q, { assignee });
      },
      (saved) => {
        reorder(ids);
        remember(restore ? undefined : { q: saved, previous: original, order });
        notice(kind === "owner" ? msg("担当を変更しました") : msg("Questを更新しました"));
      },
    );
  }
  function revert(u: Undo) {
    if (u.previous === u.q.assignee) {
      reorder(u.order);
      remember(undefined);
      return;
    }
    void change(
      u.q,
      u.previous.type === "self" && u.q.assignee.type === "self" ? "stage" : "owner",
      u.previous.type === "self" ? "self" : u.previous.id,
      u.order,
      u,
    );
  }
  return (
    <>
      {undo && (
        <div className="qUndo" role="status">
          <span className="cut">{undo.q.title}</span>
          <Ghost icon="RotateCcw" disabled={busy} onClick={() => revert(undo)}>
            {msg("元に戻す")}
          </Ghost>
        </div>
      )}
      <div
        className={"wBoard qMoving" + (byOwner ? " byOwner" : "")}
        ref={root}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onPointerLeave={() => {
          if (!drag) press.current = null;
        }}
        onClickCapture={(e) => {
          if (suppress.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {lanes.map((l) => {
          const over = drag && drop?.target === l.key;
          const valid = over && canDrop(drag, l.key);
          const gap = valid && <div className="qHole" style={{ height: drag.height }} />;
          return (
            <section key={l.key} data-q-lane={l.key} className={over && !valid ? "qDenied" : ""}>
              <h3>
                {byOwner && <Avatar id={l.key === "self" ? undefined : l.key} />}
                <span>{l.label}</span>
                <small>{l.rows.length}</small>
                {(byOwner ? l.key === "self" || agents.some((a) => a.agentId === l.key) : l.key === "ready") && (
                  <Tool
                    icon="Plus"
                    label={msg("Questを追加") + " · " + l.label}
                    onClick={() => create(byOwner ? l.key : "self")}
                  />
                )}
              </h3>
              {l.rows.map((q) => (
                <div key={q.id} className="qSlot">
                  {drop?.before === q.id && gap}
                  <div
                    className="qCard"
                    data-q-card={q.id}
                    style={{ display: drag?.q.id === q.id ? "none" : undefined }}
                    onPointerDown={(e) => start(e, q, l.key)}
                  >
                    {tile(q)}
                    {canMove(q) && (
                      <>
                        <span className="qHandle" aria-hidden="true">
                          <Icon name="GripVertical" />
                        </span>
                        <Tool
                          icon="Ellipsis"
                          className="qMove"
                          label={msg("移動・担当変更") + " · " + q.title}
                          disabled={busy}
                          onClick={() => choose(q)}
                        />
                      </>
                    )}
                  </div>
                </div>
              ))}
              {!drop?.before && gap}
              {!l.rows.length && !valid && <p className="wHint">{msg("なし")}</p>}
            </section>
          );
        })}
      </div>
      {drag &&
        createPortal(
          <div
            className="qFloating"
            aria-hidden="true"
            inert
            style={{ width: drag.width, top: drag.y - drag.dy, left: drag.x - drag.dx }}
          >
            {tile(drag.q)}
          </div>,
          document.body,
        )}
      {pick && (
        <Dialog title={msg("移動・担当変更")} close={() => choose(undefined)}>
          <strong>{pick.title}</strong>
          {pick.assignee.type === "self" && (
            <div className="qChoices">
              {pick.assignee.handoffState === "working" ? (
                <Btn onClick={() => void change(pick, "stage", "ready", order)}>{msg("予定")}</Btn>
              ) : (
                <Btn disabled={!canStart(pick, quests)} onClick={() => void change(pick, "stage", "working", order)}>
                  {msg("作業中にする")}
                </Btn>
              )}
            </div>
          )}
          <p>{msg("担当")}</p>
          <div className="qChoices">
            {pick.assignee.type !== "self" && (
              <Btn onClick={() => void change(pick, "owner", "self", order)}>{msg("自分")}</Btn>
            )}
            {agents
              .filter((a) => a.agentId !== pick.assignee.id)
              .map((a) => (
                <Btn key={a.agentId} onClick={() => void change(pick, "owner", a.agentId, order)}>
                  <Avatar id={a.agentId} />
                  {a.displayName}
                </Btn>
              ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
