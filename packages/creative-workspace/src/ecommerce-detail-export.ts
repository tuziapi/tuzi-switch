import type { EcommerceBatch } from "./ecommerce-jobs";
export function detailRoot(batch: EcommerceBatch, batches: EcommerceBatch[]) {
  const seen = new Set<string>();
  let current = batch;
  while (current.sourceItem && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = batches.find(
      (b) => b.id === current.sourceItem?.batchId && b.owner === batch.owner,
    );
    if (!parent) break;
    current = parent;
  }
  return current;
}
export function detailExportSections(
  batch: EcommerceBatch,
  batches: EcommerceBatch[],
) {
  const root = detailRoot(batch, batches);
  const labelOf = (label: string) => label.replace(/ · 方案 \d+$/, "");
  const related = [
    root,
    ...batches.filter(
      (b) =>
        b.id !== root.id &&
        b.owner === root.owner &&
        detailRoot(b, batches).id === root.id,
    ),
  ];
  return [...new Set(root.items.map((i) => labelOf(i.label)))].map((label) => ({
    label,
    candidates: related
      .flatMap((b) =>
        b.items
          .filter(
            (i) =>
              labelOf(i.label) === label && i.status === "complete" && i.image,
          )
          .map((i) => ({
            id: i.id,
            image: i.image!,
            label: i.label,
            createdAt: b.createdAt,
            replacement: b.id !== root.id,
          })),
      )
      .sort((a, b) => b.createdAt - a.createdAt),
  }));
}
export function detailLayout(
  dimensions: { width: number; height: number }[],
  width: number,
) {
  if (
    ![750, 1080, 1500].includes(width) ||
    !dimensions.length ||
    dimensions.length > 48
  )
    throw new Error("请选择 1–48 个模块和有效导出宽度。");
  let y = 0;
  const rows = dimensions.map((d) => {
    if (
      !Number.isFinite(d.width) ||
      !Number.isFinite(d.height) ||
      d.width <= 0 ||
      d.height <= 0 ||
      d.width * d.height > 32_000_000
    )
      throw new Error("模块图片尺寸无效或超过 3200 万像素。");
    const height = Math.max(1, Math.round((d.height * width) / d.width));
    const row = { y, height };
    y += height;
    return row;
  });
  if (y > 16000 || y * width > 16_000_000)
    throw new Error("长图过大，请降低导出宽度或分批选择模块，避免内存不足。");
  return { width, height: y, rows };
}
export async function stitchDetailImages(images: Blob[], width: number) {
  const sizes: { width: number; height: number }[] = [];
  // Decode one at a time to avoid retaining every model original in memory.
  for (const blob of images) {
    const image = await createImageBitmap(blob);
    try {
      sizes.push({ width: image.width, height: image.height });
    } finally {
      image.close();
    }
  }
  const layout = detailLayout(sizes, width);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = layout.height;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前环境无法拼接图片。");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, layout.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    for (let i = 0; i < images.length; i++) {
      const image = await createImageBitmap(images[i]);
      try {
        ctx.drawImage(image, 0, layout.rows[i].y, width, layout.rows[i].height);
      } finally {
        image.close();
      }
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b?.size
            ? resolve(b)
            : reject(new Error("拼接导出失败，原模块仍保留。")),
        "image/jpeg",
        0.95,
      ),
    );
    return { blob, width, height: layout.height };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}
