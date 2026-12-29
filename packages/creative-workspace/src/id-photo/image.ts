import {
  DEFAULT_CROP,
  photoDimensions,
  photoMillimeters,
  validateRecipe,
  type PhotoRecipe,
  type PhotoCrop,
} from "./catalog";

export async function decodePhoto(blob: Blob): Promise<ImageBitmap> {
  if (!blob.size || blob.size > 32 * 1024 * 1024)
    throw new Error("照片为空或超过 32 MB。");
  const bitmap = await createImageBitmap(blob);
  if (
    bitmap.width < 100 ||
    bitmap.height < 100 ||
    bitmap.width * bitmap.height > 24_000_000
  ) {
    bitmap.close();
    throw new Error(
      "照片须至少 100×100 像素，且不超过 2400 万像素。请先缩小原图。",
    );
  }
  return bitmap;
}
export function canvasBlob(
  canvas: HTMLCanvasElement,
  format = "image/png",
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b?.size
          ? resolve(b)
          : reject(new Error("图片处理失败，请检查内存空间。")),
      format,
      quality,
    ),
  );
}
/** Re-encoding removes EXIF/GPS before a reference is sent to the image provider. */
export async function importPhoto(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("请使用 JPG、PNG 或 WebP 照片；HEIC 请先转换。");
  const image = await decodePhoto(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法读取照片。");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return new File(
      [await canvasBlob(canvas, "image/png")],
      "portrait-reference.png",
      { type: "image/png" },
    );
  } finally {
    image.close();
  }
}
export function cropGeometry(
  iw: number,
  ih: number,
  w: number,
  h: number,
  crop: PhotoCrop,
) {
  if (
    ![iw, ih, w, h].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isFinite(crop.zoom) ||
    crop.zoom < 1 ||
    crop.zoom > 3 ||
    ![crop.x, crop.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
    !Number.isFinite(crop.rotation) ||
    Math.abs(crop.rotation) > 10
  )
    throw new Error("裁切参数无效。");
  const angle = (crop.rotation * Math.PI) / 180;
  // Scale enough to cover all corners at the centered rotation.
  const scale =
    Math.max(
      (w * Math.cos(angle) + h * Math.abs(Math.sin(angle))) / iw,
      (h * Math.cos(angle) + w * Math.abs(Math.sin(angle))) / ih,
    ) * crop.zoom;
  const width = iw * scale,
    height = ih * scale;
  return {
    width,
    height,
    x: (w - width) * crop.x,
    y: (h - height) * crop.y,
    angle,
  };
}
export function drawPhoto(
  canvas: HTMLCanvasElement,
  image: ImageBitmap,
  recipe: PhotoRecipe,
  crop = DEFAULT_CROP,
  maxSide?: number,
) {
  const errors = validateRecipe(recipe);
  if (errors.length) throw new Error(errors[0]);
  const dimensions = photoDimensions(recipe);
  const scale = maxSide
    ? Math.min(1, maxSide / Math.max(dimensions.width, dimensions.height))
    : 1;
  const width = Math.max(1, Math.round(dimensions.width * scale));
  const height = Math.max(1, Math.round(dimensions.height * scale));
  // Assigning even the same dimension clears and reallocates the backing buffer.
  // This canvas is owned by drawPhoto; each draw covers it with an opaque background.
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建图片画布。");
  const g = cropGeometry(
    image.width,
    image.height,
    canvas.width,
    canvas.height,
    crop,
  );
  ctx.fillStyle = recipe.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(g.angle);
  ctx.drawImage(
    image,
    g.x - canvas.width / 2,
    g.y - canvas.height / 2,
    g.width,
    g.height,
  );
  ctx.restore();
}
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** Write actual resolution metadata; browsers otherwise encode a fixed 96 DPI. */
export async function withDpi(blob: Blob, dpi: number): Promise<Blob> {
  if (!Number.isInteger(dpi) || dpi < 72 || dpi > 600)
    throw new Error("DPI 无效。");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (blob.type === "image/jpeg") {
    if (bytes[0] !== 255 || bytes[1] !== 216) throw new Error("JPG 编码异常。");
    let pos = 2;
    while (pos + 16 < bytes.length && bytes[pos] === 255) {
      const marker = bytes[pos + 1];
      if (marker === 0xda || marker === 0xd9) break;
      const length = bytes[pos + 2] * 256 + bytes[pos + 3];
      if (length < 2 || pos + 2 + length > bytes.length) break;
      if (
        marker === 0xe0 &&
        length >= 16 &&
        String.fromCharCode(...bytes.slice(pos + 4, pos + 9)) === "JFIF\0"
      ) {
        bytes[pos + 11] = 1;
        bytes[pos + 12] = dpi >> 8;
        bytes[pos + 13] = dpi & 255;
        bytes[pos + 14] = dpi >> 8;
        bytes[pos + 15] = dpi & 255;
        return new Blob([bytes], { type: blob.type });
      }
      pos += length + 2;
    }
    const jfif = new Uint8Array([
      255,
      224,
      0,
      16,
      74,
      70,
      73,
      70,
      0,
      1,
      1,
      1,
      dpi >> 8,
      dpi & 255,
      dpi >> 8,
      dpi & 255,
      0,
      0,
    ]);
    return new Blob([bytes.slice(0, 2), jfif, bytes.slice(2)], {
      type: blob.type,
    });
  }
  if (blob.type !== "image/png" || bytes.length < 33 || bytes[0] !== 137)
    throw new Error("PNG 编码异常。");
  const chunk = new Uint8Array(21),
    view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4);
  view.setUint32(8, Math.round(dpi / 0.0254));
  view.setUint32(12, Math.round(dpi / 0.0254));
  chunk[16] = 1;
  view.setUint32(17, crc32(chunk.slice(4, 17)));
  const pieces: Uint8Array[] = [bytes.slice(0, 33), chunk];
  let offset = 33;
  while (offset + 12 <= bytes.length) {
    const length = new DataView(
      bytes.buffer,
      bytes.byteOffset + offset,
      4,
    ).getUint32(0);
    if (offset + length + 12 > bytes.length)
      throw new Error("PNG 数据不完整。");
    if (String.fromCharCode(...bytes.slice(offset + 4, offset + 8)) !== "pHYs")
      pieces.push(bytes.slice(offset, offset + length + 12));
    offset += length + 12;
  }
  return new Blob(
    pieces.map((part) => new Uint8Array(part).buffer),
    { type: blob.type },
  );
}
export async function exportPhoto(
  source: Blob,
  recipe: PhotoRecipe,
  crop = DEFAULT_CROP,
) {
  const image = await decodePhoto(source);
  try {
    const canvas = document.createElement("canvas");
    drawPhoto(canvas, image, recipe, crop);
    const maxBytes = recipe.maxKB ? Math.floor(recipe.maxKB * 1024) : Infinity;
    const minBytes = Math.ceil(recipe.minKB * 1024);
    let result = await withDpi(
      await canvasBlob(canvas, `image/${recipe.format}`, 0.96),
      recipe.dpi,
    );
    if (result.size > maxBytes && recipe.format === "jpeg") {
      let low = 0.45,
        high = 0.96;
      let best = await withDpi(
        await canvasBlob(canvas, "image/jpeg", low),
        recipe.dpi,
      );
      if (best.size <= maxBytes) {
        for (let i = 0; i < 8; i++) {
          const mid = (low + high) / 2;
          const candidate = await withDpi(
            await canvasBlob(canvas, "image/jpeg", mid),
            recipe.dpi,
          );
          if (candidate.size <= maxBytes) {
            best = candidate;
            low = mid;
          } else high = mid;
        }
      }
      result = best;
    }
    if (result.size > maxBytes)
      throw new Error(
        recipe.format === "png"
          ? "PNG 超出体积上限。请改用 JPG 或放宽上限。"
          : "保持当前像素和可接受画质时无法达到体积上限，请放宽限制。",
      );
    if (result.size < minBytes)
      throw new Error(
        "照片小于文件体积下限，请提高像素或调低下限；不会填充无效数据伪造大小。",
      );
    return result;
  } finally {
    image.close();
  }
}
export function sheetLayout(
  recipe: PhotoRecipe,
  paper: "six" | "a4",
  margin = 5,
  gap = 3,
) {
  const size = photoMillimeters(recipe);
  const width = paper === "six" ? 152.4 : 210,
    height = paper === "six" ? 101.6 : 297;
  const columns = Math.floor((width - 2 * margin + gap) / (size.width + gap));
  const rows = Math.floor((height - 2 * margin + gap) / (size.height + gap));
  if (
    !Number.isFinite(columns * rows) ||
    columns < 1 ||
    rows < 1 ||
    columns * rows > 100 ||
    ![margin, gap].every((n) => Number.isFinite(n) && n >= 0 && n <= 20)
  )
    throw new Error("当前照片尺寸或间距无法排入纸张，请调整尺寸、纸张或边距。");
  return {
    width,
    height,
    columns,
    rows,
    count: columns * rows,
    photoWidth: size.width,
    photoHeight: size.height,
    margin,
    gap,
  };
}
export async function printPhoto(
  source: Blob,
  recipe: PhotoRecipe,
  crop: PhotoCrop,
  paper: "six" | "a4",
  margin: number,
  gap: number,
  lines: boolean,
): Promise<Blob> {
  const layout = sheetLayout(recipe, paper, margin, gap);
  const photo = await exportPhoto(
    source,
    { ...recipe, format: "jpeg", minKB: 0, maxKB: 0 },
    crop,
  );
  const data = new Uint8Array(await photo.arrayBuffer());
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({
    orientation: layout.width > layout.height ? "landscape" : "portrait",
    unit: "mm",
    format: [layout.width, layout.height],
    compress: true,
  });
  const canvas = document.createElement("canvas");
  // Print sheet is a 300 DPI image, irrespective of the individual photo DPI.
  canvas.width = Math.round((layout.width / 25.4) * 300);
  canvas.height = Math.round((layout.height / 25.4) * 300);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法生成排版。");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const bitmap = await createImageBitmap(photo);
  const factor = 300 / 25.4;
  const startX =
    (layout.width -
      layout.columns * layout.photoWidth -
      (layout.columns - 1) * gap) /
    2;
  const startY =
    (layout.height -
      layout.rows * layout.photoHeight -
      (layout.rows - 1) * gap) /
    2;
  try {
    pdf.setDrawColor(180);
    pdf.setLineWidth(0.1);
    for (let row = 0; row < layout.rows; row++)
      for (let col = 0; col < layout.columns; col++) {
        const x = startX + col * (layout.photoWidth + gap),
          y = startY + row * (layout.photoHeight + gap);
        pdf.addImage(
          data,
          "JPEG",
          x,
          y,
          layout.photoWidth,
          layout.photoHeight,
          "portrait",
          "FAST",
        );
        ctx.drawImage(
          bitmap,
          x * factor,
          y * factor,
          layout.photoWidth * factor,
          layout.photoHeight * factor,
        );
        if (lines) {
          pdf.rect(x, y, layout.photoWidth, layout.photoHeight);
          ctx.strokeStyle = "#bbb";
          ctx.lineWidth = 1;
          ctx.strokeRect(
            x * factor,
            y * factor,
            layout.photoWidth * factor,
            layout.photoHeight * factor,
          );
        }
      }
  } finally {
    bitmap.close();
  }
  const sheet = await withDpi(
    await canvasBlob(canvas, "image/jpeg", 0.96),
    300,
  );
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  zip.file("print.pdf", pdf.output("arraybuffer"));
  zip.file("print.jpg", await sheet.arrayBuffer());
  zip.file("photo.jpg", await photo.arrayBuffer());
  zip.file(
    "打印说明.txt",
    `照片：${layout.photoWidth.toFixed(2)} × ${layout.photoHeight.toFixed(2)} mm\n纸张：${layout.width} × ${layout.height} mm\n每页 ${layout.count} 张。打印 PDF 时选择实际大小 / 100%，不要适应页面。\nAI 图片须人工核对身份及受理要求，不保证证件审核通过。`,
  );
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
