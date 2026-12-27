import { DisplayError, msg } from "./text.ts";
import { createRoot } from "react-dom/client";
import { lazy, Suspense, Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { type AllForPort, type AllForActivity } from "../all-for-adhd/app.ts";
import { tx } from "../all-for-adhd/copy.ts";
import { QuestForgeApiError, type QuestForgeRepository } from "../repository.ts";
import { defaultPreferences } from "../../shared/focus-values.ts";
import type { Preferences, FocusSnapshot } from "../../shared/focus.ts";
import {
  Current,
  useFocus,
  mainPages,
  pages,
  previous,
  settingPages,
  work,
  errorText,
  type Route,
  type Workspace,
  type Go,
  type Page,
} from "./model.ts";
import { Header, Rail, Dock, MenuButton, Directory, Finder, nameOf, type ShellActions } from "./navigation.tsx";
import { Btn, Tool, Primary, Bar, Dialog, Title, Notice, Line, Wait } from "./ui.tsx";
import { Board, createBoardState } from "./Board.tsx";
import { Home, Activity } from "./Home.tsx";

import { switchWorkspace } from "./mode.ts";
import { Inbox } from "./Inbox.tsx";
import { QuestView, Requests } from "./Quests.tsx";
import { Team } from "./Team.tsx";
import { ChannelSettings, Chat, Meetings, Files, Saved } from "./Chat.tsx";
import { Notes, Memory, NotesIndex } from "./Records.tsx";

import { Settings } from "./Settings.tsx";
import { PreviewBar, PreviewNotice, liveOnly } from "./Preview.tsx";
import approved from "./focus.css?inline";
import styles from "./live.css?inline";

// Keep the morning workspace ready while the less common time and calendar
// editors load only when requested.
const Timer = lazy(() => import("./Timer.tsx").then((m) => ({ default: m.Timer })));
const Calendar = lazy(() => import("./Calendar.tsx").then((m) => ({ default: m.Calendar })));
type Input = { port: AllForPort; repo: QuestForgeRepository };
type Confirmation = { title: string; detail: string; action: string; resolve: (v: boolean) => void };
type Entry = { value: Route; parent?: number; top: number };
const empty = (): FocusSnapshot => ({
  preferences: { ...defaultPreferences(), tone: "system" },
  version: 0,
  channels: [],
  recent: [],
  unreadMentions: [],
  moreMentions: false,
  activity: [],
  usage: { count: 0, units: 0 },
});
const wide = ["home", "board", "calendar", "more", "knowledge", "review", "activity", "network", "battle", "agents"];
const dock = [
  ...mainPages,
  "settings",
  "agents",
  "activity",
  "meetings",
  "guild",
  "projects",
  "review",
  "connections",
  "timer",
  "files",
  "alerts",
  "integrations",
  "benefits",
  "skills",
  "channels",
];
const initialPage = () => {
  const value = location.hash.slice(1).split(/[/?]/)[0] as Page;
  return Object.hasOwn(pages, value) ? value : undefined;
};
// Keep selection across refresh without putting titles, search terms, content
// or identifiers in new links. Old notification URLs still open the exact Quest.
const resumable = new Set<Page>([
  "task",
  "request",
  "agent",
  "editAgent",
  "access",
  "chat",
  "meeting",
  "notes",
  "editNote",
  "memory",
  "editMemory",
  "channels",
]);
const itemKey = (page: Page, id: unknown) =>
  resumable.has(page) && typeof id === "string" && /^[a-z0-9_-]{1,128}$/i.test(id) ? id : undefined;
function browserEntry(value: Route, focus: number, session: string) {
  return { focus, session, screen: value.page, item: itemKey(value.page, value.id) };
}
function landing(port: AllForPort, first: Page): Route {
  const notice = new URLSearchParams(location.search).get("quest");
  if (notice && location.hash === "#guild") {
    const q = port.quests().find((q) => q.id === notice);
    return q ? { page: q.humanRequest ? "request" : "task", id: q.id } : { page: "inbox" };
  }
  const saved = history.state as { screen?: Page; item?: string } | null;
  const id = saved?.screen === first ? itemKey(first, saved.item) : undefined;
  if (!id && resumable.has(first) && previous[first] && !["editNote"].includes(first))
    return { page: previous[first]! };
  return { page: first, id };
}
function useMedia(query: string) {
  const [matches, update] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query),
      handler = () => update(m.matches);
    handler();
    m.addEventListener("change", handler);
    return () => m.removeEventListener("change", handler);
  }, [query]);
  return matches;
}

