import { listSeparator, DisplayError, msg, rating, yen } from "./text.ts";
import { useEffect, useRef, useState } from "react";
import { resizeAvatarImage, type ResizedAvatar } from "../relay-forge/primitives/image-resize.ts";
import { normalizeAgentConnections, normalizeAgentRecord } from "../relay-forge/production.ts";
import type { AgentRecord } from "../relay-forge/screens/party-model.ts";
import type { Preferences } from "../../shared/focus.ts";
import { useFocus, useDraft, useLoad, normalize, active, work, stamp, status, download } from "./model.ts";
import { guildName } from "./navigation.tsx";
import {
  Avatar,
  Identity,
  Title,
  Btn,
  Ghost,
  Tool,
  Check,
  Group,
  Bar,
  Line,
  Notice,
  Empty,
  Field,
  End,
  Pairs,
  Hint,
  Primary,
  Badge,
  Destination,
  Tabs,
  Icon,
  Wait,
  toggleId,
} from "./ui.tsx";
import { useIntroduction } from "./Introduction.tsx";
import { Pause } from "./Home.tsx";

type Meta = Preferences["agents"][number];
const providers = [
  "Codex",
  "Claude",
  "Gemini",
  "ChatGPT",
  "OpenCode",
  "OpenClaw",
  "DeepSeek",
  "Grok",
  "Muse",
  "generic",
];
const colors = { blue: msg("ブルー"), peach: msg("オレンジ"), lilac: msg("パープル") };
const icons = {
  Bot: msg("アシスタント"),
  CodeXml: msg("開発"),
  Orbit: msg("レビュー"),
  Sparkles: msg("調査"),
  Search: msg("検索"),
  PenTool: msg("制作"),
  ShieldCheck: msg("品質管理"),
  Cpu: msg("技術"),
};
const roles: [string, Meta["icon"], Meta["tone"]][] = [
  [msg("開発"), "CodeXml", "blue"],
  [msg("レビュー"), "Orbit", "peach"],
  [msg("調査"), "Sparkles", "lilac"],
  [msg("デザイン"), "PenTool", "blue"],
];
const scopeNames: Record<string, string> = {
  "quests:read": msg("Questの閲覧"),
  "quests:write": msg("Questの作成・更新"),
  "events:read": msg("活動履歴の閲覧"),
  "agents:read": msg("エージェントの閲覧"),
  "chat:read": msg("共有チャンネルの閲覧"),
  "chat:write": msg("投稿とリアクション"),
  "knowledge:read": msg("承認済みの記憶の閲覧"),
  "knowledge:write": msg("共有記憶の保存"),
  "profiles:read": msg("プロフィールの閲覧"),
  "character:read": msg("キャラクターの閲覧"),
  "battle:read": msg("バトルの閲覧"),
  "battle:write": msg("バトルの操作"),
  "rewards:write": msg("報酬の操作"),
  "integrations:read": msg("外部連携の閲覧"),
  "integrations:sync": msg("外部サービスと同期"),
  "webhooks:manage": msg("Webhook管理"),
  "plugins:manage": msg("プラグイン管理"),
  "profiles:write": msg("プロフィールの更新"),
  "friends:read": msg("フレンドの閲覧"),
  "friends:write": msg("フレンドの更新"),
  "parties:read": msg("メンバーの閲覧"),
  "parties:write": msg("所属の管理"),
};
const read = ["quests:read", "agents:read"],
  suggest = [...read, "chat:read", "chat:write"],
  workScope = [...suggest, "quests:write", "events:read"];
const permissionLabels: Record<string, string> = {
  read: msg("閲覧のみ"),
  suggest: msg("提案まで"),
  work: msg("作業を任せる"),
  manage: msg("管理を任せる"),
  full: msg("委任できる全権限"),
  custom: msg("個別に設定"),
};
const modes: Record<string, string[]> = {
  read,
  suggest,
  work: workScope,
  manage: [...workScope, "knowledge:read", "knowledge:write", "parties:read"],
  full: Object.keys(scopeNames),
};

const permittedWhenLimited = ["quests:read", "quests:write", "agents:read", "chat:read", "chat:write"];
const grantedScopes = (scopes: readonly string[], limited: boolean) =>
  limited ? scopes.filter((k) => permittedWhenLimited.includes(k)) : [...scopes];
