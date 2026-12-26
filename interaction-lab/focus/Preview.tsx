import { tx } from "../all-for-adhd/copy.ts";
import { useFocus, type Page } from "./model.ts";
import { nameOf } from "./navigation.tsx";
import { Bar, Btn, Icon, Notice, Title } from "./ui.tsx";

export function PreviewBar({ inert }: { inert: boolean }) {
  const { confirm, busy, drafts } = useFocus();
  async function leave(reset: boolean) {
    const label = reset ? tx("最初から") : tx("デモを終了");
    if ((reset || drafts.size) && !await confirm(
      reset ? tx("デモを最初からやり直しますか？") : label, tx("デモでの変更は破棄されます。"), label,
    )) return;
    drafts.clear();
    if (!reset) return location.replace(location.pathname);
    history.replaceState(null, "", location.pathname + "?demo=1");
    location.reload();
  }
  return (
    <header className="fxDemoBar" aria-label={tx("デモ")} inert={inert}>
      <strong>{tx("デモ")}</strong>
      <span>{tx("変更は保存されません")}</span>
      <button disabled={busy} title={tx("最初から")} aria-label={tx("最初から")} onClick={() => void leave(true)}>
        <Icon name="RotateCcw" /><span>{tx("最初から")}</span>
      </button>
      <button disabled={busy} onClick={() => void leave(false)}>{tx("デモを終了")}<Icon name="ArrowRight" /></button>
    </header>
  );
}

// Avoid prompts for credentials, device permissions and changes outside the demo.
export const liveOnly: readonly Page[] = [
  "connections", "link", "integrations", "guild", "data", "billing", "developer",
];
export function PreviewNotice({ page }: { page: Page }) {
  return (
    <>
      <Title>{nameOf(page)}</Title>
      <Notice>{tx("サインインすると使えます。デモでは表示できません。")}</Notice>
      <p className="wProse">{tx("架空のチームで試しています。外部には送信しません。")}</p>
      <Bar>
        <Btn to="home" icon="ArrowRight">{nameOf("home")}</Btn>
        <Btn to="agents">{nameOf("agents")}</Btn>
        <Btn to="knowledge">Relay Memory</Btn>
      </Bar>
    </>
  );
}
