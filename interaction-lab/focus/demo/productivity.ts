import { QuestForgeApiError } from "../../repository.ts";
import type {
  NoteRecord,
  RecordPage,
  TimeEntry,
  TimeSource,
  WorkPreferences,
} from "../../../shared/productivity.ts";

type JsonRecord = Record<string, unknown>;

interface DemoProductivity {
  notes: NoteRecord[];
  handle: (path: string, method: string, query: URLSearchParams, input: Record<string, unknown>) => unknown;
}

interface Receipt {
  fingerprint: string;
  result: unknown;
}

const PRODUCTIVITY_PREFIX = "/v1/productivity";
const ISO_INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/;
const RECORD_PATH = /^\/(notes|entries)\/([a-zA-Z0-9_-]{1,120})$/;
const NOTE_CREATE_FIELDS = ["operationId", "title", "body", "questId"] as const;
const NOTE_PATCH_FIELDS = ["operationId", "expectedUpdatedAt", "title", "body", "questId", "archived"] as const;
const ENTRY_CREATE_FIELDS = ["operationId", "questId", "note", "startAt", "stopAt"] as const;
const ENTRY_PATCH_FIELDS = [
  "operationId",
  "expectedUpdatedAt",
  "questId",
  "note",
  "startAt",
  "stopAt",
  "archived",
] as const;
const TIMER_FIELDS = ["operationId", "questId", "expectedEntryId", "expectedUpdatedAt", "note"] as const;
const PREFERENCE_FIELDS = ["operationId", "expectedUpdatedAt", "timeSource", "timezone"] as const;

function fail(code: string, message: string, status = 400): never {
  throw new QuestForgeApiError(status, code, message);
}

function text(value: unknown, name: string, max: number, required = false): string {
  if (typeof value !== "string" || Array.from(value).length > max || (required && !value.trim())) {
    return fail("invalid_productivity_input", `Invalid ${name}.`);
  }
  return value;
}

function fields(input: JsonRecord, allowed: readonly string[]): void {
  if (Object.keys(input).some((key) => !allowed.includes(key))) {
    fail("invalid_productivity_input", "Unknown fields.");
  }
}

function boolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  return fail("invalid_productivity_input", "Boolean required.");
}

