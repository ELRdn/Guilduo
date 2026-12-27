import { DisplayError, msg } from "./text.ts";
import { useRef, useState } from "react";
import { useFocus, useLoad, stamp, active, work } from "./model.ts";
import {
  Btn,
  Tool,
  Primary,
  Ghost,
  Bar,
  Notice,
  Hint,
  Empty,
  Wait,
  Title,
  Group,
  Line,
  Field,
  Pairs,
  Check,
  toggleId,
} from "./ui.tsx";

type ServiceId = "google-calendar" | "google-tasks" | "notion" | "toggl-focus" | "toggl-track";
type Settings = {
  organizationId?: string;
  workspaceId?: string;
  projectId?: string;
  autoCreateTasks?: boolean;
  calendarIds?: string[];
  taskListId?: string;
  parentPageId?: string;
  autoSync?: boolean;
};
type Service = {
  id: ServiceId;
  name: string;
  status: string;
  configurationStatus: string;
  account?: { status: string; settings: Settings; providerAccountName: string; lastSyncedAt: string } | null;
};
type ResourceList = { resources: { id: string; name: string; type?: string }[] };
const connected = (s: Service) => s.account?.status === "connected" || s.status === "connected";
const names: Record<ServiceId, string> = {
  "google-calendar": msg("読み込むカレンダー"),
  "google-tasks": msg("同期するタスクリスト"),
  notion: msg("作業記録の出力先ページ"),
  "toggl-focus": msg("タスクと作業時間"),
  "toggl-track": msg("作業時間"),
};
function Configure({ service: s, onSaved, close }: { service: Service; onSaved: () => void; close: () => void }) {
  const { repo, confirm, run, busy, quests, refresh } = useFocus();
  const key = useRef<HTMLInputElement>(null);
  const [d, change] = useState<Settings>(s.account?.settings || {});
  const [task, choose] = useState("");
  const toggl = s.id === "toggl-focus",
    notion = s.id === "notion",
    calendar = s.id === "google-calendar";
  const path = "/v1/integrations/" + s.id;
  const auth = connected(s);
  const resource = useLoad(
    () => (auth ? repo.request<ResourceList>(path + "/resources") : Promise.resolve({ resources: [] })),
    path + auth,
  );
  function patch(p: Partial<Settings>) {
    change({ ...d, ...p });
  }
  async function save() {
    const body = configuration();
    if (
      !(await confirm(
        auth ? msg("連携設定を保存しますか？") : msg("Toggl Focusに接続しますか？"),
        s.name +
          "\n" +
          (toggl
            ? (d.organizationId || "") +
              "　/　" +
              (d.workspaceId || "") +
              (d.autoCreateTasks ? msg("\n新しい対象QuestをToggl Focusにも送信します。") : msg("\n自動作成はオフです。"))
            : (notion ? msg("未作成の場合、指定のページにデータベースを作ります。\n") : "") +
              (d.autoSync ? msg("自動同期を有効にします。") : msg("手動で同期します。"))),
        auth ? msg("保存する") : msg("接続する"),
      ))
    )
      return;
    void run(
      async () => {
        if (!auth) {
          if (!toggl || !key.current?.value.trim() || !window.isSecureContext)
            throw new DisplayError(msg("安全な接続先と入力内容を確認してください。"));
          Object.assign(body, { apiKey: key.current.value.trim() });
          key.current.value = "";
        }
        const r = await repo.request<{ service: string; account: { status: string } }>(
          path + (auth ? "" : "/connect"),
          { method: auth ? "PATCH" : "POST", body: JSON.stringify(body) },
        );
        if (r.service !== s.id || r.account?.status !== "connected")
          throw new DisplayError(msg("接続を確認できません。状態を更新してください。"));
        const snapshot = (await repo.listIntegrations()) as { integrations: Service[] };
        if (!snapshot.integrations.some((service) => service.id === s.id && connected(service)))
          throw new DisplayError(msg("接続の反映を確認できません。状態を更新してください。"));
      },
      onSaved,
      auth ? msg("連携設定を保存しました") : msg("接続を確認しました"),
    );
  }
  function configuration() {
    if (toggl)
      return {
        organizationId: d.organizationId || "",
        workspaceId: d.workspaceId || "",
        projectId: d.projectId || "",
        autoCreateTasks: !!d.autoCreateTasks,
      };
    return {
      autoSync: !!d.autoSync,
      ...(calendar
        ? { calendarIds: d.calendarIds || [] }
        : notion
          ? { parentPageId: d.parentPageId, createDatabase: true }
          : { taskListId: d.taskListId }),
    };
  }
  const items = quests.filter((q) => work(q) && active(q) && !q.done && ["todo", "daily"].includes(q.kind));
  async function sendTask() {
    const q = items.find((q) => q.id === task);
    if (!q) return;
    const call = (dryRun: boolean) =>
      repo.request<{ dryRun: boolean; operation: string; questId?: string; quest?: { id: string } }>(
        "/v1/quests/" + encodeURIComponent(q.id) + "/toggl-focus-task",
        { method: "POST", body: JSON.stringify({ dryRun }) },
      );
    void run(
      async () => {
        const preview = await call(true);
        if (!preview.dryRun || preview.questId !== q.id || !["create", "update"].includes(preview.operation))
          throw new DisplayError(msg("送信内容を確認できません。"));
        const action = preview.operation === "create" ? msg("作成") : msg("更新");
        if (
          !(await confirm(
            msg("Toggl Focusのタスクを{0}しますか？", action),
            msg("{0}\n外部のワークスペースにQuestの情報を送ります。", q.title),
            msg("{0}する", action),
          ))
        )
          return false;
        const now = (await repo.getQuest(q.id)) as { quest: { updatedAt: string } };
        if (now.quest.updatedAt !== q.updatedAt) throw new DisplayError(msg("対象が更新されました。もう一度確認してください。"));
        const result = await call(false);
        if (result.dryRun !== false || result.quest?.id !== q.id)
          throw new DisplayError(msg("送信結果を確認できません。再送前に同期先を確認してください。"));
        await refresh();
        return true;
      },
      (sent) => {
        if (sent) choose("");
      },
    );
  }
  const resources = resource.value?.resources ?? [];
  return (
    <section className="fxProvider">
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Group title={names[s.id]}>
          {toggl ? (
            <>
              {!auth && (
                <>
                  <Field
                    label={msg("Toggl Focus の個人APIキー")}
                    hint={msg("この画面だけに入力します。チャットやメモには貼らないでください。")}
                  >
                    <input ref={key} type="password" autoComplete="off" spellCheck={false} maxLength={512} required />
                  </Field>
                  <Hint>{msg("接続先　{0}　·　入力内容はこの端末の設定には保存しません。", new URL(repo.baseUrl, location.href).host)}</Hint>
                </>
              )}
              <Pairs>
                <Field label={msg("組織ID")}>
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]+"
                    value={d.organizationId ?? ""}
                    onChange={(e) => patch({ organizationId: e.target.value, projectId: "" })}
                  />
                </Field>
                <Field label={msg("ワークスペースID")}>
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]+"
                    value={d.workspaceId ?? ""}
                    onChange={(e) => patch({ workspaceId: e.target.value, projectId: "" })}
                  />
                </Field>
              </Pairs>
              {auth && resource.value && (
                <Field label={msg("プロジェクト（任意）")}>
                  <select value={d.projectId || ""} onChange={(e) => patch({ projectId: e.target.value })}>
                    <option value="">{msg("指定しない")}</option>
                    {resources
                      .filter((r) => r.type === "project")
                      .map((r) => (
                        <option value={r.id} key={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
              <Check toggle checked={!!d.autoCreateTasks} onChange={(autoCreateTasks) => patch({ autoCreateTasks })}>
                {msg("新規Questに合わせてタスクを作成")}
              </Check>
            </>
          ) : (
            <>
              {calendar ? (
                resources.map((r) => (
                  <Check
                    key={r.id}
                    checked={!!d.calendarIds?.includes(r.id)}
                    disabled={(d.calendarIds?.length ?? 0) >= 20 && !d.calendarIds?.includes(r.id)}
                    onChange={(on) => patch({ calendarIds: toggleId(d.calendarIds || [], r.id, on) })}
                  >
                    {r.name}
                  </Check>
                ))
              ) : (
                <Field label={notion ? msg("ページ") : msg("リスト")}>
                  <select
                    required
                    value={(notion ? d.parentPageId : d.taskListId) || ""}
                    onChange={(e) => patch(notion ? { parentPageId: e.target.value } : { taskListId: e.target.value })}
                  >
                    <option value="">{msg("選択してください")}</option>
                    {resources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {resource.value && !resources.length && (
                <Hint>{msg("選択できる項目がありません。接続先で共有範囲をご確認ください。")}</Hint>
              )}
              <Check toggle checked={!!d.autoSync} onChange={(autoSync) => patch({ autoSync })}>
                {msg("自動同期")}
              </Check>
            </>
          )}
          {auth && !resource.value && <Wait error={resource.error} reload={resource.reload} />}
          <Bar>
            <Btn onClick={close}>{msg("キャンセル")}</Btn>
            <Primary
              type="submit"
              disabled={busy || (!toggl && (!resources.length || (calendar && !d.calendarIds?.length)))}
            >
              {auth ? msg("変更を確認") : msg("接続内容を確認")}
            </Primary>
          </Bar>
        </Group>
      </form>
      {toggl && auth && s.account?.settings?.organizationId && s.account.settings.workspaceId && (
        <Group title={msg("Questの送信")}>
          <Field label={msg("送信するQuest")}>
            <select value={task} onChange={(e) => choose(e.target.value)}>
              <option value="">{msg("選択してください")}</option>
              {items.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </select>
          </Field>
          <Btn disabled={busy || !task} onClick={() => void sendTask()}>
            {msg("送信内容を確認")}
          </Btn>
        </Group>
      )}
    </section>
  );
}

export function External() {
  const { runtime, run, confirm, refresh, repo, busy, notice } = useFocus();
  const port = runtime.connectionsPort;
  const [edit, select] = useState("");
  const { value, error, reload } = useLoad(
    () => repo.listIntegrations() as Promise<{ integrations: Service[] }>,
    "external",
  );
  const done = () => {
    select("");
    reload();
  };
  async function act(id: ServiceId, action: "sync" | "connect" | "disconnect") {
    if (action === "sync") {
      const preview = await port.previewSync(id);
      if (!preview.ok || !preview.preview) throw new DisplayError(msg("同期の変更内容を確認できません。接続状態をご確認ください。"));
      const p = preview.preview;
      if (
        !(await confirm(
          msg("同期しますか？"),
          msg("追加 {0}件、更新 {1}件、スキップ {2}件、競合 {3}件", p.imported, p.updated, p.skipped, p.conflicts),
          msg("同期する"),
        ))
      )
        return;
    }
    if (
      action === "disconnect" &&
      !(await confirm(
        msg("連携を解除しますか？"),
        msg("{0}取り込んだQuestは残ります。", (id.startsWith("google-") ? msg("Google CalendarとGoogle Tasksの両方を解除します。\n") : "")),
        msg("解除する"),
      ))
    )
      return;
    const result = await (action === "sync"
      ? port.runSync(id)
      : action === "disconnect"
        ? port.disconnect(id)
        : port.reconnect(id));
    if (!result.ok) throw Error(result.message);
    if (action !== "connect") {
      done();
      await refresh();
      notice(action === "sync" ? msg("同期しました") : msg("連携を解除しました"));
    }
  }
  return (
    <>
      <Title action={<Tool icon="RefreshCw" label={msg("状態を更新")} onClick={reload} />}>{msg("外部サービス")}</Title>
      {!value ? (
        <Wait error={error} reload={reload} />
      ) : value.integrations.length ? (
        value.integrations.map((s) => {
          const live = connected(s),
            toggl = s.id === "toggl-focus";
          const disabled = s.status === "planned" || s.configurationStatus === "admin_setup_required";
          const detail = live
            ? [s.account?.providerAccountName || msg("接続済み"), stamp(s.account?.lastSyncedAt || "")]
                .filter(Boolean)
                .join("　·　")
            : s.status === "planned"
              ? msg("準備中")
              : disabled
                ? msg("管理者による設定が必要です")
                : s.status === "reconnect_required"
                  ? msg("再接続が必要です")
                  : msg("未接続");
          return (
            <div key={s.id} className="fxConnection">
              <Line
                title={s.name}
                icon="PlugZap"
                detail={detail}
                action={
                  <Bar>
                    {live && !toggl && !disabled && (
                      <Btn disabled={busy} onClick={() => void run(() => act(s.id, "sync"))}>
                        {msg("同期を確認")}
                      </Btn>
                    )}
                    {(live || toggl) && !disabled && (
                      <Btn
                        disabled={busy}
                        aria-expanded={edit === s.id}
                        onClick={() => select(edit === s.id ? "" : s.id)}
                      >
                        {live ? msg("設定") : msg("接続")}
                      </Btn>
                    )}
                    {(live || (!toggl && !disabled)) && (
                      <Ghost disabled={busy} onClick={() => void run(() => act(s.id, live ? "disconnect" : "connect"))}>
                        {live ? msg("解除") : msg("接続")}
                      </Ghost>
                    )}
                  </Bar>
                }
              />
              {edit === s.id && <Configure service={s} onSaved={done} close={() => select("")} />}
            </div>
          );
        })
      ) : (
        <Empty>{msg("利用できる外部サービスがありません。")}</Empty>
      )}
    </>
  );
}
