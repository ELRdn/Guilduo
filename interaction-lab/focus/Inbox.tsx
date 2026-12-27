import { wallTime, msg } from "./text.ts";
import { useEffect, useRef, useState } from "react";
import type { Quest } from "../../types/questforge.ts";
import { occursOnDate, isRecurringQuest } from "../../shared/quest-schedule.ts";
import { questRef } from "../relay-forge/model.ts";
import { assigneeName, active, work, awaiting, clock, normalize, useFocus, status } from "./model.ts";
import { Btn, Tool, Empty, Ghost, Avatar, Icon, Bookmark } from "./ui.tsx";
import { guildName, MenuButton, nameOf, type ShellActions } from "./navigation.tsx";
import { RequestDetail } from "./Quests.tsx";

const labels = { all: msg("すべて"), pending: msg("要確認"), unread: msg("未読"), deferred: msg("保留"), answered: msg("回答済み") };
type Filter = keyof typeof labels;
export function Inbox({ actions: a }: { actions: ShellActions }) {
  const { route, quests, focus, port, today, phone, busy, navigate, replace, origin, back, drafts } = useFocus();
  const [filter, choose] = useState<Filter>(route.id === "deferred" ? "deferred" : "all");
  const [extra, options] = useState(false),
    [phrase, search] = useState("");
  const [selected, pick] = useState<string>();
  const [node, foot] = useState<HTMLDivElement | null>(null);
  const queue = useRef<HTMLDivElement>(null);
  const inList = route.page === "inbox";
  const matches = (q: Quest) =>
    normalize(q.title + " " + q.requester?.label + " " + questRef(q.id)).includes(normalize(phrase));
  const items = quests.filter(
    (q) =>
      active(q) &&
      q.humanRequest &&
      matches(q) &&
      (filter === "all" || (filter === "unread" && !q.humanRequest.seenAt) || q.humanRequest.status === filter),
  );
  const waiting = quests.filter(awaiting);
  const explicit = quests.find((q) => q.id === route.id && q.humanRequest);
  // Never replace the decision under the user's cursor after a read/defer.
  // Keep its reader pinned while it drops out of the filtered queue.
  const displayed = inList
    ? (quests.find((q) => q.id === selected && q.humanRequest) ?? items.find(awaiting) ?? items[0])
    : explicit;
  useEffect(() => {
    if (inList && displayed && !selected && !phone) pick(displayed.id);
  }, [inList, displayed?.id, selected, phone]);
  const index = items.findIndex((q) => q.id === displayed?.id);
  const jobs = quests.filter((q) => active(q) && work(q) && !q.done && matches(q));
  const reports = jobs.filter((q) => q.assignee.handoffState === "review_required");
  const agenda = jobs.filter(
    (q) =>
      !reports.includes(q) &&
      (q.scheduledDate === today || q.dueDate === today || (isRecurringQuest(q) && occursOnDate(q, today))),
  );
  const showList = !phone || inList,
    showContent = !phone || !inList;
  function open(q: Quest) {
    if (!q.humanRequest) {
      navigate("task", q.id);
      return;
    }
    if (!inList) replace("request", q.id);
    else if (phone) navigate("request", q.id);
    else pick(q.id);
  }
  function step(amount: number) {
    const next = items[index + amount];
    if (!next || busy) return;
    open(next);
    requestAnimationFrame(() =>
      queue.current?.querySelector(".item[aria-current=true]")?.scrollIntoView({ block: "nearest" }),
    );
  }
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.repeat ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.defaultPrevented ||
        document.querySelector("dialog[open],.fxResponse") ||
        a.drawer ||
        phone ||
        (event.target instanceof Element && event.target.closest("input,textarea,select,button,[contenteditable=true]"))
      )
        return;
      switch (event.key.toLowerCase()) {
        case "j":
          step(1);
          break;
        case "k":
          step(-1);
          break;
        case "enter":
          if (displayed) document.querySelector<HTMLButtonElement>(".fxFoot .primary")?.click();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  const group = (title: string, rows: Quest[]) =>
    rows.length ? (
      <section>
        <h3>{title}</h3>
        {rows.map((q) => {
          const agent =
            q.requester?.type === "agent" ? q.requester.id : q.assignee.type === "agent" ? q.assignee.id : undefined;
          const name = q.requester?.label || assigneeName(q) || port.self().label;
          const category = quests.find((x) => x.id === q.humanRequest?.sourceQuestId)?.category || q.category;
          const text = q.humanRequest
            ? awaiting(q)
              ? msg("判断待ち")
              : q.humanRequest.status === "answered"
                ? msg("回答済み")
                : msg("保留中")
            : status(q);
          return (
            <button
              type="button"
              key={q.id}
              className="item"
              aria-current={displayed === q && showContent ? "true" : undefined}
              onClick={() => open(q)}
            >
              <span className="row">
                <Avatar id={agent} />
                <span className="itemname cut" title={name}>{name}</span>
                {category && (
                  <>
                    <span className="sep" />
                    <span className="cut" title={category}>{category}</span>
                  </>
                )}
                <time>{q.humanRequest ? clock(q.createdAt) : wallTime(q.scheduledTime) || clock(q.updatedAt)}</time>
                {q.humanRequest && !q.humanRequest.seenAt && <i className="flag" role="img" aria-label={msg("未読")} />}
              </span>
              <strong>{q.title}</strong>
              <span className="row">
                <Icon name={q.humanRequest ? "CircleDot" : "CalendarDays"} />
                {text}
                <span className="sep" />
                <span className="qkey cut">{questRef(q.id)}</span>
                {drafts.has("answer-" + q.id) && <span className="gold">{msg("下書き")}</span>}
              </span>
            </button>
          );
        })}
      </section>
    ) : null;
  return (
    <>
      {showList && (
        <aside className="queue" aria-label={msg("受信一覧")} inert={a.drawer}>
          <div className="top">
            <div className="row">
              <MenuButton actions={a} />
              <h2 tabIndex={-1}>{nameOf("inbox")}</h2>
            </div>
            <div className="tools">
              <Tool icon="Search" className="smallScreen" label={msg("検索")} onClick={a.find} />
              <Tool label={msg("Questを追加")} icon="SquarePen" to="editTask" />
            </div>
          </div>
          <div className="facets">
            {(["all", "pending", "deferred"] as const).map((key) => (
              <button
                key={key}
                disabled={busy}
                aria-pressed={filter === key}
                onClick={() => {
                  choose(key);
                  pick(undefined);
                }}
              >
                {labels[key]}
                {key === "pending" && <i>{waiting.length}</i>}
              </button>
            ))}
            <Tool icon="ListFilter" label={msg("絞り込みと並べ替え")} aria-expanded={extra} onClick={() => options(!extra)} />
          </div>
          {(extra || phrase || filter === "answered" || filter === "unread") && (
            <div className="fxFacets">
              <input
                type="search"
                placeholder={msg("タイトルや担当で検索")}
                aria-label={msg("確認依頼を検索")}
                value={phrase}
                onChange={(e) => {
                  search(e.target.value);
                  pick(undefined);
                }}
              />
              <div className="facets">
                {(["unread", "answered"] as const).map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={filter === k}
                    onClick={() => {
                      choose(k);
                      pick(undefined);
                    }}
                  >
                    {labels[k]}
                  </button>
                ))}
                <Tool
                  icon="X"
                  label={msg("絞り込みを解除")}
                  onClick={() => {
                    search("");
                    choose("all");
                    pick(undefined);
                    options(false);
                  }}
                />
              </div>
            </div>
          )}
          <div ref={queue} className="feed" role="region" aria-label={msg("受信トレイの内容")}>
            {group(msg("確認依頼"), items)}
            {filter === "all" && (
              <>
                {group(msg("作業報告"), reports)}
                {group(msg("今日の仕事"), agenda)}
                {focus.preferences.alerts.mentions && focus.unreadMentions.length > 0 && (
                  <section>
                    <h3>{msg("未読のメンション")}</h3>
                    {focus.unreadMentions
                      .filter((p) => normalize(p.label + " " + p.content).includes(normalize(phrase)))
                      .map((p) => (
                        <Btn key={p.id} className="item" onClick={() => navigate("chat", p.channel, p.id)}>
                          <span className="row">
                            {p.label}
                            <time>{clock(p.sentAt)}</time>
                          </span>
                          <strong>{p.content || p.file?.name || msg("添付は削除されました")}</strong>
                        </Btn>
                      ))}
                    <Ghost onClick={() => navigate("chat", undefined, "mentions")}>{msg("すべてのメンション")}</Ghost>
                  </section>
                )}
              </>
            )}
            {!items.length && <div className="empty">{msg("該当する確認依頼はありません。")}</div>}
          </div>
          <div className="queuehelp row">
            <kbd>J</kbd>
            <kbd>K</kbd> {msg("移動")}　<kbd>Enter</kbd> {msg("回答")}　<kbd>/</kbd> {msg("検索")}
          </div>
        </aside>
      )}
      {showContent && (
        <main id="fx-main" className="detail" inert={a.drawer} tabIndex={-1} aria-label={msg("依頼の内容")}>
          <div className="top between">
            <div className="path row fill">
              {!showList && <MenuButton actions={a} />}
              {!inList || (origin && origin.page !== "inbox") ? (
                <Btn className="readerReturn wBack" icon="ChevronLeft" onClick={back}>
                  <span className="cut">{origin ? nameOf(origin.page) : msg("一覧")}</span>
                </Btn>
              ) : (
                <>
                  <Icon name="Folders" />
                  <span className="project cut" title={displayed?.category || guildName(focus.preferences.guild)}>{displayed?.category || guildName(focus.preferences.guild)}</span>
                  <Icon name="ChevronRight" />
                </>
              )}
              {displayed && <span className="here cut">{questRef(displayed.id)}</span>}
            </div>
            <div className="tools">
              {displayed && <Bookmark item={"quest:" + displayed.id} />}
              <span className="vline" />
              <Tool label={msg("前の依頼")} icon="ChevronUp" disabled={index < 1 || busy} onClick={() => step(-1)} />
              <Tool
                label={msg("次の依頼")}
                icon="ChevronDown"
                disabled={index < 0 || index >= items.length - 1 || busy}
                onClick={() => step(1)}
              />
              <span className="vline" />
              <Tool label={msg("ライト・ダーク切替")} icon={a.dark ? "Sun" : "Moon"} data-a="theme" onClick={a.theme} />
              <Tool icon="CircleHelp" data-a="help" label={msg("ショートカット")} onClick={a.help} />
            </div>
          </div>
          {displayed ? (
            <div className="reader" key={displayed.id} role="region" aria-label={msg("確認対象")}>
              <article className="content wInside" data-page="request">
                <RequestDetail q={displayed} foot={node} />
              </article>
            </div>
          ) : (
            <div className="fxClear">
              <Empty icon="CircleCheckBig" action={<Btn to="home">{msg("ホームへ")}</Btn>}>
                {msg("いま確認が必要な依頼はありません。")}
              </Empty>
            </div>
          )}
          <div ref={foot} className="fxFoot" />
        </main>
      )}
    </>
  );
}
