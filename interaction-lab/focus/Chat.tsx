import { listSeparator, DisplayError, msg, yen } from "./text.ts";
import { useState, useRef, useLayoutEffect, useEffect, type ReactNode, type MouseEvent } from "react";
import { MentionAction, alertCount } from "./Alerts.tsx";
import { createPortal } from "react-dom";
import { getLocale } from "../../i18n.ts";
import { navName, chromeText } from "./navigation-copy.ts";
import { firstRunCopy } from "./welcome-copy.ts";
import { QuestForgeApiError } from "../repository.ts";
import { normalizeAgentConnections } from "../relay-forge/production.ts";
import type {
  Post,
  FocusSnapshot,
  Channel,
  ChannelInput,
  ChangeInput,
  Messages,
  FilePayload,
  PostReceipt,
} from "../../shared/focus.ts";
import { fileTypes, fileLimit, reactionChoices } from "../../shared/focus-values.ts";
import {
  useFocus,
  useDraft,
  useLoad,
  normalize,
  byAgent,
  postLabel,
  clock,
  stamp,
  short,
  download,
  work,
  errorText,
} from "./model.ts";
import {
  Btn,
  Ghost,
  Primary,
  Tool,
  Icon,
  Title,
  Empty,
  Notice,
  Wait,
  Bar,
  Group,
  Avatar,
  Line,
  Check,
  Field,
  Pairs,
  End,
  Hint,
  Badge,
  Dialog,
  toggleId,
  Bookmark,
} from "./ui.tsx";
import type { ShellActions } from "./navigation.tsx";
import type { FromPost } from "./Quests.tsx";

