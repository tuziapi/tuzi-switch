import type { ClipboardEvent, DragEvent } from "react";
export const MAX_PRODUCT_IMAGES = 9;
// Base64 expands by ~4/3; leave room for prompts below the native 64 MB body limit.
export function imagePayloadError(files: File[]): string {
  return files.reduce((bytes, file) => bytes + file.size, 0) > 40 * 1024 * 1024
    ? "原图与参考图合计不能超过 40 MB，请压缩图片后重试。"
    : "";
}
export function mergeProductImages(
  existing: File[],
  incoming: File[],
  limit: number,
) {
  const files = [...existing],
    notices: string[] = [];
  for (const file of incoming) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      notices.push("仅支持 PNG、JPEG、WebP 图片。");
      continue;
    }
    if (!file.size || file.size > 20 * 1024 * 1024) {
      notices.push("单张图片需大于 0 且不超过 20 MB。");
      continue;
    }
    if (
      files.some(
        (f) =>
          f.name === file.name &&
          f.size === file.size &&
          f.type === file.type &&
          f.lastModified === file.lastModified,
      )
    )
      continue;
    if (files.length >= limit) {
      notices.push(`最多上传 ${limit} 张图片，多余图片未添加。`);
      continue;
    }
    files.push(file);
  }
  return { files, message: [...new Set(notices)].join(" ") };
}
export function imageInputEvents(onFiles: (files: File[]) => void) {
  return {
    onDragOver(e: DragEvent<HTMLElement>) {
      if (e.dataTransfer.types.includes("Files")) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
        e.currentTarget.classList.add("ec-drag-active");
      }
    },
    onDragLeave(e: DragEvent<HTMLElement>) {
      if (!e.currentTarget.contains(e.relatedTarget as Node))
        e.currentTarget.classList.remove("ec-drag-active");
    },
    onDrop(e: DragEvent<HTMLElement>) {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.classList.remove("ec-drag-active");
      if (e.dataTransfer.files.length)
        onFiles(Array.from(e.dataTransfer.files));
    },
    onPaste(e: ClipboardEvent<HTMLElement>) {
      if (
        (e.target as HTMLElement).closest(
          "textarea,input:not([type=file]),[contenteditable=true]",
        )
      )
        return;
      const files = Array.from(e.clipboardData.files);
      if (files.length) {
        e.preventDefault();
        e.stopPropagation();
        onFiles(files);
      }
    },
  };
}
