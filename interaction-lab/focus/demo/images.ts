import { fileTypes } from "../../../shared/focus-values.ts";
import type { QuestImage } from "../../../types/questforge.ts";
import type { ImageUploadTicket, QuestImagePort } from "../../../types/quest-images.ts";
import { QuestForgeApiError } from "../../repository.ts";

const imageTypes = new Set<string>(fileTypes.filter((type) => type.startsWith("image/")));
// Mirror the existing Quest image limits: 10 MiB per image, 500 MiB quota, 10 per Quest.
const maxImageBytes = 10 * 1024 * 1024;
const quotaBytes = 500 * 1024 * 1024;
const maxImages = 10;
const uploadTtl = 10 * 60 * 1000;

function fail(status: number, code: string, message: string): never {
  throw new QuestForgeApiError(status, code, message);
}

function validateFile(file: File): void {
  if (!imageTypes.has(file.type)) fail(415, "image_format_invalid", "Use a PNG, JPEG or WebP image.");
  if (file.size < 1 || file.size > maxImageBytes) fail(413, "quest_image_too_large", "Use an image of at most 10 MiB.");
}

interface Pending { questId: string; context: QuestImage["context"]; reviewQuestId: string; ticket: ImageUploadTicket }

export function createDemoImages(): QuestImagePort {
  const images = new Map<string, { image: QuestImage; blob: Blob }>();
  const pending = new Map<string, Pending>();
  const usedBytes = () => Array.from(images.values()).reduce((total, { image }) => total + image.size, 0);
  const imagesFor = (questId: string) => Array.from(images.values()).filter(({ image }) => image.questId === questId);

  return {
    async list(questId) {
      return {
        images: imagesFor(questId).map(({ image }) => ({ ...image })),
        usedBytes: usedBytes(),
        quotaBytes,
      };
    },
    async prepare(questId, file, context, reviewQuestId, uploadId) {
      validateFile(file);
      const pendingCount = Array.from(pending.values()).filter((item) => item.questId === questId).length;
      if (imagesFor(questId).length + pendingCount >= maxImages || usedBytes() + file.size > quotaBytes) {
        fail(409, "quest_image_quota", "This Quest has ten images or your storage is full.");
      }
      const ticket: ImageUploadTicket = {
        imageId: uploadId, uploadPath: `/v1/quest-images/uploads/${uploadId}`,
        uploadToken: `demo-${uploadId}`,
        expiresAt: new Date(Date.now() + uploadTtl).toISOString(),
      };
      pending.set(uploadId, { questId, context, reviewQuestId, ticket });
      return { ...ticket };
    },
    async upload(ticket, file) {
      const reserved = pending.get(ticket.imageId);
      if (!reserved || reserved.ticket.uploadToken !== ticket.uploadToken || Date.parse(reserved.ticket.expiresAt) <= Date.now()) {
        fail(401, "image_upload_expired", "Prepare a fresh image upload.");
      }
      validateFile(file);
      if (imagesFor(reserved.questId).length >= maxImages || usedBytes() + file.size > quotaBytes) {
        fail(409, "quest_image_quota", "This Quest has ten images or your storage is full.");
      }
      pending.delete(ticket.imageId);
      const image: QuestImage = {
        id: ticket.imageId, questId: reserved.questId, context: reserved.context, reviewQuestId: reserved.reviewQuestId,
        legId: "", filename: file.name, caption: "", contentType: file.type, size: file.size, previewSize: file.size,
        width: 0, height: 0, sha256: "", createdAt: new Date().toISOString(),
        createdBy: { type: "human", id: "demo", label: "Demo" }, deletedAt: "",
      };
      images.set(image.id, { image, blob: file });
      return { ...image };
    },
    async read(imageId, _original) {
      const item = images.get(imageId);
      if (!item) return fail(404, "quest_image_not_found", "Image not found.");
      return item.blob;
    },
    async remove(imageId) {
      if (!images.delete(imageId)) return fail(404, "quest_image_not_found", "Image not found.");
    },
  };
}