function Pop({
  anchor,
  close,
  children,
  label,
  list = false,
}: {
  anchor: HTMLElement;
  close: () => void;
  children: ReactNode;
  label: string;
  list?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = panel.current!;
    function lay() {
      const pos = anchor.getBoundingClientRect(),
        view = window.visualViewport;
      const top = view?.offsetTop ?? 0,
        bottom = top + (view?.height ?? innerHeight),
        gap = 6;
      const reference = list ? anchor.closest(".writer")?.getBoundingClientRect() : undefined;
      const edge = reference?.top ?? pos.top;
      const below = bottom - pos.bottom - 12,
        above = edge - top - 12;
      el.style.maxHeight = Math.max(54, Math.min(330, Math.max(below, above))) + "px";
      const up = above > el.offsetHeight || above > below;
      el.style.top = Math.max(top + 4, up ? edge - el.offsetHeight - gap : pos.bottom + gap) + "px";
      el.style.left = Math.max(8, Math.min(pos.left - 6, innerWidth - el.offsetWidth - 8)) + "px";
    }
    function outside(e: PointerEvent) {
      if (!(e.target instanceof Node) || el.contains(e.target) || anchor.contains(e.target)) return;
      close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        anchor.focus({ preventScroll: true });
      }
    }
    lay();
    const observer = new ResizeObserver(lay);
    observer.observe(el);
    window.addEventListener("resize", lay);
    window.addEventListener("scroll", lay, true);
    window.visualViewport?.addEventListener("resize", lay);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", lay);
      window.removeEventListener("scroll", lay, true);
      window.visualViewport?.removeEventListener("resize", lay);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  });
  useEffect(() => {
    if (!list) panel.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [list]);
  return createPortal(
    <div
      ref={panel}
      role={list ? "listbox" : "group"}
      id={list ? "fxMention" : "fxActions"}
      aria-label={label}
      className={"fxPop" + (list ? " fxNames" : "")}
      onKeyDown={(e) => {
        const buttons = Array.from(panel.current!.querySelectorAll("button:not(:disabled)")) as HTMLButtonElement[];
        if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key)) {
          const dir = ["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1;
          e.preventDefault();
          buttons[
            (buttons.indexOf(document.activeElement as HTMLButtonElement) + dir + buttons.length) % buttons.length
          ]?.focus();
        }
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
function Emojis({ pick }: { pick: (emoji: string) => void }) {
  return (
    <div className="fxEmoji">
      {reactionChoices.map((x) => (
        <button key={x} type="button" onClick={() => pick(x)}>
          {x}
        </button>
      ))}
    </div>
  );
}
async function toFile(f: File): Promise<FilePayload> {
  const type = f.type || (/\.md$/i.test(f.name) ? "text/markdown" : /\.txt$/i.test(f.name) ? "text/plain" : "");
  if (!fileTypes.includes(type as FilePayload["type"]) || !f.size || f.size > fileLimit)
    throw new DisplayError(msg("512 KB以下のPNG、JPEG、WebP、PDF、テキスト、Markdownを選んでください。"));
  const bytes = new Uint8Array(await f.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { name: f.name, type: type as FilePayload["type"], data: btoa(s) };
}
function Attachment({ p }: { p: Post }) {
  const { request, run } = useFocus();
  const [preview, show] = useState<FilePayload>();
  if (!p.file) return null;
  const canPreview = p.file.type.startsWith("image/") || p.file.type.startsWith("text/");
  const data = (file: FilePayload) => Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  const save = (file: FilePayload) => download(file.name, new Blob([data(file)], { type: "application/octet-stream" }));
  return (
    <>
      <Btn
        className="asset"
        onClick={() =>
          void run(
            () => request<FilePayload>("/files/" + p.id),
            (file) => (canPreview ? show(file) : save(file)),
          )
        }
      >
        <span className="fileInfo">
          <Icon name={canPreview ? "Paperclip" : "FileDown"} />
          <span>
            <b>{p.file.name}</b>
            <small>
              {Math.ceil(p.file.bytes / 1024)} KB　·　{canPreview ? msg("プレビュー") : msg("ダウンロード")}
            </small>
          </span>
        </span>
      </Btn>
      {preview && (
        <Dialog title={preview.name} close={() => show(undefined)} extra="fxPreview">
          {preview.type.startsWith("image/") ? (
            <img decoding="async" alt={preview.name} src={"data:" + preview.type + ";base64," + preview.data} />
          ) : (
            <pre>{new TextDecoder().decode(data(preview))}</pre>
          )}
          <Bar>
            <Btn icon="FileDown" onClick={() => save(preview)}>
              {msg("ダウンロード")}
            </Btn>
          </Bar>
        </Dialog>
      )}
    </>
  );
}
type ComposeDraft = {
  text: string;
  requestId: string;
  file?: File;
  questId?: string;
  range?: [number, number, HTMLTextAreaElement["selectionDirection"]];
};
function fitWriter(area: HTMLTextAreaElement) {
  area.style.height = "auto";
  if (!area.classList.contains("shortInput"))
    area.style.height = Math.min(155, Math.max(40, area.scrollHeight)) + "px";
}

function Writer({ room, parent, reload }: { room: Channel; parent?: string; reload: (id?: string) => void }) {
  const { runtime, request, run, prefs, route, drafts, busy, updatePrefs, notice, failure } = useFocus();
  const area = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null),
    at = useRef<HTMLDivElement>(null);
  const names = [
    ...(room.own
      ? runtime.agents
          .filter((a) => a.status === "active" && room.agents.includes(a.agentId))
          .map((a) => ({ id: a.agentId, label: a.displayName, handle: "" }))
      : room.agents.map((id) => ({ id, label: id, handle: "" }))),
    ...(room.members ?? [])
      .filter((m) => !m.self)
      .map((m) => ({ id: m.owner ? "@owner" : "@member:" + m.handle, label: m.name, handle: m.handle })),
  ].map((x, _, all) => ({
    ...x,
    token: x.handle
      ? "@" + x.handle
      : all.filter((m) => m.label === x.label || m.handle === x.label).length === 1
        ? "@" + x.label
        : "@ai:" + x.id,
  }));
  const seed = (!parent && drafts.get("from-quest:" + room.id)) as { title: string; questId: string } | undefined;
  const initial = route.sub?.startsWith("mention:") ? names.find((x) => x.id === route.sub?.slice(8)) : undefined;
  const key = "compose:" + room.id + ":" + (parent ?? "");
  const empty = (): ComposeDraft => ({ text: "", requestId: crypto.randomUUID() });
  const [draft, change, clear] = useDraft<ComposeDraft>(key, empty);
  const [popup, pop] = useState<"emoji" | "mention" | "">("");
  // Move the caret in the same commit as the selected suggestion. A later
  // animation frame can overwrite a new selection or race the next keystroke.
  const selection = useRef<{ text: string; pos: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const ta = area.current,
      next = selection.current;
    if (!ta || !next) return;
    selection.current = undefined;
    if (ta.value !== next.text) return;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(next.pos, next.pos);
  });
  const [position, move] = useState(0),
    [start, setStart] = useState(0),
    [index, choose] = useState(0);
  const [button, anchor] = useState<HTMLElement>();
  const [problem, describe] = useState("");
  const [, elapsed] = useState(0);
  useEffect(() => {
    if (!room.meeting || room.status !== "open") return;
    const left = room.meeting.remaining + Date.parse(room.meeting.since) - Date.now();
    if (left <= 0) return;
    const end = setTimeout(() => elapsed((n) => n + 1), left + 25);
    return () => clearTimeout(end);
  }, [room.version, room.status]);
  const [sending, sendState] = useState(false);
  const matches = names.filter((x) =>
    normalize(x.label + " " + x.id + " " + x.handle).includes(normalize(draft.text.slice(start + 1, position))),
  );
  const update = (patch: Partial<ComposeDraft>) => {
    const next = { ...draft, ...patch, requestId: crypto.randomUUID() };
    if (!next.text && !next.file) clear();
    else change(next);
    describe("");
  };
  useEffect(() => {
    if (seed) {
      drafts.delete("from-quest:" + room.id);
      update({ text: [draft.text, seed.title].filter(Boolean).join("\n"), questId: seed.questId });
    } else if (initial && !draft.text.includes(initial.token + " "))
      update({ text: [draft.text, initial.token + " "].filter(Boolean).join(" ") });
    if (parent || initial || seed) requestAnimationFrame(() => area.current?.focus());
  }, []);
  const ended =
    room.status !== "open" || (!!room.meeting && Date.now() - Date.parse(room.meeting.since) >= room.meeting.remaining);
  // Switching between a room and a thread replaces the textarea. Keep the
  // range with its own in-memory draft without creating a new send request.
  useLayoutEffect(() => {
    const ta = area.current;
    if (!ta) return;
    const saved = drafts.get(key) as ComposeDraft | undefined;
    if (saved?.range && saved.text === ta.value) ta.setSelectionRange(...saved.range);
    return () => {
      const current = drafts.get(key) as ComposeDraft | undefined;
      if (!current || current.text !== ta.value) return;
      drafts.set(key, { ...current, range: [ta.selectionStart, ta.selectionEnd, ta.selectionDirection] });
    };
  }, [drafts, key, ended]);
  useLayoutEffect(() => {
    if (area.current) fitWriter(area.current);
  }, [draft.text, ended]);
  useLayoutEffect(() => {
    const ta = area.current;
    if (!ta) return;
    // Text is unchanged after rotation but both wrapping and the short keyboard
    // layout can change. Ignore height-only resizes caused by fitting the text.
    let width = ta.clientWidth, compact = ta.classList.contains("shortInput");
    const observer = new ResizeObserver(() => {
      const nextCompact = ta.classList.contains("shortInput");
      if (width === ta.clientWidth && compact === nextCompact) return;
      width = ta.clientWidth;
      compact = nextCompact;
      fitWriter(ta);
    });
    observer.observe(ta);
    return () => observer.disconnect();
  }, [ended]);
  function mention(value: string, caret: number, el: HTMLElement) {
    const match = /(?:^|\s|　)@([^@\s]{0,40})$/u.exec(value.slice(0, caret));
    if (!match) {
      pop("");
      return;
    }
    move(caret);
    setStart(caret - (match[1]?.length ?? 0) - 1);
    choose(0);
    anchor(el);
    pop("mention");
  }
  useLayoutEffect(() => {
    if (popup === "mention" && matches[index])
      document.getElementById("fxChoice" + index)?.scrollIntoView({ block: "nearest" });
  }, [popup, index, position]);
  function insert(value: string, replace = false) {
    const ta = area.current!;
    const a = replace ? start : ta.selectionStart,
      b = replace ? position : ta.selectionEnd;
    const text = draft.text.slice(0, a) + value + draft.text.slice(b);
    if (text.length > 4000) {
      describe(msg("本文は4,000文字までです。"));
      return;
    }
    selection.current = { text, pos: a + value.length };
    update({ text });
    pop("");
  }
  async function send() {
    if (busy || (!draft.text.trim() && !draft.file)) return;
    const mentions = names
      .filter((n) =>
        draft.text
          .split(/(?:^|\s)@/u)
          .slice(1)
          .some(
            (s) => s.startsWith(n.token.slice(1)) && !/[\p{Letter}\p{Number}_-]/u.test(s[n.token.length - 1] || ""),
          ),
      )
      .map((n) => n.id);
    pop("");
    describe("");
    sendState(true);
    await run(
      async () => {
        const receipt = await request<PostReceipt>("/messages", {
          channel: room.id,
          requestId: draft.requestId,
          content: draft.text.trim(),
          parent,
          mentions,
          file: draft.file ? await toFile(draft.file) : undefined,
        });
        if (!receipt?.id) throw new DisplayError(msg("送信結果を確認できません。"));
        if (draft.questId)
          try {
            await updatePrefs({
              sources: [...prefs.sources, { questId: draft.questId, channel: room.id, post: receipt.id }],
            });
          } catch {
            notice(msg("投稿を保存しました。Questへの紐付けは未完了です。"));
          }
        return receipt;
      },
      (r) => {
        clear();
        reload(r.id);
        requestAnimationFrame(() => area.current?.focus({ preventScroll: true }));
      },
    );
    sendState(false);
  }
  if (ended)
    return (
      <div className="fxReadOnly">
        {room.status === "paused" ? msg("会議を一時停止しています。") : msg("終了した会話は閲覧のみできます。")}
      </div>
    );
  const label = parent ? msg("スレッドに返信") : msg("# {0} にメッセージを送信", room.name);
  return (
    <div
      className="writer"
      ref={at}
      onMouseDown={(e) => {
        if (e.target instanceof Element && e.target.closest("button") && document.activeElement === area.current)
          e.preventDefault();
      }}
    >
      {draft.file && (
        <div className="filechip">
          <Icon name="Paperclip" />
          <span className="cut fill">{draft.file.name}</span>
          <small>{Math.ceil(draft.file.size / 1024)} KB</small>
          <Tool label={msg("添付を外す")} icon="X" onClick={() => update({ file: undefined })} />
        </div>
      )}
      <textarea
        ref={area}
        id="chatText"
        rows={1}
        aria-keyshortcuts="C"
        aria-label={label}
        placeholder={label}
        readOnly={sending}
        maxLength={4000}
        value={draft.text}
        aria-autocomplete="list"
        aria-controls={popup === "mention" ? "fxMention" : undefined}
        aria-activedescendant={popup === "mention" && matches[index] ? "fxChoice" + index : undefined}
        onChange={(e) => {
          update({ text: e.target.value });
          mention(e.target.value, e.target.selectionStart, e.target);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (popup === "mention" && matches.length) {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              choose((index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              insert(matches[index]!.token + " ", true);
              return;
            }
          }
          if (e.key === "Escape") {
            pop("");
            return;
          }
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") pop("");
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !e.altKey &&
            ((!matchMedia("(pointer:coarse)").matches && prefs.send === "enter") || e.ctrlKey || e.metaKey)
          ) {
            e.preventDefault();
            if (!e.repeat) void send();
          }
        }}
      />
      <div className="footrow row" inert={sending}>
        <div className="tools">
          <input
            hidden
            type="file"
            aria-label={msg("添付ファイル")}
            accept=".txt,.md,.pdf,.png,.webp,.jpg,.jpeg"
            ref={file}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (!f.size || f.size > fileLimit) describe(msg("ファイルは1件512 KBまでです。"));
              else update({ file: f });
            }}
          />
          <Tool label={msg("ファイルを添付")} icon="Paperclip" onClick={() => file.current?.click()} />
          <Tool
            data-a="c-at"
            label={msg("メンション")}
            icon="AtSign"
            aria-expanded={popup === "mention"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              const ta = area.current!,
                n = ta.selectionStart;
              if (popup === "mention") {
                pop("");
                return;
              }
              const token = n && draft.text[n - 1] === "@" ? "" : n && !/\s/.test(draft.text[n - 1]!) ? " @" : "@";
              const text = draft.text.slice(0, n) + token + draft.text.slice(ta.selectionEnd);
              if (text.length > 4000) return;
              selection.current = { text, pos: n + token.length };
              update({ text });
              mention(text, n + token.length, e.currentTarget);
            }}
          />
          <Tool
            label={msg("絵文字")}
            icon="Smile"
            aria-expanded={popup === "emoji"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              anchor(e.currentTarget);
              pop(popup === "emoji" ? "" : "emoji");
            }}
          />
        </div>
        <span className="hint">{prefs.send === "enter" ? msg("Shift + Enter で改行") : msg("Ctrl / ⌘ + Enter で送信")}</span>
        <Tool
          data-a="c-send"
          label={parent ? msg("返信を送信") : msg("送信")}
          icon="SendHorizontal"
          className="cSend"
          disabled={busy || (!draft.text.trim() && !draft.file)}
          onClick={() => void send()}
        />
      </div>
      {problem && (
        <p role="alert" className="wError">
          {problem}
        </p>
      )}
      {popup && button && (
        <Pop
          anchor={button}
          close={() => pop("")}
          label={popup === "emoji" ? msg("絵文字") : msg("メンション候補")}
          list={popup === "mention"}
        >
          {popup === "emoji" ? (
            <Emojis pick={(value) => insert(value)} />
          ) : matches.length ? (
            matches.map((x, i) => (
              <button
                id={"fxChoice" + i}
                role="option"
                aria-selected={i === index}
                key={x.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(x.token + " ", true)}
              >
                <Avatar id={x.handle ? "" : x.id} guest={x.handle ? x.label : undefined} />
                <span className="fill cut">{x.label}</span>
                <small className="cut">{x.handle ? x.token : x.id}</small>
              </button>
            ))
          ) : (
            <div className="fxPopEmpty">
              {!names.length ? msg("このチャンネルにはAIが参加していません。") : msg("候補がありません。")}
              {room.own && (
                <Ghost to="channels" arg={room.id}>
                  {msg("参加者を設定")}
                </Ghost>
              )}
            </div>
          )}
        </Pop>
      )}
    </div>
  );
}
function Message({
  p,
  inside,
  open,
  reload,
  selected,
}: {
  p: Post;
  inside?: boolean;
  open: (x: Post) => void;
  reload: () => void;
  selected: boolean;
}) {
  const { prefs, request, run, drafts, navigate, focus, updatePrefs, notice } = useFocus();
  const [popup, set] = useState<{ anchor: HTMLElement; emoji: boolean }>();
  const cursor = useRef<{ el: HTMLTextAreaElement; from: number; to: number } | null>(null);
  const show = (emoji: boolean) => (e: MouseEvent<HTMLButtonElement>) => {
    const el = document.activeElement;
    cursor.current =
      el instanceof HTMLTextAreaElement && el.id === "chatText" &&
        (!matchMedia("(pointer:coarse)").matches || document.documentElement.hasAttribute("data-keyboard"))
        ? { el, from: el.selectionStart, to: el.selectionEnd }
        : null;
    set({ anchor: e.currentTarget, emoji });
  };
  const close = () => set(undefined);
  const ai = byAgent(p),
    item = "post:" + p.channel + ":" + p.id,
    saved = prefs.saved.includes(item);
  const action = (emoji: string) => {
    close();
    const field = cursor.current;
    cursor.current = null;
    if (field?.el.isConnected) {
      field.el.focus({ preventScroll: true });
      field.el.setSelectionRange(field.from, field.to);
    }
    void run(
      () =>
        request(
          "/reactions",
          { channel: p.channel, message: p.id, emoji, active: !p.reactions.some((r) => r.emoji === emoji && r.mine) },
          "PUT",
        ),
      () => reload(),
    );
  };
  const source = (task: boolean) => {
    const old = prefs.sources.find((x) => x.post === p.id);
    if (task && old) {
      navigate("task", old.questId);
      return;
    }
    const content = p.content || p.file?.name || "";
    const firstLine = content.trim().split("\n")[0] || msg("投稿から作成");
    const sentence = firstLine.split(/。|[！？]|[.?!](?:\s|$)/u)[0]?.trim() || firstLine;
    const heading = Array.from(sentence);
    const seed: FromPost = {
      title: task ? short(firstLine, 70) : heading.length > 32 ? heading.slice(0, 31).join("") + "…" : sentence,
      content,
      post: p.id,
      channel: p.channel,
    };
    drafts.set((task ? "quest" : "memory") + "-source:" + p.id, seed);
    navigate(task ? "editTask" : "newMemory", p.id);
  };
  const closed = focus.channels.find((x) => x.id === p.channel)?.status !== "open";
  return (
    <article className={"post" + (selected ? " engaged" : "")} data-post={p.id}>
      <Avatar id={ai} guest={p.author === "human" ? p.label : undefined} />
      <div className="fill">
        <div className="sender">
          <b>{postLabel(p)}</b>
          {ai && <span className="aiBadge">{msg("AI")}</span>}
          <time title={stamp(p.sentAt)}>{clock(p.sentAt)}</time>
          {saved && (
            <span className="gold">
              <Icon name="Bookmark" />
            </span>
          )}
        </div>
        {p.content && (
          <p>
            {p.content.split(/(@[^\s@]+)/u).map((s, i) =>
              s.startsWith("@") ? (
                <span className="mention" key={i}>
                  {s}
                </span>
              ) : (
                s
              ),
            )}
          </p>
        )}
        <Attachment p={p} />
        {p.mentionedMe && !p.mentionRead && <MentionAction post={p} reload={reload} />}
        {!p.content && !p.file && <Hint>{msg("添付は削除されました。")}</Hint>}
        {p.reactions.length > 0 && (
          <div
            className="rx"
            onMouseDown={(e) => {
              if (document.activeElement?.id === "chatText") e.preventDefault();
            }}
          >
            {p.reactions.map((r) => (
              <button
                key={r.emoji}
                className="react"
                aria-pressed={r.mine}
                disabled={closed}
                onClick={() => action(r.emoji)}
              >
                {r.emoji} <span>{r.count}</span>
              </button>
            ))}
          </div>
        )}
        {!inside && p.replies > 0 && (
          <Btn className="threadlink" icon="MessagesSquare" onClick={() => open(p)}>{msg("{0}件の返信", p.replies)}</Btn>
        )}
        <div
          className="posttools"
          onMouseDown={(e) => {
            if (document.activeElement?.id === "chatText") e.preventDefault();
          }}
        >
          {!closed && <Tool label={msg("リアクション")} icon="Smile" onClick={show(true)} />}
          {!inside && <Tool label={msg("スレッドで返信")} icon="MessageSquare" onClick={() => open(p)} />}
          <Tool label={msg("投稿の操作　{0}", postLabel(p))} icon="Ellipsis" onClick={show(false)} />
        </div>
        {popup && (
          <Pop anchor={popup.anchor} label={popup.emoji ? msg("リアクション") : msg("投稿の操作")} close={close}>
            {popup.emoji ? (
              <Emojis pick={action} />
            ) : (
              <>
                {p.mentionRead && (
                  <MentionAction
                    post={p}
                    reload={() => {
                      close();
                      reload();
                    }}
                  />
                )}
                <Ghost
                  icon="Bookmark"
                  onClick={() => {
                    close();
                    void run(
                      () => updatePrefs({ saved: toggleId(prefs.saved, item, !saved) }),
                      undefined,
                      saved ? msg("保存を解除しました") : msg("保存しました"),
                    );
                  }}
                >
                  {saved ? msg("保存を解除") : msg("保存する")}
                </Ghost>
                <Ghost icon="Diamond" onClick={() => source(true)}>
                  {prefs.sources.some((x) => x.post === p.id) ? msg("Questを開く") : msg("Questにする")}
                </Ghost>
                <Ghost icon="BookOpen" onClick={() => source(false)}>
                  {msg("記憶に残す")}
                </Ghost>
                {p.content && (
                  <Ghost
                    icon="Copy"
                    onClick={() => {
                      close();
                      void navigator.clipboard.writeText(p.content).then(
                        () => notice(msg("コピーしました")),
                        () => notice(msg("コピーできませんでした")),
                      );
                    }}
                  >
                    {msg("本文をコピー")}
                  </Ghost>
                )}
              </>
            )}
          </Pop>
        )}
      </div>
    </article>
  );
}

