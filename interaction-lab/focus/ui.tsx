import { msg } from "./text.ts";
import {
  cloneElement,
  isValidElement,
  useId,
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { glyphs } from "./icons.ts";
import { getLocale } from "../../i18n.ts";
import { tx } from "../all-for-adhd/copy.ts";
import { navName } from "./navigation-copy.ts";
import { firstRunCopy } from "./welcome-copy.ts";
import { useFocus, pages, type Page } from "./model.ts";
import type { Preferences } from "../../shared/focus.ts";

export function Icon({ name }: { name: string }) {
  const paths = glyphs[name] ?? glyphs.Circle!;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      strokeWidth="1.75"
      stroke="currentColor"
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {paths.map(([tag, attrs], i) => createElement(tag, { ...attrs, key: i }))}
    </svg>
  );
}
export function Glyph({ name }: { name: string }) {
  return (
    <span className="ic">
      <Icon name={name} />
    </span>
  );
}
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; to?: Page; arg?: string };
export function Btn({ icon, children, className = "btn", type = "button", to, arg, onClick, ...props }: BtnProps) {
  const { navigate } = useFocus();
  return (
    <button type={type} className={className} onClick={to ? () => navigate(to, arg) : onClick} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
export function Ghost(props: BtnProps) {
  return <Btn className="wGhost" {...props} />;
}
export function Primary(props: BtnProps) {
  return <Btn className="primary" {...props} />;
}
export function Tool({ label, icon, className = "", ...props }: BtnProps & { label: string; icon: string }) {
  return <Btn icon={icon} className={"ico " + className} title={label} aria-label={label} {...props} />;
}
type Children = { children?: ReactNode };
export function Title({ children, action, desc }: { children: ReactNode; action?: ReactNode; desc?: ReactNode }) {
  return (
    <header className="wTitle">
      <div className="row between">
        <h1 tabIndex={-1}>{children}</h1>
        {action}
      </div>
      {desc && <Hint>{desc}</Hint>}
    </header>
  );
}
export function Group({
  title,
  children,
  action,
  desc,
  className = "",
}: Children & { title: ReactNode; action?: ReactNode; desc?: ReactNode; className?: string }) {
  return (
    <section className={"wGroup " + className}>
      <div className="wHeading">
        <h2>{title}</h2>
        {action}
      </div>
      {desc && <Hint>{desc}</Hint>}
      {children}
    </section>
  );
}
export function Bar({ children }: Children) {
  return <div className="wActions">{children}</div>;
}
export function Hint({ children }: Children) {
  return <p className="wHint">{children}</p>;
}
export function Notice({ children, icon = "Info" }: Children & { icon?: string }) {
  return (
    <div className="wNotice">
      <Glyph name={icon} />
      <div>{children}</div>
    </div>
  );
}
export function Badge({ children, gold = false }: Children & { gold?: boolean }) {
  return <span className={gold ? "pill" : "pill quiet"}>{children}</span>;
}
export function Empty({ children, action, icon = "Inbox" }: Children & { action?: ReactNode; icon?: string }) {
  return (
    <div className="wNone">
      <Glyph name={icon} />
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Wait({ error, reload }: { error?: string; reload?: () => void }) {
  return error ? (
    <Empty
      icon="CircleAlert"
      action={
        reload && (
          <Btn icon="RefreshCw" onClick={reload}>
            {msg("再読み込み")}
          </Btn>
        )
      }
    >
      {error}
    </Empty>
  ) : (
    <div className="fxWait" role="status">
      {tx("読み込んでいます…")}
    </div>
  );
}
export function Line({
  title,
  detail,
  icon,
  lead,
  action,
  to,
  arg,
  onClick,
  className = "",
}: {
  title: ReactNode;
  detail?: ReactNode;
  icon?: string;
  lead?: ReactNode;
  action?: ReactNode;
  to?: Page;
  arg?: string;
  onClick?: () => void;
  className?: string;
}) {
  const label = (
    <>
      {lead ?? (icon ? <Glyph name={icon} /> : null)}
      <span className="fill">
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </span>
      {action}
    </>
  );
  return onClick || to ? (
    <Btn to={to} arg={arg} className={"wRow wLink " + className} onClick={onClick}>
      {label}
      <Icon name="ChevronRight" />
    </Btn>
  ) : (
    <div className={"wRow " + className}>{label}</div>
  );
}
export function Destination({ to, detail }: { to: Page; detail?: string }) {
  return <Line title={navName(to, getLocale())} to={to} icon={pages[to][1]} detail={detail} />;
}
export function Field({ label, children, hint }: Children & { label: ReactNode; hint?: ReactNode }) {
  const key = useId(),
    caption = key + "-caption",
    help = key + "-help";
  const input =
    isValidElement<Record<string, unknown>>(children) &&
    typeof children.type === "string" &&
    ["input", "select", "textarea"].includes(children.type)
      ? cloneElement(children, {
          ...(!children.props["aria-label"] && !children.props["aria-labelledby"]
            ? { "aria-labelledby": caption }
            : {}),
          ...(hint ? { "aria-describedby": help } : {}),
        })
      : children;
  return (
    <label className="wField">
      <span id={caption} className="wCaption" data-required={firstRunCopy().required}>
        {label}
      </span>
      {input}
      {hint && <small id={help}>{hint}</small>}
    </label>
  );
}
export function Pairs({ children }: Children) {
  return <div className="wPairs">{children}</div>;
}
export function Check({
  children,
  checked,
  onChange,
  disabled,
  detail,
  toggle = false,
}: Children & {
  checked: boolean;
  onChange: (b: boolean) => void;
  disabled?: boolean;
  detail?: ReactNode;
  toggle?: boolean;
}) {
  const control = (
    <input
      type="checkbox"
      role={toggle ? "switch" : undefined}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.currentTarget.checked)}
    />
  );
  return (
    <label className={toggle ? "wSwitch" : "wCheck"}>
      {!toggle && control}
      <span className="fill">
        {toggle ? <strong>{children}</strong> : children}
        {detail && <small>{detail}</small>}
      </span>
      {toggle && control}
    </label>
  );
}
export function End({
  children,
  disabled = false,
  cancel,
  dirty = false,
}: Children & { disabled?: boolean; cancel?: (() => void) | false; dirty?: boolean }) {
  const { busy, back } = useFocus();
  return (
    <footer className="wEnd">
      {dirty && <span className="formState">{msg("未保存")}</span>}
      <div className="fill" />
      {cancel !== false && (
        <Btn disabled={busy} onClick={cancel ?? back}>
          {msg("キャンセル")}
        </Btn>
      )}
      <Primary type="submit" disabled={disabled || busy}>
        {busy ? msg("保存中…") : (children ?? msg("保存する"))}
      </Primary>
    </footer>
  );
}
export function Tabs<T extends string>({
  choices,
  value,
  onChange,
}: {
  choices: readonly (readonly [T, string])[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="wTabs">
      {choices.map(([id, title]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {title}
        </button>
      ))}
    </div>
  );
}
export function Dialog({
  title,
  children,
  close,
  extra = "",
}: Children & { title: string; close: () => void; extra?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={"fxDialog " + extra}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const box = e.currentTarget.getBoundingClientRect();
          if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close();
        }
      }}
    >
      <div className="row between fxDialogHead">
        <h2>{title}</h2>
        <Tool icon="X" label={msg("閉じる")} onClick={close} />
      </div>
      <div className="fxDialogBody">{children}</div>
    </dialog>
  );
}
type Look = Preferences["agents"][number];
export function Identity({
  icon,
  tone,
  letter,
  url,
}: {
  icon?: string;
  tone?: Look["tone"];
  letter?: string;
  url?: string;
}) {
  return (
    <span aria-hidden="true" className={"ava a" + (letter ? 0 : tone === "peach" ? 2 : tone === "lilac" ? 3 : 1)}>
      {url ? <img alt="" src={url} /> : letter || <Icon name={icon ?? "Bot"} />}
    </span>
  );
}
// One load per signed-in runtime and image version, even on long threads.
const avatars = new WeakMap<object, Map<string, Promise<Blob>>>();
function avatarBytes(owner: object, key: string, read: () => Promise<Blob>) {
  let store = avatars.get(owner);
  if (!store) {
    store = new Map();
    avatars.set(owner, store);
  }
  const old = store.get(key);
  if (old) return old;
  if (store.size >= 40) store.delete(store.keys().next().value!);
  const pending = read();
  store.set(key, pending);
  pending.catch(() => {
    if (store.get(key) === pending) store.delete(key);
  });
  return pending;
}
export function Avatar({ id, guest }: { id?: string; guest?: string }) {
  const { prefs, port, runtime, repo } = useFocus();
  const agent = runtime.agents.find((a) => a.agentId === id),
    meta = prefs.agents.find((a) => a.agentId === id);
  const version =
    (id
      ? agent?.hasCustomAvatar && agent.avatarVersion
      : !guest && runtime.profile?.hasCustomAvatar && runtime.profile.avatarVersion) || 0;
  const [image, setImage] = useState("");
  const stamp = (id ? "agent:" + id : "owner") + ":" + version;
  useEffect(() => {
    if (!version) {
      setImage("");
      return;
    }
    let done = false,
      url = "";
    setImage("");
    avatarBytes(port, stamp, () => (id ? repo.fetchAgentAvatar(id, version) : repo.fetchProfileAvatar(version)))
      .then((blob) => {
        if (!done) {
          url = URL.createObjectURL(blob);
          setImage(url);
        }
      })
      .catch(() => {
        if (!done) setImage("");
      });
    return () => {
      done = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, version, repo, port]);
  if (!id)
    return (
      <Identity
        letter={Array.from(guest || (port.self().label === msg("あなた") ? msg("私") : port.self().label) || msg("私"))[0]}
        url={image}
      />
    );
  const role = (agent?.role ?? "") + " " + (agent?.provider ?? "");
  const index = /開発|実装|codex/i.test(role)
    ? 0
    : /レビュー|claude/i.test(role)
      ? 1
      : /リサーチ|調査|gemini/i.test(role)
        ? 2
        : Array.from(id).reduce((v, c) => v + c.charCodeAt(0), 0) % 3;
  return (
    <Identity
      icon={meta?.icon ?? ["CodeXml", "Orbit", "Sparkles"][index]}
      tone={meta?.tone ?? (["blue", "peach", "lilac"] as const)[index]}
      url={image}
    />
  );
}
export function Bookmark({ item }: { item: string }) {
  const { run, prefs, updatePrefs, busy } = useFocus();
  const saved = prefs.saved.includes(item);
  return (
    <Tool
      icon="Bookmark"
      label={saved ? msg("保存を解除") : msg("保存済みに追加")}
      aria-pressed={saved}
      className={saved ? "saved" : ""}
      disabled={busy}
      onClick={() => {
        void run(
          () => updatePrefs({ saved: saved ? prefs.saved.filter((x) => x !== item) : [item, ...prefs.saved] }),
          undefined,
          saved ? msg("保存を解除しました") : msg("保存済みに追加しました"),
        );
      }}
    />
  );
}
export const toggleId = (ids: readonly string[], id: string, on: boolean) =>
  on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id);
