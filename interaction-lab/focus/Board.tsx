import { QuestFlow, type FlowSettings } from "./QuestFlow.tsx";
import { MoveBoard } from "./MoveBoard.tsx";
import { Edit, type QuickSeed } from "./Quests.tsx";
import { checks } from "./quest-flow.ts";
import "./quest-flow.css";
import { confirmAction, wallTime, DisplayError, msg, duration as durationLabel } from "./text.ts";
import { getLocale } from "../../i18n.ts";
import { navName } from "./navigation-copy.ts";
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Quest } from "../../types/questforge.ts";
import { Icon, Avatar as Member, Bar, Ghost, Btn } from "./ui.tsx";
import { useFocus } from "./model.ts";
import { questRef as reference } from "../relay-forge/model.ts";

type BoardMode = "list" | "board" | "tree" | "gantt" | "flow" | "archived";
type BoardStage = "ready" | "working" | "review" | "blocked" | "done";
type BoardSort = "normal" | "due" | "priority" | "new" | "impact";
type FilterKey = "qStage" | "qProject" | "qOwner" | "qSort";

interface Person {
  id: string;
  name: string;
}

interface BoardState {
  mode: BoardMode;
  byOwner: boolean;
  order: string[];
  flow: FlowSettings;
  qQuery: string;
  qStage: BoardStage | "";
  qProject: string;
  qOwner: string;
  qSort: BoardSort;
  showFilters: boolean;
  hiddenBranches: Set<string>;
  ganttDays: number;
  ganttAt: string;
}

const STAGES: readonly (readonly [BoardStage, string])[] = [
  ["ready", msg("予定")],
  ["working", msg("作業中")],
  ["review", msg("レビュー待ち")],
  ["blocked", msg("中断中")],
  ["done", msg("完了")],
];

const STAGE_NAMES: Readonly<Record<BoardStage, string>> = {
  ready: msg("予定"),
  working: msg("作業中"),
  review: msg("レビュー待ち"),
  blocked: msg("中断中"),
  done: msg("完了"),
};

const STAGE_GLYPHS = {
  ready: "Circle",
  working: "CirclePlay",
  review: "Clock3",
  blocked: "CirclePause",
  done: "CircleCheckBig",
} as const;

const BOARD_MODES: readonly (readonly [BoardMode, string])[] = [
  ["list", msg("一覧")],
  ["board", msg("ボード")],
  ["tree", msg("ツリー")],
  ["gantt", msg("ガント")],
  ["flow", msg("フロー")],
  ["archived", msg("保管済み")],
];

const SORT_OPTIONS: readonly (readonly [BoardSort, string])[] = [
  ["normal", msg("標準順")],
  ["due", msg("期限順")],
  ["priority", msg("優先度順")],
  ["new", msg("新しい順")],
  ["impact", msg("影響順")],
];

const SORT_LABELS: Readonly<Record<BoardSort, string>> = {
  normal: msg("標準順"),
  due: msg("期限順"),
  priority: msg("優先度順"),
  new: msg("新しい順"),
  impact: msg("影響順"),
};

const GANTT_DAYS = [14, 30, 90, 365] as const;

export function createBoardState(): BoardState {
  return {
    mode: "list",
    byOwner: false,
    order: [],
    flow: { day: false, zoom: 75 },
    qQuery: "",
    qStage: "",
    qProject: "",
    qOwner: "",
    qSort: "normal",
    showFilters: false,
    hiddenBranches: new Set<string>(),
    ganttDays: 14,
    ganttAt: "",
  };
}

function foldText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase(getLocale()).trim();
}

