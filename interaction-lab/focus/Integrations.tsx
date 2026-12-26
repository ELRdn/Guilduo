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
  "google-calendar": "読み込むカレンダー",
  "google-tasks": "同期するタスクリスト",
  notion: "作業記録の出力先ページ",
  "toggl-focus": "タスクと作業時間",
  "toggl-track": "作業時間",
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
        auth ? "連携設定を保存しますか？" : "Toggl Focusに接続しますか？",
        s.name +
          "\n" +
          (toggl
            ? (d.organizationId || "") +
              "　/　" +
              (d.workspaceId || "") +
              (d.autoCreateTasks ? "\n新しい対象QuestをToggl Focusにも送信します。" : "\n自動作成はオフです。")
            : (notion ? "未作成の場合、指定のページにデータベースを作ります。\n" : "") +
              (d.autoSync ? "自動同期を有効にします。" : "手動で同期します。")),
        auth ? "保存する" : "接続する",
      ))
    )
      return;
    void run(
      async () => {
        if (!auth) {
          if (!toggl || !key.current?.value.trim() || !window.isSecureContext)
            throw Error("安全な接続先と入力内容を確認してください。");
          Object.assign(body, { apiKey: key.current.value.trim() });
          key.current.value = "";
        }
        const r = await repo.request<{ service: string; account: { status: string } }>(
          path + (auth ? "" : "/connect"),
          { method: auth ? "PATCH" : "POST", body: JSON.stringify(body) },
        );
        if (r.service !== s.id || r.account?.status !== "connected")
          throw Error("接続を確認できません。状態を更新してください。");
        const snapshot = (await repo.listIntegrations()) as { integrations: Service[] };
        if (!snapshot.integrations.some((service) => service.id === s.id && connected(service)))
          throw Error("接続の反映を確認できません。状態を更新してください。");
      },
      onSaved,
      auth ? "連携設定を保存しました" : "接続を確認しました",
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
          throw Error("送信内容を確認できません。");
        const action = preview.operation === "create" ? "作成" : "更新";
        if (
          !(await confirm(
            "Toggl Focusのタスクを" + action + "しますか？",
            q.title + "\n外部のワークスペースにQuestの情報を送ります。",
            action + "する",
          ))
        )
          return false;
        const now = (await repo.getQuest(q.id)) as { quest: { updatedAt: string } };
        if (now.quest.updatedAt !== q.updatedAt) throw Error("対象が更新されました。もう一度確認してください。");
        const result = await call(false);
        if (result.dryRun !== false || result.quest?.id !== q.id)
          throw Error("送信結果を確認できません。再送前に同期先を確認してください。");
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
                    label="Toggl Focus の個人APIキー"
                    hint="この画面だけに入力します。チャットやメモには貼らないでください。"
                  >
                    <input ref={key} type="password" autoComplete="off" spellCheck={false} maxLength={512} required />
                  </Field>
                  <Hint>
                    接続先　{new URL(repo.baseUrl, location.href).host}　·　入力内容はこの端末の設定には保存しません。
                  </Hint>
                </>
              )}
              <Pairs>
                <Field label="組織ID">
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]+"
                    value={d.organizationId ?? ""}
                    onChange={(e) => patch({ organizationId: e.target.value, projectId: "" })}
                  />
                </Field>
                <Field label="ワークスペースID">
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
                <Field label="プロジェクト（任意）">
                  <select value={d.projectId || ""} onChange={(e) => patch({ projectId: e.target.value })}>
                    <option value="">指定しない</option>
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
                新規Questに合わせてタスクを作成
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
                <Field label={notion ? "ページ" : "リスト"}>
                  <select
                    required
                    value={(notion ? d.parentPageId : d.taskListId) || ""}
                    onChange={(e) => patch(notion ? { parentPageId: e.target.value } : { taskListId: e.target.value })}
                  >
                    <option value="">選択してください</option>
                    {resources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {resource.value && !resources.length && (
                <Hint>選択できる項目がありません。接続先で共有範囲をご確認ください。</Hint>
              )}
              <Check toggle checked={!!d.autoSync} onChange={(autoSync) => patch({ autoSync })}>
                自動同期
              </Check>
            </>
          )}
          {auth && !resource.value && <Wait error={resource.error} reload={resource.reload} />}
          <Bar>
            <Btn onClick={close}>キャンセル</Btn>
            <Primary
              type="submit"
              disabled={busy || (!toggl && (!resources.length || (calendar && !d.calendarIds?.length)))}
            >
              {auth ? "変更を確認" : "接続内容を確認"}
            </Primary>
          </Bar>
        </Group>
      </form>
      {toggl && auth && s.account?.settings?.organizationId && s.account.settings.workspaceId && (
        <Group title="Questの送信">
          <Field label="送信するQuest">
            <select value={task} onChange={(e) => choose(e.target.value)}>
              <option value="">選択してください</option>
              {items.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </select>
          </Field>
          <Btn disabled={busy || !task} onClick={() => void sendTask()}>
            送信内容を確認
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
      if (!preview.ok || !preview.preview) throw Error("同期の変更内容を確認できません。接続状態をご確認ください。");
      const p = preview.preview;
      if (
        !(await confirm(
          "同期しますか？",
          "追加 " +
            p.imported +
            "件、更新 " +
            p.updated +
            "件、スキップ " +
            p.skipped +
            "件、競合 " +
            p.conflicts +
            "件",
          "同期する",
        ))
      )
        return;
    }
    if (
      action === "disconnect" &&
      !(await confirm(
        "連携を解除しますか？",
        (id.startsWith("google-") ? "Google CalendarとGoogle Tasksの両方を解除します。\n" : "") +
          "取り込んだQuestは残ります。",
        "解除する",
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
      notice(action === "sync" ? "同期しました" : "連携を解除しました");
    }
  }
  return (
    <>
      <Title action={<Tool icon="RefreshCw" label="状態を更新" onClick={reload} />}>外部サービス</Title>
      {!value ? (
        <Wait error={error} reload={reload} />
      ) : value.integrations.length ? (
        value.integrations.map((s) => {
          const live = connected(s),
            toggl = s.id === "toggl-focus";
          const disabled = s.status === "planned" || s.configurationStatus === "admin_setup_required";
          const detail = live
            ? [s.account?.providerAccountName || "接続済み", stamp(s.account?.lastSyncedAt || "")]
                .filter(Boolean)
                .join("　·　")
            : s.status === "planned"
              ? "準備中"
              : disabled
                ? "管理者による設定が必要です"
                : s.status === "reconnect_required"
                  ? "再接続が必要です"
                  : "未接続";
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
                        同期を確認
                      </Btn>
                    )}
                    {(live || toggl) && !disabled && (
                      <Btn
                        disabled={busy}
                        aria-expanded={edit === s.id}
                        onClick={() => select(edit === s.id ? "" : s.id)}
                      >
                        {live ? "設定" : "接続"}
                      </Btn>
                    )}
                    {(live || (!toggl && !disabled)) && (
                      <Ghost disabled={busy} onClick={() => void run(() => act(s.id, live ? "disconnect" : "connect"))}>
                        {live ? "解除" : "接続"}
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
        <Empty>利用できる外部サービスがありません。</Empty>
      )}
    </>
  );
}
