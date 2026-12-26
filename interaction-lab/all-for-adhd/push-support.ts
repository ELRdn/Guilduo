import { tx } from "./copy.ts";

export function pushSupport(): "ok" | "unsupported" | "denied" {
  if (!("serviceWorker" in navigator) || typeof PushManager === "undefined" ||
      typeof Notification === "undefined" || typeof Notification.requestPermission !== "function")
    return "unsupported";
  return Notification.permission === "denied" ? "denied" : "ok";
}

export function pushHint(support: ReturnType<typeof pushSupport>): string {
  if (support === "ok") return "";
  if (support === "denied")
    return tx("このサイトの通知がブラウザでブロックされています。サイトの設定で通知を許可してください。");
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return appleMobile && !matchMedia("(display-mode: standalone)").matches
    ? tx("このブラウザは通知に対応していません。iPhone と iPad では、共有メニューの「ホーム画面に追加」から開くと使えます。")
    : tx("このブラウザではプッシュ通知を利用できません。");
}