export function mountFocus(root: HTMLElement, port: AllForPort, repo: QuestForgeRepository) {
  const style = document.createElement("style");
  style.textContent = approved + "\n" + styles;
  const doc = document.documentElement,
    previous = doc.dataset.theme;
  const skip = document.querySelector<HTMLAnchorElement>(".a4-skip");
  skip?.setAttribute("href", "#fx-main");
  doc.dataset.workspace = "focus";
  document.head.append(style);
  root.replaceChildren();
  const app = createRoot(root);
  app.render(
    <Boundary demo={port.demo}>
      <WorkspaceApp port={port} repo={repo} />
    </Boundary>,
  );
  return () => {
    app.unmount();
    style.remove();
    skip?.setAttribute("href", "#a4-main");
    for (const k of ["workspace", "font", "density", "motion", "hasDock", "keyboard", "themeSwap", "shortInput"])
      delete doc.dataset[k];
    for (const k of ["--vh", "--kb-left", "--kb-top", "--kb-width"]) doc.style.removeProperty(k);
    if (previous) doc.dataset.theme = previous;
    else delete doc.dataset.theme;
  };
}
class Boundary extends Component<{ children: ReactNode; demo: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="fxProblem">
        <h1>{msg("画面を表示できませんでした")}</h1>
        <p>{this.props.demo ? tx("デモです。変更は保存されません。") : msg("保存済みの内容は次回の読み込みで確認できます。")}</p>
        <button className="btn" onClick={() => location.reload()}>
          {msg("再読み込み")}
        </button>
        {this.props.demo ? <button className="btn" onClick={() => location.replace(location.pathname)}>{tx("デモを終了")}</button> :
        <button className="btn" onClick={() => switchWorkspace("classic")}>
          {msg("従来の画面に切り替える")}
        </button>}
      </div>
    ) : (
      this.props.children
    );
  }
}

