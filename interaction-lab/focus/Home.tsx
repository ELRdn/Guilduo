import { wallTime, msg } from "./text.ts";
import { isRecurringQuest, occursOnDate, completedOn } from "../../shared/quest-schedule.ts";
import type { Quest } from "../../types/questforge.ts";
import { getLocale } from "../../i18n.ts";
import { chromeText, navName } from "./navigation-copy.ts";
import { firstRunCopy } from "./welcome-copy.ts";
import {
  assigneeName,
  useDraft,
  useFocus,
  work,
  active,
  awaiting,
  clock,
  stamp,
  dayLabel,
  duration,
  status,
  short,
  questTitle,
  byAgent,
  postLabel,
} from "./model.ts";
import {
  Btn,
  Tool,
  Bar,
  Group,
  Ghost,
  Title,
  Line,
  Icon,
  Avatar,
  Notice,
  Empty,
  Field,
  Primary,
  Destination,
} from "./ui.tsx";

export function Stage({ q }: { q: Quest }) {
  const state = q.done ? "done" : q.assignee?.handoffState || "none";
  const icons = {
    done: "CircleCheckBig",
    working: "CirclePlay",
    blocked: "CirclePause",
    review_required: "Clock3",
    ready: "Circle",
    accepted: "Check",
    none: "Circle",
  };
  return (
    <span className={"stageText s-" + (state === "review_required" ? "review" : state)}>
      <Icon name={icons[state]} />
      {status(q)}
    </span>
  );
}
export function Ask({ q }: { q: Quest }) {
  const { quests, drafts } = useFocus(),
    rq = q.humanRequest!;
  const source = quests.find((x) => x.id === rq.sourceQuestId);
  const name = q.requester?.label || (source && assigneeName(source)) || msg("確認依頼");
  const who = q.requester?.type === "agent" ? q.requester.id : undefined;
  return (
    <Btn className="wRow wLink wReview" to="request" arg={q.id}>
      <Avatar id={who} />
      <span className="fill">
        <span className="requestMeta">
          <span className="cut">{name}</span>
          {(source?.category || q.category) && <span className="cut">{source?.category || q.category}</span>}
          <time>{clock(q.createdAt)}</time>
        </span>
        <strong>{q.title}</strong>
        <span className="wQuestion">{rq.checkTarget || rq.reason}</span>
      </span>
      <span className="reviewAction">
        {drafts.has("answer-" + q.id) ? msg("回答を再開") : chromeText("open", getLocale())}
        <Icon name="ChevronRight" />
      </span>
    </Btn>
  );
}
export function Activity({ limit = 50 }: { limit?: number }) {
  const { events, quests, focus, navigate } = useFocus();
  const labels: Record<string, string> = {
    "quest.created": msg("Questを作成"),
    "quest.updated": msg("Questを更新"),
    "quest.scored": msg("完了を記録"),
    "quest.handoff.transitioned": msg("引き継ぎを更新"),
    "quest.human_request.answered": msg("回答を記録"),
    "quest.human_request.created": msg("確認依頼が届きました"),
    "attachment.removed": msg("添付を削除"),
    "workspace.setup": msg("初期構成を適用"),
    "quest.relay.configured": msg("引き継ぎ順を設定"),
    "quest.relay.advanced": msg("次の工程へ引き継ぎ"),
    "channel.created": msg("チャンネルを作成"),
    "intro.team": msg("自己紹介をチームに表示"),
    "intro.private": msg("自己紹介を非公開で保存"),
    preferences: msg("環境設定を変更"),
    "meeting.created": msg("会議を開始"),
    "channel.open": msg("チャンネルを更新"),
    "channel.closed": msg("チャンネルを保管"),
    "meeting.paused": msg("会議を一時停止"),
    "meeting.open": msg("会議を再開"),
    "meeting.closed": msg("会議を終了"),
  };
  const actions = events.map((e) => {
    const q = quests.find((x) => x.id === e.questId);
    const actor =
      typeof e.details.actor === "object" && e.details.actor ? (e.details.actor as Record<string, unknown>) : null;
    const who = actor?.type === "agent" ? String(actor.id) : undefined;
    return {
      key: e.id,
      title: q?.title || labels[e.type] || msg("作業の更新"),
      at: e.at,
      detail: (e.source === "mcp" ? String(actor?.label || "MCP") + "　·　" : "") + (labels[e.type] || e.type),
      who,
      onClick: q ? () => navigate(q.humanRequest ? "request" : "task", q.id) : undefined,
    };
  });
  for (const e of focus.activity) {
    const c = focus.channels.find((r) => r.id === e.target);
    actions.push({
      key: e.target + e.at + actions.length,
      title: labels[e.action] || e.action,
      at: e.at,
      detail: c?.name || msg("設定"),
      who: undefined,
      onClick: () => (c ? navigate(c.meeting ? "meeting" : "chat", c.id) : navigate("settings")),
    });
  }
  return actions.length ? (
    <>
      {actions
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, limit)
        .map((a) => (
          <Line
            key={a.key}
            title={a.title}
            className="reportRow"
            detail={a.detail + "　·　" + stamp(a.at)}
            icon="History"
            lead={a.who ? <Avatar id={a.who} /> : undefined}
            onClick={a.onClick}
          />
        ))}
    </>
  ) : (
    <Empty icon="History">{msg("活動履歴はまだありません。")}</Empty>
  );
}
export function Pause() {
  const { run, prefs, updatePrefs, busy, unavailable, confirm, refresh } = useFocus();
  const stopped = prefs.controls.paused;
  return (
    <Btn
      disabled={busy || unavailable}
      icon={stopped ? "Play" : "Pause"}
      onClick={async () => {
        if (
          stopped &&
          !(await confirm(
            msg("AIの投稿を再開しますか？"),
            msg("許可した参加者が活動時間と見積予算の範囲で投稿できるようになります。停止中の会議は個別に再開してください。"),
            msg("再開する"),
          ))
        )
          return;
        void run(
          async () => {
            await updatePrefs({ controls: { ...prefs.controls, paused: !stopped } });
            await refresh(false);
          },
          undefined,
          stopped ? msg("AIの投稿を再開しました") : msg("AIの投稿を一時停止しました"),
        );
      }}
    >
      {stopped ? msg("AIの投稿を再開") : msg("AIの投稿を一時停止")}
    </Btn>
  );
}
const FIRST_QUEST = "home:first-quest";
function FirstQuest() {
  const { run, port, navigate, today, busy } = useFocus();
  const [title, change, reset, dirty] = useDraft(FIRST_QUEST, () => "");
  const copy = firstRunCopy();
  return (
    <form
      className="fxFirstQuest"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        void run(
          () => port.create({ title: title.trim(), kind: "todo", scheduledDate: today, planningState: "scheduled" }),
          (q) => {
            reset();
            navigate("task", q.id);
          },
          copy.added,
        );
      }}
    >
      <Field label={copy.firstQuest}>
        <input
          required
          readOnly={busy}
          maxLength={80}
          placeholder={copy.example}
          value={title}
          onChange={(e) => (e.target.value ? change(e.target.value) : reset())}
        />
      </Field>
      <Primary type="submit" icon="Plus" disabled={busy || !title.trim()}>
        {chromeText("newQuest", getLocale())}
      </Primary>
      <small className="fxDraftLabel">{dirty ? copy.draft : ""}</small>
    </form>
  );
}
function Welcome() {
  const copy = firstRunCopy();
  return (
    <div className="fxWelcome">
      <Title desc={copy.intro}>{copy.welcome}</Title>
      <FirstQuest />
      <Group title={copy.prepareTeam}>
        <Destination to="register" detail={copy.registerHint} />
        <Destination to="setup" detail={copy.setupHint} />
        <Destination to="newProject" />
      </Group>
    </div>
  );
}
export function Home() {
  const { quests, port, runtime, focus, today, prefs, events, unavailable, navigate, drafts } = useFocus();
  const locale = getLocale(),
    txt = (key: Parameters<typeof chromeText>[0]) => chromeText(key, locale);
  const pending = quests.filter(awaiting),
    deferred = quests.filter((q) => active(q) && q.humanRequest?.status === "deferred");
  const jobs = quests.filter((q) => work(q) && !q.done && active(q));
  const agenda = jobs
    .filter((q) =>
      isRecurringQuest(q)
        ? occursOnDate(q, today) && !completedOn(q, today)
        : q.scheduledDate === today || q.dueDate === today,
    )
    .sort((a, b) => (a.scheduledTime || "99").localeCompare(b.scheduledTime || "99"));
  const agents = runtime.agents.filter((a) => a.status !== "archived");
  if (
    !quests.length &&
    !agents.length &&
    !runtime.profileLoadError &&
    !runtime.panelErrors?.length &&
    !focus.recent.length
  )
    return <Welcome />;
  return (
    <>
      <header className="wTitle homeTitle">
        <div className="row between">
          <div className="homeDay">
            <h1 tabIndex={-1}>{txt("today")}</h1>
            <span>
              {locale === "ja"
                ? dayLabel(today)
                : new Date(today + "T12:00").toLocaleDateString(locale, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}
            </span>
          </div>
          <Btn icon="Plus" to="editTask">
            {txt("newQuest")}
          </Btn>
        </div>
      </header>
      {drafts.has(FIRST_QUEST) && <FirstQuest />}
      {prefs.controls.paused && <Notice icon="CirclePause">{msg("AIのチャット投稿を一時停止しています。")}</Notice>}
      <div className="wHome todayLayout">
        <div>
          <Group
            className="decisionGroup"
            title={
              <>
                {txt("pending")} <span className="requestNumber">{pending.length}</span>
              </>
            }
            action={
              <Ghost to="inbox" icon="Inbox">
                {navName("inbox", locale)}
              </Ghost>
            }
          >
            {pending.length ? (
              pending.slice(0, 5).map((q) => <Ask key={q.id} q={q} />)
            ) : (
              <div className="reviewClear">
                <Icon name="CircleCheckBig" />
                <span>{msg("いま判断待ちの依頼はありません。")}</span>
              </div>
            )}
            {pending.length > 5 && <Ghost to="inbox">{msg("残りの{0}件を見る", pending.length - 5)}</Ghost>}
            {!!deferred.length && (
              <Ghost to="inbox" arg="deferred" icon="Clock3">{msg("保留中の依頼 {0}件", deferred.length)}</Ghost>
            )}
          </Group>
          <Group
            title={txt("todayWork")}
            action={
              <Ghost to="calendar" icon="CalendarDays">
                {navName("calendar", locale)}
              </Ghost>
            }
          >
            {agenda.map((q) => (
              <Btn key={q.id} to="task" arg={q.id} className="wRow wLink agendaRow">
                <span className="timeSlot">
                  <b>
                    {q.dueDate === today && !q.scheduledTime && !isRecurringQuest(q)
                      ? msg("期限")
                      : wallTime(q.scheduledTime) || msg("終日")}
                  </b>
                  {q.estimatedMinutes > 0 && <small>{duration(q.estimatedMinutes)}</small>}
                </span>
                <span className="fill">
                  <strong>{q.title}</strong>
                  <span className="homePerson">
                    <Avatar id={q.assignee.type === "agent" ? q.assignee.id : undefined} />
                    <span className="cut">{q.assignee.type === "self" ? port.self().label : q.assignee.label}</span>
                    {q.category && <span className="cut">{q.category}</span>}
                  </span>
                </span>
                <Stage q={q} />
              </Btn>
            ))}
            {!agenda.length && (
              <Empty
                icon="CalendarDays"
                action={
                  <Ghost to="editTask" arg={today} icon="Plus">
                    {msg("Questを追加")}
                  </Ghost>
                }
              >
                {msg("今日はまだ予定がありません。")}
              </Empty>
            )}
          </Group>
          {!!focus.recent.length && (
            <Group
              title={txt("conversations")}
              action={
                <Ghost to="chat" icon="MessagesSquare">
                  {navName("chat", locale)}
                </Ghost>
              }
            >
              {focus.recent.slice(0, 3).map((p) => (
                <Line
                  key={p.id}
                  title={short(p.content || p.file?.name || msg("添付ファイル"), 85)}
                  lead={<Avatar id={byAgent(p)} guest={p.author === "human" ? p.label : undefined} />}
                  detail={
                    "# " +
                    (focus.channels.find((c) => c.id === p.channel)?.name || msg("会話")) +
                    "　·　" +
                    postLabel(p) +
                    "　" +
                    clock(p.sentAt)
                  }
                  onClick={() => navigate("chat", p.channel, p.id)}
                />
              ))}
            </Group>
          )}
        </div>
        <div>
          <Group
            title={navName("agents", locale)}
            action={<Tool to="agents" icon="Settings" label={msg("エージェントを管理")} />}
          >
            {!agents.length && <Line to="register" title={msg("エージェントを登録")} icon="UserRoundPlus" />}
            {agents.slice(0, 8).map((a) => {
              const assigned = jobs.filter((q) => q.assignee.type === "agent" && q.assignee.id === a.agentId);
              const job =
                assigned.find((q) => q.assignee.handoffState === "review_required") ??
                assigned.find((q) => q.assignee.handoffState === "working") ??
                assigned[0];
              return (
                <Btn key={a.agentId} to="agent" arg={a.agentId} className="wRow wLink homeAgent">
                  <Avatar id={a.agentId} />
                  <span className="fill">
                    <strong>{a.displayName}</strong>
                    <small>{job ? job.title : a.role || a.provider}</small>
                  </span>
                  <span className="agentJob">
                    {a.status === "disabled" ? msg("休眠中") : job ? status(job) : msg("担当なし")}
                  </span>
                </Btn>
              );
            })}
            {!!agents.length && !unavailable && (
              <Bar>
                <Pause />
                <Ghost to="autonomy" icon="SlidersHorizontal">
                  {msg("活動条件")}
                </Ghost>
              </Bar>
            )}
          </Group>
          {(events.length > 0 || focus.activity.length > 0) && (
            <Group
              title={txt("recent")}
              action={
                <Ghost to="activity" icon="ChartColumn">
                  {msg("レポート")}
                </Ghost>
              }
            >
              <Activity limit={3} />
            </Group>
          )}
        </div>
      </div>
    </>
  );
}
