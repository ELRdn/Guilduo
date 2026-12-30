import { msg } from "./text.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { alertCount } from "./Alerts.tsx";
import { questRef } from "../relay-forge/model.ts";
import { getLocale } from "../../i18n.ts";
import {
  awaiting,
  byAgent,
  postLabel,
  mainPages,
  directory,
  normalize,
  pages,
  selected,
  settings,
  useFocus,
  work,
  type Groups,
  type Page,
} from "./model.ts";
import { Avatar, Btn, Dialog, Empty, Icon, Line, Tool } from "./ui.tsx";
import { chromeText, navName } from "./navigation-copy.ts";
import { firstRunCopy } from "./welcome-copy.ts";
import { switchWorkspace } from "./mode.ts";
import type { KnowledgeSearch } from "../../shared/knowledge.ts";

const text = (key: Parameters<typeof chromeText>[0]) => chromeText(key, getLocale());
export const guildName = (name: string) => (name === "個人ギルド" ? firstRunCopy().personalGuild : name);
export const nameOf = (page: Page) => navName(page, getLocale());
export function Dock() {
  const { route, quests, navigate, focus } = useFocus();
  const current = selected(route.page),
    count = quests.filter(awaiting).length,
    mentions = alertCount(focus);
  const keys: Page[] = ["home", "inbox", "board", "chat", "more"];
  return (
    <nav id="phoneNav" aria-label={msg("メインナビゲーション")}>
      {keys.map((page) => {
        const label = page === "inbox" ? text("received") : nameOf(page);
        return (
          <button
            type="button"
            key={page}
            className="dockLink"
            title={nameOf(page)}
            onClick={() => navigate(page)}
            aria-description={
              page === "inbox" && count
                ? msg("判断待ち{0}件", count)
                : page === "chat" && mentions
                  ? msg("未読のメンション {0}件", mentions)
                  : undefined
            }
            aria-current={(keys.includes(current) ? current : "more") === page ? "page" : undefined}
          >
            <span className="dockGlyph">
              <Icon name={pages[page][1]} />
              {page === "inbox" && count > 0 && <span className="dockCount">{count}</span>}
              {page === "chat" && mentions && (
                <span className="dockCount" aria-hidden="true">
                  {mentions}
                </span>
              )}
            </span>
            <span className="cut">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
export type ShellActions = {
  find: () => void;
  toggle: () => void;
  open: () => void;
  theme: () => void;
  help: () => void;
  dark: boolean;
  collapsed: boolean;
  drawer: boolean;
};
export function Rail({ actions: a }: { actions: ShellActions }) {
  const { route, quests, prefs, port, runtime, navigate, focus } = useFocus();
  const current = selected(route.page),
    count = quests.filter(awaiting).length,
    mentions = alertCount(focus);
  const projects = [
    ...new Set([
      ...prefs.projects,
      ...quests
        .filter(work)
        .map((q) => q.category)
        .filter(Boolean),
    ]),
  ];
  const agents = runtime.agents.filter((x) => x.status !== "archived");
  const label = (target: Page, add: Page, title: string) => (
    <div className="wNavLabel">
      <Btn to={target} className="wNavTitle">
        {title}
      </Btn>
      <Tool to={add} icon="Plus" label={nameOf(add)} />
    </div>
  );
  function nav(
    page: Page,
    title = nameOf(page),
    id?: string,
    icon: ReactNode = <Icon name={pages[page][1]} />,
    extra?: ReactNode,
  ) {
    const picked = id ? route.page === page && id === route.id : current === page;
    return (
      <button
        key={page + "-" + (id || "")}
        type="button"
        className="rowbtn"
        data-a={page}
        title={title}
        aria-description={page === "chat" && mentions ? msg("未読のメンション {0}件", mentions) : undefined}
        aria-label={a.collapsed ? title : undefined}
        aria-current={picked ? "page" : undefined}
        onClick={() => navigate(page, id)}
      >
        {icon}
        <span className="cut">{title}</span>
        {page === "inbox" && count > 0 ? (
          <b className="n">{count}</b>
        ) : page === "chat" && mentions ? (
          <b className="n" aria-hidden="true">
            {mentions}
          </b>
        ) : (
          extra
        )}
      </button>
    );
  }
  return (
    <nav className="rail" aria-label="Guilduo">
      <div className="brand top">
        <div className="row">
          <img alt="" src={"/assets/brand/guilduo-mark-" + (a.dark ? "gold" : "ink") + ".svg"} />
          <b>Guilduo</b>
        </div>
        <Tool
          icon={a.drawer ? "X" : "PanelLeft"}
          label={a.drawer ? text("close") : a.collapsed ? msg("サイドバーを開く") : msg("サイドバーを閉じる")}
          onClick={a.toggle}
        />
      </div>
      <div className="railScroll">
        <Btn
          className="search"
          aria-keyshortcuts="Control+k Meta+k"
          title={text("search")}
          onClick={a.find}
          icon="Search"
        >
          <span>{text("search")}</span>
          <kbd>Ctrl K</kbd>
        </Btn>
        {mainPages.map((p) => nav(p))}
        {label("projects", "newProject", text("project"))}
        {projects.slice(0, 15).map((p, i) => nav("project", p, p, <Icon name={i ? "Layers3" : "Diamond"} />))}
        <div className="agentset">
          {label("agents", "register", nameOf("agents"))}
          {agents.map((m) =>
            nav(
              "agent",
              m.displayName,
              m.agentId,
              <Avatar id={m.agentId} />,
              <small className="team cut">{m.role}</small>,
            ),
          )}
          {!agents.length && (
            <Btn className="wGhost" icon="Plus" to="register">
              {getLocale() === "ja" ? msg("登録する") : nameOf("register")}
            </Btn>
          )}
        </div>
      </div>
      <div className="bottom">
        <div className="wUtility">
          {nav("settings")}
          <Tool label={a.dark ? text("light") : text("dark")} icon={a.dark ? "Sun" : "Moon"} onClick={a.theme} />
          <Tool icon="Keyboard" label={msg("ショートカット")} onClick={a.help} />
        </div>
        <div className="profile row">
          <Btn to="account" className="wIdentity" title={msg("プロフィールを開く")} aria-description={msg("プロフィールを開く")}>
            <Avatar />
            <span className="fill">
              <b className="cut">{port.self().label}</b>
              <small className="cut">{guildName(prefs.guild)}</small>
            </span>
          </Btn>
          <Tool icon="Bell" label={nameOf("alerts")} to="alerts" />
        </div>
      </div>
    </nav>
  );
}
export function MenuButton({ actions }: { actions: ShellActions }) {
  return <Tool className="smallScreen" icon="Menu" label={text("menu")} onClick={actions.open} />;
}
export function Header({ actions: a, hasIndex }: { actions: ShellActions; hasIndex: boolean }) {
  const {
    route: { page },
    prefs,
    origin,
    back,
  } = useFocus();
  const root = mainPages.includes(page) || page === "settings";
  return (
    <div className="wTop top">
      <div className="row fill">
        {!hasIndex && <MenuButton actions={a} />}
        {root ? (
          <>
            <span className="wGuildPath">
              {guildName(prefs.guild)}
              <Icon name="ChevronRight" />
            </span>
            <span className="wCrumb cut">
              <span className="cut">{nameOf(page)}</span>
            </span>
          </>
        ) : (
          <Btn className="wBack" icon="ChevronLeft" onClick={back}>
            <span className="cut">{origin ? nameOf(origin.page) : text("back")}</span>
          </Btn>
        )}
      </div>
      <div className="tools">
        {page === "board" && (
          <Btn className="wGhost fxAdd" icon="Plus" type="submit" form="qCreateForm">
            {msg("新規作成")}
          </Btn>
        )}
        <Tool data-a="find" icon="Search" label={msg("全体検索")} onClick={a.find} />
        <Tool
          data-a="theme"
          icon={a.dark ? "Sun" : "Moon"}
          label={a.dark ? text("light") : text("dark")}
          onClick={a.theme}
        />
      </div>
    </div>
  );
}
const terms: Partial<Record<Page, string>> = {
  autonomy: msg("自律 予算 コスト 停止 制限 節約 AI"),
  notifications: msg("通知 朝のまとめ 朝 レポート push"),
  appearance: msg("色 ライト ダーク テーマ 文字 サイズ 言語 配色 モーション"),
  account: msg("名前 ユーザー名 ハンドル 画像 アイコン ログアウト サインアウト"),
  connections: msg("codex claude oauth mcp 接続 連携"),
  data: msg("バックアップ JSON エクスポート 復元"),
  agents: msg("登録 チーム 権限 モデル AI"),
  knowledge: msg("知識 記憶 履歴"),
  sharing: msg("権限 メモリ 共有"),
  integrations: msg("同期 toggl カレンダー"),
  developer: msg("Webhook プラグイン plugin MCP マニフェスト"),
  timer: msg("タイマー 作業時間"),
};
export function Directory({ more = false }: { more?: boolean }) {
  const { route, navigate, phone, port } = useFocus(),
    [query, set] = useState("");
  const q = normalize(query);
  const groups: Groups = more ? directory : settings;
  const visible = groups
    .map(([label, ps]) => ({
      label,
      ps: ps.filter((p) => normalize(nameOf(p) + " " + pages[p][0] + " " + (terms[p] || "")).includes(q)),
    }))
    .filter((g) => g.ps.length);
  const label = more ? msg("すべての機能を検索") : text("settingsSearch");

  return (
    <div className={more ? "wDirectory" : "fxSettings"}>
      <div className="directoryFinder">
        <Icon name="Search" />
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              set("");
            }
            if (e.key === "Enter" && visible[0]?.ps[0]) navigate(visible[0].ps[0]);
          }}
        />
        {!!q && <Tool icon="X" className="directoryClear" label={msg("検索をクリア")} onClick={() => set("")} />}
      </div>
      {visible.map((g) => (
        <section key={g.label}>
          <h3>{g.label}</h3>
          {g.ps.map((p) => (
            <button
              key={p}
              type="button"
              className="wIndexItem"
              onClick={() => navigate(p)}
              aria-current={
                route.page === p || (route.page === "settings" && p === "account" && !phone) ? "page" : undefined
              }
            >
              <Icon name={pages[p][1]} />
              <span className="fill">{nameOf(p)}</span>
              <Icon name="ChevronRight" />
            </button>
          ))}
        </section>
      ))}
      {!visible.length && <Empty>{msg("一致する項目がありません。")}</Empty>}
      {!more && !query && !port.demo && (
        <section>
          <h3>{firstRunCopy().workspace}</h3>
          <Btn icon="ArrowRightLeft" className="wIndexItem" onClick={() => switchWorkspace("classic", "settings")}>
            <span className="fill">{text("classic")}</span>
            <Icon name="ChevronRight" />
          </Btn>
        </section>
      )}
    </div>
  );
}
type Hit = { title: string; description: string; icon: string; page: Page; id?: string; sub?: string; kind: string };
export function Finder({ close }: { close: () => void }) {
  const { navigate, runtime, repo, quests, focus, request } = useFocus();
  const [query, setQuery] = useState(""),
    [kind, filter] = useState("all"),
    [at, choose] = useState(0),
    [extra, add] = useState<Hit[]>([]),
    [hint, setHint] = useState("");
  const q = normalize(query),
    box = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const hits: Hit[] = [
    ...quests.map((x): Hit => ({
      title: x.title,
      description: [x.category, x.archivedAt ? msg("保管済み") : "", questRef(x.id)].filter(Boolean).join("　·　"),
      page: x.humanRequest ? "request" : "task",
      icon: "ListChecks",
      id: x.id,
      kind: "work",
    })),
    ...runtime.agents.map((a): Hit => ({
      title: a.displayName,
      description: a.role ?? "",
      page: "agent",
      icon: "Bot",
      id: a.agentId,
      kind: "people",
    })),
    ...focus.channels.map((c): Hit => ({
      title: c.name,
      description: c.topic,
      page: "chat",
      icon: "Hash",
      id: c.id,
      kind: "chat",
    })),
    ...focus.recent.map((p): Hit => ({
      title: p.content || p.file?.name || msg("投稿"),
      description: postLabel(p),
      page: "chat",
      icon: "MessageSquare",
      id: p.channel,
      sub: p.id,
      kind: "chat",
    })),
    ...Array.from(
      new Set([
        ...mainPages,
        ...settings.flatMap((g) => g[1]),
        ...directory.flatMap((g) => g[1]),
        "register",
        "newMeeting",
        "editTask",
      ] as Page[]),
    ).map((p): Hit => ({
      title: p === "editTask" ? msg("Questを追加") : nameOf(p),
      description: msg("画面を開く"),
      page: p,
      icon: pages[p][1],
      kind: "screen",
    })),
  ];
  useEffect(() => {
    box.current?.focus();
  }, []);
  useEffect(() => {
    add([]);
    setHint("");
    if (!q) return;
    let disposed = false;
    const wait = setTimeout(async () => {
      const results: Hit[] = [];
      const tasks: Promise<unknown>[] = [];
      if (runtime.knowledgePort && (kind === "memory" || kind === "all"))
        tasks.push(
          repo.knowledge<KnowledgeSearch>("/search", { query: q, limit: 15 }).then((r) => {
            r.items.forEach((k) =>
              results.push({
                title: k.title,
                description: k.content,
                page: "memory",
                id: k.id,
                icon: "BookOpen",
                kind: "memory",
              }),
            );
          }),
        );
      if (kind === "chat" || kind === "all")
        tasks.push(
          request<{ messages: FocusSnapshotPost[] }>("/search", { query: q.slice(0, 120) }).then((r) => {
            r.messages.forEach((p) =>
              results.push({
                title: p.content,
                description: postLabel(p),
                page: "chat",
                id: p.channel,
                sub: p.id,
                icon: "MessageSquare",
                kind: "chat",
              }),
            );
          }),
        );
      const status = await Promise.allSettled(tasks);
      if (!disposed) {
        add(results);
        if (status.some((s) => s.status === "rejected")) setHint(msg("一部の検索結果を取得できませんでした。"));
      }
    }, 260);
    return () => {
      disposed = true;
      clearTimeout(wait);
    };
  }, [q, kind, repo]);
  const filtered = hits.filter(
    (h) =>
      (kind === "all" || kind === h.kind) &&
      normalize(h.title + " " + h.description + " " + (h.id || "") + " " + (terms[h.page] ?? "")).includes(q),
  );
  const choices = [
    ...filtered,
    ...extra.filter((h) => !filtered.some((b) => b.page === h.page && b.id === h.id && b.sub === h.sub)),
  ].slice(0, 80);
  const open = (h: Hit) => {
    close();
    navigate(h.page, h.id, h.sub);
  };
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <Dialog title={msg("全体検索")} close={close} extra="fxFinder">
      <div className="directoryFinder">
        <Icon name="Search" />
        <input
          ref={box}
          type="search"
          placeholder={msg("仕事、会話、メンバー、記憶、画面")}
          aria-label={msg("検索語")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            choose(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || !choices.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              choose((at + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length);
            }
            if (e.key === "Enter" && choices[at]) open(choices[at]!);
          }}
        />
      </div>
      <div className="wTabs">
        {Object.entries({ all: msg("すべて"), work: msg("仕事"), chat: msg("会話"), people: msg("メンバー"), memory: msg("記憶"), screen: msg("画面") }).map(([k, title]) => (
          <button
            key={k}
            onClick={() => {
              filter(k);
              choose(0);
              box.current?.focus();
            }}
            aria-pressed={kind === k}
          >
            {title}
          </button>
        ))}
      </div>
      {hint && <p className="wError">{hint}</p>}
      <div ref={list} className="fxHits">
        {choices.map((h, i) => (
          <Line
            key={h.page + "-" + h.id + "-" + h.sub + "-" + i}
            icon={h.icon}
            title={h.title}
            className={at === i ? "fxSelected" : ""}
            detail={h.description}
            onClick={() => open(h)}
          />
        ))}
        {!choices.length && <Empty icon="Search">{msg("一致する項目がありません。")}</Empty>}
      </div>
    </Dialog>
  );
}
type FocusSnapshotPost = Pick<import("../../shared/focus.ts").Post, "id" | "channel" | "author" | "label" | "content">;
