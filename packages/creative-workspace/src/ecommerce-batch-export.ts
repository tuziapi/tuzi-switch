import { zip } from "fflate";
import type { EcommerceBatch } from "./ecommerce-jobs";
import { prepareEcommerceImageExport } from "./ecommerce-image-output";
export async function ecommerceBatchArchive(
  batch: EcommerceBatch,
): Promise<Blob> {
  const completed = batch.items.filter(
    (i) => i.status === "complete" && i.image,
  );
  if (!completed.length) throw new Error("还没有可下载的图片。");
  if (completed.reduce((n, i) => n + i.image!.size, 0) > 128 * 1024 * 1024)
    throw new Error("图片合计超过 128 MB，请分张保存。");
  const files: Record<string, Uint8Array> = {};
  let bytes = 0;
  for (const [index, item] of completed.entries()) {
    const blob = batch.generationParams
      ? item.image!
      : await prepareEcommerceImageExport(item.image!, batch.size);
    bytes += blob.size;
    if (bytes > 128 * 1024 * 1024)
      throw new Error("导出图片超过 128 MB，请分张保存。");
    const ext =
      blob.type === "image/jpeg"
        ? "jpg"
        : blob.type === "image/webp"
          ? "webp"
          : "png";
    const label = item.label
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .slice(0, 60);
    files[`${String(index + 1).padStart(2, "0")}-${label}.${ext}`] =
      new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) =>
    zip(files, { level: 0 }, (error, result) =>
      error
        ? reject(error)
        : resolve(
            new Blob([new Uint8Array(result)], { type: "application/zip" }),
          ),
    ),
  );
}
