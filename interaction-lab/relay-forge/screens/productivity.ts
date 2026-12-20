import type { KnowledgeConnection, KnowledgeSettings, NoteShareState } from "../../../shared/knowledge.ts";
import type { Quest } from "../../../types/questforge.ts";
import { addDays, calendarItems, clockTime, entrySeconds, localDate, splitEntryDays, timeTotals, wallClockInstant, type NoteRecord, type ProductivityData, type RecordPage, type TimeEntry, type TimeSource } from "../../../shared/productivity.ts";
import { getLocale } from "../../../i18n.ts";
import type { RelayForgeRuntime } from "../production.ts";
import { workText as w } from "../productivity-copy.ts";
import { notesText as wn } from "../productivity-notes-copy.ts";
import { el, replaceChildren } from "../primitives/dom.ts";
import { segmentControl, screenHeader } from "./runtime.ts";
import { calendarSelection } from "./calendar-selection.ts";

type RecordInput = Record<string, unknown>;
type NoteInput = { title: string; body: string; questId: string };
type NoteAttempt = { input: NoteInput; before: NoteInput; copy: boolean };
type NoteSaveMode = "save" | "copy" | "reapply";
type Pending = { path: string; input: RecordInput; method: string; done?: (result: RecordInput) => void; note?: NoteAttempt };
type NotePhase = "idle" | "saving" | "failed" | "conflict";
type NoteConflict = { latest: NoteRecord | null; feedback: string };
const emptyNote = (): NoteRecord => ({ id: "", title: "", body: "", questId: "", archived: false, updatedAt: "" });
function record(value: unknown): value is RecordInput { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function validNote(value: unknown): value is NoteRecord { return record(value) && ["id", "title", "body", "questId", "updatedAt"].every(k => typeof value[k] === "string") && Boolean(value.id) && Boolean(String(value.title).trim()) && Number.isFinite(Date.parse(value.updatedAt as string)) && typeof value.archived === "boolean"; }
function validEntry(value: unknown): value is TimeEntry { return record(value) && ["id", "questId", "note", "startAt", "stopAt", "updatedAt"].every(k => typeof value[k] === "string") && Boolean(value.id) && Boolean(value.questId) && Number.isFinite(Date.parse(value.updatedAt as string)) && typeof value.archived === "boolean" && Number.isFinite(Date.parse(value.startAt as string)) && (!value.stopAt || Number.isFinite(Date.parse(value.stopAt as string))); }

export function productivityWorkspace(options: {
  port: RelayForgeRuntime["productivityPort"]; knowledgePort?: RelayForgeRuntime["knowledgePort"]; quests: () => readonly Quest[]; held: () => boolean;
  refresh: () => void; navigate: (screen: "calendar" | "notes" | "quests", id?: string) => void;
  schedule: (questId: string, date: string, time: string, minutes: number) => void;
}) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  let data: ProductivityData = { revision: 0, notes: [], entries: [], preferences: { timeSource: "native", timezone: zone, updatedAt: "" } };
  let disposed = false, loading = false, loaded = false, busy = false, failed = false, message = () => "", pending: Pending | null = null;
  let notePhase: NotePhase = "idle", noteError = "", conflict: NoteConflict | null = null;
  let shareStatus: { key: string; state?: NoteShareState; failed?: boolean; indicator?: HTMLElement } | null = null;
  let draft: NoteRecord | null = null, original: NoteRecord | null = null, mobileEditor = false, includeArchived = false;
  let calendarMode = "month", calendarDate = localDate(), calendarSelected = "", query = "", historyOpen = false;
  let selecting = false;
  let selections: (() => void)[] = [];
  let entryDraft: TimeEntry | null = null, timerQuest = "", timerHost: HTMLElement | null = null, modal: HTMLDialogElement | null = null;
  // A start pressed before the first load (or while a save holds writes) waits here instead of being dropped.
  let queuedTrack: string | null | undefined;
  let preferenceDraft: { timeSource: TimeSource; timezone: string; expectedUpdatedAt: string } | null = null;
  const dirty = () => draft !== null && JSON.stringify(draft) !== JSON.stringify(original ?? emptyNote());
  const held = () => !options.port || options.held() || busy || failed || !loaded || pending !== null || !navigator.onLine;
  const refresh = () => { if (!disposed && !selecting) options.refresh(); };
  const isOffline = () => navigator.onLine === false;
  const current = () => data.entries.find(e => !e.stopAt && !e.archived) ?? null;
  const timezone = () => data.preferences.timezone || zone;
  const minutes = (value: number) => `${new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(value)} ${w("minutes")}`;
  const button = (label: string, action: () => void, disabled = false) => { const node = el("button", { type: "button", class: "rf-secondary-button", disabled }, label); node.addEventListener("click", action); return node; };
  const field = (label: string, input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => el("label", { class: "rf-work-field" }, el("span", {}, label), input);
  const questSelect = (value: string, change: (value: string) => void, optional = true, activeOnly = false) => {
    const select = el("select", { "aria-label": w("quest") }, el("option", { value: "" }, optional ? "—" : w("quest")), ...options.quests().filter(q => !activeOnly || (q.lifecycleState === "active" && q.kind !== "reward")).map(q => el("option", { value: q.id, selected: q.id === value }, q.title)));
    select.value = value; select.addEventListener("change", () => change(select.value)); return select;
  };
  function errorText(error: unknown): string {
    const code = (error as { code?: string })?.code;
    if (code === "productivity_capacity") return w("capacity");
    return `${w("error")}${code ? ` (${code})` : ""}`;
  }
  function openModal(title: string, content: HTMLElement, actions: HTMLElement[], primary?: HTMLElement, cancel?: HTMLElement): HTMLDialogElement | undefined {
    if (modal?.open) return;
    const active = document.activeElement;
    const dialog = el("dialog", { class: "rf-work-dialog", "aria-labelledby": "rf-work-dialog-title" }, el("h2", { id: "rf-work-dialog-title" }, title), content, el("div", { class: "rf-work-dialog-actions" }, ...actions));
    modal = dialog;
    dialog.addEventListener("close", () => { dialog.remove(); if (modal === dialog) { modal = null; if (active instanceof HTMLElement && active.isConnected) active.focus(); } });
    dialog.addEventListener("click", event => {
      if (event.target !== dialog || busy) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    document.body.append(dialog); dialog.showModal();
    // A destructive action is never the initial focus target.
    (cancel ?? primary ?? actions[0])?.focus({ preventScroll: true });
    return dialog;
  }
  function resetNoteState(): void {
    draft = original ? { ...original } : null;
    notePhase = "idle"; noteError = ""; conflict = null;
  }
  function guard(action: () => void): void {
    if (!dirty()) { action(); return; }
    const title = draft?.title.trim() || wn("guardNewNote");
    const detail = el("p", {}, wn("guardDetail").replace("{title}", title));
    const save = button(wn("guardSaveLeave"), () => { void saveNote(() => { modal?.close(); action(); }, "save"); }, held() || notePhase === "conflict");
    const discard = button(wn("guardDiscard"), () => { resetNoteState(); modal?.close(); action(); });
    discard.classList.add("rf-work-discard");
    const cancel = button(wn("guardContinue"), () => modal?.close());
    openModal(wn("guardTitle"), detail, [save, discard, cancel], cancel, cancel);
  }
  function confirmAction(title: string, action: () => void, detail = title): void {
    const cancel = button(w("cancel"), () => modal?.close());
    openModal(title, el("p", {}, detail), [button(w("confirm"), () => { modal?.close(); action(); }, held()), cancel], cancel, cancel);
  }
  async function pages<T>(path: string, validator: (value: unknown) => value is T): Promise<{ items: T[]; revision: number }> {
    const items: T[] = []; let cursor: string | null = null, revision: number | null = null;
    do {
      const result: RecordPage<T> = await options.port!.productivity<RecordPage<T>>(`${path}?archived=true&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}&revision=${revision}` : ""}`);
      if (!result || !Array.isArray(result.items) || !result.items.every(validator) || !Number.isInteger(result.revision) || !(result.nextCursor === null || typeof result.nextCursor === "string")) throw new Error("Invalid productivity page");
      if (revision !== null && revision !== result.revision) throw new Error("Changed productivity page");
      items.push(...result.items); revision = result.revision;
      if (result.nextCursor === cursor && cursor) throw new Error("Repeated cursor"); cursor = result.nextCursor;
    } while (cursor);
    return { items, revision: revision! };
  }
  async function load(): Promise<void> {
    if (disposed || loading || busy || selecting || !options.port) return;
    loading = true;
    try {
      let snapshot: ProductivityData | null = null;
      for (let attempt = 0; attempt < 3 && !snapshot; attempt++) {
        const [notes, entries, prefs] = await Promise.all([pages("/notes", validNote), pages("/entries", validEntry), options.port.productivity<{ preferences: ProductivityData["preferences"]; revision: number }>("/preferences")]);
        if (!prefs?.preferences || !["native", "toggl", "separate"].includes(prefs.preferences.timeSource) || typeof prefs.preferences.updatedAt !== "string" || typeof prefs.preferences.timezone !== "string") throw new Error("Invalid preferences");
        if (notes.revision === entries.revision && notes.revision === prefs.revision) snapshot = { revision: prefs.revision, notes: notes.items, entries: entries.items, preferences: prefs.preferences };
      }
      if (!snapshot) throw new Error("Workspace changed during read");
      if (disposed) return;
      if (calendarDate === localDate(new Date(), timezone())) calendarDate = localDate(new Date(), snapshot.preferences.timezone || zone);
      data = snapshot; loaded = true; failed = false;
      if (!modal?.open) shareStatus = null;
      if (original && !dirty()) {
        const fetched = data.notes.find(n => n.id === original?.id) ?? null;
        original = fetched; draft = fetched ? { ...fetched } : null;
      }
      if (conflict && conflict.latest) conflict.latest = data.notes.find(n => n.id === conflict!.latest?.id) ?? conflict.latest;
    } catch (error) { if (!disposed) { failed = true; message = () => errorText(error); } }
    finally { loading = false; refresh(); flushTrack(); }
  }
  async function perform(operation: Pending): Promise<boolean> {
    if (!options.port || busy || disposed || !navigator.onLine || options.held()) return false;
    busy = true; message = () => ""; refresh();
    let success = false;
    try {
      let result: RecordInput;
      if (pending === operation) {
        const receipt = await options.port.productivity<{ result: RecordInput | null }>(`/operations/${operation.input.operationId}`);
        result = receipt.result ?? await options.port.productivity<RecordInput>(operation.path, operation.input, operation.method);
      } else result = await options.port.productivity<RecordInput>(operation.path, operation.input, operation.method);
      const verified = record(result) && (operation.path.startsWith("/notes") ? validNote(result.note) : operation.path.startsWith("/entries") ? validEntry(result.entry) : operation.path === "/timer/start" ? validEntry(result.current) : operation.path === "/timer/stop" ? result.current === null && validEntry(result.entry) && Boolean(result.entry.stopAt) : operation.path === "/preferences" ? record(result.preferences) && ["native", "toggl", "separate"].includes(String(result.preferences.timeSource)) && Number.isFinite(Date.parse(String(result.preferences.updatedAt))) : operation.path === "/import" ? result.restored === true : operation.path === "" && result.deleted === true);
      if (!verified) throw new Error("Unverified save");
      if (disposed) return false;
      pending = null; operation.done?.(result); message = () => w("saved"); success = true;
    } catch (error) {
      if (disposed) return false;
      const status = (error as { status?: number }).status;
      const code = (error as { code?: string }).code;
      if (operation.note) {
        if (status === 409 || code === "productivity_conflict" || code === "record_not_found") {
          notePhase = "conflict";
          noteError = wn("noteConflict");
          pending = null;
          // Re-read the workspace so the comparison always shows the stored version.
          const latest = data.notes.find(n => n.id === original?.id) ?? null;
          conflict = { latest: latest ? { ...latest } : null, feedback: "" };
        } else {
          notePhase = "failed";
          const retryable = Boolean(!status || status === 408 || status >= 500);
          noteError = retryable && isOffline() ? wn("noteOfflineUnsaved") : retryable ? wn("noteSaveRetryDetail") : errorText(error);
          pending = retryable ? operation : null;
        }
        message = () => "";
      } else {
        message = () => errorText(error);
        if (!status || status === 408 || status >= 500) pending = operation;
        else pending = null;
      }
    } finally { busy = false; }
    if (!disposed) { await load(); refresh(); const feedback = modal?.querySelector("[data-work-modal-status]"); if (feedback) replaceChildren(feedback, status()); } return success;
  }
  function write(path: string, input: RecordInput, method = "POST", done?: Pending["done"]): Promise<boolean> {
    if (held()) return Promise.resolve(false);
    return perform({ path, input: { ...input, operationId: crypto.randomUUID() }, method, done });
  }
  function status(): HTMLElement {
    const feedback = message(), error = feedback !== "" && feedback !== w("saved");
    const actions = pending ? [button(w("retry"), () => { if (pending) void perform(pending); }, busy || options.held() || !navigator.onLine)] : [button(w("retry"), () => { message = () => ""; void load(); }, loading || busy)];
    return el("div", { class: "rf-work-status", role: failed || pending || error ? "alert" : "status" }, feedback || (!options.port ? w("unavailable") : loading ? "…" : ""), ...(options.port && (error || !loaded) ? actions : []));
  }
  function noteStateText(): string {
    if (notePhase === "saving") return wn("noteSaving");
    if (busy) return wn("noteSaving");
    if (notePhase === "conflict") return wn("noteConflict");
    if (notePhase === "failed") return isOffline() ? wn("noteOfflineUnsaved") : wn("noteSaveFailed");
    if (dirty()) return isOffline() ? wn("noteOfflineUnsaved") : wn("noteUnsaved");
    if (draft && !original) return wn("newNote");
    return isOffline() ? wn("noteOfflineSaved") : wn("noteSaved");
  }
  function noteStatus(): HTMLElement {
    const offline = isOffline();
    let detail = "";
    if (notePhase === "failed") detail = noteError;
    else if (notePhase === "conflict") detail = wn("conflictDraftNote");
    const tone = notePhase === "conflict" || notePhase === "failed" || (offline && dirty()) ? "attention" : dirty() ? "dirty" : "saved";
    const actions: HTMLElement[] = [];
    if (notePhase === "conflict" && conflict) actions.push(button(wn("reloadLatest"), () => { void loadLatestIntoDraft(); }, busy));
    const role = notePhase === "conflict" || notePhase === "failed" || (offline && dirty()) ? "alert" : "status";
    return el("div", { class: "rf-work-status rf-work-note-status", role, "data-note-state": tone, "data-work-note-status": "true" }, el("span", { class: "rf-work-note-state" }, noteStateText()), ...(detail ? [el("span", { class: "rf-work-note-detail" }, detail)] : []), ...(actions.length ? [el("div", { class: "rf-work-toolbar" }, ...actions)] : []));
  }
  function paintNoteStatus(): void {
    if (disposed) return;
    const current = document.querySelector("[data-work-note-status]");
    if (current) current.replaceWith(noteStatus());
    const save = document.querySelector<HTMLButtonElement>("[data-note-save]");
    if (save) {
      save.disabled = pending?.note ? busy || isOffline() : held() || notePhase === "conflict" || !dirty();
      save.textContent = notePhase === "failed" ? wn("retrySave") : w("save");
    }
    const discard = document.querySelector<HTMLButtonElement>("[data-note-discard]");
    if (discard) discard.disabled = busy || pending !== null;
    const draftTitle = document.querySelector<HTMLElement>("[data-conflict-draft-title]");
    if (draftTitle) draftTitle.textContent = draft?.title ?? "";
    const draftBody = document.querySelector<HTMLElement>("[data-conflict-draft-body]");
    if (draftBody) draftBody.textContent = draft?.body ?? "";
  }
  function noteInputChanged(): void {
    if (notePhase === "failed") { notePhase = "idle"; noteError = ""; if (pending?.note) pending = null; }
    if (notePhase !== "conflict") { noteError = ""; }
    paintNoteStatus();
  }
  function mergeConflict(): void {
    if (!conflict?.latest || !draft) return;
    const latestBody = conflict.latest.body;
    const draftBody = draft.body;
    const merged = !draftBody.trim() ? latestBody : !latestBody.trim() ? draftBody : draftBody.includes(latestBody) ? draftBody : `${latestBody}\n\n${wn("conflictDraftLabel")}\n${draftBody}`;
    original = { ...conflict.latest };
    draft = { ...draft, title: draft.title.trim() ? draft.title : conflict.latest.title, body: merged };
    conflict = null; notePhase = "idle"; noteError = ""; pending = null;
    refresh();
    const body = document.querySelector<HTMLTextAreaElement>('.rf-work-notes textarea[data-work-focus="note-body"]');
    if (body) { body.focus({ preventScroll: true }); body.setSelectionRange(body.value.length, body.value.length); }
  }
  async function retryNoteSave(): Promise<void> {
    if (!pending || busy || !navigator.onLine) return;
    notePhase = "saving"; noteError = ""; refresh();
    await perform(pending);
  }
  function nextCopyTitle(title: string): string {
    return `${title.slice(0, 101).trim()} ${wn("conflictCopySuffix")}`.slice(0, 120);
  }
  async function copyToClipboard(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      if (conflict) conflict.feedback = wn("conflictCopied");
    } catch {
      if (conflict) conflict.feedback = wn("conflictCopyFailed");
    }
    refresh();
  }
  async function loadLatestIntoDraft(): Promise<void> {
    if (!original?.id || busy) return;
    // Force a full read so a cached workspace snapshot cannot masquerade as the latest version.
    const latest = await pages("/notes", validNote).then(result => result.items.find(n => n.id === original?.id) ?? null, () => null);
    if (!latest) {
      noteError = w("error"); notePhase = "failed"; refresh(); return;
    }
    if (data.notes.some(n => n.id === latest.id)) data.notes = data.notes.map(n => n.id === latest.id ? latest : n);
    else data.notes.push(latest);
    original = latest;
    conflict = { latest: { ...latest }, feedback: "" };
    if (!draft) draft = { ...latest };
    refresh();
  }
  async function saveNote(after?: () => void, mode: NoteSaveMode = "save"): Promise<void> {
    if (!draft) return;
    if (notePhase === "conflict" && mode === "save") return;
    const title = draft.title.trim();
    if (!title) { notePhase = "failed"; noteError = wn("noteTitleRequired"); refresh(); document.querySelector<HTMLInputElement>('[data-work-focus="note-title"]')?.focus(); return; }
    if (held()) return;
    const before: NoteInput = { title: draft.title, body: draft.body, questId: draft.questId };
    const inputBase: NoteInput = { title, body: draft.body, questId: draft.questId };
    const copying = mode === "copy" && Boolean(original?.id);
    const path = copying ? "/notes" : original?.id ? `/notes/${encodeURIComponent(original.id)}` : "/notes";
    const method = copying || !original?.id ? "POST" : "PATCH";
    const operationId = crypto.randomUUID();
    const expectedUpdatedAt = mode === "reapply" && conflict?.latest ? conflict.latest.updatedAt : original?.updatedAt ?? "";
    const payload = { ...inputBase, ...(method === "PATCH" ? { expectedUpdatedAt } : {}), ...(copying ? { title: nextCopyTitle(title) } : {}) };
    const attemptInput: NoteInput = { ...inputBase, title: String(payload.title) };
    const attempt: NoteAttempt = { input: attemptInput, before, copy: copying };
    const operation: Pending = { path, input: { ...payload, operationId }, method, note: attempt, done: result => {
      const saved = result.note as NoteRecord;
      const latestDraft = draft;
      const changedDuringSave = Boolean(latestDraft) && (latestDraft!.title !== before.title || latestDraft!.body !== before.body || latestDraft!.questId !== before.questId);
      original = saved;
      draft = changedDuringSave && latestDraft && !copying ? { ...saved, title: latestDraft.title, body: latestDraft.body, questId: latestDraft.questId } : { ...saved };
      conflict = null; notePhase = "idle"; noteError = "";
      if (!changedDuringSave) after?.();
    } };
    // Preserve the original retry contract while keeping every note write serialized through perform().
    if (!copying && mode !== "reapply") conflict = null;
    notePhase = "saving"; noteError = ""; pending = null; refresh();
    await perform(operation);
    if (!after && !disposed && !modal?.open) {
      const target = document.querySelector<HTMLElement>(".rf-work-compare button, [data-work-focus=note-body]");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    }
  }
  function chooseNote(note: NoteRecord | null): void {
    guard(() => { original = note; draft = note ? { ...note } : emptyNote(); notePhase = "idle"; noteError = ""; conflict = null; mobileEditor = true; refresh();
      document.querySelector<HTMLInputElement>('[data-work-focus="note-title"]')?.focus(); });
  }
  const shareText = (ja: string, en: string) => getLocale() === "ja" ? ja : en;
  const shareLabel = () => shareText("Relay Memoryに共有", "Share to Relay Memory");
  const sharePath = (note: NoteRecord) => `/note-shares/${encodeURIComponent(note.id)}`;
  const shareKey = (note: NoteRecord) => `${note.id}:${note.updatedAt}`;
  function shareSummary(note: NoteRecord): string {
    const state = shareStatus?.state;
    if (shareStatus?.failed) return shareText("共有状態を確認できません", "Share status unavailable");
    if (!state) return shareText("共有状態を読込中…", "Loading share status…");
    if (!state.knowledge) return shareText("未共有", "Not shared");
    return state.sourceVersion === note.updatedAt ? shareText("共有中", "Shared") : shareText("共有中・原本に変更あり", "Shared · Original changed");
  }
  function noteShareControls(note: NoteRecord, body: HTMLTextAreaElement): HTMLElement {
    const port = options.knowledgePort!;
    const key = shareKey(note);
    if (shareStatus?.key !== key) {
      const pendingStatus: NonNullable<typeof shareStatus> = { key };
      shareStatus = pendingStatus;
      void port.knowledge<NoteShareState>(sharePath(note)).then(state => { pendingStatus.state = state; }, () => { pendingStatus.failed = true; })
        .finally(() => {
          if (shareStatus === pendingStatus && pendingStatus.indicator) pendingStatus.indicator.textContent = shareSummary(note);
        });
    }
    const trigger = button(shareLabel(), () => {
      const excerpt = dirty() ? "" : body.value.slice(body.selectionStart, body.selectionEnd);
      void openShare(note, excerpt);
    }, held());
    trigger.dataset.noteShareTrigger = "";
    const indicator = el("span", { role: "status" }, shareSummary(note));
    shareStatus.indicator = indicator;
    return el("div", { class: "rf-work-toolbar" }, trigger, indicator);
  }
  async function openShare(note: NoteRecord, excerpt: string): Promise<void> {
    const port = options.knowledgePort!;
    const path = sharePath(note);
    const content = el("div", { class: "rf-work-note-share" });
    const feedback = el("p", { role: "status" }, shareText("読込中…", "Loading…"));
    const close = button(w("cancel"), () => modal?.close());
    content.append(feedback);
    const opened = openModal(shareLabel(), content, [close]);
    if (!opened) return;
    const dialog: HTMLDialogElement = opened;
    try {
      const [current, settings, { projects }] = await Promise.all([
        port.knowledge<NoteShareState>(path),
        port.knowledge<KnowledgeSettings & { availableConnections: KnowledgeConnection[] }>("/settings"),
        port.knowledge<{ projects: { id: string; name: string }[] }>("/projects"),
      ]);
      if (!dialog.open || disposed) return;
      shareStatus = { key: shareKey(note), state: current };
      const previous = current.knowledge;
      const savedBody = note.body.replace(/\r\n?/g, "\n");
      const title = el("input", { value: previous?.title ?? note.title, maxlength: 160, required: true });
      const excerptLabel = shareText("共有する一節", "Excerpt to share");
      const text = el("textarea", { rows: 5, maxlength: 6000, required: true, "aria-label": excerptLabel }, excerpt || (savedBody.includes(previous?.content ?? "") ? previous?.content ?? "" : ""));
      const selectable = (label: string, rows: readonly (readonly [string, string])[], selected: string) => {
        const select = el("select", { "aria-label": label }, ...rows.map(([value, label]) => el("option", { value }, label)));
        select.value = selected;
        return select;
      };
      const kindLabel = shareText("種別", "Type");
      const kind = selectable(kindLabel, [["note", shareText("参考メモ", "Reference note")], ["decision", shareText("決定", "Decision")], ["constraint", shareText("制約", "Constraint")]], previous?.kind ?? "note");
      const scopeLabel = shareText("適用範囲", "Applicability");
      const scope = selectable(scopeLabel, [["", shareText("選択してください", "Choose applicability")], ["quest", "Quest"], ["project", shareText("プロジェクト", "Project")], ["global", shareText("全体共通", "Global")]], previous?.scope ?? (note.questId ? "quest" : ""));
      const quest = questSelect(previous?.questId ?? note.questId, () => {});
      const projectLabel = shareText("プロジェクト", "Project");
      const project = selectable(projectLabel, [["", "—"], ...projects.map(p => [p.id, p.name] as const)], previous?.projectId ?? "");
      const questField = field(w("quest"), quest), projectField = field(projectLabel, project);
      const recipients = settings.enabled ? settings.availableConnections.filter(connection => connection.scopes.includes("knowledge:read")
        && settings.grants.some(grant => grant.clientId === connection.clientId && grant.agentId === connection.agentId)) : [];
      const publish = button(previous ? shareText("共有版を更新", "Update shared version") : shareText("共有する", "Share"), () => {
        const input: RecordInput = { requestId: crypto.randomUUID(), expectedRevision: current.revision, sourceVersion: note.updatedAt,
          title: title.value, content: text.value, kind: kind.value, scope: scope.value };
        if (scope.value === "quest") input.questId = quest.value;
        if (scope.value === "project") input.projectId = project.value;
        void send(input, "PUT");
      });
      const revoke = button(shareText("共有を停止", "Stop sharing"), () => {
        void send({ requestId: crypto.randomUUID(), expectedRevision: current.revision }, "DELETE");
      });
      const fields = el("div", { class: "rf-work-note-share" }, field(w("title"), title), field(excerptLabel, text),
        field(kindLabel, kind), field(scopeLabel, scope), questField, projectField);
      const editCopy = shareText("先にメモを保存してください。", "Save the note before sharing edits.");
      const excerptCopy = shareText("保存済み本文の一節をそのまま選んでください。", "Use an exact excerpt from the saved note.");
      let sending = false, stale = false;
      const retry = button(shareText("同じ操作を再試行", "Retry the same action"), () => { if (uncertain) void send(uncertain.input, uncertain.method); });
      retry.hidden = true;
      let uncertain: { input: RecordInput; method: "PUT" | "DELETE" } | null = null;
      function updateControls(): void {
        questField.hidden = scope.value !== "quest"; projectField.hidden = scope.value !== "project";
        const valid = Boolean(title.value.trim() && text.value.trim() && text.value.length <= text.maxLength && savedBody.includes(text.value) && scope.value
          && (scope.value !== "quest" || quest.value) && (scope.value !== "project" || project.value));
        publish.disabled = !valid || dirty() || sending || stale || Boolean(uncertain);
        revoke.disabled = sending || stale || Boolean(uncertain);
        close.disabled = sending;
        retry.disabled = sending;
        for (const input of [title, text, kind, scope, quest, project]) input.disabled = sending || Boolean(uncertain);
      }
      async function send(input: RecordInput, method: "PUT" | "DELETE"): Promise<void> {
        if (sending) return;
        sending = true; updateControls();
        feedback.textContent = shareText("保存中…", "Saving…");
        try {
          const result = await port.knowledge<NoteShareState>(path, input, method);
          uncertain = null; retry.hidden = true;
          if (disposed || !dialog.open) return;
          shareStatus = { key: shareKey(note), state: result };
          const item = result.knowledge;
          const saved = method === "DELETE" ? !item : item && item.content === input.content
            && result.sourceVersion === note.updatedAt && item.title === title.value.trim()
            && item.kind === input.kind && item.scope === input.scope
            && (item.questId ?? undefined) === input.questId && (item.projectId ?? undefined) === input.projectId;
          if (!saved || result.revision !== current.revision + 1) {
            stale = true;
            feedback.textContent = shareText("共有状態が変わりました。閉じて最新版を確認してください。", "The share changed. Close and review the current version.");
            return;
          }
          message = () => w("saved");
          dialog.close();
        } catch (error) {
          const status = (error as { status?: number }).status;
          uncertain = !status || status === 408 || status >= 500 ? { input, method } : null;
          retry.hidden = !uncertain;
          stale = status === 409;
          feedback.textContent = uncertain ? shareText("結果が不明です。同じ操作を再試行できます。", "Result unknown. You can retry the same action.")
            : stale ? shareText("原本か共有版が変更されました。閉じて最新版を確認してください。", "The note or share changed. Close and review the current version.") : errorText(error);
        } finally {
          sending = false; updateControls();
        }
      }
      dialog.addEventListener("cancel", event => { if (sending) event.preventDefault(); });
      dialog.addEventListener("close", () => {
        if (stale || uncertain) { shareStatus = null; void load(); }
        refresh();
        document.querySelector<HTMLElement>("[data-note-share-trigger]")?.focus();
      });
      fields.addEventListener("input", updateControls);
      fields.addEventListener("change", updateControls);
      feedback.textContent = dirty() ? editCopy : excerptCopy;
      content.prepend(el("p", {}, shareSummary(note)),
        el("p", {}, shareText("現在と今後のRelay Memory閲覧承認済みAIが読めます。適用範囲で共有先は制限されません。", "Current and future approved Relay Memory readers can read this. Applicability does not restrict access.")),
        recipients.length ? el("ul", {}, ...recipients.map(connection => el("li", {}, `${connection.clientName} · ${connection.agentId}`)))
          : el("p", {}, shareText("現在、閲覧を承認したAIはありません。", "There are no approved readers right now.")));
      if (previous) content.append(el("details", { open: current.sourceVersion !== note.updatedAt }, el("summary", {}, shareText("前回共有した内容", "Previously shared")), el("p", {}, previous.title), el("blockquote", {}, previous.content)));
      content.append(fields, el("div", { class: "rf-work-toolbar" }, publish, ...(previous ? [revoke] : []), retry));
      updateControls();
    } catch (error) {
      if (dialog.open && !disposed) feedback.textContent = errorText(error);
    }
  }
  function notesScreen(): HTMLElement {
    const list = el("div", { class: "rf-work-note-list" }, button(wn("addNote"), () => chooseNote(null), held()), ...data.notes.filter(n => includeArchived || !n.archived).map(n => button(`${n.archived ? `[${w("archive")}] ` : ""}${n.title}`, () => chooseNote(n))));
    const checkbox = el("input", { type: "checkbox", checked: includeArchived }); checkbox.addEventListener("change", () => { includeArchived = checkbox.checked; refresh(); });
    list.prepend(el("label", { class: "rf-work-check" }, checkbox, el("span", {}, w("archived"))));
    const editor = el("div", { class: "rf-work-note-editor" });
    if (draft) {
      const title = el("input", { value: draft.title, maxlength: 120, required: true, "data-work-focus": "note-title" }); title.addEventListener("input", () => { draft!.title = title.value; noteInputChanged(); });
      const body = el("textarea", { rows: 18, maxlength: 50000, "aria-label": w("body"), "data-work-focus": "note-body" }, draft.body); body.addEventListener("input", () => { draft!.body = body.value; noteInputChanged(); });
      const quest = questSelect(draft.questId, value => { draft!.questId = value; noteInputChanged(); });
      if (conflict) {
        const latest = conflict.latest;
        const compare = el("section", { class: "rf-work-compare", role: "group", "aria-label": wn("conflictTitle") },
          el("h3", {}, wn("conflictTitle")),
          el("p", {}, wn("conflictDraftNote")),
          el("div", { class: "rf-work-compare-grid" },
            el("article", { class: "rf-work-compare-side" },
              el("h4", {}, wn("conflictDraftHeading")),
              el("p", { class: "rf-work-compare-title", "data-conflict-draft-title": "true" }, draft.title),
              el("pre", { class: "rf-work-compare-body", "data-conflict-draft-body": "true" }, draft.body)),
            el("article", { class: "rf-work-compare-side" },
              el("h4", {}, wn("conflictLatestHeading")),
              el("p", { class: "rf-work-compare-title" }, latest?.title ?? w("empty")),
              el("pre", { class: "rf-work-compare-body" }, latest?.body ?? ""))),
          el("p", { class: "rf-work-compare-hint" }, wn("conflictReapplyHint")),
          el("div", { class: "rf-work-toolbar" },
            button(wn("conflictCopy"), () => { void copyToClipboard(`${title.value}\n\n${body.value}`); }),
            button(wn("conflictSaveAsNew"), () => { void saveNote(undefined, "copy"); }, held() || !title.value.trim()),
            button(wn("conflictMerge"), () => mergeConflict()),
            button(wn("conflictReapply"), () => confirmAction(wn("conflictReapply"), () => { void saveNote(undefined, "reapply"); }, wn("conflictReapplyHint")), held() || !latest || !title.value.trim())),
          conflict.feedback ? el("p", { class: "rf-work-status", role: "status" }, conflict.feedback) : null);
        editor.append(compare);
      }
      const save = button(pending?.note ? wn("retrySave") : w("save"), () => {
        if (notePhase === "failed" && pending) { void retryNoteSave(); return; }
        void saveNote();
      }, pending?.note ? busy || isOffline() : held() || notePhase === "conflict" || !dirty());
      save.dataset.noteSave = "true";
      const discard = button(w("discard"), () => { resetNoteState(); refresh(); }, busy || pending !== null);
      discard.dataset.noteDiscard = "true";
      editor.append(button(w("list"), () => guard(() => { mobileEditor = false; refresh(); })), field(w("title"), title), field(w("body"), body), field(w("quest"), quest), noteStatus(), el("div", { class: "rf-work-toolbar" }, save, discard, ...(original ? [button(w(original.archived ? "restore" : "archive"), () => guard(() => { void write(`/notes/${original!.id}`, { archived: !original!.archived, expectedUpdatedAt: original!.updatedAt }, "PATCH", result => { original = result.note as NoteRecord; draft = { ...original }; conflict = null; notePhase = "idle"; }); }), held() || notePhase === "conflict")] : [])));
      if (original && !original.archived && options.knowledgePort) {
        body.dataset.noteVersion = shareKey(original);
        editor.append(noteShareControls(original, body));
      }
    } else editor.append(el("p", {}, w("empty")));
    return el("section", { class: "rf-screen rf-work-screen" }, screenHeader({ title: w("notes"), question: "" }), status(), el("div", { class: "rf-work-notes", "data-editor": String(mobileEditor) }, list, editor));
  }
  function calendarScreen(): HTMLElement {
    const mobile = window.matchMedia("(max-width:900px)").matches;
    const today = localDate(new Date(), timezone());
    const first = calendarMode === "month" ? `${calendarDate.slice(0, 7)}-01` : calendarDate;
    const from = calendarMode === "day" ? first : addDays(first, -new Date(`${first}T12:00:00Z`).getUTCDay());
    const count = calendarMode === "month" ? 42 : calendarMode === "day" ? 1 : 7, to = addDays(from, count - 1);
    if (calendarSelected < from || calendarSelected > to) calendarSelected = today >= from && today <= to ? today : from;
    const events = calendarItems(options.quests(), data.entries, from, to, timezone()).filter(item => item.title.toLowerCase().includes(query.toLowerCase()));
    const search = el("input", { type: "search", value: query, placeholder: w("search"), "aria-label": w("search"), "data-work-focus": "calendar-search" }); search.addEventListener("input", () => { query = search.value; refresh(); });
    const navigateDate = (direction: number) => { if (calendarMode !== "month") calendarDate = addDays(calendarDate, direction * (calendarMode === "day" ? 1 : 7)); else { const at = new Date(`${calendarDate.slice(0, 7)}-01T12:00:00Z`); at.setUTCMonth(at.getUTCMonth() + direction); calendarDate = at.toISOString().slice(0, 10); } refresh(); };
    const eventButton = (item: (typeof events)[number]) => {
      const node = button(`${w(item.kind)} · ${item.time || "—"} ${item.title}${item.minutes > 0 || item.kind === "recorded" ? ` · ${minutes(item.minutes)}` : ""}`, () => {
        if (item.entryId) { historyOpen = true; entryDraft = { ...data.entries.find(e => e.id === item.entryId)! }; openHistory(); } else options.navigate("quests", item.questId);
      }); node.classList.add("rf-work-event"); node.dataset.kind = item.kind;
      if (calendarMode !== "month" && item.time && item.minutes > 0) { node.classList.add("rf-work-timed-event"); const [hour, minute] = item.time.split(":").map(Number); const start = hour! * 60 + minute!; node.style.top = `${start / 1440 * 100}%`; node.style.height = `${Math.max(28, Math.min(item.minutes, 1440 - start) / 1440 * 720)}px`; }
      return node;
    };
    const days = Array.from({ length: count }, (_, i) => {
      const date = addDays(from, i), dayItems = events.filter(item => item.date === date);
      if (mobile && calendarMode === "month") {
        const choose = button(`${Number(date.slice(-2))}${dayItems.length ? ` · ${dayItems.length}` : ""}`, () => { calendarSelected = date; refresh(); });
        choose.setAttribute("aria-label", `${date} (${dayItems.length})`); choose.setAttribute("aria-pressed", String(date === calendarSelected));
        return el("section", { class: "rf-work-calendar-day rf-work-compact-day", "data-today": String(date === today) }, choose);
      }
      const day = el("section", { class: "rf-work-calendar-day", "data-today": String(date === today), "aria-label": date }, el("h2", {}, new Intl.DateTimeFormat(getLocale(), { timeZone: "UTC", month: "short", day: "numeric", weekday: "short" }).format(new Date(`${date}T12:00:00Z`))));
      if (calendarMode === "month") { day.append(...dayItems.map(eventButton)); return day; }
      const showClock = calendarMode === "day" || mobile || i === 0;
      const axis = el("div", { class: "rf-work-hours", "data-clock": String(showClock) }, ...Array.from({ length: 24 }, (_, hour) => el("span", { style: `top:${hour / 24 * 100}%`, class: "rf-work-hour", "aria-hidden": "true" }, `${hour}:00`)));
      const timed = dayItems.filter(item => item.time && item.minutes > 0);
      // Equal lanes keep overlapping events selectable without hiding the time axis.
      const ends: number[] = [], lanes = timed.map(item => { const [h, m] = item.time.split(":").map(Number); const start = h! * 60 + m!; let lane = ends.findIndex(end => end <= start); if (lane < 0) lane = ends.length; ends[lane] = start + item.minutes; return lane; });
      timed.forEach((item, i) => { const node = eventButton(item), gutter = showClock ? 44 : 4; node.title = node.textContent!; node.setAttribute("aria-label", node.textContent!); node.textContent = `${w(item.kind)} · ${item.title}`; node.style.left = `calc(${gutter}px + (100% - ${gutter + 4}px) * ${lanes[i]! / ends.length})`; node.style.width = `calc((100% - ${gutter + 4}px) / ${ends.length})`; axis.append(node); });
      if (!mobile || calendarMode === "day" || date === calendarSelected) selections.push(calendarSelection(axis, { label: `${date} · ${w("selectTime")}`, busy: active => { selecting = active; }, select: (start, end) => selectRange(date, start, end) }));
      day.append(el("div", { class: "rf-work-all-day" }, ...dayItems.filter(item => !item.time || item.minutes === 0).map(eventButton)), axis); return day;
    });
    const daySelector = mobile && calendarMode !== "day" ? calendarMode === "week" ? el("div", { class: "rf-work-day-selector" }, ...Array.from({ length: 7 }, (_, i) => { const date = addDays(from, i); const choose = button(String(Number(date.slice(-2))), () => { calendarSelected = date; refresh(); }); choose.setAttribute("aria-label", date); choose.setAttribute("aria-pressed", String(date === calendarSelected)); return choose; })) : el("div", { class: "rf-work-day-selector" }, ...Array.from({ length: 7 }, (_, i) => el("span", {}, new Intl.DateTimeFormat(getLocale(), { timeZone: "UTC", weekday: "narrow" }).format(new Date(`${addDays(from, i)}T12:00:00Z`))))) : null;
    const agenda = mobile && calendarMode === "month" ? el("section", { class: "rf-work-day-agenda" }, el("h2", {}, calendarSelected), ...events.filter(item => item.date === calendarSelected).map(eventButton)) : null;
    return el("section", { class: "rf-screen rf-work-screen" }, screenHeader({ title: w("calendar"), question: `${from} — ${to} · ${timezone()}` }), status(), el("div", { class: "rf-work-toolbar" }, segmentControl(w("view"), ["month", "week", "day"].map(id => ({ id, label: w(id as "month" | "week" | "day") })), calendarMode, id => { calendarMode = id; if (id === "day") calendarDate = calendarSelected; refresh(); }), button(w("previous"), () => navigateDate(-1)), button(w("today"), () => { calendarDate = today; calendarSelected = today; refresh(); }), button(w("next"), () => navigateDate(1)), search), ...(calendarMode !== "month" ? [el("p", { class: "rf-work-selection-hint" }, w("selectionHint"))] : events.length === 0 ? [el("p", { class: "rf-work-selection-hint" }, w("empty"), " ", button(w("week"), () => { calendarMode = "week"; calendarDate = calendarSelected; refresh(); }))] : []), daySelector, el("div", { class: "rf-work-calendar", "data-mode": calendarMode }, ...(mobile && calendarMode === "week" ? [days[Math.floor((Date.parse(calendarSelected) - Date.parse(from)) / 86400000)]!] : days)), agenda, el("h2", {}, w("unscheduled")), ...options.quests().filter(q => q.lifecycleState === "active" && !q.scheduledDate && !q.dueDate && q.title.toLowerCase().includes(query.toLowerCase())).map(q => button(q.title, () => options.navigate("quests", q.id))));
  }
  function selectRange(date: string, from: number, to: number): void {
    if (held()) return;
    let startAt: string, stopAt: string;
    try { startAt = wallClockInstant(date, from, timezone()); stopAt = wallClockInstant(date, to, timezone()); }
    catch { message = () => w("invalidTime"); refresh(); return; }
    const future = Date.parse(stopAt) > Date.now();
    let questId = timerQuest || options.quests().find(q => q.lifecycleState === "active" && q.kind !== "reward" && !q.humanRequest)?.id || "";
    const kind = el("select", {}, el("option", { value: "recorded", selected: !future, disabled: future }, w("recorded")), el("option", { value: "schedule", selected: future }, w("schedule")));
    openModal(`${date} · ${clockTime(from)} — ${clockTime(to)}`, el("div", { class: "rf-work-history" }, field(w("view"), kind), field(w("quest"), questSelect(questId, value => { questId = value; }, false, true)), el("p", {}, timezone())), [
      button(w("confirm"), () => {
        if (!questId) return;
        if (kind.value === "schedule") { modal?.close(); options.schedule(questId, date, clockTime(from), to - from); }
        else { entryDraft = { id: "", questId, note: "", startAt, stopAt, archived: false, updatedAt: "" }; modal?.close(); openHistory(); }
      }), button(w("cancel"), () => modal?.close()),
    ]);
  }
  function dateInput(value: string, change: (value: string) => void): HTMLInputElement {
    const date = value ? new Date(value) : new Date(); const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const node = el("input", { type: "datetime-local", value: local, required: true }); node.addEventListener("change", () => {
      node.setCustomValidity(""); if (!node.value) return;
      const at = new Date(node.value), normalized = new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      if (normalized !== node.value) { node.setCustomValidity(w("invalidTime")); node.reportValidity(); return; }
      change(at.toISOString());
    }); return node;
  }
  function openHistory(): void {
    if (modal?.open) return;
    const body = el("div", { class: "rf-work-history" });
    if (entryDraft) {
      const edit = entryDraft;
      const note = el("input", { value: edit.note, maxlength: 1000 }); note.addEventListener("input", () => { edit.note = note.value; });
      body.append(el("div", { "data-work-modal-status": "true" }, status()), field(w("quest"), questSelect(edit.questId, value => { edit.questId = value; }, false)), field(`${w("from")} (${zone})`, dateInput(edit.startAt, value => { edit.startAt = value; })), field(`${w("to")} (${zone})`, dateInput(edit.stopAt, value => { edit.stopAt = value; })), field(w("body"), note), button(w("save"), () => {
        if (![...body.querySelectorAll<HTMLInputElement>("input")].every(input => input.reportValidity())) return;
        void write(edit.id ? `/entries/${edit.id}` : "/entries", { questId: edit.questId, startAt: edit.startAt, stopAt: edit.stopAt, note: edit.note, ...(edit.id ? { expectedUpdatedAt: edit.updatedAt } : {}) }, edit.id ? "PATCH" : "POST", () => { entryDraft = null; modal?.close(); });
      }, held()), ...(edit.id ? [button(w(edit.archived ? "restore" : "archive"), () => { void write(`/entries/${edit.id}`, { archived: !edit.archived, expectedUpdatedAt: edit.updatedAt }, "PATCH", () => { entryDraft = null; modal?.close(); }); }, held())] : []));
    } else {
      const daily: Record<string, number> = {};
      for (const entry of data.entries) for (const [day, value] of Object.entries(splitEntryDays(entry, timezone()))) daily[day] = (daily[day] ?? 0) + value;
      const today = localDate(new Date(), timezone()), weekStart = addDays(today, -new Date(`${today}T12:00:00Z`).getUTCDay());
      body.append(el("p", {}, `${w("today")}: ${minutes(daily[today] ?? 0)} · ${w("week")}: ${minutes(Object.entries(daily).filter(([day]) => day >= weekStart && day <= today).reduce((sum, [, value]) => sum + value, 0))}`),
        button(w("add"), () => { entryDraft = { id: "", questId: timerQuest || options.quests().find(q => q.kind !== "reward")?.id || "", note: "", startAt: new Date(Date.now() - 3600000).toISOString(), stopAt: new Date().toISOString(), archived: false, updatedAt: "" }; modal?.close(); openHistory(); }, held()));
      for (const quest of options.quests()) { const totals = timeTotals(quest, data.entries, data.preferences.timeSource); if (totals.nativePresent || totals.togglPresent) body.append(el("p", {}, `${quest.title}: ${totals.selectedMinutes === null ? `Guilduo: ${totals.nativePresent ? minutes(totals.native) : "—"} · Toggl: ${totals.togglPresent ? minutes(totals.toggl) : "—"}` : minutes(totals.selectedMinutes)}`)); }
      for (const entry of [...data.entries].sort((a, b) => b.startAt.localeCompare(a.startAt))) body.append(button(`${entry.archived ? `[${w("archive")}] ` : ""}${options.quests().find(q => q.id === entry.questId)?.title ?? entry.questId} · ${new Date(entry.startAt).toLocaleString(getLocale(), { timeZone: timezone() })} · ${minutes(entrySeconds(entry) / 60)}${entry.stopAt ? "" : ` (${w("provisional")})`}`, () => { entryDraft = { ...entry }; modal?.close(); openHistory(); }, !entry.stopAt));
    }
    openModal(w("history"), body, [button(w("cancel"), () => { entryDraft = null; modal?.close(); historyOpen = false; })]);
  }
  function renderTimer(): HTMLElement {
    // Without a storage port the timer can never run; keep the shell free of a dead bar.
    if (!options.port) return el("section", { class: "rf-work-timer", hidden: true });
    const running = current();
    const selector = questSelect(timerQuest || running?.questId || "", value => { timerQuest = value; renderTimerHost(); }, false, true); selector.disabled = held();
    const action = button(w(running ? (timerQuest && timerQuest !== running.questId ? "switch" : "stop") : "start"), () => {
      const switchTo = running && timerQuest && timerQuest !== running.questId;
      const apply = () => { void write(running && !switchTo ? "/timer/stop" : "/timer/start", { questId: timerQuest || running?.questId, expectedEntryId: running?.id ?? "", ...(running ? { expectedUpdatedAt: running.updatedAt } : {}) }); };
      if (switchTo) confirmAction(w("switch"), apply); else apply();
    }, held() || (!running && !timerQuest));
    const elapsed = el("span", { "data-work-elapsed": "true", class: "rf-work-elapsed", hidden: !running }, elapsedText());
    return el("section", { class: "rf-work-timer", "aria-label": w("time"), "data-running": running ? "true" : "false" }, selector, elapsed, action, button(w("history"), () => { entryDraft = null; historyOpen = true; openHistory(); }, !loaded), ...(message() || !loaded ? [status()] : []));
  }
  function flushTrack(): void {
    if (queuedTrack === undefined || disposed || failed) return;
    if (held()) { if (loaded) window.setTimeout(flushTrack, 500); return; }
    const questId = queuedTrack, running = current();
    queuedTrack = undefined;
    if (questId === null) { if (running) void write("/timer/stop", { questId: running.questId, expectedEntryId: running.id, expectedUpdatedAt: running.updatedAt }); return; }
    if (running?.questId === questId) return;
    void write("/timer/start", { questId, expectedEntryId: running?.id ?? "", ...(running ? { expectedUpdatedAt: running.updatedAt } : {}) });
  }
  function elapsedText(): string { const running = current(); if (!running) return "00:00:00"; const seconds = Math.floor(entrySeconds(running)); return `${w("provisional")} ${[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, "0")).join(":")}`; }
  function renderTimerHost(): void { if (timerHost && !disposed) replaceChildren(timerHost, renderTimer()); }
  function settings(): HTMLElement {
    const preference = preferenceDraft ?? { timeSource: data.preferences.timeSource, timezone: timezone(), expectedUpdatedAt: data.preferences.updatedAt };
    const source = el("select", { "data-work-focus": "time-source" }, ...(["native", "toggl", "separate"] as TimeSource[]).map(id => el("option", { value: id, selected: preference.timeSource === id }, w(id))));
    const tz = el("input", { value: preference.timezone, maxlength: 80, "data-work-focus": "timezone" });
    source.addEventListener("change", () => { preferenceDraft = { ...preference, timeSource: source.value as TimeSource, timezone: tz.value }; });
    tz.addEventListener("input", () => { preferenceDraft = { ...preference, timeSource: source.value as TimeSource, timezone: tz.value }; });
    source.disabled = held(); tz.disabled = held();
    const restore = el("input", { type: "file", accept: ".json,application/json", "aria-label": w("import"), disabled: held() });
    restore.addEventListener("change", () => {
      const file = restore.files?.[0]; if (!file) return;
      if (file.size > 1100000) { message = () => w("capacity"); refresh(); return; }
      void file.text().then(content => { const backup: unknown = JSON.parse(content); restore.value = ""; confirmAction(w("import"), () => { void write("/import", { expectedRevision: data.revision, backup }); }, shareText("復元するとメモの共有は解除されます。", "Restoring a backup stops note sharing.")); }).catch(error => { message = () => errorText(error); refresh(); });
    });
    return el("section", { class: "rf-screen-region rf-work-settings", "aria-label": w("time") }, el("h2", {}, w("time")), status(), field(w("source"), source), field(w("timezone"), tz), button(w("save"), () => { void write("/preferences", { timeSource: source.value, timezone: tz.value, expectedUpdatedAt: preference.expectedUpdatedAt }, "PUT", () => { preferenceDraft = null; }); }, held()),
      button(w("export"), () => { void options.port?.productivity<RecordInput>("/export").then(backup => { if (disposed || !backup || backup.format !== "guilduo-productivity") return; const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })); const link = el("a", { href: url, download: `guilduo-work-${localDate()}.json` }); link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }).catch(error => { message = () => errorText(error); refresh(); }); }, !loaded || busy), field(w("import"), restore),
      button(w("delete"), () => confirmAction(w("delete"), () => { void write("", { expectedRevision: data.revision, confirm: "delete-productivity" }, "DELETE", () => { original = null; draft = null; }); }), held()));
  }
  const tick = window.setInterval(() => { if (disposed) return; const elapsed = timerHost?.querySelector("[data-work-elapsed]"); if (elapsed) elapsed.textContent = elapsedText(); }, 1000);
  const poll = window.setInterval(() => { if (!dirty() && !modal?.open && document.visibilityState !== "hidden") void load(); }, 30000);
  const resume = () => { renderTimerHost(); if (!dirty() && !modal?.open && !busy) void load(); };
  const timerSize = new ResizeObserver(() => { if (timerHost) document.documentElement.style.setProperty("--work-timer-height", `${timerHost.getBoundingClientRect().height}px`); });
  const unload = (event: BeforeUnloadEvent) => { if (dirty() || busy || pending) { event.preventDefault(); event.returnValue = ""; } };
  window.addEventListener("beforeunload", unload); window.addEventListener("online", resume); window.addEventListener("offline", renderTimerHost); window.addEventListener("focus", resume);
  return {
    guard, dirty, busy: () => busy || pending !== null || selecting || Boolean(modal?.open), load,
    clearCalendar() { const previous = selections; selections = []; previous.forEach(dispose => dispose()); },
    attachTimer(host: HTMLElement) { timerHost = host; timerSize.observe(host); renderTimerHost(); },
    /** Starts (or switches) the native timer for a Quest, or stops it with null; for surfaces with their own start button. */
    track(questId: string | null): void { queuedTrack = questId; flushTrack(); },
    trackedQuest: () => (queuedTrack !== undefined ? queuedTrack : current()?.questId ?? null),
    history: openHistory,
    renderTimer: renderTimerHost,
    screen: (id: "calendar" | "notes") => ({ main: id === "calendar" ? calendarScreen() : notesScreen() }), settings,
    relatedNotes(questId: string): HTMLElement { return el("div", {}, ...data.notes.filter(n => !n.archived && n.questId === questId).map(n => button(n.title, () => guard(() => { original = n; draft = { ...n }; mobileEditor = true; options.navigate("notes"); })))); },
    totals(quest: Quest): string { if (!loaded) return "—"; const value = timeTotals(quest, data.entries, data.preferences.timeSource); return value.selectedMinutes === null ? `Guilduo: ${value.nativePresent ? minutes(value.native) : "—"} · Toggl: ${value.togglPresent ? minutes(value.toggl) : "—"}` : minutes(value.selectedMinutes); },
    preserveFocus() {
      const node = document.activeElement;
      const field = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement ? node : null;
      const key = field?.dataset.workFocus;
      const start = field?.selectionStart, end = field?.selectionEnd;
      // The excerpt is still selected when focus has moved to the share button.
      const selector = '.rf-work-notes textarea[data-note-version]';
      const body = document.querySelector<HTMLTextAreaElement>(selector);
      const selection = body && body.selectionEnd > body.selectionStart
        ? { start: body.selectionStart, end: body.selectionEnd, direction: body.selectionDirection } : null;
      const sharing = node instanceof HTMLElement && node.hasAttribute("data-note-share-trigger");
      return () => {
        const next = body && document.querySelector<HTMLTextAreaElement>(selector);
        const sameNote = next && body.dataset.noteVersion === next.dataset.noteVersion && body.value === next.value;
        if (key) {
          const target = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-work-focus="${key}"]`);
          target?.focus({ preventScroll: true });
          if (target && start != null && end != null && (field !== body || sameNote)) target.setSelectionRange(start, end);
        }
        if (next && sameNote) {
          if (selection) next.setSelectionRange(selection.start, selection.end, selection.direction);
          if (sharing) next.closest(".rf-work-notes")?.querySelector<HTMLElement>("[data-note-share-trigger]")?.focus({ preventScroll: true });
        }
      };
    },
    dispose() { disposed = true; selections.forEach(dispose => dispose()); selections = []; timerSize.disconnect(); document.documentElement.style.removeProperty("--work-timer-height"); window.clearInterval(tick); window.clearInterval(poll); window.removeEventListener("beforeunload", unload); window.removeEventListener("online", resume); window.removeEventListener("offline", renderTimerHost); window.removeEventListener("focus", resume); modal?.close(); modal?.remove(); timerHost = null; },
  };
}
