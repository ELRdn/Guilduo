import { introductionInput, type Introduction, type IntroductionState } from "../../shared/focus.ts";
import { focusMemory } from "./focus-memory.ts";
import { DomainError, assertScope } from "../../server/questforge-domain.ts";
import {
  defaultPreferences,
  preferences,
  preferencesInput,
  channelInput,
  changeInput,
  searchInput,
  readInput,
  postInput,
  reactInput,
  mentionInput,
  removeFileInput,
  memoryRefInput,
  setupInput,
  fileLimit,
  type Channel,
  type ChannelInput,
  type ChangeInput,
  type FocusSnapshot,
  type Meeting,
  type Post,
  type Preferences,
  type PostInput,
  type ReadInput,
  type ReactInput,
  type FilePayload,
  type PostReceipt,
} from "../../shared/focus.ts";
import { sha256, type AuthIdentity } from "./security.ts";
import type { AgentRecord, AgentConnectionRecord } from "./agent-store.ts";
import type { D1DatabaseLike, D1StatementLike, JsonRecord, WorkerEnv } from "./worker-types.ts";

type Identity = AuthIdentity & { agent?: AgentRecord; agentConnection?: AgentConnectionRecord | null };
type DB = D1DatabaseLike;
type Room = Omit<Channel, "agents" | "meeting" | "own" | "shared"> & {
  owner: string;
  party: string | null;
  agents: string;
  meeting: string | null;
};
type Account = { preferences: Preferences; version: number };
type Actor = { uid: string; id: string; agent: string; label: string; clientId: string };
const fail = (status: number, code: string, message: string): never => {
  throw new DomainError(status, code, message);
};
const invalid = (message = "Check the input fields."): never => fail(400, "invalid_focus_input", message);
const conflict = (): never => fail(409, "focus_changed", "The workspace changed. Reload before writing.");
const missing = (): never => fail(404, "channel_unavailable", "Channel or message unavailable.");
const all = async <T>(statement: D1StatementLike): Promise<T[]> => (await statement.all<T>()).results ?? [];
const now = () => new Date().toISOString();
const since = () => new Date(Date.now() - 86400000).toISOString();
const columns =
  "c.id,c.owner,c.party,c.name,c.topic,c.agents,c.meeting,c.status,c.version,c.created_at AS createdAt,c.updated_at AS updatedAt";
const audit = (db: DB, uid: string, action: string, target: string, at: string) =>
  db
    .prepare("INSERT INTO focus_audit(uid,action,target,at) SELECT ?,?,?,? WHERE changes()=1")
    .bind(uid, action, target, at);

function parse<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
): T {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : invalid();
}
function database(env: WorkerEnv): DB {
  return env.QUESTFORGE_DB ?? fail(503, "focus_storage_unavailable", "Workspace storage is not configured.");
}
async function member(db: DB, identity: Identity, write = false): Promise<Actor> {
  const uid = identity.uid;
  assertScope(identity.scopes, "chat:read");
  if (write) assertScope(identity.scopes, "chat:write");
  if (identity.authType === "oauth") {
    const a = identity.agent,
      link = identity.agentConnection;
    if (
      !a ||
      !link ||
      !identity.clientId ||
      link.revokedAt ||
      a.uid !== uid ||
      link.uid !== uid ||
      link.clientId !== identity.clientId ||
      a.status !== "active" ||
      !(link.allowedAgentIds?.length ? link.allowedAgentIds : [link.agentId]).includes(a.agentId)
    ) {
      return fail(403, "chat_membership_required", "An active, explicitly linked agent is required.");
    }
    return { uid, agent: a.agentId, id: "agent:" + a.agentId, label: a.displayName, clientId: identity.clientId };
  }
  const profile = await db
    .prepare("SELECT display_name AS name FROM social_profiles WHERE uid=?")
    .bind(uid)
    .first<{ name: string }>();
  return { uid, id: "human:" + uid, agent: "", label: profile?.name || "メンバー", clientId: "" };
}