function instant(value: unknown): string {
  const at = text(value, "timestamp", 40, true);
  if (!ISO_INSTANT.test(at)) return fail("invalid_productivity_input", "An ISO instant with timezone is required.");
  const calendar = new Date(`${at.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== at.slice(0, 10)) {
    return fail("invalid_productivity_input", "Invalid calendar date or time.");
  }
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed)) return fail("invalid_productivity_input", "An ISO instant with timezone is required.");
  const date = new Date(parsed);
  if (date.getUTCFullYear() < 1970 || date.getUTCFullYear() > 9999) {
    return fail("invalid_productivity_input", "Timestamp out of range.");
  }
  return date.toISOString();
}

function timezone(value: unknown): string {
  const zone = text(value, "timezone", 80, true);
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone }).format();
  } catch {
    return fail("invalid_productivity_input", "Unknown timezone.");
  }
  return zone;
}

function source(value: unknown): TimeSource {
  if (value === "native" || value === "toggl" || value === "separate") return value;
  return fail("invalid_productivity_input", "Unknown time source.");
}

function verifyVersion(input: JsonRecord, current: { updatedAt: string }): void {
  if (input.expectedUpdatedAt !== current.updatedAt) {
    fail("productivity_conflict", "Record changed; reload before saving.", 409);
  }
}

function stamp(previous = ""): string {
  return new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString();
}

function copyNote(note: NoteRecord): NoteRecord {
  return { ...note };
}

function copyEntry(entry: TimeEntry): TimeEntry {
  return { ...entry };
}

function copyPreferences(preferences: WorkPreferences): WorkPreferences {
  return { ...preferences };
}

function page<T extends { id: string; updatedAt: string; archived: boolean; questId: string }>(
  items: readonly T[],
  query: URLSearchParams,
  revision: number,
  copy: (item: T) => T,
): RecordPage<T> {
  const limit = Number(query.get("limit") ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    return fail("invalid_productivity_input", "Limit must be 1–200.");
  }
  if (query.has("revision") && query.get("revision") !== String(revision)) {
    return fail("productivity_conflict", "List changed; restart pagination.", 409);
  }
  let filtered = items.filter((item) => query.get("archived") === "true" || !item.archived);
  if (query.has("questId")) {
    const questId = query.get("questId");
    filtered = filtered.filter((item) => item.questId === questId);
  }
  filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const cursor = query.get("cursor");
  const at = cursor ? filtered.findIndex((item) => item.id === cursor) : -1;
  if (cursor && at < 0) return fail("productivity_conflict", "Cursor no longer exists.", 409);
  const start = at + 1;
  const result = filtered.slice(start, start + limit).map(copy);
  return {
    items: result,
    revision,
    nextCursor: start + limit < filtered.length ? (result.at(-1)?.id ?? null) : null,
  };
}

function noteRecord(input: JsonRecord, previous?: NoteRecord): NoteRecord {
  const title = text(input.title, "title", 120, true).trim();
  const body = text(input.body, "body", 50000);
  const questId = text(input.questId ?? "", "questId", 120);
  const archived = input.archived === undefined ? (previous?.archived ?? false) : boolean(input.archived);
  return {
    id: previous?.id ?? crypto.randomUUID(),
    title,
    body,
    questId,
    archived,
    updatedAt: stamp(previous?.updatedAt),
  };
}

function entryRecord(input: JsonRecord, previous?: TimeEntry): TimeEntry {
  const startAt = instant(input.startAt);
  const stopAt = instant(input.stopAt);
  const now = Date.now();
  if (
    Date.parse(startAt) > now + 60000 ||
    Date.parse(stopAt) < Date.parse(startAt) ||
    Date.parse(stopAt) > now + 60000
  ) {
    return fail("invalid_productivity_input", "End must follow start and cannot be in the future.");
  }
  if (Date.parse(stopAt) - Date.parse(startAt) > 366 * 86400000) {
    return fail("invalid_productivity_input", "A single work entry may span at most 366 days.");
  }
  const questId = text(input.questId, "questId", 120, true);
  const note = text(input.note ?? "", "note", 1000);
  const archived = input.archived === undefined ? (previous?.archived ?? false) : boolean(input.archived);
  return {
    id: previous?.id ?? crypto.randomUUID(),
    questId,
    note,
    startAt,
    stopAt,
    archived,
    updatedAt: stamp(previous?.updatedAt),
  };
}

function fingerprintFor(action: string, input: JsonRecord): string {
  return JSON.stringify([action, Object.keys(input).sort().map((key) => [key, input[key]])]);
}

export function createDemoProductivity(
  initialNotes: NoteRecord[],
  initialEntries: TimeEntry[],
  onArchive: (noteId: string) => void,
): DemoProductivity {
  const notes = initialNotes;
  const entries = [...initialEntries];
  let preferences: WorkPreferences = { timeSource: "native", timezone: "", updatedAt: "" };
  let revision = 0;
  const receipts = new Map<string, Receipt>();

  function mutate(action: string, input: JsonRecord, run: () => unknown, afterCommit?: () => void): unknown {
    const operationId = text(input.operationId, "operationId", 120, true);
    if (!/^[a-zA-Z0-9_-]+$/.test(operationId)) {
      return fail("invalid_productivity_input", "Invalid operation ID.");
    }
    const fingerprint = fingerprintFor(action, input);
    const prior = receipts.get(operationId);
    if (prior) {
      if (prior.fingerprint !== fingerprint) {
        return fail("operation_conflict", "Operation ID already used with different content.", 409);
      }
      return prior.result;
    }
    const result = run();
    revision += 1;
    receipts.set(operationId, { fingerprint, result });
    afterCommit?.();
    return result;
  }

  const handle = (path: string, method: string, query: URLSearchParams, input: Record<string, unknown>): unknown => {
    if (path !== PRODUCTIVITY_PREFIX && !path.startsWith(`${PRODUCTIVITY_PREFIX}/`)) return undefined;
    const relative = path.slice(PRODUCTIVITY_PREFIX.length);
    const verb = method.toUpperCase();

    if (verb === "GET") {
      if (relative === "/notes") return page(notes, query, revision, copyNote);
      if (relative === "/entries") return page(entries, query, revision, copyEntry);
      if (relative === "/timer") {
        const current = entries.find((entry) => !entry.stopAt && !entry.archived);
        return { current: current ? copyEntry(current) : null, revision };
      }
      if (relative === "/preferences") {
        return { preferences: copyPreferences(preferences), revision };
      }
      return undefined;
    }

    const match = RECORD_PATH.exec(relative);
    const supported = (
      (relative === "/notes" && verb === "POST") ||
      (relative === "/entries" && verb === "POST") ||
      (match !== null && verb === "PATCH") ||
      ((relative === "/timer/start" || relative === "/timer/stop") && verb === "POST") ||
      (relative === "/preferences" && verb === "PUT")
    );
    if (!supported) return undefined;

    let archivedNoteId = "";
    return mutate(
      `${verb}:${relative}`,
      input,
      () => {
        if (relative === "/notes" && verb === "POST") {
          fields(input, NOTE_CREATE_FIELDS);
          const record = noteRecord(input);
          notes.push(record);
          return { note: copyNote(record) };
        }
        if (relative === "/entries" && verb === "POST") {
          fields(input, ENTRY_CREATE_FIELDS);
          const record = entryRecord(input);
          entries.push(record);
          return { entry: copyEntry(record) };
        }
        if (match && verb === "PATCH") {
          const collection = match[1];
          const id = match[2];
          if (collection === "notes") {
            const index = notes.findIndex((note) => note.id === id);
            if (index < 0) return fail("record_not_found", "Record not found.", 404);
            const previous = notes[index];
            verifyVersion(input, previous);
            fields(input, NOTE_PATCH_FIELDS);
            const record = noteRecord({ ...previous, ...input }, previous);
            notes[index] = record;
            if (!previous.archived && record.archived) archivedNoteId = record.id;
            return { note: copyNote(record) };
          }
          const index = entries.findIndex((entry) => entry.id === id);
          if (index < 0) return fail("record_not_found", "Record not found.", 404);
          const previous = entries[index];
          verifyVersion(input, previous);
          if (!previous.stopAt) return fail("timer_running", "Stop this timer before editing.", 409);
          fields(input, ENTRY_PATCH_FIELDS);
          const record = entryRecord({ ...previous, ...input }, previous);
          entries[index] = record;
          return { entry: copyEntry(record) };
        }
        if ((relative === "/timer/start" || relative === "/timer/stop") && verb === "POST") {
          fields(input, TIMER_FIELDS);
          const runIndex = entries.findIndex((entry) => !entry.stopAt && !entry.archived);
          const running = runIndex >= 0 ? entries[runIndex] : undefined;
          if (input.expectedEntryId !== (running?.id ?? "")) {
            return fail("productivity_conflict", "Current timer changed.", 409);
          }
          if (running) verifyVersion(input, running);
          if (relative === "/timer/stop") {
            if (!running) return fail("timer_not_running", "No timer is running.", 409);
            const at = stamp(running.startAt > running.updatedAt ? running.startAt : running.updatedAt);
            const stopped: TimeEntry = { ...running, stopAt: at, updatedAt: at };
            entries[runIndex] = stopped;
            return { current: null, entry: copyEntry(stopped) };
          }
          const questId = text(input.questId, "questId", 120, true);
          const note = text(input.note ?? "", "note", 1000);
          const prior = running ? (running.startAt > running.updatedAt ? running.startAt : running.updatedAt) : "";
          const at = stamp(prior);
          if (running) entries[runIndex] = { ...running, stopAt: at, updatedAt: at };
          const started: TimeEntry = {
            id: crypto.randomUUID(),
            questId,
            note,
            startAt: at,
            stopAt: "",
            archived: false,
            updatedAt: at,
          };
          entries.push(started);
          return { current: copyEntry(started) };
        }
        if (relative === "/preferences" && verb === "PUT") {
          fields(input, PREFERENCE_FIELDS);
          verifyVersion(input, preferences);
          const next: WorkPreferences = {
            timeSource: source(input.timeSource),
            timezone: timezone(input.timezone),
            updatedAt: stamp(preferences.updatedAt),
          };
          preferences = next;
          return { preferences: copyPreferences(next) };
        }
        return fail("not_found", "Route not found.", 404);
      },
      () => {
        if (archivedNoteId) onArchive(archivedNoteId);
      },
    );
  };

  return { notes, handle };
}