const projectModes: Record<string, string[]> = {
  read,
  suggest,
  work: permittedWhenLimited,
};
function Permissions({
  scopes,
  set,
  projects,
  select,
}: {
  scopes: readonly string[];
  set: (v: string[]) => void;
  projects: string[] | null;
  select: (v: string[] | null) => void;
}) {
  const { prefs, quests } = useFocus();
  const available = Array.from(
    new Set([
      ...(projects || []),
      ...prefs.projects,
      ...quests
        .filter(work)
        .map((q) => q.category)
        .filter(Boolean),
    ]),
  );
  const [manual, customize] = useState(false);
  const options = projects ? projectModes : modes;
  const effective = grantedScopes(scopes, !!projects);
  const mode =
    (!manual &&
      Object.keys(options).find(
        (k) => effective.length === options[k]!.length && effective.every((s) => options[k]!.includes(s)),
      )) ||
    "custom";
  return (
    <>
      <Pairs>
        <Field label={msg("許可する操作")}>
          <select
            value={mode}
            onChange={(e) => {
              customize(e.target.value === "custom");
              if (options[e.target.value]) set(options[e.target.value]!);
            }}
          >
            {[...Object.keys(options), "custom"].map((m) => (
              <option key={m} value={m}>{permissionLabels[m]}</option>
            ))}
          </select>
        </Field>
        <Field label={msg("対象プロジェクト")}>
          <select
            value={projects ? "some" : "all"}
            onChange={(e) => {
              customize(false);
              set(grantedScopes(scopes, true));
              select(e.target.value === "all" ? null : []);
            }}
          >
            <option value="all">{msg("すべてのプロジェクト")}</option>
            <option value="some">{msg("指定したプロジェクトのみ")}</option>
          </select>
        </Field>
      </Pairs>
      {projects && (
        <>
          <Group
            title={msg("許可するQuestのプロジェクト")}
            desc={msg("名前が一致するQuestだけを対象にします。プロジェクトが未設定のQuestは除外します。")}
          >
            {available.map((p) => (
              <Check key={p} checked={projects.includes(p)} onChange={(v) => select(toggleId(projects, p, v))}>
                {p}
              </Check>
            ))}
            {!available.length && <Line title={msg("プロジェクトを作成")} to="newProject" icon="Plus" />}
          </Group>
          <Notice>
            {msg("専用のMCP接続が必要です。共有接続、直接のREST操作、全体集計、共有記憶と外部連携は使用できません。チャットの閲覧範囲は参加チャンネルで別に決まります。")}
          </Notice>
        </>
      )}
      <Hint>
        {!effective.length
          ? msg("操作は許可しません。")
          : effective.includes("quests:write")
            ? msg("担当する仕事の作成や更新を許可します。")
            : scopes.includes("chat:write")
              ? msg("会話で提案できます。Questの内容は変更できません。")
              : msg("必要な情報を参照できます。作業の更新は許可しません。")}
      </Hint>
      <details open={mode === "custom" || undefined}>
        <summary>{msg("操作ごとの権限を確認　{0}件", effective.length)}</summary>
        <div className="wPerms">
          {Object.entries(scopeNames)
            .filter(([k]) => !projects || permittedWhenLimited.includes(k))
            .map(([k, v]) => (
              <Check
                key={k}
                checked={effective.includes(k)}
                detail={k}
                onChange={(b) => {
                  customize(true);
                  set(toggleId(effective, k, b));
                }}
              >
                {v}
              </Check>
            ))}
        </div>
      </details>
      {scopes.includes("chat:write") && !scopes.includes("chat:read") && (
        <p className="wError">{msg("投稿するには共有チャンネルの閲覧も許可してください。")}</p>
      )}
      <Notice icon="ShieldCheck">
        {msg("接続側でも許可した操作だけが有効です。人の承認や個人メモの全文共有は代行できません。")}
      </Notice>
    </>
  );
}
function Form({ a }: { a?: AgentRecord }) {
  const { prefs, runtime, repo, run, refresh, updatePrefs, confirm, replace, notice, unavailable, port, back } =
    useFocus();
  const advanced = useRef<HTMLDetailsElement>(null);
  const meta = prefs.agents.find((x) => x.agentId === a?.agentId);
  const [d, set, reset, dirty] = useDraft("agent-" + (a?.agentId || "new"), () => ({
    agentId: a?.agentId || "agent-" + crypto.randomUUID().slice(0, 12),
    displayName: a?.displayName || "",
    role: a?.role || "",
    provider: a?.provider || "Codex",
    model: meta?.model ?? "",
    icon: meta?.icon ?? "Bot",
    tone: meta?.tone ?? "blue",
    mentor: meta?.mentor ?? "",
    instructions: a?.instructions || "",
    projects: (a?.questProjects ? [...a.questProjects] : null) as string[] | null,
    allowedScopes: [...(a?.allowedScopes || read)],
    reviewRequired: a?.reviewRequired ?? true,
    dryRunDefault: a?.dryRunDefault ?? true,
    version: a?.updatedAt,
  }));
  const [problem, describe] = useState("");
  const [photo, pick] = useState<ResizedAvatar>();
  const [decoding, prepare] = useState(false);
  const readId = useRef(0);
  useEffect(
    () => () => {
      readId.current++;
    },
    [],
  );
  async function choosePhoto(file?: File) {
    if (!file) return;
    const id = ++readId.current;
    prepare(true);
    describe("");
    try {
      const image = await resizeAvatarImage(file);
      if (id === readId.current) pick(image);
    } catch {
      if (id === readId.current) describe(msg("8 MB以下のPNG、JPEG、WebPを選択してください。"));
    } finally {
      if (id === readId.current) prepare(false);
    }
  }
  const patch = (v: Partial<typeof d>) => {
    describe("");
    set((old) => ({ ...old, ...v }));
  };
  async function save() {
    const { agentId, provider, reviewRequired, dryRunDefault, model, icon, tone, mentor } = d;
    const displayName = d.displayName.trim(),
      role = d.role.trim(),
      instructions = d.instructions.trim();
    if (!displayName || !role) return describe(msg("表示名と役割を入力してください。"));
    if (
      normalize(displayName) === normalize(port.self().label) ||
      runtime.agents.some(
        (x) => x.agentId !== agentId && x.status !== "archived" && normalize(x.displayName) === normalize(displayName),
      )
    )
      return describe(msg("この名前はすでに使われています。ほかの名前を入力してください。"));
    if (!a && d.projects && !d.projects.length) return describe(msg("許可するプロジェクトを選んでください。"));
    const granted = grantedScopes(d.allowedScopes, !!d.projects);
    if (!a && d.allowedScopes.includes("chat:write") && !d.allowedScopes.includes("chat:read"))
      return describe(msg("投稿にはチャンネルの閲覧が必要です。"));
    const reports = new Map(prefs.agents.map((x) => [x.agentId, x.mentor]));
    const seen = new Set([agentId]);
    for (let id = mentor; id; id = reports.get(id) || "") {
      if (seen.has(id)) return describe(msg("相談先が循環しています。別のエージェントを選んでください。"));
      seen.add(id);
    }
    if (
      !a &&
      (d.projects || granted.some((k) => !read.includes(k))) &&
      !(await confirm(
        msg("登録する権限を確認"),
        msg("{0} に次の操作を許可します。\n{1}\n対象　{2}\n接続は登録後に設定します。", displayName, (granted.map((x) => scopeNames[x]).join(listSeparator()) || msg("許可なし")), (d.projects?.join(listSeparator()) || msg("すべてのプロジェクト"))),
        msg("登録する"),
      ))
    )
      return;
    const base = { displayName, provider, role, instructions, reviewRequired, dryRunDefault };
    void run(
      async () => {
        const result = a
          ? await repo.updateAgent(agentId, { ...base, expectedUpdatedAt: d.version })
          : await repo.createAgent({
              ...base,
              agentId,
              allowedScopes: granted,
              questProjects: d.projects || [],
              defaultHandoffState: "ready",
            });
        const saved = normalizeAgentRecord(result.agent);
        if (saved?.agentId !== agentId) throw new DisplayError(msg("保存を確認できません。エージェント一覧を確認してください。"));
        const failed: string[] = [];
        try {
          await updatePrefs({
            agents: [...prefs.agents.filter((x) => x.agentId !== agentId), { agentId, model, icon, tone, mentor }],
          });
        } catch {
          failed.push(msg("表示と相談先"));
        }
        if (photo)
          try {
            await repo.uploadAgentAvatar(agentId, photo.blob, saved.updatedAt);
          } catch {
            failed.push(msg("画像"));
          }
        await refresh();
        return failed;
      },
      (failed) => {
        reset();
        replace("agent", agentId, a ? "" : "new");
        notice(
          failed.length
            ? msg("台帳を保存しました。{0}は再設定してください。", failed.join("・"))
            : a
              ? msg("エージェントを更新しました")
              : msg("エージェントを登録しました"),
        );
      },
    );
  }
  return (
    <>
      <Title desc={a ? msg("過去の担当と実績は引き継がれます。") : msg("名前と役割を登録し、次にMCP 接続を設定します。")}>
        {a ? msg("エージェントを編集") : msg("エージェントを登録")}
      </Title>
      <form
        id="form-agentForm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="wIdentityPreview" id="agentPreview">
          <Btn
            className="previewGlyph"
            aria-label={msg("アイコンを選ぶ")}
            onClick={() => {
              if (advanced.current) {
                advanced.current.open = true;
                advanced.current.querySelector("select")?.focus();
              }
            }}
          >
            {a?.hasCustomAvatar && !photo ? (
              <Avatar id={d.agentId} />
            ) : (
              <Identity icon={d.icon} tone={d.tone} url={photo?.dataUrl} />
            )}
            <span className="avatarPen">
              <Icon name="Pencil" />
            </span>
          </Btn>
          <span className="fill">
            <strong>{d.displayName || msg("新しいエージェント")}</strong>
            <small>{[d.role || msg("役割未設定"), d.provider, d.model].filter(Boolean).join("　·　")}</small>
          </span>
          <Badge>{a ? msg("登録済み") : msg("未接続")}</Badge>
        </div>
        <Pairs>
          <Field label={msg("表示名")}>
            <input
              required
              maxLength={40}
              name="displayName"
              placeholder={msg("例　ソラ")}
              value={d.displayName}
              onChange={(e) => patch({ displayName: e.target.value })}
            />
          </Field>
          <Field label={msg("役割")}>
            <input
              required
              maxLength={60}
              name="role"
              placeholder={msg("例　コードレビュー")}
              value={d.role}
              onChange={(e) => patch({ role: e.target.value })}
            />
          </Field>
        </Pairs>
        {!a && (
          <div className="roleQuick" role="group" aria-label={msg("役割とアイコンの候補")}>
            {roles.map(([role, icon, tone]) => (
              <Btn
                key={role}
                className="rolePreset"
                icon={icon}
                aria-pressed={d.role === role}
                onClick={() => patch({ role, icon, tone })}
              >
                {role}
              </Btn>
            ))}
          </div>
        )}
        <Pairs>
          <Field label={msg("プロバイダー")}>
            <select value={d.provider} onChange={(e) => patch({ provider: e.target.value })}>
              {[...new Set([...providers, d.provider])].map((p) => (
                <option key={p} value={p}>
                  {p === "generic" ? msg("その他") : p}
                </option>
              ))}
            </select>
          </Field>
          <Field label={msg("モデル名")} hint={msg("台帳上の記録です。実行モデルは接続先で選びます。")}>
            <input
              maxLength={80}
              value={d.model}
              placeholder={msg("既定のモデル")}
              onChange={(e) => patch({ model: e.target.value })}
            />
          </Field>
        </Pairs>
        {!a && (
          <Group title={msg("最初の権限")}>
            <Permissions
              scopes={d.allowedScopes}
              set={(allowedScopes) => patch({ allowedScopes })}
              projects={d.projects}
              select={(projects) => patch({ projects })}
            />
          </Group>
        )}
        <details ref={advanced}>
          <summary>{msg("アイコンと仕事の進め方")}</summary>
          <Pairs>
            <Field label={msg("アイコン")}>
              <select value={d.icon} onChange={(e) => patch({ icon: e.target.value as Meta["icon"] })}>
                {Object.entries(icons).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={msg("識別色")}>
              <select value={d.tone} onChange={(e) => patch({ tone: e.target.value as Meta["tone"] })}>
                {Object.entries(colors).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          </Pairs>
          <Field label={msg("仕事の進め方")} hint={msg("秘密鍵やパスワードは入力しないでください。")}>
            <textarea
              rows={4}
              maxLength={4000}
              value={d.instructions}
              onChange={(e) => patch({ instructions: e.target.value })}
            />
          </Field>
          <Field
            label={msg("プロフィール画像")}
            hint={decoding ? msg("画像を準備しています…") : msg("8 MB以下のPNG・JPEG・WebP。保存時に縮小して登録します。")}
          >
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void choosePhoto(f);
              }}
            />
          </Field>
          {photo && (
            <Ghost icon="X" onClick={() => pick(undefined)}>
              {msg("選んだ画像を取り消す")}
            </Ghost>
          )}
        </details>
        <details>
          <summary>{msg("チーム内の役割")}</summary>
          <Pairs>
            <Field label={msg("相談先")}>
              <select value={d.mentor} onChange={(e) => patch({ mentor: e.target.value })}>
                <option value="">{msg("あなた")}</option>
                {runtime.agents
                  .filter((x) => x.agentId !== d.agentId && x.status === "active")
                  .map((x) => (
                    <option key={x.agentId} value={x.agentId}>
                      {x.displayName}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={msg("エージェントID")} hint={msg("登録後は変更できません。")}>
              <input
                required
                pattern="[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?"
                maxLength={80}
                readOnly={!!a}
                value={d.agentId}
                onChange={(e) => patch({ agentId: e.target.value })}
              />
            </Field>
          </Pairs>
          <Check checked={d.reviewRequired} onChange={(reviewRequired) => patch({ reviewRequired })}>
            {msg("人によるレビューを求める")}
          </Check>
          <Check checked={d.dryRunDefault} onChange={(dryRunDefault) => patch({ dryRunDefault })}>
            {msg("実行前に変更内容をプレビューする")}
          </Check>
        </details>
        {problem && (
          <p role="alert" className="wError">
            {problem}
          </p>
        )}
        <End
          dirty={dirty || !!photo}
          cancel={async () => {
            if (
              (dirty || photo) &&
              !(await confirm(msg("編集を破棄しますか？"), msg("入力した内容を消して戻ります。"), msg("破棄する")))
            )
              return;
            reset();
            back();
          }}
          disabled={unavailable || decoding}
        >
          {a ? msg("保存する") : msg("登録する")}
        </End>
      </form>
    </>
  );
}

function Access({ agent: a }: { agent: AgentRecord }) {
  const { repo, refresh, run, confirm, back, busy } = useFocus();
  const initial = () => ({
    scopes: [...(a.allowedScopes ?? [])],
    version: a.updatedAt,
    projects: a.questProjects?.length ? [...a.questProjects] : (null as string[] | null),
  });
  const [draft, edit, reset, dirty] = useDraft("access:" + a.agentId, initial);
  const current = dirty ? draft : initial();
  const { scopes, projects, version } = current;
  const granted = grantedScopes(scopes, !!projects);
  const changed = dirty && a.updatedAt !== version;
  const invalid =
    changed || (!!projects && !projects.length) || (granted.includes("chat:write") && !granted.includes("chat:read"));
  const patch = (value: Partial<typeof current>) =>
    edit((old) => ({ ...(!dirty && old.version !== version ? current : old), ...value }));
  return (
    <>
      <Title desc={msg("{0}　·　接続ごとの許可範囲との共通部分が有効になります。", a.displayName)}>{msg("権限と担当範囲")}</Title>
      {changed && (
        <Notice>
          {msg("このエージェントは別の画面で更新されました。権限を確認し直してください。")}
          <Bar>
            <Btn
              onClick={async () => {
                if (await confirm(msg("最新の権限を読み込みますか？"), msg("未保存の変更を破棄します。"), msg("読み込む"))) reset();
              }}
            >
              {msg("最新の設定を読み込む")}
            </Btn>
          </Bar>
        </Notice>
      )}
      <form
        inert={busy}
        onSubmit={async (e) => {
          e.preventDefault();
          if (invalid || !dirty) return;
          if (
            !(await confirm(
              msg("権限を更新しますか？"),
              msg("{0}\n{1}\n対象　{2}{3}", a.displayName, (granted.map((s) => scopeNames[s] || s).join(listSeparator()) || msg("許可なし")), (projects?.join(listSeparator()) || msg("すべてのプロジェクト")), (projects ? msg("\n制限対象のAPI権限は解除します。専用のMCP接続で使用してください。") : "")),
              msg("更新する"),
            ))
          )
            return;
          void run(
            async () => {
              await repo.updateAgent(a.agentId, {
                allowedScopes: granted,
                questProjects: projects || [],
                expectedUpdatedAt: version,
              });
              await refresh();
            },
            () => {
              reset();
              back();
            },
            msg("権限を更新しました"),
          );
        }}
      >
        <Permissions
          key={String(version)}
          scopes={scopes}
          set={(next) => patch({ scopes: next })}
          projects={projects}
          select={(next) => patch({ projects: next })}
        />
        <End
          dirty={dirty}
          disabled={invalid || !dirty}
          cancel={async () => {
            if (dirty && !(await confirm(msg("変更を破棄しますか？"), msg("現在の権限は変わりません。"), msg("破棄する")))) return;
            reset();
            back();
          }}
        >
          {msg("権限を更新")}
        </End>
      </form>
    </>
  );
}
function AgentDetail({ agent: a }: { agent: AgentRecord }) {
  const { route, prefs, quests, repo, run, refresh, updatePrefs, confirm, navigate, focus, port } = useFocus();
  const [tab, pick] = useState("overview");
  const { value: links } = useLoad(() => port.mcp.connections(), "links");
  const [score, rate] = useState(0),
    [text, write] = useState("");
  const connected = links?.filter((c) => c.authorized && c.agentIds.includes(a.agentId)) ?? [];
  const jobs = quests.filter((q) => work(q) && q.assignee?.type === "agent" && q.assignee.id === a.agentId);
  const meta = prefs.agents.find((m) => m.agentId === a.agentId);
  const lessons = prefs.lessons.filter((x) => x.agentId === a.agentId);
  const asleep = a.status === "disabled",
    archived = a.status === "archived",
    id = a.agentId;
  const toggle = async () => {
    if (
      !(await confirm(
        asleep ? msg("エージェントを再開しますか？") : msg("休眠にしますか？"),
        asleep
          ? msg("Questとエージェントの閲覧権限で再開します。接続と権限を確認してください。")
          : msg("担当履歴と実績を残して、このAIからの操作を停止します。"),
        asleep ? msg("再開する") : msg("休眠にする"),
      ))
    )
      return;
    void run(
      async () => {
        await repo.updateAgent(id, {
          status: asleep ? "active" : "disabled",
          ...(asleep ? { allowedScopes: read } : {}),
          expectedUpdatedAt: a.updatedAt,
        });
        await refresh();
      },
      undefined,
      asleep ? msg("再開しました") : msg("休眠にしました"),
    );
  };
  return (
    <>
      <div className="wPerson">
        <Avatar id={id} />
        <span className="fill">
          <h1 tabIndex={-1}>{a.displayName}</h1>
          <Hint>{[a.role, a.provider, meta?.model].filter(Boolean).join("　·　")}</Hint>
        </span>
        {!archived && (
          <Btn icon="Pencil" to="editAgent" arg={id}>
            {msg("編集")}
          </Btn>
        )}
      </div>
      {route.sub === "new" && !connected.length && (
        <Notice icon="CircleCheckBig">
          {msg("登録が完了しました。MCP 接続を設定すると、このエージェントに仕事を依頼できます。")}
        </Notice>
      )}
      <Tabs value={tab} onChange={pick} choices={[
        ["overview", msg("概要")], ["access", msg("接続と権限")],
        ["history", msg("実績")], ["experience", msg("経験")],
      ]} />
      {tab === "overview" && (
        <>
          <Group title={msg("現在の状態")}>
            <Line
              title={
                archived
                  ? msg("保管済み")
                  : asleep
                    ? msg("休眠中")
                    : !links
                      ? msg("接続を確認中")
                      : connected.length
                        ? msg("接続済み")
                        : msg("未接続")
              }
              detail={connected.map((c) => c.clientName).join(listSeparator()) || a.agentId}
              action={
                !archived && (
                  <Btn to="connections" arg={id} icon="Plug">
                    {msg("MCP 接続を設定")}
                  </Btn>
                )
              }
            />
            {a.instructions && <p className="wProse">{a.instructions}</p>}
            {!archived && !asleep && (
              <Bar>
                <Btn
                  icon="AtSign"
                  onClick={() => {
                    const c = focus.channels.find(
                      (x) => x.own && x.agents.includes(id) && x.status === "open" && !x.meeting,
                    );
                    if (c) navigate("chat", c.id, "mention:" + id);
                    else navigate("channels", id);
                  }}
                >
                  {msg("メンション")}
                </Btn>
                <Btn icon="ListPlus" to="editTask" arg={"assign:" + id}>
                  {msg("Questを割り当てる")}
                </Btn>
              </Bar>
            )}
          </Group>
          <Group title={msg("担当している仕事")}>
            {jobs
              .filter((q) => active(q) && !q.done)
              .map((q) => (
                <Line key={q.id} title={q.title} detail={status(q)} to="task" arg={q.id} />
              ))}
            {!jobs.some((q) => active(q) && !q.done) && <Hint>{msg("進行中の仕事はありません。")}</Hint>}
          </Group>
          {!archived && (
            <Group title={msg("参加状態")}>
              <Line
                title={asleep ? msg("再参加") : msg("休眠")}
                detail={msg("実績と担当履歴を保持します。")}
                action={<Btn onClick={() => void toggle()}>{asleep ? msg("再参加する") : msg("休眠にする")}</Btn>}
              />
            </Group>
          )}
        </>
      )}
      {tab === "access" && (
        <>
          <Group title={msg("接続")}>
            <Line title={connected.map((c) => c.clientName).join(listSeparator()) || msg("紐付けなし")} to="connections" arg={id} />
          </Group>
          <Group
            title={msg("許可されている操作")}
            desc={msg("対象　{0}", (a.questProjects?.join(listSeparator()) || msg("すべてのプロジェクト")))}
            action={
              !archived && (
                <Btn to="access" arg={id}>
                  {msg("権限を編集")}
                </Btn>
              )
            }
          >
            {a.allowedScopes?.map((s) => (
              <Line key={s} title={scopeNames[s] ?? s} detail={s} />
            ))}
          </Group>
        </>
      )}
      {tab === "history" && (
        <Group title={msg("実績")}>
          <Line title={msg("完了したQuest")} action={<Badge>{msg("{0}件", jobs.filter((q) => q.done).length)}</Badge>} />
          {jobs
            .filter((q) => q.done)
            .map((q) => (
              <Line key={q.id} title={q.title} detail={stamp(q.completedAt)} to="task" arg={q.id} />
            ))}
          {Array.from(new Set(lessons.filter((x) => x.score).map((x) => x.model))).map((m) => {
            const all = lessons.filter((x) => x.model === m && x.score);
            return (
              <Line
                key={m}
                title={m || msg("既定のモデル")}
                detail={msg("{0}件の評価", all.length)}
                action={<Badge>{rating(all.reduce((sum, x) => sum + x.score, 0) / all.length)} / 5</Badge>}
              />
            );
          })}
        </Group>
      )}
      {tab === "experience" && (
        <Group title={msg("評価と教訓")}>
          <Field label={msg("評価")}>
            <select value={score} onChange={(e) => rate(Number(e.target.value))}>
              <option value="0">{msg("教訓のみ")}</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} / 5
                </option>
              ))}
            </select>
          </Field>
          <Field label={msg("次回に活かしたいこと")}>
            <input maxLength={500} value={text} onChange={(e) => write(e.target.value)} />
          </Field>
          <Btn
            disabled={!text.trim()}
            onClick={() =>
              void run(
                () =>
                  updatePrefs({
                    lessons: [
                      {
                        agentId: id,
                        model: meta?.model || "",
                        score,
                        text: text.trim(),
                        createdAt: new Date().toISOString(),
                      },
                      ...prefs.lessons,
                    ],
                  }),
                () => write(""),
                msg("記録しました"),
              )
            }
          >
            {msg("記録する")}
          </Btn>
          {lessons.map((x) => (
            <Line
              key={x.createdAt}
              title={x.text}
              detail={[x.model, stamp(x.createdAt)].filter(Boolean).join("　")}
              action={x.score ? <Badge>{x.score} / 5</Badge> : null}
            />
          ))}
        </Group>
      )}
    </>
  );
}