// Include this predicate in the final D1 statement, not just in an earlier UI read.
// The owner and guest must still share this exact Party. An agent always belongs
// to its own owner's workspace, never to another Party member's agent registry.
function visibility(actor: Actor, write = false): { sql: string; args: string[] } {
  if (!actor.agent)
    return {
      sql: "(c.owner=? OR (c.party IS NOT NULL AND EXISTS (SELECT 1 FROM party_members p JOIN party_members o ON o.party_id=p.party_id WHERE p.party_id=c.party AND p.uid=? AND o.uid=c.owner)))",
      args: [actor.uid, actor.uid],
    };
  return {
    sql: `c.owner=? AND EXISTS (SELECT 1 FROM json_each(c.agents) WHERE value=?)
      AND EXISTS (SELECT 1 FROM agent_registry_agents a JOIN agent_registry_connections l ON l.uid=a.uid
      WHERE a.uid=c.owner AND a.agent_id=? AND a.status='active' AND l.client_id=? AND l.revoked_at IS NULL
      AND (l.agent_id=a.agent_id OR EXISTS(SELECT 1 FROM json_each(l.allowed_agent_ids) WHERE value=a.agent_id))
      AND EXISTS(SELECT 1 FROM json_each(a.allowed_scopes) WHERE value='chat:read')
      AND EXISTS(SELECT 1 FROM json_each(l.scopes) WHERE value='chat:read')
      ${write ? "AND EXISTS(SELECT 1 FROM json_each(a.allowed_scopes) WHERE value='chat:write') AND EXISTS(SELECT 1 FROM json_each(l.scopes) WHERE value='chat:write')" : ""})`,
    args: [actor.uid, actor.agent, actor.agent, actor.clientId],
  };
}
async function account(db: DB, uid: string): Promise<Account> {
  const row = await db
    .prepare("SELECT version,data FROM focus_preferences WHERE uid=?")
    .bind(uid)
    .first<{ version: number; data: string }>();
  if (!row) return { preferences: defaultPreferences(), version: 0 };
  return { preferences: preferences.parse(JSON.parse(row.data)), version: row.version };
}
function checkPreferences(p: Preferences) {
  try {
    for (const timeZone of [p.controls.timezone, p.alerts.timezone])
      new Intl.DateTimeFormat("ja", { timeZone }).format();
  } catch {
    invalid("Invalid timezone.");
  }
  const reports = new Map(p.agents.map((a) => [a.agentId, a.mentor]));
  if (
    reports.size !== p.agents.length ||
    new Set(p.projects.map((n) => n.normalize("NFKC").toLowerCase())).size !== p.projects.length
  )
    invalid();
  for (const start of reports.keys()) {
    const seen = new Set<string>();
    for (let id = start; id; id = reports.get(id) ?? "") {
      if (seen.has(id)) invalid("A reporting line cannot contain a cycle.");
      seen.add(id);
    }
  }
}
async function save(db: DB, uid: string, input: unknown): Promise<Account> {
  const { preferences: p, version } = parse(preferencesInput, input);
  checkPreferences(p);
  const data = JSON.stringify(p),
    at = now();
  if (new TextEncoder().encode(data).length > 192000)
    fail(413, "preferences_too_large", "Reduce saved items or lessons.");
  const statement =
    version === 0
      ? db
          .prepare(
            "INSERT INTO focus_preferences(uid,version,data,changed_at) VALUES(?,1,?,?) ON CONFLICT(uid) DO NOTHING",
          )
          .bind(uid, data, at)
      : db
          .prepare("UPDATE focus_preferences SET data=?,changed_at=?,version=version+1 WHERE uid=? AND version=?")
          .bind(data, at, uid, version);
  const steps = [statement, audit(db, uid, "preferences", "", at)];
  if (p.controls.paused) {
    // Stop the meeting clocks in the same D1 batch. Lifting the global pause
    // must never restart a meeting the owner has already interrupted.
    steps.push(
      db
        .prepare(
          `UPDATE focus_channels SET status='paused',version=version+1,updated_at=?,
      meeting=json_set(meeting,'$.remaining',max(0,json_extract(meeting,'$.remaining')-
        max(0,round((julianday(?)-julianday(json_extract(meeting,'$.since')))*86400000))),'$.since',?)
      WHERE changes()=1 AND owner=? AND meeting IS NOT NULL AND status='open'`,
        )
        .bind(at, at, at, uid),
    );
  }
  const [result] = await db.batch(steps);
  if (result?.meta?.changes !== 1) conflict();
  return { preferences: p, version: version + 1 };
}
async function setup(db: DB, uid: string, input: JsonRecord) {
  const x = parse(setupInput, input);
  if (new Set(x.names.map((s) => s.normalize("NFKC").toLowerCase())).size !== x.names.length)
    invalid("Use distinct names.");
  const a = await account(db, uid),
    digest = await sha256(JSON.stringify(x));
  const receipt = () =>
    db
      .prepare("SELECT digest FROM focus_setup_receipts WHERE uid=? AND request_id=?")
      .bind(uid, x.requestId)
      .first<{ digest: string }>();
  const at = now(),
    token = crypto.randomUUID(),
    names = JSON.stringify(x.names);
  const guard = "EXISTS(SELECT 1 FROM focus_setup_receipts WHERE uid=? AND request_id=? AND token=?)";
  const keys = [uid, x.requestId, token];
  const claim = db
    .prepare(
      `INSERT OR IGNORE INTO focus_setup_receipts(uid,request_id,digest,token)
    SELECT ?,?,?,? WHERE coalesce((SELECT version FROM focus_preferences WHERE uid=?),0)=?
    AND (SELECT count(*) FROM focus_channels WHERE owner=?)+?<=200
    AND NOT EXISTS(SELECT 1 FROM focus_channels WHERE owner=? AND status!='closed' AND meeting IS NULL
      AND name COLLATE NOCASE IN (SELECT value FROM json_each(?)))`,
    )
    .bind(uid, x.requestId, digest, token, uid, x.version, uid, x.names.length, uid, names);
  const statements = [claim];
  const channels = JSON.stringify(x.names.map((name) => ({ name, id: crypto.randomUUID() })));
  statements.push(
    db
      .prepare(
        `INSERT INTO focus_channels(id,owner,name,topic,agents,status,version,created_at,updated_at)
    SELECT json_extract(value,'$.id'),?,json_extract(value,'$.name'),'','[]','open',1,?,? FROM json_each(?) WHERE ${guard}`,
      )
      .bind(uid, at, at, channels, ...keys),
  );
  if (x.budget !== undefined && x.version === a.version) {
    a.preferences.controls.budget = x.budget;
    statements.push(
      db
        .prepare(
          `INSERT INTO focus_preferences(uid,version,data,changed_at)
      SELECT ?,1,?,? WHERE ${guard} ON CONFLICT(uid) DO UPDATE SET version=version+1,data=excluded.data,changed_at=excluded.changed_at`,
        )
        .bind(uid, JSON.stringify(a.preferences), at, ...keys),
    );
  }
  statements.push(
    db
      .prepare(`INSERT INTO focus_audit(uid,action,target,at) SELECT ?,'workspace.setup',?,? WHERE ${guard}`)
      .bind(uid, x.requestId, at, ...keys),
  );
  if (x.version !== a.version) {
    if ((await receipt())?.digest === digest) return { replayed: true };
    return conflict();
  }
  const [result] = await db.batch(statements);
  if (!result.meta?.changes && (await receipt())?.digest !== digest) return conflict();
  return { replayed: !result.meta?.changes };
}
function expose(row: Room, actor: Actor): Channel {
  return {
    id: row.id,
    own: !actor.agent && row.owner === actor.uid,
    shared: !!row.party,
    name: row.name,
    topic: row.topic,
    agents: JSON.parse(row.agents),
    meeting: row.meeting ? JSON.parse(row.meeting) : null,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
async function requireRoom(db: DB, actor: Actor, id: string): Promise<Room> {
  const view = visibility(actor);
  return (
    (await db
      .prepare(`SELECT ${columns} FROM focus_channels c WHERE c.id=? AND ${view.sql}`)
      .bind(id, ...view.args)
      .first<Room>()) ?? missing()
  );
}
async function rooms(db: DB, actor: Actor): Promise<Channel[]> {
  const v = visibility(actor);
  const list = await all<Room>(
    db
      .prepare(`SELECT ${columns} FROM focus_channels c WHERE ${v.sql} ORDER BY c.created_at DESC LIMIT 300`)
      .bind(...v.args),
  );
  if (actor.agent || !list.some((r) => r.party)) return list.map((r) => expose(r, actor));
  // Public handles only. A previous party's directory is not available to an owner who left it.
  const team = await all<{ party: string; uid: string; handle: string; name: string }>(
    db
      .prepare(
        `
    SELECT m.party_id AS party,p.uid,p.handle,p.display_name AS name FROM party_members me
    JOIN party_members m ON m.party_id=me.party_id JOIN social_profiles p ON p.uid=m.uid
    WHERE me.uid=? ORDER BY m.joined_at,p.handle`,
      )
      .bind(actor.uid),
  );
  return list.map((r) => {
    const channel = expose(r, actor);
    if (r.party && team.some((t) => t.party === r.party && t.uid === r.owner)) {
      channel.members = team
        .filter((t) => t.party === r.party)
        .map((t) => ({ handle: t.handle, name: t.name, self: t.uid === actor.uid, owner: t.uid === r.owner }));
    }
    return channel;
  });
}
async function checkAgents(db: DB, uid: string, ids: string[]) {
  if (!ids.length) return;
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM agent_registry_agents WHERE uid=? AND status='active' AND agent_id IN (SELECT value FROM json_each(?))",
    )
    .bind(uid, JSON.stringify(ids))
    .first<{ n: number }>();
  if (row?.n !== ids.length) invalid("Check for inactive or duplicate agents.");
}
async function createChannel(db: DB, actor: Actor, x: ChannelInput) {
  await checkAgents(db, actor.uid, x.agents);
  if (x.meeting && !x.agents.includes(x.meeting.chair)) invalid("Choose a meeting chair from the participants.");
  const limits = x.meeting ? await account(db, actor.uid) : null;
  if (limits && x.agents.length > limits.preferences.controls.participants)
    invalid("Check the meeting participant limit.");
  const team = x.shared
    ? await db
        .prepare("SELECT party_id AS id FROM party_members WHERE uid=? AND role='owner'")
        .bind(actor.uid)
        .first<{ id: string }>()
    : null;
  if (x.shared && !team) fail(403, "guild_owner_required", "Only the current guild owner can create a shared channel.");
  const at = now(),
    id = x.requestId;
  const meeting = x.meeting
    ? JSON.stringify({ ...x.meeting, remaining: x.meeting.minutes * 60000, since: at, minutesText: "" })
    : null;
  const [result] = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO focus_channels(id,owner,party,name,topic,agents,meeting,status,version,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,1,?,? WHERE (SELECT COUNT(*) FROM focus_channels WHERE owner=?)<200
    AND (?=0 OR EXISTS(SELECT 1 FROM party_members WHERE uid=? AND party_id=? AND role='owner'))
    AND (?=0 OR coalesce((SELECT version FROM focus_preferences WHERE uid=?),0)=?)`,
      )
      .bind(
        id,
        actor.uid,
        team?.id ?? null,
        x.name,
        x.topic,
        JSON.stringify(x.agents),
        meeting,
        limits?.preferences.controls.paused ? "paused" : "open",
        at,
        at,
        actor.uid,
        x.shared ? 1 : 0,
        actor.uid,
        team?.id ?? null,
        limits ? 1 : 0,
        actor.uid,
        limits?.version ?? 0,
      ),
    audit(db, actor.uid, x.meeting ? "meeting.created" : "channel.created", id, at),
  ]);
  if (result?.meta?.changes !== 1) {
    const prior = await db
      .prepare(`SELECT ${columns} FROM focus_channels c WHERE c.owner=? AND c.id=?`)
      .bind(actor.uid, id)
      .first<Room>();
    const prev = prior?.meeting ? (JSON.parse(prior.meeting) as Meeting) : null;
    if (
      !prior ||
      prior.name !== x.name ||
      prior.topic !== x.topic ||
      prior.agents !== JSON.stringify(x.agents) ||
      !!prior.party !== x.shared ||
      !!x.meeting !== !!prev ||
      (x.meeting && Object.entries(x.meeting).some(([k, v]) => prev?.[k as keyof Meeting] !== v))
    ) {
      fail(409, "channel_duplicate", "Channel name or ID already used, or channel limit reached.");
    }
  }
  return { channel: expose(await requireRoom(db, actor, id), actor) };
}
export function remaining(m: Meeting, status: Channel["status"], at = Date.now()) {
  return Math.max(0, m.remaining - (status === "open" ? Math.max(0, at - Date.parse(m.since)) : 0));
}
async function updateChannel(db: DB, actor: Actor, x: ChangeInput) {
  const row = await requireRoom(db, actor, x.channel);
  if (row.owner !== actor.uid) return missing();
  if (x.version !== row.version) conflict();
  const { meeting } = expose(row, actor),
    at = now(),
    status = x.status ?? row.status;
  if (x.agents) await checkAgents(db, actor.uid, x.agents);
  if (meeting) {
    if (x.agents || x.name !== undefined || x.topic !== undefined || (row.status === "closed" && status !== "closed"))
      invalid();
    meeting.remaining = remaining(meeting, row.status, Date.parse(at));
    if (status === "open" && !meeting.remaining) fail(409, "meeting_ended", "This meeting has ended.");
    meeting.since = at;
    if (x.minutesText !== undefined) meeting.minutesText = x.minutesText;
  } else if (status === "paused" || x.minutesText !== undefined) invalid();
  const limits = meeting && status === "open" ? await account(db, actor.uid) : null;
  if (limits?.preferences.controls.paused) fail(409, "agent_paused", "Resume chat activity first.");
  const names = x.agents ? JSON.stringify(x.agents) : row.agents;
  const [result] = await db.batch([
    db
      .prepare(
        `UPDATE OR IGNORE focus_channels SET name=?,topic=?,agents=?,meeting=?,status=?,version=version+1,updated_at=?
    WHERE id=? AND owner=? AND version=? AND (?=0 OR coalesce((SELECT version FROM focus_preferences WHERE uid=?),0)=?)`,
      )
      .bind(
        x.name ?? row.name,
        x.topic ?? row.topic,
        names,
        meeting ? JSON.stringify(meeting) : null,
        status,
        at,
        row.id,
        actor.uid,
        row.version,
        limits ? 1 : 0,
        actor.uid,
        limits?.version ?? 0,
      ),
    audit(db, actor.uid, meeting ? "meeting." + status : "channel." + status, row.id, at),
  ]);
  if (result?.meta?.changes !== 1) conflict();
  return { channel: expose(await requireRoom(db, actor, row.id), actor) };
}

type MessageRow = Omit<Post, "mentions" | "reactions" | "file"> & {
  mentions: string;
  directed: number;
  readAt: string | null;
  reacts: string;
  filename: string | null;
  type: string;
  bytes: number;
};
async function messages(
  db: DB,
  actor: Actor,
  x?: Partial<ReadInput> & { filter?: "threads" | "mentions" | "unread" },
  limit = x ? 50 : 8,
): Promise<import("../../shared/focus.ts").Messages> {
  let channelVersion: number | undefined;
  if (x?.roots && (x.parent || x.message)) invalid();
  if (x && x.before !== undefined && x.after !== undefined) invalid();
  const v = visibility(actor);
  const filters = [v.sql],
    params: (string | number)[] = [actor.id, actor.agent ? "" : actor.uid, ...v.args];
  if (x) {
    if (x.channel) {
      channelVersion = (await requireRoom(db, actor, x.channel)).version;
      filters.push("m.channel=?");
      params.push(x.channel);
    }
    if (x.before !== undefined) {
      filters.push("m.seq<?");
      params.push(x.before);
    }
    if (x.after !== undefined) {
      filters.push("m.seq>?");
      params.push(x.after);
    }
    if (x.parent) {
      filters.push("m.parent=?");
      params.push(x.parent);
    }
    if (x.message) {
      filters.push("m.id=?");
      params.push(x.message);
    }
    if (x.query) {
      filters.push("instr(lower(m.content),lower(?))>0");
      params.push(x.query);
    }
    if (x.files) filters.push("f.message IS NOT NULL");
    if (x.roots) filters.push("m.parent IS NULL");
    if (x.filter === "threads")
      filters.push("m.parent IS NULL AND EXISTS (SELECT 1 FROM focus_messages replies WHERE replies.parent=m.id)");
    if (x.filter === "mentions" || x.filter === "unread") filters.push("n.message IS NOT NULL");
    if (x.filter === "unread") filters.push("n.seen_at IS NULL");
  }
  const rows = await all<MessageRow>(
    db
      .prepare(
        `SELECT m.seq,m.id,m.channel,m.parent,m.author,m.label,m.content,m.mentions,m.sent_at AS sentAt,
    (n.message IS NOT NULL) AS directed,n.seen_at AS readAt,
    f.filename,f.type,f.bytes,(SELECT count(*) FROM focus_messages r WHERE r.parent=m.id) AS replies,
    (SELECT json_group_array(json_object('emoji',emoji,'count',amount,'mine',mine)) FROM
      (SELECT emoji,COUNT(*) AS amount,MAX(actor=?) AS mine FROM focus_reactions WHERE message=m.id GROUP BY emoji ORDER BY emoji)) AS reacts
    FROM focus_messages m JOIN focus_channels c ON c.id=m.channel LEFT JOIN focus_files f ON f.message=m.id
    LEFT JOIN focus_mentions n ON n.uid=? AND n.message=m.id
    WHERE ${filters.join(" AND ")} ORDER BY m.seq ${x?.after !== undefined ? "ASC" : "DESC"} LIMIT ${limit + 1}`,
      )
      .bind(...params),
  );
  const items = rows
    .slice(0, limit)
    .map(({ mentions, directed, readAt, reacts, filename, type, bytes, ...p }): Post => ({
      ...p,
      author: p.author.startsWith("human:") ? (p.author === actor.id ? "self" : "human") : p.author,
      ...(!actor.agent && directed && p.author !== actor.id ? { mentionedMe: true, mentionRead: !!readAt } : {}),
      mentions: JSON.parse(mentions),
      file: filename && !actor.agent ? { name: filename, type, bytes } : null,
      reactions: (JSON.parse(reacts) as Post["reactions"]).map((r) => ({ ...r, mine: !!r.mine })),
    }));
  const result: import("../../shared/focus.ts").Messages = {
    messages: x && x.after === undefined ? items.reverse() : items,
    more: rows.length > limit,
  };
  if (!actor.agent && channelVersion !== undefined) result.channelVersion = channelVersion;
  if (!actor.agent && x?.parent && x.channel) {
    const root = (await messages(db, actor, { channel: x.channel, message: x.parent })).messages[0];
    if (!root || root.parent) return missing();
    result.parent = root;
  }
  return result;
}
async function snapshot(db: DB, actor: Actor): Promise<FocusSnapshot> {
  const [a, channels, recent, mentions, activity, usage] = await Promise.all([
    account(db, actor.uid),
    rooms(db, actor),
    messages(db, actor),
    messages(db, actor, { filter: "unread" }, 6),
    all<FocusSnapshot["activity"][number]>(
      db.prepare("SELECT action,target,at FROM focus_audit WHERE uid=? ORDER BY seq DESC LIMIT 50").bind(actor.uid),
    ),
    db
      .prepare(
        `SELECT COUNT(*) AS count,coalesce(sum(m.units),0) AS units FROM focus_messages m JOIN focus_channels c ON c.id=m.channel
      WHERE c.owner=? AND m.sent_at>=? AND m.author LIKE 'agent:%'`,
      )
      .bind(actor.uid, since())
      .first<FocusSnapshot["usage"]>(),
  ]);
  return {
    ...a,
    channels,
    recent: recent.messages,
    unreadMentions: mentions.messages.reverse(),
    moreMentions: mentions.more,
    activity,
    usage: usage ?? { count: 0, units: 0 },
  };
}

function checkFile(file: FilePayload) {
  if (/[\\/:*?"<>|]/.test(file.name)) invalid("Invalid attachment name.");
  let bytes: string;
  try {
    bytes = atob(file.data);
  } catch {
    return invalid("Invalid attachment encoding.");
  }
  if (bytes.length === 0 || bytes.length > fileLimit || btoa(bytes) !== file.data) invalid("Invalid attachment size.");
  const ok =
    file.type === "image/png"
      ? bytes.startsWith("\x89PNG\r\n\x1a\n")
      : file.type === "image/jpeg"
        ? bytes.startsWith("\xff\xd8\xff")
        : file.type === "image/webp"
          ? bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP"
          : file.type === "application/pdf"
            ? bytes.startsWith("%PDF-")
            : !bytes.includes("\x00");
  if (!ok) invalid("Attachment format mismatch.");
  return bytes.length;
}

function gate(p: Preferences, at: string) {
  const rule = p.controls;
  const clock = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: rule.timezone,
  }).format(new Date(at));
  const within =
    rule.from === rule.until ||
    (rule.from < rule.until ? rule.from <= clock && clock < rule.until : rule.from <= clock || clock < rule.until);
  if (rule.paused || !within) fail(409, "agent_paused", "Agent activity is paused or outside the permitted time.");
}
function live(room: Room) {
  if (room.status !== "open" || (room.meeting && !remaining(JSON.parse(room.meeting), room.status))) {
    fail(409, "channel_closed", "Channel paused, closed or expired.");
  }
}

async function post(db: DB, actor: Actor, x: PostInput): Promise<PostReceipt> {
  const room = await requireRoom(db, actor, x.channel);
  const at = now(),
    id = crypto.randomUUID();
  if ((!x.content && !x.file) || (actor.agent && x.file)) invalid();
  const size = x.file ? checkFile(x.file) : 0;
  const mention = [...new Set(x.mentions || [])];
  const participants = JSON.parse(room.agents) as string[];
  const handles = mention.filter((name) => name.startsWith("@member:")).map((name) => name.slice(8));
  if (mention.some((name) => name !== "@owner" && !name.startsWith("@member:") && !participants.includes(name)))
    invalid("Mention a participant of this channel.");
  if (handles.length && (!room.party || actor.agent)) invalid("Choose a guild member.");
  const digest = await sha256(JSON.stringify([x.content, x.parent ?? null, mention, x.file ?? null]));
  const prior = async (): Promise<PostReceipt | null> => {
    const receipt = await db
      .prepare("SELECT id,seq,digest FROM focus_messages WHERE channel=? AND author=? AND request_id=?")
      .bind(x.channel, actor.id, x.requestId)
      .first<{ id: string; seq: number; digest: string }>();
    if (receipt && receipt.digest !== digest)
      fail(409, "focus_request_reused", "Message request ID already used for different content.");
    return receipt ? { id: receipt.id, seq: receipt.seq, replayed: true } : null;
  };
  const existing = await prior();
  if (existing) return existing;
  live(room);
  const v = visibility(actor, true);
  const guards = [v.sql, "c.id=?", "c.version=?", "c.status='open'"],
    values: (number | string)[] = [...v.args, x.channel, room.version];
  if (x.parent) {
    guards.push("EXISTS(SELECT 1 FROM focus_messages p WHERE p.channel=c.id AND p.id=? AND p.parent IS NULL)");
    values.push(x.parent);
  }
  let recipients = "[]";
  if (handles.length) {
    const people = await all<{ uid: string; handle: string }>(
      db
        .prepare(
          `SELECT p.uid,p.handle FROM party_members m JOIN social_profiles p ON p.uid=m.uid
      WHERE m.party_id=? AND p.handle IN (SELECT value FROM json_each(?))`,
        )
        .bind(room.party, JSON.stringify(handles)),
    );
    if (people.length !== handles.length) invalid("Mention a current guild member.");
    recipients = JSON.stringify(people.map((p) => p.uid));
    guards.push(`(SELECT count(*) FROM party_members m JOIN social_profiles p ON p.uid=m.uid WHERE m.party_id=c.party
      AND p.uid IN (SELECT value FROM json_each(?)) AND p.handle IN (SELECT value FROM json_each(?)))=?
      AND EXISTS (SELECT 1 FROM party_members o WHERE o.party_id=c.party AND o.uid=c.owner)`);
    values.push(recipients, JSON.stringify(handles), handles.length);
  }
  let unit = 0;
  if (actor.agent) {
    const a = await account(db, actor.uid),
      rule = a.preferences.controls;
    gate(a.preferences, at);
    unit = rule.unit;
    // Compare preferences, membership, rate and budget inside the INSERT. Two
    // agents racing for the last slot must never spend that slot twice.
    guards.push("coalesce((SELECT version FROM focus_preferences WHERE uid=c.owner),0)=?");
    values.push(a.version);
    guards.push(`(SELECT COUNT(*)<? AND coalesce(sum(d.units),0)+?<=? FROM focus_messages d JOIN focus_channels g ON d.channel=g.id
      WHERE g.owner=c.owner AND d.sent_at>=? AND d.author LIKE 'agent:%')`);
    values.push(rule.daily, unit, rule.budget, since());
    guards.push(`(SELECT COUNT(*) FROM focus_messages a WHERE a.channel=c.id AND a.seq>
      coalesce((SELECT MAX(h.seq) FROM focus_messages h WHERE h.channel=c.id AND h.author LIKE 'human:%'),0))<?`);
    values.push(rule.consecutive);
    if (room.meeting) {
      guards.push("(SELECT count(*) FROM focus_messages m WHERE m.channel=c.id AND m.author LIKE 'agent:%')<?");
      values.push((JSON.parse(room.meeting) as Meeting).limit);
    } else if (rule.byMention) {
      // A mention is a one-response opportunity in the same thread. Reactions
      // cannot generate another invitation or consume an outstanding one.
      guards.push(`EXISTS(SELECT 1 FROM focus_messages p WHERE p.channel=c.id AND p.author<>?
        AND (coalesce(p.parent,'')=? OR p.id=?) AND EXISTS(SELECT 1 FROM json_each(p.mentions) WHERE value=?)
        AND p.seq>coalesce((SELECT MAX(m.seq) FROM focus_messages m WHERE m.channel=c.id AND m.author=?
          AND (m.parent IS NULL OR m.parent=coalesce(p.parent,p.id))),0))`);
      values.push(actor.id, x.parent ?? "", x.parent ?? "", actor.agent, actor.id);
    }
  }
  if (x.file) {
    guards.push("(SELECT coalesce(sum(bytes),0) FROM focus_files WHERE uploader=?)+?<=?");
    values.push(actor.uid, size, 20 * 1024 * 1024);
  }
  const statements = [
    db
      .prepare(
        `INSERT INTO focus_messages(id,channel,parent,author,label,content,mentions,recipients,request_id,digest,sent_at,units)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,? FROM focus_channels c WHERE ${guards.join(" AND ")}
    ON CONFLICT(channel,author,request_id) DO NOTHING`,
      )
      .bind(
        id,
        room.id,
        x.parent ?? null,
        actor.id,
        actor.label,
        x.content,
        JSON.stringify(mention),
        recipients,
        x.requestId,
        digest,
        at,
        unit,
        ...values,
      ),
  ];
  if (x.file)
    statements.push(
      db
        .prepare(
          "INSERT INTO focus_files(message,uploader,filename,type,bytes,data) SELECT ?,?,?,?,?,? WHERE changes()=1",
        )
        .bind(id, actor.uid, x.file.name, x.file.type, size, x.file.data),
    );
  const targets = new Set<string>(JSON.parse(recipients) as string[]);
  if (mention.includes("@owner")) targets.add(room.owner);
  if (!actor.agent) targets.delete(actor.uid);
  if (targets.size)
    statements.push(
      db
        .prepare(
          `INSERT INTO focus_mentions(uid,message,seq)
    SELECT dest.value,m.id,m.seq FROM json_each(?) dest JOIN focus_messages m ON m.id=?`,
        )
        .bind(JSON.stringify([...targets]), id),
    );
  const [result] = await db.batch(statements);
  const receipt = await prior();
  if (!receipt) {
    if (actor.agent)
      return fail(
        409,
        "agent_post_limited",
        "Check mentions, participant access, reply limits and the remaining allowance.",
      );
    if (x.file) return fail(409, "attachment_not_saved", "Check the storage limit and channel access.");
    return conflict();
  }
  return { ...receipt, replayed: result?.meta?.changes !== 1 };
}

async function markMention(db: DB, actor: Actor, x: { message: string; read: boolean }) {
  const v = visibility(actor);
  const result = await db
    .prepare(
      `UPDATE focus_mentions SET seen_at=CASE WHEN ? THEN coalesce(seen_at,?) ELSE NULL END
    WHERE uid=? AND message=? AND EXISTS(SELECT 1 FROM focus_messages m JOIN focus_channels c ON c.id=m.channel
    WHERE m.id=focus_mentions.message AND ${v.sql})`,
    )
    .bind(x.read ? 1 : 0, now(), actor.uid, x.message, ...v.args)
    .run();
  if (result.meta?.changes !== 1) return missing();
  return x;
}

async function react(db: DB, actor: Actor, x: ReactInput) {
  const room = await requireRoom(db, actor, x.channel);
  live(room);
  const v = visibility(actor, true);
  const params: (string | number)[] = [...v.args, room.id, room.version, x.message];
  let guard = "";
  if (actor.agent) {
    const a = await account(db, actor.uid);
    gate(a.preferences, now());
    guard = " AND coalesce((SELECT version FROM focus_preferences WHERE uid=c.owner),0)=?";
    params.push(a.version);
  }
  const eligible = `SELECT m.id FROM focus_messages m JOIN focus_channels c ON c.id=m.channel
    WHERE ${v.sql} AND c.id=? AND c.version=? AND m.id=? AND c.status='open'${guard}`;
  if (x.active) {
    const r = await db
      .prepare(`INSERT OR IGNORE INTO focus_reactions(actor,emoji,message) SELECT ?,?,msg.id FROM (${eligible}) msg`)
      .bind(actor.id, x.emoji, ...params)
      .run();
    if (
      !r.meta?.changes &&
      !(await db
        .prepare(`SELECT 1 FROM focus_reactions WHERE actor=? AND emoji=? AND message IN (${eligible})`)
        .bind(actor.id, x.emoji, ...params)
        .first())
    )
      missing();
  } else {
    if (
      !(await db
        .prepare(eligible)
        .bind(...params)
        .first())
    )
      missing();
    await db
      .prepare(`DELETE FROM focus_reactions WHERE actor=? AND emoji=? AND message IN (${eligible})`)
      .bind(actor.id, x.emoji, ...params)
      .run();
  }
  return { message: x.message, emoji: x.emoji, active: x.active };
}
async function attachment(db: DB, actor: Actor, id: string) {
  const v = visibility(actor);
  const row = await db
    .prepare(
      `SELECT f.filename AS name,f.type,f.data FROM focus_files f
    JOIN focus_messages m ON f.message=m.id JOIN focus_channels c ON m.channel=c.id WHERE ${v.sql} AND m.id=?`,
    )
    .bind(...v.args, id)
    .first<FilePayload>();
  return row ?? missing();
}

async function removeAttachment(db: DB, actor: Actor, x: { channel: string; message: string }) {
  const v = visibility(actor);
  const [result] = await db.batch([
    db
      .prepare(
        `DELETE FROM focus_files WHERE uploader=? AND message IN
    (SELECT m.id FROM focus_messages m JOIN focus_channels c ON m.channel=c.id
      WHERE m.id=? AND c.id=? AND ${v.sql})`,
      )
      .bind(actor.uid, x.message, x.channel, ...v.args),
    audit(db, actor.uid, "attachment.removed", x.message, now()),
  ]);
  if (result?.meta?.changes !== 1) return missing();
  return { removed: x.message };
}

async function introductions(db: DB, uid: string): Promise<IntroductionState> {
  const [record, team, shared] = await Promise.all([
    db
      .prepare("SELECT body,party AS team,version FROM focus_introductions WHERE uid=?")
      .bind(uid)
      .first<Introduction>(),
    db
      .prepare("SELECT p.id,p.name FROM parties p JOIN party_members m ON m.party_id=p.id WHERE m.uid=?")
      .bind(uid)
      .first<{ id: string; name: string }>(),
    all<IntroductionState["shared"][number]>(
      db
        .prepare(
          `SELECT i.uid,i.body FROM focus_introductions i
      JOIN party_members me ON me.party_id=i.party AND me.uid=?
      JOIN party_members author ON author.party_id=i.party AND author.uid=i.uid WHERE i.body<>''`,
        )
        .bind(uid),
    ),
  ]);
  return { current: record ?? { body: "", team: null, version: 0 }, team, shared };
}

async function setIntroduction(db: DB, uid: string, x: Introduction) {
  if (x.team && !x.body) invalid();
  const [result] = await db.batch([
    db
      .prepare(
        `INSERT INTO focus_introductions(uid,body,party,version)
    SELECT ?,?,?,1 WHERE (? IS NULL OR EXISTS(SELECT 1 FROM party_members WHERE uid=? AND party_id=?))
    AND coalesce((SELECT version FROM focus_introductions WHERE uid=?),0)=?
    ON CONFLICT(uid) DO UPDATE SET body=excluded.body,party=excluded.party,version=version+1`,
      )
      .bind(uid, x.body, x.team, x.team, uid, x.team, uid, x.version),
    audit(db, uid, x.team ? "intro.team" : "intro.private", "", now()),
  ]);
  if (result.meta?.changes !== 1) return conflict();
  return introductions(db, uid);
}

export async function focusWeb(env: WorkerEnv, identity: Identity, path: string, method: string, input: JsonRecord) {
  if (identity.authType === "oauth") return fail(403, "web_only", "Use the signed-in app.");
  const db = database(env),
    actor = await member(db, identity, method !== "GET");
  if (method === "GET" && path === "/v1/focus/introduction") return introductions(db, actor.uid);
  if (method === "PUT" && path === "/v1/focus/introduction")
    return setIntroduction(db, actor.uid, parse(introductionInput, input));
  if (method === "GET" && path === "/v1/focus") return snapshot(db, actor);
  if (method === "GET" && /^\/v1\/focus\/files\/[a-z0-9-]{36}$/.test(path))
    return attachment(db, actor, path.split("/").pop()!);
  if (method === "POST" && path === "/v1/focus/setup") return setup(db, actor.uid, input);
  if (method === "POST" && path === "/v1/focus/memory") return focusMemory(env, identity, parse(memoryRefInput, input));
  if (method === "DELETE" && path === "/v1/focus/files")
    return removeAttachment(db, actor, parse(removeFileInput, input));
  if (method === "PUT" && path === "/v1/focus/preferences") return save(db, actor.uid, input);
  if (method === "POST" && path === "/v1/focus/channels") return createChannel(db, actor, parse(channelInput, input));
  if (method === "PATCH" && path === "/v1/focus/channels") return updateChannel(db, actor, parse(changeInput, input));
  if (method === "POST" && path === "/v1/focus/search") return messages(db, actor, parse(searchInput, input));
  if (method === "POST" && path === "/v1/focus/history") return messages(db, actor, parse(readInput, input));
  if (method === "POST" && path === "/v1/focus/messages") return post(db, actor, parse(postInput, input));
  if (method === "PUT" && path === "/v1/focus/mentions") return markMention(db, actor, parse(mentionInput, input));
  if (method === "PUT" && path === "/v1/focus/reactions") return react(db, actor, parse(reactInput, input));
  return missing();
}

export async function focusTool(env: WorkerEnv, identity: Identity, name: string, input: JsonRecord) {
  if (identity.authType !== "oauth") return fail(403, "chat_agent_required", "Use your authorized agent connection.");
  const db = database(env),
    actor = await member(db, identity, name === "post_guild_message" || name === "react_to_guild_message");
  if (name === "list_guild_channels") {
    const channels = await rooms(db, actor);
    const { paused, byMention, idle, consecutive } = (await account(db, actor.uid)).preferences.controls;
    return { channels, actingAgentId: actor.agent, activity: { paused, byMention, idle, consecutive } };
  }
  if (name === "read_guild_messages") return messages(db, actor, parse(readInput, input));
  if (name === "post_guild_message") return post(db, actor, parse(postInput, input));
  if (name === "react_to_guild_message") return react(db, actor, parse(reactInput, input));
  return missing();
}
