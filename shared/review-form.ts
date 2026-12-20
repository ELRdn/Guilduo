import type { HumanRequest, HumanRequestForm, HumanRequestOption } from "../types/questforge.ts";
import { normalizeHumanRequest as normalizeBaseHumanRequest } from "./relay.ts";

export const REVIEW_FORM_KINDS = ["approval", "single", "multiple", "text", "image"] as const;
export const MAX_REVIEW_OPTIONS = 20;
export const MAX_REVIEW_ANSWER_TEXT = 2000;

const OPTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const IMAGE_ID_PATTERN = /^[a-zA-Z0-9-]{1,120}$/;
const FORM_KEYS = ["kind", "requireApproval", "options", "min", "max"] as const;
const OPTION_KEYS = ["id", "label", "imageId"] as const;

export const HUMAN_REQUEST_FORM_SCHEMA = {
  type: "object",
  required: ["kind", "requireApproval"],
  additionalProperties: false,
  properties: {
    kind: { type: "string", enum: [...REVIEW_FORM_KINDS] },
    requireApproval: { type: "boolean" },
    options: {
      type: "array",
      minItems: 1,
      maxItems: MAX_REVIEW_OPTIONS,
      items: {
        type: "object",
        required: ["id", "label"],
        additionalProperties: false,
        properties: {
          id: { type: "string", minLength: 1, maxLength: 64 },
          label: { type: "string", minLength: 1, maxLength: 200 },
          imageId: { type: "string", minLength: 1, maxLength: 120 },
        },
      },
    },
    min: { type: "integer", minimum: 0, maximum: MAX_REVIEW_OPTIONS },
    max: { type: "integer", minimum: 0, maximum: MAX_REVIEW_OPTIONS },
  },
};

export class ReviewFormError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "ReviewFormError";
    this.status = status;
    this.code = code;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function rejectUnknownKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new ReviewFormError("invalid_review_form", `${label} contains an unsupported field.`);
  }
}

function invalidForm(message: string): never {
  throw new ReviewFormError("invalid_review_form", message);
}

function invalidAnswer(message: string): never {
  throw new ReviewFormError("invalid_review_answer", message);
}

/** Validate a structured review form and return its canonical persisted shape. */
export function validateReviewForm(value: unknown, attachmentIds: readonly string[] = []): HumanRequestForm {
  const raw = asRecord(value);
  if (!raw) invalidForm("A review form must be an object.");
  rejectUnknownKeys(raw, FORM_KEYS, "The review form");
  const kind = raw.kind;
  if (typeof kind !== "string" || !REVIEW_FORM_KINDS.includes(kind as (typeof REVIEW_FORM_KINDS)[number])) {
    invalidForm("Unsupported review form kind.");
  }
  const requireApproval = raw.requireApproval;
  if (typeof requireApproval !== "boolean") invalidForm("requireApproval must be a boolean.");
  if (kind === "approval" && !requireApproval) invalidForm("An approval form must require approval.");

  const needsOptions = kind === "single" || kind === "multiple" || kind === "image";
  let options: HumanRequestOption[] | undefined;
  if (raw.options === undefined) {
    if (needsOptions) invalidForm("This review form requires options.");
  } else {
    if (!needsOptions) invalidForm("This review form does not accept options.");
    if (!Array.isArray(raw.options) || raw.options.length < 1 || raw.options.length > MAX_REVIEW_OPTIONS) {
      invalidForm(`A review form can contain 1 to ${MAX_REVIEW_OPTIONS} options.`);
    }
    const seenIds = new Set<string>();
    const seenImages = new Set<string>();
    const attachedImages = new Set(attachmentIds);
    options = raw.options.map((entry) => {
      const item = asRecord(entry);
      if (!item) invalidForm("Each option must be an object.");
      rejectUnknownKeys(item, OPTION_KEYS, "An option");
      if (typeof item.id !== "string" || !OPTION_ID_PATTERN.test(item.id)) {
        invalidForm("Option id must use 1 to 64 letters, digits, hyphens, or underscores.");
      }
      if (seenIds.has(item.id)) invalidForm("Option IDs must be unique.");
      seenIds.add(item.id);
      if (typeof item.label !== "string") invalidForm("Option label must be text.");
      const label = item.label.trim();
      if (!label || label.length > 200 || /[\u0000-\u001f\u007f]/.test(label)) invalidForm("Option label must contain 1 to 200 visible characters.");
      const option: HumanRequestOption = { id: item.id, label };
      if (kind === "image") {
        if (typeof item.imageId !== "string" || !IMAGE_ID_PATTERN.test(item.imageId)) {
          invalidForm("Each image option requires a valid imageId.");
        }
        if (!attachedImages.has(item.imageId)) invalidForm("Image options must reference images attached to this request.");
        if (seenImages.has(item.imageId)) invalidForm("Each image option must reference a distinct image.");
        seenImages.add(item.imageId);
        option.imageId = item.imageId;
      } else if (item.imageId !== undefined) {
        invalidForm("Only image forms may set imageId on options.");
      }
      return option;
    });
  }

  let min: number | undefined;
  let max: number | undefined;
  if ((kind === "multiple" || kind === "image") && options) {
    if (raw.min !== undefined) {
      if (!Number.isSafeInteger(raw.min) || (raw.min as number) < 0 || (raw.min as number) > options.length) {
        invalidForm(`min must be an integer from 0 to ${options.length}.`);
      }
      min = raw.min as number;
    }
    if (raw.max !== undefined) {
      if (!Number.isSafeInteger(raw.max) || (raw.max as number) < 0 || (raw.max as number) > options.length) {
        invalidForm(`max must be an integer from 0 to ${options.length}.`);
      }
      max = raw.max as number;
    }
    const effectiveMin = min ?? 1;
    const effectiveMax = max ?? (kind === "image" && min === undefined ? 1 : options.length);
    if (effectiveMin > effectiveMax) invalidForm("The minimum selection cannot exceed the maximum selection.");
  } else if (raw.min !== undefined || raw.max !== undefined) {
    invalidForm("Only multiple-select or image forms accept min and max.");
  }

  return {
    kind: kind as HumanRequestForm["kind"],
    requireApproval,
    ...(options ? { options } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
  };
}

/** Lenient state normalization: invalid incoming forms are omitted instead of corrupting the Quest. */
export function normalizeHumanRequestForm(value: unknown, attachmentIds: readonly string[] = []): HumanRequestForm | undefined {
  if (value === undefined) return undefined;
  try {
    return validateReviewForm(value, attachmentIds);
  } catch {
    return undefined;
  }
}

function parseSelectedIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) invalidAnswer("selectedIds must be an array.");
  if (value.length > MAX_REVIEW_OPTIONS) invalidAnswer(`Select at most ${MAX_REVIEW_OPTIONS} options.`);
  const selected: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || !OPTION_ID_PATTERN.test(entry)) invalidAnswer("selectedIds contains an invalid option ID.");
    if (seen.has(entry)) invalidAnswer("selectedIds must not contain duplicates.");
    seen.add(entry);
    selected.push(entry);
  }
  return selected;
}