function Directory() {
  const { runtime } = useFocus();
  const [query, setQuery] = useState(""),
    [filter, select] = useState("all");
  const {
    value: connections,
    error,
    reload,
  } = useLoad(() => runtime.agentConnectionPort.listAgentConnections().then(normalizeAgentConnections), "mcp");
  const filtered = runtime.agents.filter(
    (x) =>
      (filter === "all" ? x.status !== "archived" : x.status === filter) &&
      normalize(x.displayName + " " + x.role + " " + x.provider + " " + x.agentId).includes(normalize(query)),
  );
  return (
    <>
      <Title
        action={
          <Primary icon="Plus" to="register">
            {msg("登録する")}
          </Primary>
        }
      >
        {msg("エージェント")}
      </Title>
      <div className="directoryFinder">
        <Icon name="Search" />
        <input
          type="search"
          aria-label={msg("エージェントを検索")}
          placeholder={msg("名前や役割で検索")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <Tabs
        value={filter}
        onChange={select}
        choices={[
          ["all", msg("すべて")],
          ["active", msg("有効")],
          ["disabled", msg("休眠中")],
          ["archived", msg("保管済み")],
        ]}
      />
      {error && <Wait error={error} reload={reload} />}
      {filtered.map((a) => {
        const clients = connections?.filter(
          (c) =>
            c.authorized &&
            !c.revokedAt &&
            !c.linkRevokedAt &&
            (c.linkedAgentId === a.agentId || c.allowedAgentIds?.includes(a.agentId)),
        );
        return (
          <Line
            key={a.agentId}
            lead={<Avatar id={a.agentId} />}
            title={a.displayName}
            detail={[a.role, a.provider].filter(Boolean).join("　·　")}
            to="agent"
            arg={a.agentId}
            action={
              <Badge gold={!!clients?.length && a.status === "active"}>
                {a.status === "archived"
                  ? msg("保管済み")
                  : a.status === "disabled"
                    ? msg("休眠中")
                    : !clients
                      ? msg("確認中")
                      : clients.length
                        ? msg("接続済み")
                        : msg("未接続")}
              </Badge>
            }
          />
        );
      })}
      {!filtered.length && (
        <Empty
          icon="Bot"
          action={
            <Btn to="register" icon="UserRoundPlus">
              {msg("エージェントを登録")}
            </Btn>
          }
        >
          {query ? msg("該当するエージェントがいません。") : msg("ここに表示するエージェントはいません。")}
        </Empty>
      )}
      <Group title={msg("管理")}>
        <Destination to="connections" />
        <Destination to="autonomy" />
      </Group>
    </>
  );
}
function Connections() {
  const { port, runtime, repo, route, back, confirm, run, notice, failure, refresh } = useFocus();
  const {
    value: clients,
    reload,
    error,
  } = useLoad(() => repo.listAgentConnections().then(normalizeAgentConnections), "clients");
  const [change, set] = useState<string[]>();
  const client = clients?.find((c) => c.clientId === route.id);
  const ids =
    client && !client.linkRevokedAt
      ? [...new Set([client.linkedAgentId, ...(client.allowedAgentIds ?? [])].filter((s): s is string => !!s))]
      : [];
  const chosen = change ?? ids;
  const assigned = runtime.agents.filter((a) => chosen.includes(a.agentId));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(port.mcp.url);
      notice(msg("接続先をコピーしました"));
    } catch (e) {
      failure(e);
    }
  };
  if (route.page === "link" && client) {
    const blocked = chosen.length > 1 && assigned.some((a) => !!a.questProjects?.length);
    async function save() {
      if (
        blocked ||
        !client ||
        !(await confirm(
          msg("接続先の変更"),
          msg("{0}\n{1}\n変更後、記憶の共有許可を再確認してください。", client.clientName, (assigned.map((a) => a.displayName).join(listSeparator()) || msg("すべての紐付けを解除"))),
          msg("変更する"),
        ))
      )
        return;
      await run(
        async () => {
          if (chosen.length) await repo.linkAgentConnection(chosen[0]!, client.clientId, chosen);
          else if (ids.length) await repo.unlinkAgentConnection(ids[0]!, client.clientId);
          await refresh();
        },
        back,
        msg("接続の設定を更新しました"),
      );
    }
    return (
      <>
        <Title desc={client.clientName}>{msg("接続の管理")}</Title>
        <Group title={msg("利用するエージェント")}>
          {runtime.agents
            .filter((a) => a.status === "active" || ids.includes(a.agentId))
            .map((a) => (
              <Check
                key={a.agentId}
                checked={chosen.includes(a.agentId)}
                onChange={(v) => set(toggleId(chosen, a.agentId, v))}
                disabled={a.status !== "active" && !chosen.includes(a.agentId)}
                detail={a.agentId}
              >
                {a.displayName}
              </Check>
            ))}
        </Group>
        <Group
          title={msg("有効な操作")}
          desc={msg("接続とエージェントがともに許可した範囲です。チャンネルや記憶の共有には個別の許可も必要です。")}
        >
          {assigned.map((a) => (
            <Line
              key={a.agentId}
              title={a.displayName}
              to="access"
              arg={a.agentId}
              detail={
                !client.authorized || client.revokedAt || a.status !== "active"
                  ? msg("無効")
                  : blocked
                    ? msg("専用接続が必要です")
                    : grantedScopes(a.allowedScopes ?? [], !!a.questProjects?.length)
                        .filter((s) => client.scopes.includes(s))
                        .map((s) => scopeNames[s] || s)
                        .join(listSeparator()) || msg("許可なし")
              }
            />
          ))}
          <details>
            <summary>{msg("接続が許可したAPI")}</summary>
            {client.scopes.map(scope => (
              <Line key={scope} title={scope === "agents:write" ? msg("接続の管理") : scopeNames[scope] ?? scope}
                detail={scope === "agents:write" || scopeNames[scope] ? scope : ""} />
            ))}
          </details>
        </Group>
        {blocked && <Notice>{msg("プロジェクトを制限したAIには専用接続が必要です。1人だけ選んでください。")}</Notice>}
        <Bar>
          <Primary
            disabled={blocked || !change || !client.authorized || !!client.revokedAt}
            onClick={() => void save()}
          >
            {msg("保存する")}
          </Primary>
          <Ghost
            className="wGhost wDanger"
            onClick={async () => {
              if (
                !(await confirm(
                  msg("接続を解除しますか？"),
                  msg("{0} のアクセスを取り消します。再接続には認証が必要です。", client.clientName),
                  msg("解除する"),
                ))
              )
                return;
              void run(
                async () => {
                  await repo.revokeMcpConnection(client.clientId);
                  await refresh();
                },
                back,
                msg("接続を解除しました"),
              );
            }}
          >
            {msg("接続を解除")}
          </Ghost>
        </Bar>
      </>
    );
  }
  return (
    <>
      <Title
        desc={msg("AIクライアントで認証した後、利用するエージェントを紐付けます。")}
        action={<Tool icon="RefreshCw" label={msg("接続を再読み込み")} onClick={reload} />}
      >
        {msg("MCP 接続")}
      </Title>
      {route.id && (
        <Notice>{msg("対象　{0}", runtime.agents.find((a) => a.agentId === route.id)?.displayName || msg("エージェント"))}</Notice>
      )}
      <Group title={msg("接続済みのクライアント")}>
        {!clients ? (
          <Wait error={error} reload={reload} />
        ) : (
          clients
            .filter((c) => !c.revokedAt)
            .map((c) => (
              <Line
                key={c.clientId}
                icon="Plug"
                title={c.clientName}
                detail={
                  c.linkRevokedAt
                    ? msg("紐付けなし")
                    : runtime.agents
                        .filter((a) => c.allowedAgentIds?.includes(a.agentId) || c.linkedAgentId === a.agentId)
                        .map((a) => a.displayName)
                        .join(listSeparator()) || msg("紐付けなし")
                }
                action={<Badge>{c.authorized ? msg("認証済み") : msg("確認が必要")}</Badge>}
                to="link"
                arg={c.clientId}
              />
            ))
        )}
        {clients && !clients.some((c) => !c.revokedAt) && (
          <Empty icon="Plug">{msg("認証済みのクライアントはありません。")}</Empty>
        )}
      </Group>
      <Group title={msg("接続を追加")} desc={msg("CodexやClaudeなどのMCP設定で、次のURLをリモートサーバーとして追加してください。")}>
        <div className="wCopy">
          <input aria-label={msg("MCP 接続先")} value={port.mcp.url} readOnly onFocus={(e) => e.target.select()} />
          <Btn icon="Copy" onClick={() => void copy()}>
            {msg("コピー")}
          </Btn>
        </div>
        <Hint>
          {msg("チャットを使う接続では chat:read と chat:write をリクエストしてください。許可がない場合はクライアント側で再認証が必要です。")}
        </Hint>
        <Bar>
          <Btn onClick={reload} icon="RefreshCw">
            {msg("接続を確認")}
          </Btn>
          <Ghost to="register" icon="Plus">
            {msg("エージェントを登録")}
          </Ghost>
        </Bar>
      </Group>
    </>
  );
}
function Autonomy() {
  const { prefs, updatePrefs, run, focus, notice, back, confirm } = useFocus();
  const [draft, edit, reset, dirty] = useDraft("autonomy", () => ({ base: prefs.controls, value: prefs.controls }));
  const base = dirty ? draft.base : prefs.controls;
  const d = dirty ? draft.value : prefs.controls;
  const set = (value: Preferences["controls"]) => edit({ value, base });
  const changed =
    dirty &&
    Object.keys(base).some(
      (key) => key !== "paused" && base[key as keyof typeof base] !== prefs.controls[key as keyof typeof base],
    );
  return (
    <>
      <Title action={<Pause />} desc={msg("Guilduoで受け付けるAIの投稿を管理します。外部アプリの実行や請求は止まりません。")}>
        {msg("自律活動と予算")}
      </Title>
      <Group title={msg("直近24時間")}>
        <Line
          title={msg("AIの発言　{0} / {1}件", focus.usage.count, prefs.controls.daily)}
          detail={msg("予算の目安　{0} / {1}", yen(focus.usage.units), yen(prefs.controls.budget))}
          icon="ChartColumn"
        />
      </Group>
      {changed && (
        <Notice>
          {msg("別の画面で活動条件が更新されました。手元の入力は保存していません。")}
          <Bar>
            <Btn onClick={() => reset()}>{msg("最新の設定を読み込む")}</Btn>
            <Ghost
              onClick={async () => {
                if (
                  await confirm(
                    msg("入力した項目を引き継ぎますか？"),
                    msg("手元で編集した項目だけを最新の設定に重ねます。保存前に内容を確認できます。"),
                    msg("入力を引き継ぐ"),
                  )
                ) {
                  const next = { ...prefs.controls };
                  for (const key of Object.keys(d) as (keyof typeof d)[])
                    if (key !== "paused" && base[key] !== d[key]) Object.assign(next, { [key]: d[key] });
                  edit({ base: prefs.controls, value: next });
                }
              }}
            >
              {msg("入力を引き継ぐ")}
            </Ghost>
          </Bar>
        </Notice>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!changed)
            void run(
              () => updatePrefs({ controls: { ...d, paused: prefs.controls.paused } }),
              (p) => {
                reset({ base: p.controls, value: p.controls });
                notice(msg("活動条件を保存しました"));
              },
            );
        }}
      >
        <Group title={msg("活動時間")} desc={msg("開始と終了が同じ場合は、終日受け付けます。")}>
          <Pairs>
            {(["from", "until"] as const).map((k) => (
              <Field key={k} label={k === "from" ? msg("開始") : msg("終了")}>
                <input required type="time" value={d[k]} onChange={(e) => set({ ...d, [k]: e.target.value })} />
              </Field>
            ))}
          </Pairs>
          <Field label={msg("タイムゾーン")}>
            <select value={d.timezone} onChange={(e) => set({ ...d, timezone: e.target.value })}>
              {[
                ...new Set([
                  d.timezone,
                  "Asia/Tokyo",
                  Intl.DateTimeFormat().resolvedOptions().timeZone,
                  "UTC",
                  ...Intl.supportedValuesOf("timeZone"),
                ]),
              ].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
          <Field
            label={msg("待機中の方針")}
            hint={msg("参加するAIにMCPで伝える希望です。この設定では仕事の開始や利用料の発生を指示しません。")}
          >
            <select value={d.idle} onChange={(e) => set({ ...d, idle: e.target.value as typeof d.idle })}>
              <option value="wait">{msg("待機する")}</option>
              <option value="suggest">{msg("改善点を提案する")}</option>
              <option value="organize">{msg("教訓をまとめる")}</option>
              <option value="help">{msg("ほかの担当を手伝う")}</option>
            </select>
          </Field>
          <Check
            toggle
            checked={d.byMention}
            onChange={(byMention) => set({ ...d, byMention })}
            detail={msg("通常のチャンネルでは、メンションされたAIに1回だけ発言を許可します。会議は参加者と発言上限で管理します。")}
          >
            {msg("メンションされた時だけ応答")}
          </Check>
        </Group>
        <Group
          title={msg("発言と予算の上限")}
          desc={msg("見積単価を投稿ごとに加算し、直近24時間で上限を超える投稿を受け付けません。実際の利用料は接続先で確認してください。")}
        >
          <Pairs>
            {(
              [
                ["daily", msg("最大発言数（件）"), 1, 500],
                ["participants", msg("新しい会議のAI参加上限"), 1, 20],
                ["consecutive", msg("人の介入までの連続発言数"), 1, 32],
                ["budget", msg("見積予算（円）"), 0, 100000],
                ["unit", msg("1発言の見積単価（円）"), 1, 10000],
              ] as const
            ).map(([k, title, min, max]) => (
              <Field label={title} key={k}>
                <input
                  type="number"
                  required
                  min={min}
                  max={max}
                  value={d[k]}
                  onChange={(e) => set({ ...d, [k]: Number(e.target.value) })}
                />
              </Field>
            ))}
          </Pairs>
        </Group>
        <End
          dirty={dirty}
          disabled={changed || !dirty}
          cancel={async () => {
            if (dirty && !(await confirm(msg("変更を破棄しますか？"), msg("活動条件は変わりません。"), msg("破棄する")))) return;
            reset();
            back();
          }}
        >
          {msg("活動条件を保存")}
        </End>
      </form>
    </>
  );
}
type GuildInfo = {
  party: null | {
    name: string;
    ownerUid: string;
    maxMembers: number;
    members: { uid: string; displayName: string; role: string }[];
  };
};
function Guild() {
  const { repo, prefs, updatePrefs, run, runtime, confirm, refresh } = useFocus();
  const { value, error, reload } = useLoad(() => repo.request<GuildInfo>("/v1/party"), "party");
  const initialName = guildName(prefs.guild);
  const [name, setName] = useState(initialName),
    [leader, choose] = useState(prefs.leader),
    [code, setCode] = useState(""),
    [invite, show] = useState("");
  const team = value?.party,
    owner = team?.ownerUid === runtime.selfUid;
  const intros = useIntroduction();
  function mutate(path: string, body: Record<string, unknown>, message: string, method = "POST") {
    void run(
      async () => {
        await repo.request("/v1/party" + path, { method, body: JSON.stringify(body) });
        await refresh();
      },
      () => setCode(""),
      message,
    );
  }
  return (
    <>
      <Title>{msg("ギルドとメンバー")}</Title>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Changing the leader alone must not persist a translation as the guild name.
          void run(() => updatePrefs({ guild: name.trim() === initialName ? prefs.guild : name.trim(), leader }), undefined, msg("設定を保存しました"));
        }}
      >
        <Pairs>
          <Field label={msg("自分のギルド名")}>
            <input required value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={msg("リーダー")} hint={msg("役割を選んでもアクセス権は変わりません。")}>
            <select value={leader} onChange={(e) => choose(e.target.value)}>
              <option value="">{msg("自分")}</option>
              {runtime.agents
                .filter((a) => a.status === "active")
                .map((a) => (
                  <option key={a.agentId} value={a.agentId}>
                    {a.displayName}
                  </option>
                ))}
            </select>
          </Field>
        </Pairs>
        <End cancel={false} disabled={!name.trim()}>
          {msg("保存する")}
        </End>
      </form>
      <Group
        title={team?.name || msg("チーム")}
        action={
          team && (
            <Badge>{msg("{0} / {1}人", team.members.length, team.maxMembers)}</Badge>
          )
        }
        desc={msg("個人のQuestやメモは共有されません。チーム用に作成したチャンネルは参加者全員が閲覧できます。")}
      >
        {!value ? (
          <Wait error={error} reload={reload} />
        ) : !team ? (
          <>
            <Bar>
              <Btn icon="Users" onClick={() => mutate("", { name: name.trim() }, msg("チームを作成しました"))}>
                {msg("チームを作成")}
              </Btn>
            </Bar>
            <Field label={msg("届いた招待コード")}>
              <input value={code} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
            </Field>
            <Btn
              disabled={!code.trim()}
              onClick={() => mutate("/invites/accept", { token: code.trim() }, msg("チームに参加しました"))}
            >
              {msg("参加する")}
            </Btn>
          </>
        ) : (
          <>
            {team.members.map((m) => (
              <Line
                key={m.uid}
                title={m.displayName}
                detail={[
                  m.role === "owner" ? msg("オーナー") : msg("メンバー"),
                  intros.value?.shared.find((s) => s.uid === m.uid)?.body,
                ]
                  .filter(Boolean)
                  .join("　·　")}
                icon="UserRound"
                action={
                  owner &&
                  m.uid !== runtime.selfUid && (
                    <Ghost
                      onClick={async () => {
                        if (
                          await confirm(
                            msg("チームから外しますか？"),
                            msg("{0} は共有チャンネルを利用できなくなります。", m.displayName),
                            msg("外す"),
                          )
                        )
                          mutate("/members/" + encodeURIComponent(m.uid), {}, msg("メンバーを外しました"), "DELETE");
                      }}
                    >
                      {msg("外す")}
                    </Ghost>
                  )
                }
              />
            ))}
            <Bar>
              {owner && (
                <Btn
                  icon="UserPlus"
                  disabled={team.members.length >= team.maxMembers}
                  onClick={async () => {
                    if (
                      await confirm(
                        msg("招待コードを作成しますか？"),
                        msg("コードを受け取った人はチームに参加し、共有チャンネルの過去の投稿も閲覧できます。コードは7日間有効です。"),
                        msg("作成する"),
                      )
                    )
                      void run(
                        () => repo.request<{ token: string }>("/v1/party/invites", { method: "POST", body: "{}" }),
                        (v) => show(v.token),
                      );
                  }}
                >
                  {msg("招待コードを作成")}
                </Btn>
              )}
              <Ghost
                onClick={async () => {
                  if (
                    await confirm(
                      msg("チームから退出しますか？"),
                      msg("共有チャンネルへのアクセスや管理者が変わります。"),
                      msg("退出する"),
                    )
                  )
                    mutate("/leave", {}, msg("退出しました"));
                }}
              >
                {msg("退出")}
              </Ghost>
            </Bar>
            {invite && (
              <>
                <Field label={msg("招待コード")} hint={msg("参加を許可する相手だけに渡してください。")}>
                  <input readOnly value={invite} onFocus={(e) => e.target.select()} />
                </Field>
                <Ghost onClick={() => show("")}>{msg("コードを隠す")}</Ghost>
              </>
            )}
          </>
        )}
      </Group>
      <Group title={msg("チームの設定")}>
        <Destination to="privacy" detail={msg("自己紹介の共有範囲を確認")} />
        <Destination to="agents" />
        <Destination to="channels" />
        <Destination to="setup" />
        <Destination to="astra" />
      </Group>
    </>
  );
}
function Setup() {
  const { focus, request, run, refresh, navigate, route, confirm, prefs, drafts, notice, busy } = useFocus();
  const templates = route.page === "templates";
  const labels: Record<string, string> = {
    solo: msg("個人開発"), creative: msg("制作チーム"), research: msg("研究"), community: msg("コミュニティ"),
  };
  const presets: Record<string, string[]> = {
    solo: [msg("全体"), msg("開発"), msg("レビュー")],
    creative: [msg("全体"), msg("デザイン"), msg("アイデア"), msg("制作進行")],
    research: [msg("全体"), msg("調査"), msg("仮説"), msg("実験記録")],
    community: [msg("お知らせ"), msg("雑談"), msg("アイデア"), msg("相談")],
  };
  const [plan, choose] = useState("solo"),
    [names, pick] = useState<string[]>(presets.solo!),
    [custom, compose] = useState<string[]>([]);
  const [newName, rename] = useState(""),
    [goal, describe] = useState(""),
    [cap, budget] = useState(String(prefs.controls.budget));
  const [problem, fail] = useState(""),
    [complete, done] = useState<string[]>(),
    [suggestion, offer] = useState("");
  const [version] = useState(focus.version),
    token = useRef<{ hash: string; id: string } | undefined>(undefined);
  const existing = focus.channels
    .filter((c) => c.own && !c.meeting && c.status === "open")
    .map((c) => normalize(c.name));
  const list = custom.length ? custom : (presets[plan] ?? []);
  const add = names.filter((n) => !existing.includes(normalize(n)));
  const change = (k: string) => {
    choose(k);
    pick(presets[k] || []);
    compose([]);
    fail("");
  };
  async function read(file?: File) {
    if (!file) return;
    try {
      if (!file.size || file.size > 16000) throw Error();
      const data = JSON.parse(await file.text()) as { version: number; channels: unknown[] };
      if (
        data.version !== 1 ||
        !Array.isArray(data.channels) ||
        !data.channels.length ||
        data.channels.length > 16 ||
        data.channels.some(
          (n) =>
            typeof n !== "string" ||
            !n.trim() ||
            n.length > 60 ||
            /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(n),
        )
      )
        throw Error();
      const values = (data.channels as string[]).map((s) => s.trim());
      if (new Set(values.map(normalize)).size !== values.length) throw Error();
      choose("custom");
      compose(values);
      pick(values);
      fail("");
    } catch {
      fail(msg("1〜16件のチャンネルを含む、Guilduoの構成JSONを選択してください。"));
    }
  }
  function suggest() {
    const text = normalize(goal);
    const category = /研究|調査|論文|実験|调研|调查|论文|实验|實驗|연구|조사|논문|실험|research|investiga|pesquisa|recherche|forschung|experiment|étude|исследован|эксперимент/.test(text)
      ? "research"
      : /動画|映像|制作|デザイン|イラスト|视频|影片|製作|设计|設計|영상|제작|디자인|일러스트|v[ií]d[eé]o|design|diseño|illustr|ilustr|creative|créati|дизайн|видео|иллюстр/.test(text)
        ? "creative"
        : /コミュニティ|交流|雑談|社区|社群|闲聊|커뮤니티|교류|잡담|community|comunidad|comunidade|communauté|gemeinschaft|сообществ/.test(text)
          ? "community"
          : "solo";
    if (!text) return;
    change(category);
    offer(msg("{0}の構成を選びました。作成前に名前と件数を調整できます。", labels[category]));
  }
  async function apply() {
    if (!add.length || busy) return;
    const next = !templates && Number(cap) !== prefs.controls.budget ? Number(cap) : undefined;
    if (
      !(await confirm(
        msg("この構成を適用しますか？"),
        msg("{0}\n\n最初はあなただけが閲覧できます。{1}", add.map((n) => "# " + n).join("\n"), (next !== undefined ? msg("\nAI投稿の見積予算を直近24時間で{0}に変更します。", yen(next)) : "")),
        msg("適用する"),
      ))
    )
      return;
    const content = { version, names: add, budget: next };
    const hash = JSON.stringify(content);
    if (token.current?.hash !== hash) token.current = { hash, id: crypto.randomUUID() };
    const requestId = token.current.id;
    void run(
      async () => {
        await request("/setup", { ...content, requestId });
        await refresh(false);
      },
      () => done(add),
      msg("構成を保存しました"),
    );
  }
  if (complete)
    return (
      <>
        <Title>{msg("ギルドの準備ができました")}</Title>
        <Group title={msg("作成したチャンネル")}>
          {focus.channels
            .filter((c) => c.own && !c.meeting && complete.includes(c.name))
            .map((c) => (
              <Line title={c.name} key={c.id} icon="Hash" detail={msg("本人のみ")} to="chat" arg={c.id} />
            ))}
        </Group>
        <Group title={msg("次に進む")}>
          <Line
            title={msg("最初のQuestを作成")}
            icon="ListPlus"
            detail={goal}
            onClick={() => {
              if (goal.trim())
                drafts.set("quest-source:setup", {
                  title: goal.trim().slice(0, 80),
                  content: goal.trim(),
                  post: "",
                  channel: "",
                });
              navigate("editTask", goal.trim() ? "setup" : undefined);
            }}
          />
          <Destination to="register" />
          <Destination to="channels" />
          <Destination to="autonomy" />
          <Destination to="notifications" detail={msg("必要なら朝のまとめをオンにできます。")} />
        </Group>
      </>
    );
  return (
    <>
      <Title desc={msg("作成時の閲覧者はあなただけです。参加するAIは後から選べます。")}>
        {templates ? msg("テンプレート") : msg("初期セットアップ")}
      </Title>
      {!templates && (
        <Group
          title={msg("何に取り組みますか？")}
          desc={msg("目的に近い構成をキーワードから選びます。入力内容は外部に送信しません。")}
        >
          <Field label={msg("目的（任意）")}>
            <input
              maxLength={160}
              placeholder={msg("例　新しいサービスを開発したい")}
              value={goal}
              onChange={(e) => describe(e.target.value)}
            />
          </Field>
          <Bar>
            <Btn icon="WandSparkles" disabled={!goal.trim()} onClick={suggest}>
              {msg("構成案を見る")}
            </Btn>
          </Bar>
          {suggestion && <Hint>{suggestion}</Hint>}
        </Group>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <Tabs value={plan} onChange={change} choices={Object.entries(labels)} />
        <Group title={plan === "custom" ? msg("読み込んだチャンネル") : msg("チャンネル")}>
          {list.map((n) => {
            const used = existing.includes(normalize(n));
            return (
              <Check
                key={n}
                checked={names.includes(n) || used}
                disabled={used}
                onChange={(v) => pick(toggleId(names, n, v))}
              >
                {n}
                {used ? msg("（作成済み）") : ""}
              </Check>
            );
          })}
          <div className="wCopy">
            <input
              aria-label={msg("追加するチャンネル名")}
              placeholder={msg("チャンネル名")}
              value={newName}
              maxLength={60}
              onChange={(e) => rename(e.target.value)}
            />
            <Btn
              icon="Plus"
              disabled={!newName.trim() || list.length >= 16 || list.some((n) => normalize(n) === normalize(newName))}
              onClick={() => {
                const n = newName.trim();
                compose([...list, n]);
                pick([...names, n]);
                rename("");
              }}
            >
              {msg("追加")}
            </Btn>
          </div>
        </Group>
        {!templates && (
          <Field
            label={msg("AI投稿の見積予算（円／24時間）")}
            hint={msg("実際の請求額は接続先で管理します。ここでAIを起動することはありません。")}
          >
            <input type="number" min={0} max={100000} value={cap} required onChange={(e) => budget(e.target.value)} />
          </Field>
        )}
        {problem && (
          <p className="wError" role="alert">
            {problem}
          </p>
        )}
        <details>
          <summary>{msg("構成の共有と読み込み")}</summary>
          <Hint>
            {msg("選んだチャンネル名だけを書き出します。公開前に固有名詞などを確認してください。読み込み後も適用前に内容を編集できます。")}
          </Hint>
          <Btn
            disabled={!names.length}
            icon="Download"
            onClick={() => download("guilduo-channels.json", JSON.stringify({ version: 1, channels: names }, null, 2))}
          >
            {msg("構成を書き出す")}
          </Btn>
          <Field label={msg("構成を読み込む")}>
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                void read(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </Field>
        </details>
        <End disabled={!add.length || version !== focus.version}>{msg("選んだ{0}件を作成", add.length)}</End>
        {version !== focus.version && <Notice>{msg("設定が更新されました。画面を開き直してから適用してください。")}</Notice>}
      </form>
      <Group title={msg("次の設定")}>
        <Destination to="register" />
        <Destination to="autonomy" />
        {!templates && <Destination to="templates" />}
        <Destination to="newProject" />
      </Group>
    </>
  );
}
export function Team() {
  const { route, runtime } = useFocus();
  const a = runtime.agents.find((x) => x.agentId === route.id);
  switch (route.page) {
    case "register":
      return <Form />;
    case "agent":
    case "editAgent":
    case "access":
      return !a ? (
        <Empty action={<Btn to="agents">{msg("一覧へ")}</Btn>}>{msg("エージェントを選んでください。")}</Empty>
      ) : route.page === "agent" ? (
        <AgentDetail agent={a} />
      ) : route.page === "access" ? (
        <Access agent={a} />
      ) : (
        <Form a={a} />
      );
    case "link":
    case "connections":
      return <Connections />;
    case "autonomy":
      return <Autonomy />;
    case "guild":
      return <Guild />;
    case "setup":
    case "templates":
      return <Setup />;
    default:
      return <Directory />;
  }
}
