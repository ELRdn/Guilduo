import {
  ArrowRight,
  Circle,
  CircleCheck,
  CircleDot,
  Clock3,
  Paperclip,
  Send,
  Square,
  SquareCheck,
  createElement,
  type IconNode,
} from "lucide";
import type { HumanRequestForm, Quest } from "../../types/questforge.ts";
import { el, replaceChildren } from "../relay-forge/primitives/dom.ts";
import { tx } from "./copy.ts";
import { reviewTx } from "./review-panel-copy.ts";
import "./review-panel.css";

export interface ReviewDraft {
  mode: "approve" | "revise" | "";
  comment: string;
  selectedIds: string[];
  answerText: string;
}

let panelSeq = 0;
const editorObservers = new WeakMap<HTMLElement, MutationObserver>();

/** The operation panel for a human confirmation request or an Agent handoff review. */
export function reviewPanel(args: {
  quest: Quest;
  busy: boolean;
  editor: HTMLElement | null;
  draft: ReviewDraft;
  attachmentNames?: () => string[];
  hasAttachments: () => boolean;
  discardAttachments: () => void;
  onSubmit: (action: "approve" | "revise" | "answer", draft: ReviewDraft) => void;
  onDefer: (draft: ReviewDraft) => void;
  recipient: string;
  canSend: boolean;
}): HTMLElement {
  const { quest, draft } = args;
  const request = quest.humanRequest ?? null;
  const form: HumanRequestForm | undefined = request?.form;
  const kind = form?.kind;
  const options = form?.options ?? [];
  const hasRequest = request !== null;
  const requireApproval = form ? form.kind === "approval" || form.requireApproval : true;
  const hasOptions = kind === "single" || kind === "multiple" || kind === "image";
  const scope = request?.checkTarget || quest.title;
  const recipient = args.recipient.trim() || quest.requester?.label || quest.assignee.label || "Agent";
  const uid = `rp-${++panelSeq}`;
  const errorId = `${uid}-err`;
  const commentId = `${uid}-comment`;
  const answerId = `${uid}-answer`;
  const optionsId = `${uid}-options`;

  let attachOpen = false;
  let activeDialog: HTMLDialogElement | null = null;
  let errorEl: HTMLElement | null = null;
  let optionGroup: HTMLElement | null = null;
  let firstOptionButton: HTMLButtonElement | null = null;
  let answerTextarea: HTMLTextAreaElement | null = null;
  let commentTextarea: HTMLTextAreaElement | null = null;
  let deferLabel: HTMLElement | null = null;
  let attachStateEl: HTMLElement | null = null;
  let editorObserver: MutationObserver | null = null;
  let confirmCheckbox: HTMLInputElement | null = null;
  let previewButton: HTMLButtonElement | null = null;

  function resetConfirmation(): void {
    if (!confirmCheckbox || !previewButton) return;
    confirmCheckbox.checked = false;
    previewButton.disabled = true;
  }

  const root = el("div", { class: "rp-root", "data-rp-root": "", "data-quest-id": quest.id });
  const glyph = (icon: IconNode, size = 18) => createElement(icon, { width: size, height: size, "stroke-width": 1.75, "aria-hidden": "true" });
  const isBackdropClick = (dialog: HTMLDialogElement, event: MouseEvent): boolean => {
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };

  const currentAction = (): "approve" | "revise" | "answer" => {
    if (!requireApproval) return "answer";
    return draft.mode === "revise" ? "revise" : "approve";
  };
  const actionLabel = (action: "approve" | "revise" | "answer") => (
    action === "approve" ? reviewTx("承認") : action === "revise" ? reviewTx("修正依頼") : reviewTx("回答")
  );
  const isDirty = () => draft.comment.trim().length > 0 || draft.answerText.trim().length > 0
    || draft.selectedIds.length > 0 || args.hasAttachments();

  function updateMeta(): void {
    if (deferLabel) deferLabel.textContent = isDirty() ? reviewTx("下書きで保留") : reviewTx("あとで");
    if (attachStateEl) attachStateEl.textContent = args.hasAttachments() ? reviewTx("あり") : "";
  }

  function clearError(): void {
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    optionGroup?.removeAttribute("aria-invalid");
    answerTextarea?.removeAttribute("aria-invalid");
    commentTextarea?.removeAttribute("aria-invalid");
  }

  function showError(message: string, focusTarget: HTMLElement | null, invalidTarget: HTMLElement | null): void {
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
    invalidTarget?.setAttribute("aria-invalid", "true");
    focusTarget?.focus({ preventScroll: true });
    focusTarget?.scrollIntoView?.({ block: "center" });
  }

  type ValidationResult =
    | { ok: true }
    | { ok: false; message: string; focus: HTMLElement | null; invalid: HTMLElement | null };

  function validate(): ValidationResult {
    if (hasOptions) {
      if (options.length === 0) {
        return { ok: false, message: reviewTx("候補を読み込めませんでした。"), focus: null, invalid: optionGroup };
      }
      const ids = new Set(options.map(option => option.id));
      if (kind === "multiple" || (kind === "image" && (form?.max !== undefined || form?.min !== undefined))) {
        const selected = draft.selectedIds;
        const unique = new Set(selected);
        const invalid = selected.some(id => !ids.has(id)) || unique.size !== selected.length;
        const min = form?.min ?? 1;
        const max = form?.max ?? options.length;
        if (invalid || unique.size < min || unique.size > max) {
          return {
            ok: false,
            message: reviewTx("選択する件数を確認してください。"),
            focus: firstOptionButton,
            invalid: optionGroup,
          };
        }
      } else {
        const selected = draft.selectedIds;
        if (selected.length !== 1 || !ids.has(selected[0] ?? "")) {
          return { ok: false, message: reviewTx("候補を選んでください。"), focus: firstOptionButton, invalid: optionGroup };
        }
      }
    }
    if (kind === "text" && !draft.answerText.trim()) {
      return { ok: false, message: reviewTx("回答を入力してください。"), focus: answerTextarea, invalid: answerTextarea };
    }
    if (currentAction() === "revise" && !draft.comment.trim()) {
      return { ok: false, message: reviewTx("直してほしい点を入力してください。"), focus: commentTextarea, invalid: commentTextarea };
    }
    return { ok: true };
  }

  function selectedLabels(): string[] {
    if (!hasOptions) return [];
    return options
      .map((option, index) => ({ option, index }))
      .filter(({ option }) => draft.selectedIds.includes(option.id))
      .map(({ option, index }) => (
        kind !== "image" && options.length > 1
          ? `${String.fromCharCode(65 + index)}. ${option.label}`
          : option.label
      ));
  }

  function openSwitchDialog(target: "approve" | "revise", opener: HTMLElement): void {
    if (activeDialog) return;
    const titleId = `${uid}-switch-title`;
    const noteId = `${uid}-switch-note`;
    const title = target === "approve" ? reviewTx("「承認する」に切り替えますか？") : reviewTx("「直してほしい」に切り替えますか？");
    const note = reviewTx("入力中のコメントと添付を破棄します。選択はそのまま残ります。まだ送信されません。");
    const safe = el("button", { type: "button", class: "rp-button", "data-rp-switch-cancel": "" }, reviewTx("編集を続ける"));
    const confirm = el("button", { type: "button", class: "rp-button rp-button-warn", "data-rp-switch-confirm": "" }, reviewTx("破棄して切り替える"));
    const dialog = el("dialog", { class: "rp-dialog", "aria-labelledby": titleId, "aria-describedby": noteId },
      el("div", { class: "rp-dialog-head" }, el("h2", { class: "rp-dialog-title", id: titleId }, title)),
      el("div", { class: "rp-dialog-body" }, el("p", { class: "rp-dialog-note", id: noteId }, note)),
      el("div", { class: "rp-dialog-foot" }, safe, confirm));
    const close = (restoreFocus: boolean) => {
      if (activeDialog === dialog) activeDialog = null;
      if (dialog.open) dialog.close();
      dialog.remove();
      if (restoreFocus && opener.isConnected) opener.focus({ preventScroll: true });
    };
    safe.addEventListener("click", () => close(true));
    confirm.addEventListener("click", () => {
      close(false);
      if (!root.isConnected || args.busy) return;
      args.discardAttachments();
      draft.comment = "";
      draft.mode = target;
      clearError();
      paint();
      commentTextarea?.focus({ preventScroll: true });
    });
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      close(true);
    });
    dialog.addEventListener("click", event => {
      if (event.target === dialog && isBackdropClick(dialog, event)) close(true);
    });
    dialog.addEventListener("close", () => {
      if (dialog.isConnected) dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
    });
    activeDialog = dialog;
    document.body.append(dialog);
    dialog.showModal();
    safe.focus({ preventScroll: true });
  }

  function chooseMode(target: "approve" | "revise", opener: HTMLElement): void {
    if (args.busy || draft.mode === target) return;
    const dirty = Boolean(draft.mode) && (draft.comment.trim().length > 0 || args.hasAttachments());
    if (!dirty) {
      draft.mode = target;
      clearError();
      paint();
      commentTextarea?.focus({ preventScroll: true });
      return;
    }
    openSwitchDialog(target, opener);
  }

  function openSendDialog(opener: HTMLElement): void {
    if (activeDialog) return;
    const action = currentAction();
    const titleId = `${uid}-dialog-title`;
    const noteId = `${uid}-dialog-note`;
    const signature = () => JSON.stringify([currentAction(), draft.mode, draft.comment, draft.selectedIds, draft.answerText, args.attachmentNames?.(), args.hasAttachments(), args.canSend, recipient]);
    const openedSignature = signature();
    const row = (label: string, value: string | HTMLElement, strong = false): HTMLElement => {
      const content = typeof value === "string" && strong ? el("strong", {}, value) : value;
      return el("div", {}, el("dt", {}, label), el("dd", {}, content));
    };
    const rows: HTMLElement[] = [
      row(reviewTx("宛先"), recipient),
      row(reviewTx("送る内容"), actionLabel(action), true),
    ];
    const labels = selectedLabels();
    if (labels.length > 0) {
      rows.push(row(reviewTx("選んだ項目"), el("ul", { class: "rp-receipt-list" }, ...labels.map(label => el("li", {}, label)))));
    }
    if (kind === "text" || draft.answerText.trim()) {
      rows.push(row(reviewTx("回答"), draft.answerText.trim() || reviewTx("なし")));
    }
    if (requireApproval) {
      rows.push(row(reviewTx("承認範囲"), draft.mode === "approve" ? reviewTx("{scope}のみ", { scope: labels.length ? labels.join(" / ") : scope }) : reviewTx("承認しません")));
    } else if (request?.checkTarget) {
      rows.push(row(reviewTx("確認対象"), request.checkTarget));
    }
    rows.push(row(action === "revise" ? reviewTx("修正点") : reviewTx("コメント"), draft.comment.trim() || reviewTx("なし")));
    rows.push(row(reviewTx("添付"), args.attachmentNames?.().join(" / ") || (args.hasAttachments() ? reviewTx("あり") : reviewTx("なし"))));
    const note = requireApproval
      ? reviewTx("送信しても、作業の開始やタスクの完了は行いません。")
      : reviewTx("回答だけを送ります。作業の許可は含まれません。");
    const back = el("button", { type: "button", class: "rp-button", "data-rp-send-cancel": "" }, reviewTx("編集に戻る"));
    const confirmLabel = action === "approve" ? reviewTx("承認して送る") : action === "revise" ? reviewTx("修正を依頼する") : reviewTx("回答を送る");
    const confirm = el("button", {
      type: "button",
      class: "rp-button rp-primary",
      disabled: args.busy || !args.canSend,
      "data-rp-send-confirm": "",
    }, glyph(Send, 16), confirmLabel);
    const bodyChildren: HTMLElement[] = [el("dl", { class: "rp-receipt" }, ...rows)];
    if (!args.canSend) {
      bodyChildren.push(el("p", { class: "rp-warning", role: "alert" }, reviewTx("送信できません。接続を確認してください。")));
    }
    bodyChildren.push(el("p", { class: "rp-confirm-note", id: noteId }, note));
    const dialog = el("dialog", { class: "rp-dialog", "aria-labelledby": titleId, "aria-describedby": noteId },
      el("div", { class: "rp-dialog-head" }, el("h2", { class: "rp-dialog-title", id: titleId }, reviewTx("送信内容を確認"))),
      el("div", { class: "rp-dialog-body" }, ...bodyChildren),
      el("div", { class: "rp-dialog-foot" }, back, confirm));
    const close = (restoreFocus: boolean) => {
      if (activeDialog === dialog) activeDialog = null;
      if (dialog.open) dialog.close();
      dialog.remove();
      if (restoreFocus && opener.isConnected) opener.focus({ preventScroll: true });
    };
    back.addEventListener("click", () => close(true));
    confirm.addEventListener("click", () => {
      if (args.busy || !args.canSend) return;
      if (!root.isConnected) {
        close(false);
        return;
      }
      if (signature() !== openedSignature) {
        close(false);
        if (args.busy || !root.isConnected) return;
        const check = validate();
        if (!check.ok) {
          showError(check.message, check.focus, check.invalid);
          return;
        }
        openSendDialog(opener);
        return;
      }
      const check = validate();
      if (!check.ok) {
        close(false);
        showError(check.message, check.focus, check.invalid);
        return;
      }
      const actionToSend = currentAction();
      close(false);
      args.onSubmit(actionToSend, draft);
    });
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      close(true);
    });
    dialog.addEventListener("click", event => {
      if (event.target === dialog && isBackdropClick(dialog, event)) close(true);
    });
    dialog.addEventListener("close", () => {
      if (dialog.isConnected) dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
    });
    activeDialog = dialog;
    document.body.append(dialog);
    dialog.showModal();
    back.focus({ preventScroll: true });
  }

  function paint(): void {
    optionGroup = null;
    firstOptionButton = null;
    answerTextarea = null;
    commentTextarea = null;
    deferLabel = null;
    attachStateEl = null;
    errorEl = null;
    const children: HTMLElement[] = [];

    if (hasOptions) {
      const multiple = kind === "multiple" || (kind === "image" && (form?.max !== undefined || form?.min !== undefined));
      const groupLabel = kind === "image" ? reviewTx("画像を選択") : multiple ? reviewTx("複数選択") : reviewTx("単一選択");
      const min = form?.min ?? 1;
      const max = form?.max ?? options.length;
      const heading = multiple
        ? el("div", { class: "rp-field-label" }, reviewTx("複数選択（{min}〜{max}件）", { min, max }))
        : el("div", { class: "rp-field-label" }, kind === "image" ? reviewTx("画像比較") : reviewTx("単一選択"));
      optionGroup = el("div", {
        class: "rp-choices",
        id: optionsId,
        role: "group",
        "aria-label": groupLabel,
        "aria-describedby": errorId,
        "data-rp-options": "",
      });
      const entries: { button: HTMLButtonElement; slot: HTMLElement; id: string }[] = [];
      for (const [index, option] of options.entries()) {
        const selected = draft.selectedIds.includes(option.id);
        const unchecked = multiple ? Square : Circle;
        const checked = multiple ? SquareCheck : CircleCheck;
        const slot = el("span", { class: "rp-opt-icon" }, glyph(selected ? checked : unchecked));
        const node = el("button", {
          type: "button",
          class: "rp-option",
          "aria-pressed": String(selected),
          disabled: args.busy,
          "data-option-id": option.id,
          "data-rp-option": "",
        }, slot);
        if (kind !== "image" && options.length > 1) {
          node.append(el("span", { class: "rp-letter", "aria-hidden": "true" }, String.fromCharCode(65 + index)));
        }
        node.append(el("strong", {}, option.label));
        node.addEventListener("click", () => {
          if (args.busy) return;
          if (multiple) {
            const chosen = new Set(draft.selectedIds);
            if (chosen.has(option.id)) chosen.delete(option.id);
            else chosen.add(option.id);
            const next = options.filter(item => chosen.has(item.id)).map(item => item.id);
            draft.selectedIds.splice(0, draft.selectedIds.length, ...next);
          } else {
            draft.selectedIds.splice(0, draft.selectedIds.length, option.id);
          }
          resetConfirmation();
          clearError();
          for (const entry of entries) {
            const on = draft.selectedIds.includes(entry.id);
            entry.button.setAttribute("aria-pressed", String(on));
            entry.slot.replaceChildren(glyph(on ? checked : unchecked));
          }
          updateMeta();
        });
        entries.push({ button: node, slot, id: option.id });
        optionGroup.append(node);
        if (!firstOptionButton) firstOptionButton = node;
      }
      children.push(el("div", { class: "rp-section" }, heading, optionGroup));
    }

    if (kind === "text") {
      const node = el("textarea", {
        class: "rp-textarea",
        id: answerId,
        rows: 3,
        maxlength: 2000,
        placeholder: reviewTx("回答を入力"),
        "aria-label": reviewTx("回答"),
        "aria-required": "true",
        "aria-describedby": errorId,
        disabled: args.busy,
        "data-rp-answer": "",
      });
      node.value = draft.answerText;
      node.addEventListener("input", () => {
        draft.answerText = node.value;
        clearError();
        resetConfirmation();
        updateMeta();
      });
      answerTextarea = node;
      children.push(el("div", { class: "rp-section" },
        el("label", { class: "rp-field-label", for: answerId }, reviewTx("自由記述"), el("span", { class: "rp-required" }, reviewTx("必須"))),
        node));
    }

    if (requireApproval) {
      const modes = el("div", { class: "rp-modes", role: "group", "aria-label": reviewTx("判断の選択") });
      const makeMode = (mode: "approve" | "revise", label: string): HTMLButtonElement => {
        const selected = draft.mode === mode;
        const slot = el("span", { class: "rp-mode-icon" }, glyph(selected ? CircleDot : Circle, 16));
        const node = el("button", {
          type: "button",
          class: "rp-mode",
          "aria-pressed": String(selected),
          disabled: args.busy,
          "data-mode": mode,
          "data-rp-mode": "",
        }, slot, label);
        node.addEventListener("click", () => chooseMode(mode, node));
        return node;
      };
      modes.append(makeMode("approve", reviewTx("承認する")), makeMode("revise", reviewTx("直してほしい")));
      children.push(el("div", { class: "rp-section" },
        el("div", { class: "rp-decision-head" },
          el("span", { class: "rp-title-small" }, reviewTx("判断")),
          el("span", { class: "rp-meta" }, reviewTx("承認の対象 {scope}", { scope: hasOptions ? quest.title : scope }))),
        modes));
    }

    const revising = requireApproval && draft.mode === "revise";
    const commentNode = el("textarea", {
      class: "rp-textarea",
      id: commentId,
      rows: 2,
      maxlength: 2000,
      placeholder: revising ? reviewTx("修正する箇所と、希望の内容を入力") : reviewTx("補足があれば入力"),
      "aria-label": revising ? reviewTx("修正点") : reviewTx("コメント"),
      "aria-required": revising ? "true" : null,
      "aria-describedby": errorId,
      disabled: args.busy,
      "data-rp-comment": "",
    });
    commentNode.value = draft.comment;
    commentNode.addEventListener("input", () => {
      draft.comment = commentNode.value;
      clearError();
      resetConfirmation();
      updateMeta();
    });
    commentTextarea = commentNode;
    children.push(el("div", { class: "rp-section" },
      el("label", { class: "rp-field-label", for: commentId },
        revising ? reviewTx("修正点") : reviewTx("コメント"),
        revising ? el("span", { class: "rp-required" }, reviewTx("必須")) : el("span", { class: "rp-meta" }, reviewTx("任意"))),
      commentNode));

    if (args.editor) {
      attachStateEl = el("span", { class: "rp-meta", "data-rp-attach-state": "" }, args.hasAttachments() ? reviewTx("あり") : "");
      const body = el("div", { class: "rp-attach-body" });
      body.append(args.editor);
      const details = el("details", { class: "rp-attach", "data-rp-attach": "" },
        el("summary", {}, glyph(Paperclip, 15), el("span", {}, reviewTx("添付画像")), attachStateEl),
        body);
      details.open = attachOpen;
      details.addEventListener("toggle", () => { attachOpen = details.open; });
      children.push(details);
    }

    errorEl = el("p", { class: "rp-error", role: "alert", id: errorId, hidden: true });
    children.push(errorEl);
    if (!args.canSend) {
      children.push(el("p", { class: "rp-warning", role: "alert" },
        hasRequest ? reviewTx("送信できません。下書きで保留するか、接続を確認してください。") : reviewTx("送信できません。接続を確認してください。")));
    }

    const actions = el("div", { class: "rp-actions" });
    if (hasRequest) {
      deferLabel = el("span", { "data-rp-defer-label": "" }, isDirty() ? reviewTx("下書きで保留") : reviewTx("あとで"));
      const defer = el("button", {
        type: "button",
        class: "rp-link",
        disabled: args.busy,
        "data-rp-defer": "",
      }, glyph(Clock3, 15), deferLabel);
      defer.addEventListener("click", () => {
        if (args.busy) return;
        args.onDefer(draft);
      });
      actions.append(defer);
    }
    actions.append(el("span", { class: "rp-actions-spacer", "aria-hidden": "true" }));
    const preview = el("button", {
      type: "button",
      class: "rp-button rp-primary",
      disabled: args.busy,
      "data-rp-preview": "",
    }, reviewTx("送信内容を確認"), glyph(ArrowRight, 16));
    preview.addEventListener("click", () => {
      if (args.busy || !checked.checked || (requireApproval && !draft.mode)) return;
      const check = validate();
      if (!check.ok) {
        showError(check.message, check.focus, check.invalid);
        return;
      }
      clearError();
      openSendDialog(preview);
    });
    const checked = el("input", { type: "checkbox", disabled: args.busy || (requireApproval && !draft.mode) });
    preview.disabled = true;
    checked.addEventListener("change", () => { preview.disabled = args.busy || !checked.checked; });
    confirmCheckbox = checked;
    previewButton = preview;
    children.push(el("label", { class: "a4-option" }, checked, tx("中身を確認しました")));
    actions.append(preview);
    children.push(actions);
    replaceChildren(root, ...children);
    updateMeta();
    if (args.editor && editorObserver === null && typeof MutationObserver !== "undefined") {
      editorObservers.get(args.editor)?.disconnect();
      editorObserver = new MutationObserver(() => {
        if (!root.isConnected) {
          editorObserver?.disconnect();
          if (editorObserver && editorObservers.get(args.editor!) === editorObserver) editorObservers.delete(args.editor!);
          editorObserver = null;
          return;
        }
        updateMeta();
      });
      editorObservers.set(args.editor, editorObserver);
      editorObserver.observe(args.editor, { subtree: true, childList: true, attributes: true, characterData: true });
    }
  }

  paint();
  return root;
}