function parseAnswerText(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") invalidAnswer("answerText must be text.");
  const answer = value.trim();
  if (answer.length > MAX_REVIEW_ANSWER_TEXT) invalidAnswer(`answerText must contain at most ${MAX_REVIEW_ANSWER_TEXT} characters.`);
  return answer || undefined;
}

/** Validate the structured answer fields separately from the comment in response. */
export function validateReviewAnswer(
  form: HumanRequestForm | undefined,
  input: unknown,
  attachmentIds: readonly string[] = [],
): { selectedIds?: string[]; answerText?: string } {
  const source = asRecord(input) || {};
  const selected = parseSelectedIds(source.selectedIds);
  const answerText = parseAnswerText(source.answerText);
  if (!form) {
    if (selected?.length) invalidAnswer("This request does not accept selectedIds.");
    if (answerText) invalidAnswer("This request does not accept answerText.");
    return {};
  }

  const canonical = validateReviewForm(form, attachmentIds);
  const options = canonical.options || [];
  const optionIds = new Set(options.map((option) => option.id));
  if (selected) for (const id of selected) if (!optionIds.has(id)) invalidAnswer("Selected options must belong to this review form.");

  switch (canonical.kind) {
    case "approval":
      if (selected?.length || answerText) invalidAnswer("An approval form accepts only a comment.");
      return {};
    case "single":
      if (!selected || selected.length !== 1) invalidAnswer("Choose exactly one option for this review.");
      if (answerText) invalidAnswer("Use the comment field instead of answerText for this review.");
      return { selectedIds: [...selected] };
    case "image": {
      const chosen = selected || [];
      const ranged = canonical.min !== undefined || canonical.max !== undefined;
      const min = ranged ? (canonical.min ?? 1) : 1;
      const max = ranged ? (canonical.max ?? options.length) : 1;
      if (chosen.length < min || chosen.length > max) {
        invalidAnswer(ranged ? `Choose between ${min} and ${max} image options.` : "Choose exactly one image option for this review.");
      }
      if (answerText) invalidAnswer("Use the comment field instead of answerText for this review.");
      return { selectedIds: [...chosen] };
    }
    case "multiple": {
      const chosen = selected || [];
      const min = canonical.min ?? 1;
      const max = canonical.max ?? options.length;
      if (chosen.length < min || chosen.length > max) invalidAnswer(`Choose between ${min} and ${max} options.`);
      if (answerText) invalidAnswer("Use the comment field instead of answerText for this review.");
      return { selectedIds: [...chosen] };
    }
    case "text":
      if (!answerText) invalidAnswer("Enter answerText for this review.");
      if (selected?.length) invalidAnswer("Use selectedIds only for option-based reviews.");
      return { answerText };
  }
}

/** Normalize persisted human requests while preserving the legacy shape when no form exists. */
export function normalizeHumanRequest(value: unknown): HumanRequest | null {
  const normalized = normalizeBaseHumanRequest(value);
  if (!normalized) return null;
  const raw = value as Record<string, unknown>;
  if (raw.form !== undefined) {
    const form = normalizeHumanRequestForm(raw.form, normalized.attachmentIds || []);
    if (form) normalized.form = form;
  }
  if (raw.selectedIds !== undefined) {
    try {
      const selectedIds = parseSelectedIds(raw.selectedIds);
      if (selectedIds !== undefined) normalized.selectedIds = selectedIds;
    } catch {
      // Ignore corrupt optional answer metadata while keeping the request readable.
    }
  }
  if (typeof raw.answerText === "string" && raw.answerText.length) {
    normalized.answerText = raw.answerText.slice(0, MAX_REVIEW_ANSWER_TEXT);
  }
  return normalized;
}
