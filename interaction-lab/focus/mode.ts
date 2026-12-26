export type WorkspaceMode = "focus" | "classic";
const KEY = "guilduo-workspace-mode-v1";
export function workspaceMode(): WorkspaceMode {
  const override = new URLSearchParams(location.search).get("workspace");
  if (override === "classic" || override === "focus") return override;
  // Retain links created by the previous app (notifications and integrations).
  if (
    new URLSearchParams(location.search).has("panel") ||
    /^#(?:now|plan|today|all|profile)(?:$|[/?])/.test(location.hash)
  )
    return "classic";
  try {
    if (localStorage.getItem(KEY) === "classic") return "classic";
  } catch {
    /* optional */
  }
  return "focus";
}
export function switchWorkspace(mode: WorkspaceMode, destination = "") {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* An explicit URL also works in private browsing. */
  }
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("workspace", mode);
  url.hash = destination;
  location.assign(url);
}