function WorkspaceApp({ port, repo }: Input) {
  const [focus, setFocus] = useState(empty),
    [unavailable, setUnavailable] = useState(false);
  const [events, log] = useState<readonly AllForActivity[]>([]),
    [revision, update] = useState(0);
  const [loading, load] = useState(true),
    [busy, lock] = useState(false),
    [refreshFailed, setRefreshFailed] = useState(false),
    [error, setError] = useState("");
  const [toast, say] = useState(""),
    [prompt, ask] = useState<Confirmation>();
  const drafts = useRef(new Map<string, unknown>()).current,
    [overlay, show] = useState<"find" | "help" | null>(null);
  const [collapsed, collapse] = useState(false),
    [drawer, menu] = useState(false);
  const phone = useMedia("(max-width:800px)"),
    smallRail = useMedia("(max-width:1100px)"),
    osDark = useMedia("(prefers-color-scheme:dark)");
  const [board] = useState(createBoardState);
  const [routes] = useState(() => new Map<number, Entry>()),
    [key, select] = useState(0);
  const current = useRef(0),
    returning = useRef<number | undefined>(undefined),
    next = useRef(0),
    live = useRef(true),
    saving = useRef(false),
    reading = useRef(0),
    messageTimer = useRef(0);
  const initial = useRef(initialPage());
  const [session] = useState(() => crypto.randomUUID());
  const entry = routes.get(key) ?? { value: { page: initial.current ?? "home" }, top: 0 };
  const route = entry.value,
    origin = entry.parent === undefined ? undefined : routes.get(entry.parent)?.value;
  const prefs = focus.preferences,
    dark = prefs.tone === "system" ? osDark : prefs.tone === "dark";
  const { page } = route;
  const main = useRef<HTMLElement>(null);
  const [inThread, setThread] = useState(false),
    [strip, labelStrip] = useState("");
  const hasDock = dock.includes(page) && !inThread && !drawer && !overlay && !prompt;
  function notice(message: string) {
    if (!live.current) return;
    say(message);
    clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => say(""), 3200);
  }
  function failure(e: unknown) {
    if (live.current) setError(errorText(e));
  }
  function confirm(title: string, detail: string, action: string) {
    return new Promise<boolean>((resolve) => ask({ title, detail, action, resolve }));
  }
  const request: Workspace["request"] = (path, body, method = body ? "POST" : "GET") =>
    repo.request("/v1/focus" + path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  async function refresh(full = true) {
    const id = ++reading.current;
    const [state, read, news] = await Promise.allSettled([
      request<FocusSnapshot>(""),
      full ? port.refresh?.() : undefined,
      full ? port.activity() : undefined,
    ]);
    if (!live.current || reading.current !== id) return;
    if (state.status === "fulfilled" && state.value?.preferences && Array.isArray(state.value.channels)) {
      setFocus((old) =>
        state.value.version >= old.version
          ? state.value
          : { ...state.value, version: old.version, preferences: old.preferences },
      );
      setUnavailable(false);
    } else {
      setUnavailable(true);
      setFocus((old) => ({ ...old, channels: [], recent: [], unreadMentions: [], moreMentions: false }));
      if (state.status === "rejected" && state.reason instanceof QuestForgeApiError && state.reason.status === 401)
        failure(state.reason);
    }
    // A later successful read can resolve a refresh warning. It cannot tell us
    // whether an interrupted save went through, so keep action errors separate.
    if (full) {
      const denied = read.status === "rejected" && read.reason instanceof QuestForgeApiError &&
        (read.reason.status === 401 || read.reason.status === 403);
      setRefreshFailed(read.status === "rejected" && !denied);
      if (denied) failure(read.reason);
    }
    if (news.status === "fulfilled" && news.value) log(news.value);
    if (full) update((n) => n + 1);
  }
  const run: Workspace["run"] = async (save, success, message) => {
    if (saving.current || !live.current) return false;
    saving.current = true;
    lock(true);
    setError("");
    say("");
    try {
      const value = await save();
      if (!live.current) return false;
      success?.(value);
      if (message) notice(message);
      return true;
    } catch (e) {
      failure(e);
      return false;
    } finally {
      saving.current = false;
      if (live.current) lock(false);
    }
  };
  async function updatePrefs(patch: Partial<Preferences>) {
    if (unavailable) throw new DisplayError(msg("設定に接続できません。再読み込みしてください。"));
    const result = await request<{ version: number; preferences: Preferences }>(
      "/preferences",
      { version: focus.version, preferences: { ...prefs, ...patch } },
      "PUT",
    );
    if (!result.preferences || result.version !== focus.version + 1)
      throw new DisplayError(msg("変更の反映を確認できません。再読み込みしてください。"));
    if (live.current) setFocus((s) => (s.version > result.version ? s : { ...s, ...result }));
    return result.preferences;
  }
  function savePos() {
    const e = routes.get(current.current);
    if (e) e.top = document.querySelector(".wScroll,.reader")?.scrollTop ?? 0;
  }
  function arrive(id: number) {
    ask((p) => {
      p?.resolve(false);
      return undefined;
    });
    if (returning.current !== id) say("");
    returning.current = undefined;
    setError("");
    setThread(false);
    select(id);
    current.current = id;
    show(null);
    menu(false);
  }
  function visit(value: Route, replace = false) {
    if (!live.current) return;
    savePos();
    const from = routes.get(current.current);
    const same = (other?: Route) =>
      other?.page === value.page && other.id === value.id && (other.sub ?? "") === (value.sub ?? "");
    // Return to the original detail entry after an edit. Replacing the form
    // with another copy of that detail would make Back appear to do nothing.
    if (replace && from?.parent !== undefined && same(routes.get(from.parent)?.value)) {
      returning.current = from.parent;
      history.back();
      return;
    }
    if (same(from?.value)) replace = true;
    const parent = replace ? from?.parent : current.current;
    const id = ++next.current;
    routes.set(id, { value, parent, top: 0 });
    // No user input, private titles, search terms or message text enter history.
    history[replace ? "replaceState" : "pushState"](browserEntry(value, id, session), "", "#" + value.page);
    arrive(id);
  }
  const navigate: Go = (page, id, sub) => visit({ page, id, sub });
  const replace: Go = (page, id, sub) => visit({ page, id, sub }, true);
  function back() {
    if (entry.parent !== undefined && routes.has(entry.parent)) {
      history.back();
      return;
    }
    replace(previous[page] ?? (settingPages.includes(page) ? "settings" : "home"));
  }
  useEffect(() => {
    let disposed = false;
    live.current = true;
    const start = async () => {
      const [result] = await Promise.allSettled([request<FocusSnapshot>("")]);
      if (disposed) return;
      const loaded =
        result.status === "fulfilled" && result.value?.preferences && Array.isArray(result.value.channels)
          ? result.value
          : null;
      if (loaded) setFocus(loaded);
      else setUnavailable(true);
      const first = landing(port, initial.current ?? loaded?.preferences.start ?? "home");
      const target = new URL(location.href);
      target.searchParams.delete("quest");
      target.hash = first.page;
      routes.set(0, { value: first, top: 0 });
      history.replaceState(browserEntry(first, 0, session), "", target);
      load(false);
    };
    void start();
    void port
      .activity()
      .then((values) => {
        if (!disposed) log(values);
      })
      .catch(() => {});
    function pop(e: PopStateEvent) {
      savePos();
      if (e.state?.session === session && typeof e.state.focus === "number" && routes.has(e.state.focus)) {
        arrive(e.state.focus);
        return;
      }
      const first = initialPage();
      if (first) visit(landing(port, first), true);
    }
    function beforeLeave(event: BeforeUnloadEvent) {
      if (saving.current || drafts.size) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", beforeLeave);
    window.addEventListener("popstate", pop);
    return () => {
      disposed = true;
      live.current = false;
      clearTimeout(messageTimer.current);
      window.removeEventListener("popstate", pop);
      window.removeEventListener("beforeunload", beforeLeave);
      drafts.clear();
    };
  }, []);
  const lastEvent = events[0]?.id ?? "";
  const emptyChat = page === "chat" && !route.id && !unavailable && focus.channels.length === 0;
  useEffect(() => {
    if (loading) return;
    let active = true;
    let last = 0,
      inFlight = false;
    const available = () => {
      if (!active || document.hidden || saving.current || navigator.onLine === false) return false;
      // A draft in an unrelated editor should not freeze the morning inbox.
      if (document.querySelector("dialog[open],input:focus,textarea:focus,select:focus,.fxResponse")) return false;
      return !drafts.size || ["home", "inbox", "alerts", "activity"].includes(page);
    };
    const check = async (probe = false) => {
      if (!available() || inFlight || Date.now() - last < 1500) return;
      inFlight = true;
      try {
        if (probe) {
          if (emptyChat) {
            await refresh(false);
            return;
          }
          // Keep recently opened Quest views current without fetching all the
          // account panels on each tick. A full refresh remains the fallback.
          const generation = reading.current;
          const head = await repo
            .request<{ events: { id: string }[] }>("/v1/events?limit=1")
            .catch(() => null);
          if (!available() || generation !== reading.current || !Array.isArray(head?.events)) return;
          if ((head.events[0]?.id ?? "") === lastEvent) return;
        }
        last = Date.now();
        await refresh();
      } finally {
        inFlight = false;
      }
    };
    const resume = () => void check();
    // One extra read after a transient failure. The normal schedule handles
    // longer outages, and the same draft and visibility guards always apply.
    const recovery = refreshFailed ? window.setTimeout(resume, 8000) : undefined;
    const tick = setInterval(resume, page === "inbox" || page === "home" ? 45000 : 120000);
    const watch = emptyChat || ["home", "inbox", "board", "task", "calendar", "project"].includes(page);
    let recentlyActive = Date.now();
    const interacted = () => {
      recentlyActive = Date.now();
    };
    const probe = watch ? window.setInterval(() => {
      if (Date.now() - recentlyActive < 120000) void check(true);
    }, 15000) : undefined;
    if (watch) {
      window.addEventListener("pointerdown", interacted, { passive: true });
      window.addEventListener("keydown", interacted);
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pointerdown", interacted);
      window.removeEventListener("keydown", interacted);
      clearTimeout(recovery);
      clearInterval(tick);
      clearInterval(probe);
    };
  }, [loading, page, emptyChat, lastEvent, repo, refreshFailed]);
  useLayoutEffect(() => {
    const doc = document.documentElement;
    doc.dataset.themeSwap = "";
    doc.dataset.theme = dark ? "dark" : "light";
    doc.dataset.font = prefs.font;
    doc.dataset.motion = prefs.motion ? "on" : "off";
    doc.dataset.density = prefs.density === "compact" ? "tight" : "normal";
    doc.toggleAttribute("data-has-dock", hasDock);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => delete doc.dataset.themeSwap));
    return () => cancelAnimationFrame(id);
  }, [dark, prefs.font, prefs.motion, prefs.density, hasDock]);
  useEffect(() => {
    const view = window.visualViewport;
    let resting = innerHeight,
      old: HTMLElement | null = null;
    function resize() {
      const doc = document.documentElement,
        h = view?.height ?? innerHeight;
      const editing = document.activeElement?.matches("input,textarea,[contenteditable=true]");
      if (!editing && innerHeight <= h + 80) resting = innerHeight;
      const keyboard = editing && Math.max(resting, innerHeight) - h > 90;
      doc.toggleAttribute("data-keyboard", !!keyboard);
      if (!view || view.scale === 1) doc.style.setProperty("--vh", Math.floor(h) + "px");
      const active = document.activeElement;
      // Landscape Android and iOS keyboards can leave less than two toolbars.
      // Keep the original control and IME session. Do not clone draft text.
      const field =
        active instanceof HTMLElement &&
        active.matches("textarea,input:not([type]),input[type=text],input[type=search],input[type=number]") &&
        !active.closest("dialog")
          ? active
          : null;
      const tight = field && h < 236 && (view?.width ?? innerWidth) >= 460 && (!view || view.scale === 1);
      if (old && (!tight || old !== field)) old.classList.remove("shortInput");
      if (tight) {
        old = field;
        doc.dataset.shortInput = field.id === "chatText" ? "post" : "text";
        doc.style.setProperty("--kb-left", (view?.offsetLeft ?? 0) + "px");
        doc.style.setProperty("--kb-top", (view?.offsetTop ?? 0) + "px");
        doc.style.setProperty("--kb-width", (view?.width ?? innerWidth) + "px");
        field.classList.add("shortInput");
        labelStrip(
          field.id === "chatText"
            ? field.closest(".replypane")
              ? msg("スレッドに返信")
              : msg("メッセージ")
            : field.closest("label")?.querySelector(".wCaption")?.textContent ||
                field.getAttribute("aria-label") ||
                msg("入力中"),
        );
      } else {
        delete doc.dataset.shortInput;
        old = null;
        labelStrip("");
      }
    }
    let closing = 0;
    const focusIn = () => {
      clearTimeout(closing);
      resize();
    };
    const focusOut = () => {
      closing = window.setTimeout(resize, 110);
    };
    resize();
    view?.addEventListener("resize", resize);
    view?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    window.addEventListener("focusin", focusIn);
    window.addEventListener("focusout", focusOut);
    return () => {
      clearTimeout(closing);
      old?.classList.remove("shortInput");
      view?.removeEventListener("resize", resize);
      view?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      window.removeEventListener("focusin", focusIn);
      window.removeEventListener("focusout", focusOut);
    };
  }, [phone, key]);
  useLayoutEffect(() => {
    if (loading) return;
    document.title = nameOf(page) + " · Guilduo";
    const scroll = document.querySelector(".wScroll,.reader");
    if (scroll) scroll.scrollTop = entry.top;
    const target = document.querySelector<HTMLElement>("#fx-main h1,#fx-main [data-page-title],.wIndex h2");
    if (target && !document.querySelector("dialog[open]") && !document.activeElement?.matches("input,textarea"))
      target.focus({ preventScroll: true });
  }, [key, loading]);
  useEffect(() => {
    if (!smallRail) menu(false);
  }, [smallRail]);
  useEffect(() => {
    const rail = document.querySelector<HTMLElement>(".rail");
    if (!drawer || !rail) return;
    const trigger = document.activeElement as HTMLElement | null;
    rail.querySelector<HTMLElement>("button")?.focus();
    return () => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [drawer]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || e.repeat || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && drawer) {
        e.preventDefault();
        menu(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        menu(false);
        show("find");
        return;
      }
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      if (e.key === "/" || e.key === "?") {
        e.preventDefault();
        menu(false);
        show(e.key === "/" ? "find" : "help");
      }
      if (e.key.toLowerCase() === "c" && document.getElementById("chatText")) {
        e.preventDefault();
        document.getElementById("chatText")?.focus();
        return;
      }
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        navigate("editTask");
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [key, drawer]);
  const actions: ShellActions = {
    find: () => {
      menu(false);
      show("find");
    },
    toggle: () => (smallRail ? menu(!drawer) : collapse(!collapsed)),
    open: () => menu(true),
    theme: () => void run(() => updatePrefs({ tone: dark ? "light" : "dark" })),
    help: () => {
      menu(false);
      show("help");
    },
    dark,
    drawer,
    collapsed,
  };
  const context: Workspace = {
    repo,
    port,
    runtime: port.runtime!,
    quests: port.quests(),
    focus,
    prefs,
    today: port.today(),
    events,
    unavailable,
    navigate,
    replace,
    back,
    route,
    origin,
    phone,
    drafts,
    busy,
    notice,
    failure,
    confirm,
    run,
    updatePrefs,
    refresh,
    revision,
    request,
  };
  const isSettings =
    page === "settings" || settingPages.includes(page) || ["register", "editAgent", "access", "link"].includes(page);
  const index = isSettings || page === "notes" || page === "editNote";
  const onlyList = phone && (page === "settings" || (page === "notes" && !route.id));
  const showIndex = index && (!phone || onlyList);
  const talk = page === "chat" || page === "meeting";
  const inbox = page === "inbox" || page === "request";
  const choose = (v: boolean) => {
    prompt?.resolve(v);
    ask(undefined);
  };
  const rail = (
    <>
      <Rail actions={actions} />
      <div id="scrim" onClick={() => menu(false)} />
    </>
  );
  return (
    <Current.Provider value={context}>
      {port.demo && !loading && <PreviewBar inert={drawer} />}
      {loading ? (
        <div className="fxProblem">
          <Wait />
        </div>
      ) : (
        <div
          id="app"
          className={
            (talk
              ? "talk" + (inThread ? " withThread" : "")
              : inbox
                ? "fxInbox" + (phone && page === "inbox" ? " inList" : "")
                : "ws") +
            (showIndex ? " wSplit" : "") +
            (collapsed ? " closed" : "") +
            (drawer ? " drawer" : "")
          }
          data-menu={talk && drawer ? "main" : undefined}
          aria-busy={busy}
        >
          {talk ? (
            <Chat key={key} actions={actions} rail={rail} threadChange={setThread} />
          ) : inbox ? (
            <>
              {rail}
              <Inbox actions={actions} />
            </>
          ) : (
            <>
              {rail}
              {showIndex && (
                <aside className="wIndex" inert={drawer} aria-label={isSettings ? nameOf("settings") : nameOf("notes")}>
                  <div className="top">
                    <div className="row">
                      <MenuButton actions={actions} />
                      <h2 tabIndex={-1}>{isSettings ? nameOf("settings") : nameOf("notes")}</h2>
                    </div>
                    {!isSettings && <Tool icon="Plus" label={msg("メモを追加")} to="editNote" />}
                  </div>
                  <div className="wIndexBody">{isSettings ? <Directory /> : <NotesIndex />}</div>
                </aside>
              )}
              {!onlyList && (
                <main className="wPage" inert={drawer} ref={main} id="fx-main" tabIndex={-1} aria-label={nameOf(page)}>
                  <Header actions={actions} hasIndex={showIndex} />
                  <div className="wScroll" role="region" aria-label={msg("{0}の内容", nameOf(page))}>
                    <div className={"wInside" + (wide.includes(page) ? " wWide" : "")} data-page={page}>
                      {unavailable && (
                        <Notice>
                          {msg("チャットと環境設定に接続できません。")}
                          <Bar>
                            <Btn onClick={() => void refresh()}>{msg("再読み込み")}</Btn>
                            {!port.demo && <Btn onClick={() => switchWorkspace("classic")}>{msg("従来の画面に切り替える")}</Btn>}
                          </Bar>
                        </Notice>
                      )}
                      <Suspense key={key} fallback={<Wait />}>
                        <Views board={board} />
                      </Suspense>
                    </div>
                  </div>
                </main>
              )}
            </>
          )}
        </div>
      )}
      {hasDock && !loading && <Dock />}
      {overlay === "find" && <Finder close={() => show(null)} />}
      {overlay === "help" && (
        <Dialog title={msg("ショートカット")} close={() => show(null)}>
          <Line title={msg("全体検索")} action={<kbd>Ctrl / ⌘ K</kbd>} />
          <Line title={msg("Questを追加")} action={<kbd>N</kbd>} />
          <Line title={msg("チャットの入力欄へ移動")} action={<kbd>C</kbd>} />
          <Line title={msg("閉じる")} action={<kbd>Esc</kbd>} />
          <Line title={msg("ショートカット")} action={<kbd>?</kbd>} />
        </Dialog>
      )}
      {prompt && (
        <Dialog title={prompt.title} close={() => choose(false)}>
          <p className="fxProse">{prompt.detail}</p>
          <Bar>
            <Btn onClick={() => choose(false)}>{msg("キャンセル")}</Btn>
            <Primary onClick={() => choose(true)}>{prompt.action}</Primary>
          </Bar>
        </Dialog>
      )}
      {(error || refreshFailed) && (
        <div role="alert" className="fxError">
          <span>{error || tx("再取得できませんでした。表示中の内容を残しています。")}</span>
          <Btn
            onClick={() => {
              setError("");
              void refresh();
            }}
          >
            {msg("最新の状態を確認")}
          </Btn>
          <Tool label={msg("閉じる")} icon="X" onClick={() => error ? setError("") : setRefreshFailed(false)} />
        </div>
      )}
      {strip && (
        <div id="inputStrip">
          <strong className="cut">{strip}</strong>
          <Btn
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              document.querySelector<HTMLElement>(".shortInput")?.blur();
              labelStrip("");
            }}
          >
            {msg("閉じる")}
          </Btn>
        </div>
      )}
      <div id="toast" role="status">
        {toast}
      </div>
    </Current.Provider>
  );
}
function Views({ board }: { board: ReturnType<typeof createBoardState> }) {
  const {
    port,
    route: { page },
    quests,
    runtime,
    navigate,
    today,
  } = useFocus();
  const tasks = quests.filter(work);
  const open = (id: string) => navigate("task", id);
  if (port.demo && liveOnly.includes(page)) return <PreviewNotice page={page} />;
  switch (page) {
    case "home":
      return <Home />;
    case "board":
      return (
        <Board
          state={board}
          quests={tasks}
          open={open}
          people={[
            { id: "self", name: msg("あなた") },
            ...runtime.agents.map((a) => ({ id: a.agentId, name: a.displayName })),
          ]}
          today={today}
          create={() => navigate("editTask")}
        />
      );
    case "calendar":
      return (
        <Calendar
          quests={tasks}
          today={today}
          create={(date, time, mins) => navigate("editTask", date, time && mins ? time + "|" + mins : time)}
          open={open}
        />
      );
    case "inbox":
    case "alerts":
    case "request":
      return <Requests />;
    case "editTask":
    case "task":
    case "review":
    case "projects":
    case "project":
    case "newProject":
    case "network":
    case "decision":
      return (
        <QuestView
          tree={() => {
            Object.assign(board, createBoardState(), { mode: "tree" });
            navigate("board");
          }}
        />
      );
    case "settings":
    case "account":
    case "appearance":
    case "notifications":
    case "privacy":
    case "billing":
    case "data":
    case "integrations":
    case "guide":
    case "developer":
    case "benefits":
    case "battle":
    case "skills":
    case "astra":
      return <Settings />;
    case "register":
    case "agent":
    case "editAgent":
    case "access":
    case "agents":
    case "guild":
    case "connections":
    case "link":
    case "autonomy":
    case "templates":
    case "setup":
      return <Team />;
    case "meetings":
    case "newMeeting":
      return <Meetings />;
    case "channels":
      return <ChannelSettings />;
    case "files":
      return <Files />;
    case "saved":
      return <Saved />;
    case "timer":
      return <Timer />;
    case "notes":
    case "editNote":
      return <Notes />;
    case "sharing":
    case "knowledge":
    case "memory":
    case "newMemory":
    case "editMemory":
      return <Memory />;
    case "more":
      return (
        <>
          <Title>{msg("すべての機能")}</Title>
          <Directory more />
        </>
      );
    case "audit":
    case "activity":
      return (
        <>
          <Title>{nameOf(page)}</Title>
          <Activity />
        </>
      );
    default:
      return null;
  }
}