type Mode = "talk" | "mentions" | "threads" | "search";

function combine(old: Post[], page: Post[]) {
  const byId = new Map(old.map((p) => [p.id, p]));
  for (const p of page) byId.set(p.id, p);
  return Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
}
function Stream({
  room,
  parent,
  open,
  close,
  mode = "talk",
  query = "",
  target,
  showWriter = true,
}: {
  room: Channel;
  parent?: Post;
  open: (p: Post) => void;
  close?: () => void;
  mode?: Mode;
  query?: string;
  target?: string;
  showWriter?: boolean;
}) {
  const { request, refresh, focus, navigate } = useFocus();
  const feed = useRef<HTMLDivElement>(null),
    latest = useRef(0),
    first = useRef(true),
    keep = useRef(true),
    live = useRef(true);
  const [posts, display] = useState<Post[]>([]),
    [root, showRoot] = useState(parent),
    [previous, more] = useState(false),
    [paging, pageState] = useState(false);
  const [failed, fail] = useState(""),
    [step, set] = useState(0),
    [loaded, ready] = useState(false),
    [waiting, showNew] = useState(false);
  const [anchor, mark] = useState<Post>(),
    [missing, unavailable] = useState(false),
    [outdated, invalidate] = useState(false);
  const scroll = useRef(""),
    prepend = useRef<{ y: number; height: number } | undefined>(undefined),
    specific = useRef("");
  const global = mode === "threads" || mode === "mentions";
  const link =
    mode === "talk" && target && target !== "mentions" && !target.startsWith("mention:")
      ? target.replace(/^thread:/, "")
      : "";
  const conditions = global
    ? { filter: mode }
    : {
        channel: room.id,
        parent: parent?.id,
        roots: mode === "talk" && !parent ? true : undefined,
        query: query.trim() || undefined,
      };
  const read = (cursor: Record<string, number> = {}) =>
    request<Messages>(global ? "/search" : "/history", { ...conditions, ...cursor });
  const one = async (id: string) =>
    (await request<Messages>("/history", { channel: room.id, message: id })).messages[0];
  function reject(e: unknown) {
    if (!live.current) return;
    fail(errorText(e));
    if ([401, 403, 404].includes((e as { status?: number })?.status ?? 0)) {
      invalidate(true);
      display([]);
      showRoot(undefined);
      mark(undefined);
      more(false);
      latest.current = 0;
      first.current = true;
      void refresh(false);
    }
  }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let disposed = false,
      running = false;
    async function sync() {
      if (running || disposed) return;
      running = true;
      try {
        const result = await read();
        if (disposed) return;
        if (result.channelVersion && result.channelVersion !== room.version) void refresh(false);
        let page = result.messages;
        const atStart = first.current,
          oldLast = latest.current;
        // A burst may fill more than one page between polls. Continue from the
        // last actual cursor, never replace an older page with the newest 50.
        if (!atStart && !global && oldLast && result.more && page[0]!.seq > oldLast) {
          page = (await read({ after: oldLast })).messages;
        }
        const wanted = atStart ? link : specific.current;
        let selected = page.find((p) => p.id === wanted);
        if (wanted && !selected && wanted !== parent?.id) selected = await one(wanted);
        if (disposed) return;
        if (wanted && specific.current === wanted) specific.current = "";
        if (result.parent) showRoot(result.parent);
        if (atStart && link) {
          if (!selected) unavailable(true);
          else if (!parent && (selected.parent || target?.startsWith("thread:"))) open(selected);
          else if (!page.some((p) => p.id === link) && selected.parent === (parent?.id ?? null)) mark(selected);
        } else if (selected && !page.some((p) => p.id === selected!.id)) {
          const found = selected;
          mark((old) => (old?.id === found.id ? found : old));
          display((old) => (old.some((x) => x.id === found.id) ? combine(old, [found]) : old));
        }
        const last = page.at(-1)?.seq ?? 0;
        if (atStart) {
          scroll.current = link && selected && (!selected.parent || parent) ? link : "bottom";
          more(result.more);
        } else if (last > oldLast) {
          if (page.some((p) => p.seq > oldLast && p.mentionedMe && !p.mentionRead)) void refresh(false);
          if (keep.current) scroll.current = "bottom";
          else showNew(true);
        }
        latest.current = Math.max(last, oldLast);
        display((old) => combine(old, page));
        ready(true);
        fail("");
        invalidate(false);
        first.current = false;
      } catch (e) {
        if (!disposed) reject(e);
      } finally {
        running = false;
      }
    }
    const timer = window.setTimeout(() => void sync(), mode === "search" ? 210 : 0);
    const check = () => {
      if (!document.hidden) void sync();
    };
    const poll = window.setInterval(check, 6500);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", check);
    };
  }, [step, room.id, room.version, parent?.id, query, link, mode]);
  useLayoutEffect(() => {
    const el = feed.current;
    if (!el || !loaded) return;
    if (prepend.current) {
      const { y, height } = prepend.current;
      el.scrollTop = y + el.scrollHeight - height;
      prepend.current = undefined;
    } else if (scroll.current === "bottom") {
      el.scrollTop = el.scrollHeight;
      showNew(false);
    } else if (scroll.current) {
      const found = Array.from(el.querySelectorAll<HTMLElement>("[data-post]")).find(
        (n) => n.dataset.post === scroll.current,
      );
      if (found) found.scrollIntoView({ block: "center" });
    }
    keep.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    scroll.current = "";
  }, [posts, loaded, anchor]);
  useEffect(() => {
    const el = feed.current;
    if (!el) return;
    const measure = () => {
      keep.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      if (keep.current) showNew(false);
    };
    const observer = new ResizeObserver(() => {
      if (keep.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, []);
  function reload(sent?: string, changed?: string) {
    if (sent) {
      scroll.current = "bottom";
      void refresh(false);
    }
    specific.current = changed ?? "";
    set((n) => n + 1);
  }
  async function earlier() {
    if (paging || !posts[0]) return;
    pageState(true);
    try {
      const res = await read({ before: posts[0].seq });
      if (!live.current) return;
      const el = feed.current;
      if (el) prepend.current = { y: el.scrollTop, height: el.scrollHeight };
      display((old) => combine(old, res.messages));
      more(res.more);
      fail("");
    } catch (e) {
      reject(e);
    } finally {
      pageState(false);
    }
  }
  const render = (p: Post) => (
    <Message
      key={p.id}
      p={p}
      inside={!!parent}
      selected={p.id === link}
      open={open}
      reload={() => reload(undefined, p.id)}
    />
  );
  const day = (m?: Post) =>
    m ? new Date(m.sentAt).toLocaleDateString(getLocale(), { month: "long", day: "numeric", weekday: "short" }) : "";
  return (
    <div className="flow">
      <div
        className="timeline"
        aria-label={parent ? msg("返信") : msg("投稿")}
        id={parent ? "replies" : "stream"}
        ref={feed}
        tabIndex={0}
      >
        {root && (
          <>
            {render(root)}
            <div className="daysep">{msg("返信 {0}件", root.replies)}</div>
          </>
        )}
        {anchor && !posts.some((p) => p.id === anchor.id) && (
          <>
            <div className="daysep">{msg("{0}　·　指定した投稿", day(anchor))}</div>
            {render(anchor)}
            <div className="daysep">{msg("最近の投稿")}</div>
          </>
        )}
        {missing && <Hint>{msg("指定した投稿が見つかりません。")}</Hint>}
        {previous && (
          <div className="daysep">
            <Ghost disabled={paging} onClick={() => void earlier()}>
              {paging ? msg("読み込み中…") : msg("以前の投稿")}
            </Ghost>
          </div>
        )}
        {failed ? <Wait error={failed} reload={() => reload()} /> : !loaded ? <Wait /> : null}
        {loaded && !failed && !posts.length && (
          <div className="empty">
            {parent
              ? msg("最初の返信をどうぞ。")
              : mode === "talk"
                ? msg("# {0} に最初のメッセージを送信しましょう。", room.name)
                : msg("該当する投稿はありません。")}
          </div>
        )}
        {posts.map((m, i) => (
          <div key={m.id}>
            {!parent && day(m) !== day(posts[i - 1]) && <div className="daysep">{day(m)}</div>}
            {mode === "talk" ? (
              render(m)
            ) : (
              <Line
                title={m.content || m.file?.name || msg("添付は削除されました")}
                detail={
                  (mode === "mentions" && !m.mentionRead ? msg("未読　") : "") +
                  (global ? "# " + (focus.channels.find((c) => c.id === m.channel)?.name || msg("チャンネル")) + "　" : "") +
                  postLabel(m) +
                  "　" +
                  stamp(m.sentAt) +
                  (mode === "threads" ? msg("　{0}件の返信", m.replies) : "")
                }
                lead={<Avatar id={byAgent(m)} />}
                onClick={() => navigate("chat", m.channel, mode === "threads" ? "thread:" + m.id : m.id)}
              />
            )}
          </div>
        ))}
      </div>
      {waiting && (
        <Btn
          className="fxNew"
          icon="ArrowDown"
          onClick={() => {
            if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
            showNew(false);
          }}
        >
          {msg("新しい投稿")}
        </Btn>
      )}
      {!outdated && showWriter && mode === "talk" ? (
        <Writer key={parent?.id || room.id} room={room} parent={parent?.id} reload={reload} />
      ) : (
        close &&
        mode !== "talk" && (
          <Btn icon="ArrowLeft" className="return" onClick={close}>
            {msg("チャンネルに戻る")}
          </Btn>
        )
      )}
    </div>
  );
}
export function Chat({
  actions: a,
  rail,
  threadChange,
}: {
  actions: ShellActions;
  rail: ReactNode;
  threadChange: (on: boolean) => void;
}) {
  const { focus, route, navigate, replace, runtime, request, refresh, unavailable, failure, run, busy, notice } = useFocus();
  const locale = getLocale();
  const copy = firstRunCopy();
  const [firstId] = useState(() => crypto.randomUUID());
  const start = () =>
    void run(
      async () => {
        const result = await request<{ channel: Channel }>("/channels", {
          requestId: firstId, name: copy.general, topic: "", shared: false, agents: [],
        }).catch(async (error) => {
          if (!(error instanceof QuestForgeApiError) || error.code !== "channel_duplicate") throw error;
          // Another device may have created the first room since this view loaded.
          // Never redirect this private action to a shared or agent-readable room.
          const { channels } = await request<FocusSnapshot>("");
          const existing = channels.find((c) =>
            c.own && !c.shared && !c.meeting && !c.agents.length && c.status === "open" && c.name === copy.general,
          );
          if (!existing) throw error;
          return { existing };
        });
        await refresh(false);
        return result;
      },
      (result) => {
        if ("existing" in result) replace("chat", result.existing.id);
        else {
          replace("chat", result.channel.id);
          notice(copy.channelCreated);
        }
      },
    );
  const [thread, show] = useState<Post>(),
    [mode, change] = useState<Mode>(route.sub === "mentions" ? "mentions" : "talk"),
    [query, search] = useState(""),
    [menu, display] = useState(false),
    [panel, setPanel] = useState("");
  const rooms = focus.channels.filter((c) => !c.meeting && c.status === "open");
  // Select the first available room even if it arrived on a later refresh.
  // Keep it stable while the user types, including when new messages arrive elsewhere.
  const [chosen, chooseRoom] = useState(route.id);
  const roomId =
    chosen ?? rooms.find((c) => c.id === focus.recent[0]?.channel)?.id ?? rooms[0]?.id ?? focus.channels[0]?.id;
  useEffect(() => {
    if (!chosen && roomId) chooseRoom(roomId);
  }, [chosen, roomId]);
  const room = focus.channels.find((c) => c.id === roomId);
  const open = async (p: Post) => {
    if (p.parent) {
      try {
        const res = await request<Messages>("/history", { channel: p.channel, message: p.parent });
        show(res.messages[0]);
      } catch (e) {
        failure(e);
      }
    } else show(p);
  };
  useLayoutEffect(() => {
    const app = document.getElementById("app");
    app?.classList.toggle("withThread", !!thread);
    threadChange(!!thread);
    return () => {
      app?.classList.remove("withThread");
      threadChange(false);
    };
  }, [thread]);
  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") display(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [menu]);
  function pick(mode: Mode) {
    display(false);
    show(undefined);
    change(mode);
    search("");
  }
  const nav = (
    <section aria-label={msg("チャット一覧")} className={"rooms" + (menu ? " fxRooms" : "")}>
      <div className="roomhead between">
        <div className="row">
          <Tool
            className="railToggle"
            icon="Menu"
            label={msg("メニュー")}
            onClick={() => {
              display(false);
              a.open();
            }}
          />
          <h2>{navName("chat", locale)}</h2>
        </div>
        <div className="tools">
          <Tool label={copy.newChannel} icon="SquarePen" to="channels" />
          {menu && <Tool icon="X" label={msg("一覧を閉じる")} onClick={() => display(false)} />}
        </div>
      </div>
      <div className="roomscroll">
        {room && !unavailable && (
          <>
            <Btn
              className={"roomlink" + (mode === "threads" ? " active" : "")}
              icon="MessagesSquare"
              onClick={() => pick("threads")}
            >
              {copy.threads}
            </Btn>
            <Btn
              className={"roomlink" + (mode === "mentions" ? " active" : "")}
              icon="AtSign"
              onClick={() => pick("mentions")}
            >
              {copy.mentions}
              {alertCount(focus) && (
                <span className="pill" aria-hidden="true">
                  {alertCount(focus)}
                </span>
              )}
            </Btn>
          </>
        )}
        <div className="roomsection">
          <div className="between">
            <Btn className="groupbtn" to="channels" icon="Hash">
              {locale === "ja" ? msg("チャンネル") : navName("channels", locale)}
            </Btn>
            <Tool label={locale === "ja" ? msg("チャンネルを作成") : copy.newChannel} icon="Plus" to="channels" />
          </div>
          {rooms.map((r) => (
            <Btn
              key={r.id}
              icon={r.shared ? "Users" : "Hash"}
              className={"roomlink" + (r.id === room?.id && mode === "talk" ? " active" : "")}
              onClick={() => {
                pick("talk");
                replace("chat", r.id);
              }}
            >
              <span className="cut">{r.name}</span>
            </Btn>
          ))}
        </div>
        <div className="roomsection">
          <div className="between">
            <Btn className="groupbtn" to="meetings" icon="Speech">
              {navName("meetings", locale)}
            </Btn>
            <Tool label={navName("newMeeting", locale)} icon="Plus" to="newMeeting" />
          </div>
          {focus.channels
            .filter((c) => c.meeting && c.status !== "closed")
            .map((c) => (
              <Btn
                key={c.id}
                to="meeting"
                arg={c.id}
                className={"roomlink" + (room?.id === c.id ? " active" : "")}
                icon="MessagesSquare"
              >
                <span className="cut">{c.name}</span>
              </Btn>
            ))}
        </div>
        <div className="roomsection">
          <Btn to="files" className="roomlink" icon="FileStack">
            {navName("files", locale)}
          </Btn>
        </div>
      </div>
    </section>
  );
  const title =
    room && mode === "mentions"
      ? copy.mentions
      : room && mode === "threads"
        ? copy.threads
        : room
          ? (room.meeting ? navName("meeting", locale) + "　" : "# ") + room.name
          : navName("chat", locale);
  return (
    <>
      <div className="roomBox">
        {rail}
        {!menu && nav}
      </div>
      {menu && (
        <>
          <div className="fxShade" onClick={() => display(false)} />
          {nav}
        </>
      )}
      <main className="conversation" id="fx-main" tabIndex={-1} aria-label={msg("チャンネル")} inert={menu || a.drawer}>
        <div className="streamtop between">
          <div className="row fill">
            <Tool icon="Menu" label={chromeText("menu", locale)} className="railToggle" onClick={a.open} />
            <h2 tabIndex={-1} data-page-title>
              <span className="channelPlain cut">{title}</span>
              <Btn
                className="chatMenu"
                aria-label={copy.channelList + "　" + title}
                onClick={() => {
                  display(true);
                  if (!busy && navigator.onLine) void refresh(false);
                }}
              >
                <span className="cut">{title}</span>
                <Icon name="ChevronDown" />
              </Btn>
            </h2>
            {room?.topic && mode === "talk" && <span className="topic cut">{room.topic}</span>}
          </div>
          <div className="tools">
            {room && mode === "talk" && (
              <Btn
                className="crowd"
                aria-label={msg("参加メンバー　{0} AI", room.agents.length)}
                icon="Users"
                onClick={() => setPanel("members")}
              >
                <span className="faces">
                  {room.own && room.agents.slice(0, 3).map((id) => <Avatar key={id} id={id} />)}
                </span>
                {room.agents.length} {msg("AI")}
              </Btn>
            )}
            {room && !unavailable && (
              <Tool label={msg("会話を検索")} icon="Search" onClick={() => pick(mode === "search" ? "talk" : "search")} />
            )}
            <Tool label={copy.chatSettings} icon="Ellipsis" onClick={() => setPanel("options")} />
          </div>
        </div>
        {room && mode === "search" && (
          <div className="fxChatFind">
            <input
              autoFocus
              type="search"
              aria-label={msg("このチャンネルを検索")}
              maxLength={120}
              placeholder={msg("このチャンネルを検索")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <Tool icon="X" label={msg("検索を閉じる")} onClick={() => pick("talk")} />
          </div>
        )}
        {room && room.meeting && mode === "talk" && <MeetingBar room={room} />}
        {unavailable ? (
          <Empty action={<Btn onClick={() => void refresh(false)}>{msg("再読み込み")}</Btn>}>{msg("チャットに接続できません。")}</Empty>
        ) : !room ? (
          <div className="nochat">
            <Empty
              icon="MessagesSquare"
              action={
                route.id ? (
                  <Btn to="chat">{msg("一覧に戻る")}</Btn>
                ) : (
                  <Bar>
                    <Primary disabled={busy} onClick={start} icon="Plus">
                      {copy.createGeneral}
                    </Primary>
                    <Ghost to="channels">{copy.choosePeople}</Ghost>
                  </Bar>
                )
              }
            >
              {route.id ? msg("この会話を表示できません。") : copy.chatHint}
            </Empty>
          </div>
        ) : (
          <Stream
            key={room.id + mode + query + (route.sub || "")}
            room={room}
            open={(p) => void open(p)}
            mode={mode}
            query={query}
            target={route.sub}
            showWriter={!thread}
            close={() => pick("talk")}
          />
        )}
      </main>
      {thread && room && !unavailable && (
        <section className="replypane" aria-label={msg("スレッド")}>
          <div className="replytop between">
            <div className="cut">
              <h2>{msg("スレッド")}</h2>
              <span className="subhead cut"># {room.name}</span>
            </div>
            <Tool label={msg("スレッドを閉じる")} icon="X" onClick={() => show(undefined)} />
          </div>
          <Stream
            key={thread.id}
            room={room}
            parent={thread}
            target={route.sub !== thread.id && !route.sub?.startsWith("thread:") ? route.sub : undefined}
            open={() => {}}
          />
        </section>
      )}
      {panel && (
        <Dialog title={panel === "members" ? msg("参加メンバー") : copy.chatSettings} close={() => setPanel("")}>
          {panel === "members" && room ? (
            <>
              <Hint>
                {room.shared
                  ? msg("ギルドのメンバーと参加中のAIが閲覧できます。")
                  : msg("オーナーと参加中のAIだけが閲覧できます。")}
              </Hint>
              {room.members?.map((m) => (
                <Line
                  key={m.handle}
                  title={m.name + (m.self ? msg("（あなた）") : "")}
                  detail={"@" + m.handle}
                  icon="UserRound"
                />
              ))}
              {room.agents.map((id) => (
                <Line
                  key={id}
                  title={room.own ? (runtime.agents.find((x) => x.agentId === id)?.displayName ?? id) : id}
                  icon="Bot"
                  to={room.own ? "agent" : undefined}
                  arg={id}
                />
              ))}
            </>
          ) : (
            <>
              <Line title={msg("表示と操作")} icon="Settings" to="appearance" />
              <Line
                title={msg("全体検索")}
                icon="Search"
                onClick={() => {
                  setPanel("");
                  a.find();
                }}
              />
              <Line title={msg("会議を開く")} icon="Speech" to="newMeeting" />
            </>
          )}
          <Line
            title={msg("チャンネル管理")}
            to="channels"
            arg={room?.own && !room.meeting ? room?.id : undefined}
            icon="Hash"
          />
        </Dialog>
      )}
    </>
  );
}

export function ChannelSettings() {
  const { runtime, route, focus, request, run, confirm, refresh, navigate, replace, unavailable, repo } = useFocus();
  const editing = focus.channels.find((c) => c.own && c.id === route.id && !c.meeting);
  const target = runtime.agents.find((a) => a.agentId === route.id);
  const { value: team } = useLoad(() => repo.request<{ party: { ownerUid: string } | null }>("/v1/party"), "party");
  const initial = () => ({
    name: editing?.name ?? (!focus.channels.length ? firstRunCopy().general : ""),
    topic: editing?.topic ?? "",
    shared: editing?.shared ?? false,
    ids: editing?.agents ?? (target ? [target.agentId] : []),
    version: editing?.version,
    requestId: crypto.randomUUID(),
  });
  const [draft, setDraft, reset, dirty] = useDraft("channel-form:" + (route.id ?? "new"), initial);
  const current = dirty ? draft : { ...initial(), requestId: draft.requestId };
  const { name, topic, shared, ids, version, requestId: uid } = current;
  const changed = version !== editing?.version;
  const missing = ids.filter((id) => !runtime.agents.some((a) => a.agentId === id));
  const saveLocked =
    changed || !name.trim() || unavailable || (!!editing && !dirty) || ids.length > 20 || !!missing.length;
  const setName = (name: string) => setDraft({ ...current, name });
  const setTopic = (topic: string) => setDraft({ ...current, topic });
  const share = (shared: boolean) => setDraft({ ...current, shared });
  const choose = (ids: string[]) => setDraft({ ...current, ids });
  const agents = runtime.agents.filter((a) => a.status === "active" || ids.includes(a.agentId));
  const save = async () => {
    if (saveLocked) return;
    if (
      (shared || ids.length > 0 || editing?.agents.length) &&
      !(await confirm(
        msg("閲覧できる人を確認"),
        [
          shared ? msg("現在と今後のチームメンバー全員") : msg("あなた"),
          ...ids.map((id) => agents.find((a) => a.agentId === id)?.displayName || id),
          msg("参加者は過去の投稿も閲覧できます。MCPでは接続側の許可も必要です。"),
        ].join("\n"),
        editing ? msg("更新する") : msg("作成する"),
      ))
    )
      return;
    void run(
      async () => {
        const result = editing
          ? await request<{ channel: Channel }>(
              "/channels",
              { channel: editing.id, version, name, topic, agents: ids },
              "PATCH",
            )
          : await request<{ channel: Channel }>("/channels", { requestId: uid, name, topic, shared, agents: ids });
        await refresh(false);
        return result.channel;
      },
      (c) => {
        reset();
        replace("chat", c.id, target ? "mention:" + target.agentId : undefined);
      },
      editing ? msg("チャンネルを更新しました") : msg("チャンネルを作成しました"),
    );
  };
  async function toggle(c: Channel) {
    const status = c.status === "closed" ? "open" : "closed";
    if (
      !(await confirm(
        status === "closed" ? msg("チャンネルを保管しますか？") : msg("チャンネルを再開しますか？"),
        msg("{0}\n履歴は保持されます。", c.name),
        status === "closed" ? msg("保管する") : msg("再開する"),
      ))
    )
      return;
    void run(
      async () => {
        await request("/channels", { channel: c.id, version: c.version, status }, "PATCH");
        await refresh(false);
      },
      () => replace("channels"),
      msg("更新しました"),
    );
  }
  return (
    <>
      <Title
        action={
          editing && (
            <Ghost icon="Plus" to="channels">
              {msg("新規作成")}
            </Ghost>
          )
        }
      >
        {msg("チャンネル管理")}
      </Title>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {changed && (
          <Notice>
            {msg("別の画面でチャンネルが更新されました。参加者と設定を確認し直してください。")}
            <Bar>
              <Btn
                onClick={async () => {
                  if (await confirm(msg("最新の設定を読み込みますか？"), msg("手元の変更は破棄されます。"), msg("読み込む"))) reset();
                }}
              >
                {msg("最新の設定を読み込む")}
              </Btn>
            </Bar>
          </Notice>
        )}
        <Group title={editing ? msg("# {0} を編集", editing.name) : msg("チャンネルを作成")}>
          <Field label={msg("チャンネル名")}>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder={msg("例　デザイン")}
            />
          </Field>
          <Field label={msg("説明")}>
            <input
              maxLength={500}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={msg("どんな話題を扱いますか？")}
            />
          </Field>
          {team?.party?.ownerUid === runtime.selfUid && (
            <Check
              checked={shared}
              disabled={!!editing}
              onChange={share}
              detail={msg("既存のチャンネルは共有範囲を変更できません。")}
            >
              {msg("チームメンバー全員で使う")}
            </Check>
          )}
          <Group title={msg("参加するAI")} desc={msg("閲覧と投稿にはMCPクライアントの認証とチャット権限が必要です。")}>
            {agents.map((a) => (
              <Check
                key={a.agentId}
                checked={ids.includes(a.agentId)}
                disabled={a.status !== "active" && !ids.includes(a.agentId)}
                onChange={(on) => choose(toggleId(ids, a.agentId, on))}
                detail={
                  !a.allowedScopes?.includes("chat:read")
                    ? msg("台帳で閲覧権限を設定してください")
                    : a.allowedScopes?.includes("chat:write")
                      ? msg("閲覧と投稿")
                      : msg("閲覧のみ")
                }
              >
                {a.displayName}
              </Check>
            ))}
            {missing.map((id) => (
              <Check
                key={id}
                checked
                onChange={() => choose(ids.filter((x) => x !== id))}
                detail={msg("現在は参加できません。チェックを外してください。")}
              >
                {id}
              </Check>
            ))}
            {ids.length > 20 && <Hint>{msg("参加するAIは20人までです。")}</Hint>}
            {!agents.length && (
              <Ghost to="register" icon="Plus">
                {msg("エージェントを登録")}
              </Ghost>
            )}
          </Group>
        </Group>
        <End
          dirty={dirty}
          disabled={saveLocked}
          cancel={
            editing || dirty
              ? async () => {
                  if (
                    dirty &&
                    !(await confirm(msg("変更を破棄しますか？"), msg("入力を消してチャンネル一覧に戻ります。"), msg("破棄する")))
                  )
                    return;
                  reset();
                  if (editing) replace("channels");
                }
              : false
          }
        >
          {editing ? msg("変更を保存") : msg("チャンネルを作成")}
        </End>
      </form>
      <Group title={msg("チャンネル一覧")}>
        {focus.channels
          .filter((c) => !c.meeting)
          .map((c) => (
            <Line
              key={c.id}
              title={c.name}
              detail={[c.status === "closed" ? msg("保管済み") : c.shared ? msg("チーム") : msg("個人"), c.agents.length + " " + msg("AI")].join(
                "　·　",
              )}
              action={
                <Bar>
                  <Tool icon="MessagesSquare" label={msg("会話を開く")} to="chat" arg={c.id} />
                  {c.own && (
                    <>
                      <Tool icon="Pencil" label={msg("{0}を編集", c.name)} to="channels" arg={c.id} />
                      <Tool
                        icon={c.status === "closed" ? "ArchiveRestore" : "Archive"}
                        label={c.status === "closed" ? msg("再開") : msg("保管")}
                        onClick={() => void toggle(c)}
                      />
                    </>
                  )}
                </Bar>
              }
            />
          ))}
      </Group>
      <Ghost to="templates" icon="Copy">
        {msg("テンプレートから選ぶ")}
      </Ghost>
    </>
  );
}

function MeetingBar({ room }: { room: Channel }) {
  const { run, request, refresh, confirm, navigate, drafts, prefs, runtime, busy } = useFocus();
  const m = room.meeting!;
  const [now, change] = useState(Date.now()),
    [notes, edit] = useState(false);
  const [draft, set, clear, dirty] = useDraft("minutes:" + room.id, () => ({
    text: m.minutesText,
    original: m.minutesText,
  }));
  const text = dirty ? draft.text : m.minutesText;
  const stale = dirty && draft.original !== m.minutesText;
  const update = (v: string) => set({ text: v, original: dirty ? draft.original : m.minutesText });
  async function outline() {
    if (
      text.trim() &&
      !(await confirm(
        msg("議事録の下書きを作り直しますか？"),
        msg("入力中の内容を置き換えます。保存した議事録は更新するまで残ります。"),
        msg("作り直す"),
      ))
    )
      return;
    void run(async () => {
      const recent = await request<Messages>("/history", { channel: room.id });
      const participants = room.agents
        .map((id) => runtime.agents.find((a) => a.agentId === id)?.displayName || id)
        .join(listSeparator());
      const lines = [
        msg("議題　{0}", room.name),
        room.topic,
        msg("参加予定　{0}", participants),
        "",
        msg("決定事項"),
        "・",
        "",
        msg("次の作業"),
        "・",
        "",
        recent.more ? msg("直近50件の発言（抜粋）") : msg("発言記録（抜粋）"),
      ];
      for (const p of recent.messages)
        lines.push(
          clock(p.sentAt) +
            "　" +
            p.label +
            "　" +
            short(p.content.replace(/\s+/g, " ") || p.file?.name || msg("添付を削除済み"), 96),
        );
      return lines.join("\n").slice(0, 8000);
    }, update);
  }
  useEffect(() => {
    const tick = setInterval(() => change(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const remaining = Math.max(0, m.remaining - (room.status === "open" ? now - Date.parse(m.since) : 0));
  const status =
    room.status === "closed"
      ? msg("終了")
      : room.status === "paused"
        ? msg("一時停止")
        : remaining <= 0
          ? msg("時間切れ")
          : msg("残り {0}分", Math.ceil(remaining / 60000));
  async function patch(change: Partial<ChangeInput>) {
    if (
      change.status === "closed" &&
      !(await confirm(
        msg("会議を終了しますか？"),
        msg("終了後も会話を読み、議事録を編集できます。再開はできません。"),
        msg("終了する"),
      ))
    )
      return;
    void run(
      async () => {
        await request("/channels", { channel: room.id, version: room.version, ...change }, "PATCH");
        await refresh(false);
      },
      () => {
        if (change.minutesText !== undefined) {
          clear();
          edit(false);
        }
      },
      change.minutesText !== undefined ? msg("議事録を保存しました") : msg("会議を更新しました"),
    );
  }
  function convert(task: boolean) {
    drafts.set((task ? "quest" : "memory") + "-source:" + room.id, {
      title: room.name,
      content: text || room.topic,
      channel: room.id,
      post: "",
    });
    navigate(task ? "editTask" : "newMemory", room.id);
  }
  return (
    <div className="fxMeeting">
      <div className="row between">
        <span className="cut">
          {meetingName(m.format)}　·　{status}
        </span>
        <div className="tools">
          {room.own && room.status !== "closed" && (
            <>
              {remaining > 0 && (
                <Tool
                  disabled={room.status === "paused" && prefs.controls.paused}
                  icon={room.status === "open" ? "Pause" : "Play"}
                  label={room.status === "open" ? msg("会議を一時停止") : msg("会議を再開")}
                  onClick={() => void patch({ status: room.status === "open" ? "paused" : "open" })}
                />
              )}
              <Tool icon="SquareStop" label={msg("会議を終了")} onClick={() => void patch({ status: "closed" })} />
            </>
          )}
          <Ghost icon="NotebookPen" onClick={() => edit(!notes)}>
            {msg("議事録")}
          </Ghost>
        </div>
      </div>
      {prefs.controls.paused && room.own && (
        <Ghost to="autonomy" icon="Pause">
          {msg("AIの投稿を停止中　設定を確認")}
        </Ghost>
      )}
      {notes && (
        <div className="fxMinutes">
          {room.own && (
            <Bar>
              <Ghost icon="NotebookPen" disabled={busy} onClick={() => void outline()}>
                {msg("発言から下書き")}
              </Ghost>
              {dirty && <Btn onClick={() => clear()}>{msg("編集を取り消す")}</Btn>}
            </Bar>
          )}
          <Field label={dirty ? msg("議事録（未保存）") : msg("議事録")}>
            <textarea
              rows={4}
              value={text}
              readOnly={!room.own || busy}
              maxLength={8000}
              onChange={(e) => update(e.target.value)}
            />
          </Field>
          {stale && <Notice>{msg("保存済みの議事録が更新されました。入力内容をコピーしてから再確認してください。")}</Notice>}
          <Bar>
            {room.own && (
              <Primary disabled={busy || stale || !dirty} onClick={() => void patch({ minutesText: text })}>
                {msg("保存する")}
              </Primary>
            )}
            <Btn onClick={() => convert(true)}>{msg("Questにする")}</Btn>
            <Btn onClick={() => convert(false)}>{msg("記憶に残す")}</Btn>
          </Bar>
        </div>
      )}
    </div>
  );
}
export function Meetings() {
  const { focus, route, request, runtime, confirm, run, refresh, replace, prefs, unavailable } = useFocus();
  const [name, set] = useState(""),
    [topic, describe] = useState(""),
    [ids, choose] = useState<string[]>([]);
  const [chair, lead] = useState(""),
    [minutes, time] = useState(15),
    [limit, count] = useState(8);
  const [format, style] = useState<NonNullable<ChannelInput["meeting"]>["format"]>("相互レビュー");
  const [token] = useState(() => crypto.randomUUID());
  const meetings = focus.channels.filter((c) => c.meeting);
  const links = useLoad(
    () =>
      route.page === "meetings"
        ? Promise.resolve([])
        : runtime.agentConnectionPort.listAgentConnections().then(normalizeAgentConnections),
    "meeting-links",
  );
  const status = (id: string, scopes: readonly string[] = []) => {
    if (!scopes.includes("chat:read") || !scopes.includes("chat:write")) return msg("チャット権限が必要です");
    if (!links.value) return msg("接続を確認しています");
    const clients = links.value.filter(
      (c) =>
        c.authorized && !c.revokedAt && !c.linkRevokedAt && (c.linkedAgentId === id || c.allowedAgentIds?.includes(id)),
    );
    return clients.some((c) => c.scopes.includes("chat:read") && c.scopes.includes("chat:write"))
      ? ""
      : clients.length
        ? msg("チャット権限の再認証が必要です")
        : msg("MCP 接続が必要です");
  };
  const people = runtime.agents
    .filter((a) => a.status === "active")
    .map((a) => ({ ...a, blocked: status(a.agentId, a.allowedScopes) }))
    .sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked));
  const eligible =
    ids.length > 0 &&
    ids.length <= prefs.controls.participants &&
    ids.every((id) => people.some((p) => p.agentId === id && !p.blocked));
  if (route.page === "meetings")
    return (
      <>
        <Title
          action={
            <Primary icon="Plus" to="newMeeting">
              {msg("会議を開く")}
            </Primary>
          }
        >
          {msg("会議")}
        </Title>
        {meetings.length ? (
          meetings.map((m) => (
            <Line
              key={m.id}
              to="meeting"
              arg={m.id}
              title={m.name}
              detail={meetingName(m.meeting!.format) + "　·　" + stamp(m.createdAt)}
              action={
                <Badge>
                  {m.status === "closed"
                    ? msg("終了")
                    : m.status === "paused"
                      ? msg("一時停止")
                      : Date.now() - Date.parse(m.meeting!.since) >= m.meeting!.remaining
                        ? msg("時間切れ")
                        : msg("進行中")}
                </Badge>
              }
            />
          ))
        ) : (
          <Empty icon="Speech">{msg("まだ会議はありません。")}</Empty>
        )}
      </>
    );
  async function save() {
    if (
      !eligible ||
      !(await confirm(
        msg("会議を開始しますか？"),
        msg("{0}\n参加　{1}\n{2}　·　{3}分　·　AI発言は最大{4}件\nクライアントからの参加を待ちます。", name, people
            .filter((p) => ids.includes(p.agentId))
            .map((p) => p.displayName)
            .join(listSeparator()), meetingName(format), minutes, limit),
        msg("開始する"),
      ))
    )
      return;
    void run(
      async () => {
        const { channel } = await request<{ channel: Channel }>("/channels", {
          requestId: token,
          name,
          agents: ids,
          topic,
          shared: false,
          meeting: { chair, format, minutes, limit },
        });
        await refresh(false);
        return channel;
      },
      (c) => replace("meeting", c.id),
      msg("会議室を作成しました"),
    );
  }
  return (
    <>
      <Title desc={msg("MCPで参加するAIと議論し、途中で指示を出せます。実行は接続先から開始してください。")}>{msg("会議を開く")}</Title>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={msg("議題")}>
          <input
            required
            maxLength={60}
            placeholder={msg("例　スマホ版の予定名を2行にするか")}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </Field>
        <Field label={msg("背景と決めたいこと")}>
          <textarea rows={3} maxLength={500} value={topic} onChange={(e) => describe(e.target.value)} />
        </Field>
        <Field label={msg("会議形式")}>
          <select value={format} onChange={(e) => style(e.target.value as typeof format)}>
            {meetingFormats.map((s) => (
              <option value={s} key={s}>{meetingName(s)}</option>
            ))}
          </select>
        </Field>
        <Group
          title={msg("参加するAI　{0} / {1}", ids.length, prefs.controls.participants)}
          action={
            <Ghost to="connections" icon="Plug">
              {msg("MCP 接続")}
            </Ghost>
          }
        >
          {!links.value && <Wait error={links.error} reload={links.reload} />}
          {people.map((a) => (
            <Check
              key={a.agentId}
              checked={ids.includes(a.agentId)}
              disabled={!ids.includes(a.agentId) && (!!a.blocked || ids.length >= prefs.controls.participants)}
              detail={a.blocked || a.role || msg("接続済み")}
              onChange={(on) => {
                const next = toggleId(ids, a.agentId, on);
                choose(next);
                if (!next.includes(chair)) lead(next[0] || "");
              }}
            >
              {a.displayName}
            </Check>
          ))}
          {!people.length && <Line title={msg("エージェントを登録")} to="register" />}
          <Field label={msg("司会")}>
            <select required value={chair} onChange={(e) => lead(e.target.value)}>
              <option value="">{msg("参加者から選択")}</option>
              {ids.map((id) => (
                <option key={id} value={id}>
                  {runtime.agents.find((a) => a.agentId === id)?.displayName}
                </option>
              ))}
            </select>
          </Field>
        </Group>
        <Pairs>
          <Field label={msg("制限時間（分）")}>
            <input type="number" required min={1} max={180} value={minutes} onChange={(e) => time(+e.target.value)} />
          </Field>
          <Field label={msg("最大发言数")}>
            <input type="number" required min={1} max={100} value={limit} onChange={(e) => count(+e.target.value)} />
          </Field>
        </Pairs>
        <Notice>{msg("見積上限 {0}。ギルド全体の発言、予算、活動時間の制限も有効です。", yen(limit * prefs.controls.unit))}</Notice>
        {prefs.controls.paused && (
          <Notice>
            {msg("AIの投稿を停止しています。再開してから新しい会議を開始できます。")}<Btn to="autonomy">{msg("自律活動と予算")}</Btn>
          </Notice>
        )}
        <End disabled={!eligible || prefs.controls.paused || !chair || !name.trim() || unavailable}>{msg("会議を開始")}</End>
      </form>
    </>
  );
}
export function Files() {
  const { request, navigate, focus, confirm, run, refresh } = useFocus();
  const { value, error, reload } = useLoad(() => request<Messages>("/search", { files: true }), "files");
  const [pages, append] = useState<Messages[]>([]);
  useEffect(() => {
    append([]);
  }, [value]);
  const list = pages.length ? pages.at(-1) : value;
  async function remove(p: Post) {
    if (
      !(await confirm(
        msg("添付を削除しますか？"),
        msg("{0}\n投稿と返信は残ります。ダウンロード済みのファイルは回収できません。", p.file!.name),
        msg("削除する"),
      ))
    )
      return;
    void run(
      async () => {
        await request("/files", { channel: p.channel, message: p.id }, "DELETE");
        await refresh(false);
      },
      () => {
        append([]);
        reload();
      },
      msg("添付を削除しました"),
    );
  }
  return (
    <>
      <Title>{msg("共有ファイル")}</Title>
      {!value ? (
        <Wait error={error} reload={reload} />
      ) : value.messages.length ? (
        <>
          {[value, ...pages]
            .flatMap((r) => r.messages.slice().reverse())
            .map((p) => (
              <div key={p.id} className="wRow fxFileRow">
                <div className="fill">
                  <Attachment p={p} />
                  <small>
                    {focus.channels.find((c) => c.id === p.channel)?.name}　·　{stamp(p.sentAt)}
                  </small>
                </div>
                <Tool icon="MessagesSquare" label={msg("投稿へ")} onClick={() => navigate("chat", p.channel, p.id)} />
                {p.author === "self" && <Tool icon="Trash2" label={msg("添付を削除")} onClick={() => void remove(p)} />}
              </div>
            ))}
          {list?.more && (
            <Btn
              onClick={() =>
                void run(
                  () => request<Messages>("/search", { files: true, before: list.messages[0]?.seq }),
                  (res) => append((old) => [...old, res]),
                )
              }
            >
              {msg("以前のファイル")}
            </Btn>
          )}
        </>
      ) : (
        <Empty icon="FileStack" action={<Btn to="chat">{msg("チャットへ")}</Btn>}>
          {msg("添付されたファイルはありません。")}
        </Empty>
      )}
    </>
  );
}
function SavedPost({ id, channel }: { id: string; channel: string }) {
  const { request, navigate } = useFocus();
  const { value, error, reload } = useLoad(() => request<Messages>("/history", { channel, message: id }), id);
  const p = value?.messages[0];
  return (
    <div className="row">
      <Bookmark item={"post:" + channel + ":" + id} />
      <div className="fill">
        {p ? (
          <Line
            title={short(p.content || p.file?.name || msg("ファイル"))}
            detail={postLabel(p) + "　·　" + stamp(p.sentAt)}
            onClick={() => navigate("chat", channel, id)}
          />
        ) : (
          <Wait error={error || (value && msg("投稿が見つかりません"))} reload={reload} />
        )}
      </div>
    </div>
  );
}
export function Saved() {
  const { prefs, quests } = useFocus();
  return (
    <>
      <Title>{msg("保存済み")}</Title>
      {!prefs.saved.length && (
        <Empty icon="Bookmark">{msg("あとで確認したい投稿やQuestを保存すると、ここに表示されます。")}</Empty>
      )}
      {prefs.saved.map((item) => {
        const [type, id, post] = item.split(":");
        if (type === "post" && post) return <SavedPost key={item} id={post} channel={id!} />;
        const q = quests.find((x) => x.id === id);
        return (
          <div key={item} className="row">
            <Bookmark item={item} />
            <div className="fill">
              <Line
                title={q?.title || (type === "memory" ? msg("保存した記憶") : msg("参照できないQuest"))}
                detail={q?.category}
                to={type === "memory" ? "memory" : q?.humanRequest ? "request" : "task"}
                arg={id}
              />
            </div>
          </div>
        );
      })}
    </>
  );
}

// ChannelInput uses these stable values across locales.
const meetingFormats = ["自由討議", "賛否の比較", "相互レビュー", "ブレインストーミング"] as const;
function meetingName(format: typeof meetingFormats[number]): string {
  return msg(format);
}