function dayOf(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function parseLocalDay(value: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
}

function dayAdd(value: string, amount: number): string {
  const date = parseLocalDay(value);
  if (Number.isNaN(date.getTime())) return value;
  date.setDate(date.getDate() + amount);
  return dayOf(date);
}

function prettyDate(value: string): string {
  if (!value) return msg("未設定");
  const date = parseLocalDay(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(getLocale(), { month: "long", day: "numeric" });
}


function questRef(quest: Quest): string {
  const extra = quest.questNo;
  const value = typeof extra === "string" || typeof extra === "number" ? String(extra) : quest.id;
  return reference(value);
}

function questTitle(quest: Quest): string {
  return `${questRef(quest)}　${quest.title}`;
}

function isArchived(quest: Quest): boolean {
  return quest.lifecycleState === "archived" || Boolean(quest.archivedAt);
}

function isWorkQuest(quest: Quest): boolean {
  return quest.kind !== "reward" && !quest.humanRequest;
}

function isDone(quest: Quest): boolean {
  return quest.done || quest.lifecycleState === "completed";
}

function questStage(quest: Quest): BoardStage {
  if (isDone(quest)) return "done";
  switch (quest.assignee.handoffState) {
    case "working":
    case "accepted":
      return "working";
    case "review_required":
      return "review";
    case "blocked":
      return "blocked";
    default:
      return "ready";
  }
}

function checkStatus(quest: Quest): string {
  if (isArchived(quest)) return msg("保管済み");
  return STAGE_NAMES[questStage(quest)];
}

function projectName(quest: Quest): string {
  return quest.category.trim();
}

function ownerKey(quest: Quest): string {
  if (quest.assignee.id) return quest.assignee.id;
  const label = quest.assignee.label.trim();
  return label ? `label:${label}` : `type:${quest.assignee.type}`;
}

function ownerName(quest: Quest, people: readonly Person[]): string {
  if (quest.assignee.type === "self") return msg("自分");
  const id = quest.assignee.id;
  const label = quest.assignee.label.trim();
  const match =
    (id ? people.find((person) => person.id === id) : undefined) ??
    (label ? people.find((person) => person.name === label) : undefined);
  if (match?.name.trim()) return match.name;
  return label || msg("未割り当て");
}

function priorityWeight(quest: Quest): number {
  const extra = quest.priority;
  if (extra === "high") return -1;
  if (extra === "low") return 1;
  if (extra === "normal" || extra === "medium") return 0;
  if (quest.impact === "high") return -1;
  if (quest.impact === "low") return 1;
  return 0;
}

function dueMessage(quest: Quest, today: string): string {
  if (!quest.dueDate) return "";
  const overdue = quest.dueDate < today && !isDone(quest);
  return `${overdue ? msg("期限超過　") : msg("期限 ")}${prettyDate(quest.dueDate)}`;
}

function dueLabel(quest: Quest, today: string): string {
  const date = quest.dueDate || quest.scheduledDate;
  if (!date) return msg("未設定");
  const label =
    date === today
      ? msg("今日")
      : date === dayAdd(today, 1)
        ? msg("明日")
        : date === dayAdd(today, -1)
          ? msg("昨日")
          : prettyDate(date);
  return label;
}

function questDescription(quest: Quest, people: readonly Person[], today: string): string {
  const scheduled = quest.scheduledDate
    ? `${prettyDate(quest.scheduledDate)}${quest.scheduledTime ? ` ${wallTime(quest.scheduledTime)}` : ""}`
    : "";
  return [
    questRef(quest),
    ownerName(quest, people),
    dueMessage(quest, today) || scheduled,
    quest.estimatedMinutes ? durationLabel(quest.estimatedMinutes) : "",
  ]
    .filter(Boolean)
    .join("　·　");
}

function childrenOf(quest: Quest, quests: readonly Quest[]): Quest[] {
  return quests.filter(
    (candidate) => isWorkQuest(candidate) && candidate.parentQuestId === quest.id && !isArchived(candidate),
  );
}

function parseStage(value: string): BoardStage | "" {
  if (value === "ready" || value === "working" || value === "review" || value === "blocked" || value === "done") {
    return value;
  }
  return "";
}

function parseSort(value: string): BoardSort | null {
  if (value === "normal" || value === "due" || value === "priority" || value === "new" || value === "impact") {
    return value;
  }
  return null;
}

function compareNewest(left: Quest, right: Quest): number {
  const leftNumber = Number(left.id);
  const rightNumber = Number(right.id);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return rightNumber - leftNumber;
  const leftDate = left.createdAt || left.updatedAt;
  const rightDate = right.createdAt || right.updatedAt;
  if (leftDate && rightDate && leftDate !== rightDate) return rightDate.localeCompare(leftDate);
  return right.id.localeCompare(left.id);
}

function filteredQuests(quests: readonly Quest[], people: readonly Person[], state: BoardState): Quest[] {
  const archivedMode = state.mode === "archived";
  const query = foldText(state.qQuery);
  const rows = quests.filter((quest) => {
    if (!isWorkQuest(quest)) return false;
    if (isArchived(quest) !== archivedMode) return false;
    if (state.qOwner && ownerKey(quest) !== state.qOwner) return false;
    if (state.qStage && questStage(quest) !== state.qStage) return false;
    if (state.qProject && projectName(quest) !== state.qProject) return false;
    if (query) {
      const haystacks = [quest.title, quest.notes, questRef(quest), ownerName(quest, people)];
      if (!haystacks.some((value) => foldText(value).includes(query))) return false;
    }
    return true;
  });
  if (state.qSort === "due")
    rows.sort((left, right) => (left.dueDate || "9999").localeCompare(right.dueDate || "9999"));
  if (state.qSort === "new") rows.sort(compareNewest);
  if (state.qSort === "priority") rows.sort((left, right) => priorityWeight(left) - priorityWeight(right));
  if (state.qSort === "impact") {
    rows.sort((left, right) => childrenOf(right, quests).length - childrenOf(left, quests).length);
  }
  return rows;
}

function Avatar({ quest, people }: { quest: Quest; people: readonly Person[] }) {
  return (
    <Member
      id={quest.assignee.type === "agent" ? quest.assignee.id : undefined}
      guest={quest.assignee.type === "human" ? ownerName(quest, people) : undefined}
    />
  );
}

function StageText({ quest }: { quest: Quest }) {
  const kind = questStage(quest);
  return (
    <span className={`stageText s-${kind}`}>
      <Icon name={STAGE_GLYPHS[kind]} />
      {checkStatus(quest)}
    </span>
  );
}

function TaskRow({
  quest,
  line,
  people,
  open,
  today,
}: {
  quest: Quest;
  line?: string;
  people: readonly Person[];
  open: (id: string) => void;
  today: string;
}) {
  const description = line ?? questDescription(quest, people, today);
  const review = questStage(quest) === "review";
  return (
    <button type="button" className="wRow wLink" onClick={() => open(quest.id)}>
      <Avatar quest={quest} people={people} />
      <span className="fill">
        <strong>{quest.title}</strong>
        {description ? <small>{description}</small> : null}
      </span>
      <span className={`pill${review ? "" : " quiet"}`}>{checkStatus(quest)}</span>
      <Icon name="ChevronRight" />
    </button>
  );
}

function GridRow({
  quest,
  people,
  open,
  today,
}: {
  quest: Quest;
  people: readonly Person[];
  open: (id: string) => void;
  today: string;
}) {
  const who = ownerName(quest, people);
  const overdue = Boolean(quest.dueDate) && quest.dueDate < today && !isDone(quest);
  const dueTitle = dueMessage(quest, today) || (quest.scheduledDate && prettyDate(quest.scheduledDate)) || msg("期限なし");
  return (
    <button type="button" className="qGrid qOpen" onClick={() => open(quest.id)}>
      <span className="qTask">
        <strong>{quest.title}</strong>
        <span className="qSub">
          <Progress q={quest} />
          <span className="qCode" title={quest.id}>
            <span>{questRef(quest).slice(0, 8)}</span>
            <span className="fxRefTail">{questRef(quest).slice(8)}</span>
          </span>
          <span className="qProject cut">{projectName(quest) || msg("未分類")}</span>
        </span>
      </span>
      <StageText quest={quest} />
      <span className="qActor" aria-label={msg("担当 {0}", who)}>
        <Avatar quest={quest} people={people} />
        <span className="cut">{who}</span>
      </span>
      <span className={`qDue${overdue ? " overdue" : ""}`} title={dueTitle}>
        {dueLabel(quest, today)}
      </span>
      <span className="qTime">{quest.estimatedMinutes ? durationLabel(quest.estimatedMinutes) : "—"}</span>
    </button>
  );
}

function Progress({ q }: { q: Quest }) {
  const steps = checks(q.notes);
  return steps.length ? (
    <span className="qProgress">
      <Icon name="SquareCheck" />
      {steps.filter((x) => x.done).length}/{steps.length}
    </span>
  ) : null;
}

function BoardTile({
  quest,
  people,
  open,
  today,
}: {
  quest: Quest;
  people: readonly Person[];
  open: (id: string) => void;
  today: string;
}) {
  return (
    <button type="button" className="wTile" onClick={() => open(quest.id)}>
      <span className="wTileMeta">
        {questRef(quest)} <Avatar quest={quest} people={people} />
      </span>
      <strong>{quest.title}</strong>
      <small>
        {dueMessage(quest, today) || prettyDate(quest.scheduledDate)} <Progress q={quest} />
      </small>
    </button>
  );
}

export function Board({
  quests,
  open,
  today,
  people,
  state,
}: {
  quests: readonly Quest[];
  open: (id: string) => void;
  today: string;
  people: readonly { id: string; name: string }[];
  state: ReturnType<typeof createBoardState>;
}) {
  const [, setRevision] = useState(0);
  const redraw = () => setRevision((value) => value + 1);

  const [quick, compose] = useState<QuickSeed>();
  const create = (owner?: string, after?: Quest) => compose({ owner, after, project: state.qProject });
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.key.toLowerCase() !== "c" ||
        e.isComposing ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.defaultPrevented ||
        document.querySelector("dialog[open],#app.drawer") ||
        (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      e.preventDefault();
      compose({ project: state.qProject });
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [state]);
  const visible = filteredQuests(quests, people, state);
  const { repo, run, confirm, refresh, phone, busy, runtime } = useFocus();
  const [checked, select] = useState<string[]>([]);
  const listMode = state.mode === "list" || state.mode === "archived";
  const picked = visible.filter((q) => checked.includes(q.id));
  async function bulk() {
    const restore = state.mode === "archived",
      label = restore ? msg("一括で戻す") : msg("一括で保管");
    const input = {
      questIds: picked.map((q) => q.id),
      expectedVersions: Object.fromEntries(picked.map((q) => [q.id, q.updatedAt])),
      patch: { lifecycleState: restore ? "active" : "archived" },
    };
    await run(async () => {
      const submit = (dryRun: boolean) =>
        repo.request<{ count: number; dryRun: boolean }>("/v1/quests/batch-update", {
          method: "POST",
          body: JSON.stringify({ ...input, dryRun }),
        });
      const preview = await submit(true);
      if (!preview.dryRun || preview.count !== picked.length)
        throw new DisplayError(msg("対象件数が変わりました。再読み込みしてください。"));
      if (!(await confirm(confirmAction(label), picked.map((q) => q.title).join("\n"), label))) return;
      const result = await submit(false);
      if (result.dryRun || result.count !== picked.length)
        throw new DisplayError(msg("結果を確認できません。最新の状態を確認してください。"));
      select([]);
      await refresh();
    });
  }
  const workQuests = quests.filter(isWorkQuest);
  const categories = Array.from(new Set(workQuests.map(projectName).filter((name): name is string => Boolean(name))));
  const owners = Array.from(
    workQuests.reduce((map, quest) => {
      const key = ownerKey(quest);
      if (!map.has(key)) map.set(key, ownerName(quest, people));
      return map;
    }, new Map<string, string>()),
  );

  const filterCount = [state.qStage, state.qProject, state.qOwner, state.qSort !== "normal"].filter(Boolean).length;

  function toggleFilters() {
    state.showFilters = !state.showFilters;
    redraw();
  }

  function clearFilter(key: FilterKey) {
    if (key === "qStage") state.qStage = "";
    else if (key === "qProject") state.qProject = "";
    else if (key === "qOwner") state.qOwner = "";
    else state.qSort = "normal";
    redraw();
  }

  function resetBoard() {
    state.qQuery = "";
    state.qProject = "";
    state.qStage = "";
    state.qSort = "normal";
    state.qOwner = "";
    redraw();
  }

  function toggleBranch(id: string) {
    if (state.hiddenBranches.has(id)) state.hiddenBranches.delete(id);
    else state.hiddenBranches.add(id);
    redraw();
  }

  function renderActiveFilters() {
    const filters: { key: FilterKey; label: string }[] = [];
    if (state.qStage) filters.push({ key: "qStage", label: STAGE_NAMES[state.qStage] });
    if (state.qProject) filters.push({ key: "qProject", label: state.qProject });
    if (state.qOwner) {
      const name =
        owners.find(([id]) => id === state.qOwner)?.[1] ??
        people.find((person) => person.id === state.qOwner)?.name ??
        state.qOwner;
      filters.push({ key: "qOwner", label: name });
    }
    if (state.qSort !== "normal") filters.push({ key: "qSort", label: SORT_LABELS[state.qSort] });
    return (
      <>
        {filters.map((filter) => (
          <button
            key={filter.key}
            type="button"
            className="qActive"
            aria-label={msg("{0}を解除", filter.label)}
            onClick={() => clearFilter(filter.key)}
          >
            <span className="cut">{filter.label}</span>
            <Icon name="X" />
          </button>
        ))}
        {filters.length > 1 ? (
          <button type="button" className="wGhost" onClick={resetBoard}>
            {msg("すべて解除")}
          </button>
        ) : null}
      </>
    );
  }

  function renderFilterBar() {
    return (
      <>
        <div className="questTools">
          <div className="questFind">
            <span className="questInput">
              <Icon name="Search" />
              <input
                type="search"
                aria-label={msg("Questを検索")}
                placeholder={msg("Questを検索")}
                value={state.qQuery}
                onChange={(event) => {
                  state.qQuery = event.target.value;
                  redraw();
                }}
              />
            </span>
            <button
              type="button"
              className="btn filterToggle"
              aria-controls="questSelectors"
              aria-expanded={state.showFilters}
              onClick={toggleFilters}
            >
              <Icon name="SlidersHorizontal" />
              {msg("絞り込み")}{filterCount ? ` ${filterCount}` : ""}
            </button>
          </div>
          <div id="questSelectors" className={`questSelectors${state.showFilters ? " expanded" : ""}`}>
            <select
              name="qStage"
              aria-label={msg("進捗")}
              value={state.qStage}
              onChange={(event) => {
                state.qStage = parseStage(event.target.value);
                redraw();
              }}
            >
              <option value="">{msg("すべての状態")}</option>
              {STAGES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              name="qProject"
              aria-label={msg("プロジェクト")}
              value={state.qProject}
              onChange={(event) => {
                state.qProject = event.target.value;
                redraw();
              }}
            >
              <option value="">{msg("全プロジェクト")}</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
            <select
              name="qOwner"
              aria-label={msg("担当")}
              value={state.qOwner}
              onChange={(event) => {
                state.qOwner = event.target.value;
                redraw();
              }}
            >
              <option value="">{msg("すべての担当")}</option>
              {owners.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <select
              name="qSort"
              aria-label={msg("並べ替え")}
              value={state.qSort}
              onChange={(event) => {
                const next = parseSort(event.target.value);
                if (next) state.qSort = next;
                redraw();
              }}
            >
              {SORT_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div id="activeFilters">{renderActiveFilters()}</div>
      </>
    );
  }

  function renderEmpty() {
    return (
      <div className="wNone">
        <span className="ic" aria-hidden="true">
          <Icon name="Inbox" />
        </span>
        <p>{msg("条件に合うQuestがありません。")}</p>
        <div className="wActions">
          <button type="button" className="wGhost" onClick={resetBoard}>
            {msg("絞り込みを解除")}
          </button>
          <button type="button" className="btn" onClick={() => create()}>
            <Icon name="Plus" />
            {msg("新規作成")}
          </button>
        </div>
      </div>
    );
  }

  function renderStandardList(rows: readonly Quest[]) {
    return (
      <>
        <div className="qHead qGrid">
          <span>{msg("タイトル")}</span>
          <span>{msg("状態")}</span>
          <span>{msg("担当")}</span>
          <span>{msg("期限・予定")}</span>
          <span>{msg("見積もり")}</span>
        </div>
        {rows.map((quest) => (
          <div key={quest.id} className="wSelectable">
            <label>
              <input
                type="checkbox"
                aria-label={msg("{0}を選択", quest.title)}
                checked={checked.includes(quest.id)}
                onChange={(e) =>
                  select(e.target.checked ? [...checked, quest.id] : checked.filter((id) => id !== quest.id))
                }
              />
            </label>
            <GridRow quest={quest} people={people} open={open} today={today} />
          </div>
        ))}
      </>
    );
  }

  function renderBoard(rows: readonly Quest[]) {
    const labels = new Map<string, string>();
    if (state.byOwner) {
      labels.set("self", msg("自分"));
      for (const a of runtime.agents) if (a.status === "active") labels.set(a.agentId, a.displayName);
    } else for (const [key, label] of STAGES) labels.set(key, label);
    const buckets = new Map<string, Quest[]>();
    const index = new Map(state.order.map((id, n) => [id, n]));
    for (const q of rows) {
      const key = state.byOwner ? (q.assignee.type === "self" ? "self" : ownerKey(q)) : questStage(q);
      if (!labels.has(key)) labels.set(key, ownerName(q, people));
      const group = buckets.get(key) ?? [];
      group.push(q);
      buckets.set(key, group);
    }
    const lanes = [...labels].map(([key, label]) => {
      const items = buckets.get(key) ?? [];
      if (state.qSort === "normal" && index.size)
        items.sort((a, b) => (index.get(a.id) ?? -1) - (index.get(b.id) ?? -1));
      return { key, label, rows: items };
    });
    return (
      <MoveBoard
        lanes={lanes}
        byOwner={state.byOwner}
        order={state.order}
        manual={state.qSort === "normal"}
        reorder={(ids) => {
          state.order = ids;
          redraw();
        }}
        create={create}
        tile={(quest) => <BoardTile quest={quest} people={people} open={open} today={today} />}
      />
    );
  }

  function renderTree(rows: readonly Quest[]): ReactNode {
    const ids = new Set(rows.map((quest) => quest.id));
    const roots = rows.filter((quest) => !quest.parentQuestId || !ids.has(quest.parentQuestId));

    function branch(quest: Quest, depth: number): ReactNode {
      const children = rows.filter((candidate) => candidate.parentQuestId === quest.id);
      const closed = state.hiddenBranches.has(quest.id);
      const toggleLabel = msg("{0} の子Quest {1}件を{2}", quest.title, children.length, closed ? msg("開く") : msg("閉じる"));
      const line = `${questRef(quest)}　·　${
        children.length
          ? msg("子Quest {0} / {1}件完了", children.filter((child) => isDone(child)).length, children.length)
          : ownerName(quest, people)
      }`;
      return (
        <Fragment key={quest.id}>
          <div className="wBranch" style={{ "--depth": depth } as CSSProperties}>
            {children.length ? (
              <button
                type="button"
                className="ico"
                aria-label={toggleLabel}
                title={toggleLabel}
                aria-expanded={!closed}
                onClick={() => toggleBranch(quest.id)}
              >
                <Icon name={closed ? "ChevronRight" : "ChevronDown"} />
              </button>
            ) : (
              <span className="wLeaf">
                <span className="ic" aria-hidden="true">
                  <Icon name="Circle" />
                </span>
              </span>
            )}
            <TaskRow quest={quest} line={line} people={people} open={open} today={today} />
          </div>
          {closed ? null : children.map((child) => branch(child, depth + 1))}
        </Fragment>
      );
    }

    return roots.map((root) => branch(root, 0));
  }

  function renderGantt(rows: readonly Quest[]) {
    const at = state.ganttAt || dayAdd(today, -3);
    const count = state.ganttDays;
    const days = Array.from({ length: count }, (_, index) => dayAdd(at, index));
    const end = days[days.length - 1] ?? at;
    const jobs = rows.filter(
      (quest) => quest.scheduledDate && quest.scheduledDate <= end && (quest.dueDate || quest.scheduledDate) >= at,
    );

    function showAllGantt() {
      const dates = rows
        .flatMap((quest) => [quest.scheduledDate, quest.dueDate])
        .filter((date): date is string => Boolean(date))
        .sort();
      state.ganttAt = dates[0] || today;
      const last = dates[dates.length - 1] || today;
      const span = (new Date(last).getTime() - new Date(state.ganttAt).getTime()) / 86400000 + 1;
      state.ganttDays = GANTT_DAYS.find((value) => value >= span) ?? 365;
      redraw();
    }

    return (
      <>
        <div className="wActions">
          <button
            type="button"
            className="ico"
            aria-label={msg("前の期間")}
            title={msg("前の期間")}
            onClick={() => {
              state.ganttAt = dayAdd(at, -count);
              redraw();
            }}
          >
            <Icon name="ChevronLeft" />
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              state.ganttAt = today;
              redraw();
            }}
          >
            {msg("今日")}
          </button>
          <button
            type="button"
            className="ico"
            aria-label={msg("次の期間")}
            title={msg("次の期間")}
            onClick={() => {
              state.ganttAt = dayAdd(at, count);
              redraw();
            }}
          >
            <Icon name="ChevronRight" />
          </button>
          <select
            className="wCompact"
            aria-label={msg("表示期間")}
            value={count}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next) && next > 0) state.ganttDays = next;
              redraw();
            }}
          >
            {GANTT_DAYS.map((value) => (
              <option key={value} value={value}>{msg("{0}日間", value)}</option>
            ))}
          </select>
          <button type="button" className="wGhost" onClick={showAllGantt}>
            <Icon name="Maximize2" />
            {msg("全体を表示")}
          </button>
        </div>
        <p className="wHint">{msg("{0} 〜 {1}　·　予定日から期限までを表示", prettyDate(at), prettyDate(end))}</p>
        <div className="wGScroll" tabIndex={0} role="region" aria-label={msg("Questのガントチャート")}>
          <div style={{ "--days": String(count) } as CSSProperties}>
            <div className="wGLine wGHead">
              <span>{navName("board", getLocale())}</span>
              {days.map((day) => (
                <div key={day} className={day === today ? "wToday" : undefined}>
                  {parseLocalDay(day).toLocaleDateString(getLocale(), { month: "numeric", day: "numeric" })}
                </div>
              ))}
            </div>
            {jobs.map((quest) => {
              const start = Math.max(
                0,
                days.findIndex((day) => day >= quest.scheduledDate),
              );
              let last = 0;
              for (let index = days.length - 1; index >= 0; index -= 1) {
                if (days[index] <= (quest.dueDate || quest.scheduledDate)) {
                  last = index;
                  break;
                }
              }
              const span = Math.max(1, last - start + 1);
              return (
                <div key={quest.id} className="wGLine">
                  <button type="button" className="wGTitle" onClick={() => open(quest.id)}>
                    {questTitle(quest)}
                  </button>
                  <button
                    type="button"
                    className="wGBar"
                    style={{ gridColumn: `${start + 2} / span ${span}` }}
                    title={quest.title}
                    aria-label={msg("{0} {1} から {2}", quest.title, quest.scheduledDate, quest.dueDate || quest.scheduledDate)}
                    onClick={() => open(quest.id)}
                  >
                    {quest.title}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        {!jobs.length ? <p className="wHint">{msg("この期間に予定はありません。")}</p> : null}
        {!rows.every((quest) => quest.scheduledDate) ? (
          <section className="wGroup">
            <div className="wHeading">
              <h2>{msg("予定日なし")}</h2>
            </div>
            {rows
              .filter((quest) => !quest.scheduledDate)
              .map((quest) => (
                <TaskRow key={quest.id} quest={quest} people={people} open={open} today={today} />
              ))}
          </section>
        ) : null}
      </>
    );
  }

  function renderWorkList() {
    if (!visible.length) return renderEmpty();
    if (state.mode === "flow")
      return (
        <QuestFlow
          rows={visible}
          settings={state.flow}
          redraw={redraw}
          open={open}
          follow={(q) => create(undefined, q)}
        />
      );
    if (state.mode === "board") return renderBoard(visible);
    if (state.mode === "tree") return renderTree(visible);
    if (state.mode === "gantt") return renderGantt(visible);
    return renderStandardList(visible);
  }

  return (
    <>
      <form
        hidden
        id="qCreateForm"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      />
      {quick && <Edit quick={quick} close={() => compose(undefined)} />}
      {!phone && (
        <header className="wTitle">
          <div className="row between">
            <h1 tabIndex={-1}>{navName("board", getLocale())}</h1>
            <button type="button" className="primary" onClick={() => create()}>
              <Icon name="Plus" />
              {msg("新規作成")}
            </button>
          </div>
        </header>
      )}
      <div className="wTabs">
        {BOARD_MODES.map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={state.mode === mode}
            onClick={() => {
              select([]);
              state.mode = mode;
              redraw();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {renderFilterBar()}
      <div className="between wrap qMeta">
        <div id="boardButtons">
          <div className="wBulk" aria-live="polite">
            {listMode && visible.length > 0 && (
              <Ghost onClick={() => select(picked.length === visible.length ? [] : visible.map((q) => q.id))}>
                {picked.length === visible.length ? msg("選択を解除") : msg("すべて選択")}
              </Ghost>
            )}
            <small>{picked.length ? msg("{0}件を選択中", picked.length) : msg("{0}件", visible.length)}</small>
            {!!picked.length && (
              <Btn icon="Archive" data-a="w.bulk" disabled={busy || picked.length > 100} onClick={() => void bulk()}>
                {state.mode === "archived" ? msg("一括で戻す") : msg("一括で保管")}
              </Btn>
            )}
            {picked.length > 100 && <small>{msg("100件まで選択できます。")}</small>}
          </div>
        </div>
        <Bar>
          {state.mode === "board" && (
            <div className="qSwitch">
              <button
                type="button"
                aria-pressed={!state.byOwner}
                onClick={() => {
                  state.byOwner = false;
                  redraw();
                }}
              >
                <Icon name="Columns3" />
                {msg("進行状況")}
              </button>
              <button
                type="button"
                aria-pressed={state.byOwner}
                onClick={() => {
                  state.byOwner = true;
                  redraw();
                }}
              >
                <Icon name="Users" />
                {msg("担当者")}
              </button>
            </div>
          )}
          <Ghost icon="Network" to="network">
            {msg("関連図")}
          </Ghost>
          <Ghost icon="ArrowRightLeft" to="review">
            {msg("引き継ぎ")}
          </Ghost>
        </Bar>
      </div>
      <div id="workList">{renderWorkList()}</div>
    </>
  );
}
