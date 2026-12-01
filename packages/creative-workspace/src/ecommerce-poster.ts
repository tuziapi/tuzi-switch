export type PosterLayout = {
  title: string;
  subtitle: string;
  color: string;
  background: string;
  position: "top" | "bottom";
  align: "left" | "center";
  scale: number;
};
export function validatePosterLayout(v: PosterLayout): PosterLayout {
  if (
    typeof v.title !== "string" ||
    v.title.length > 100 ||
    typeof v.subtitle !== "string" ||
    v.subtitle.length > 240 ||
    !/^#[0-9a-f]{6}$/i.test(v.color) ||
    !/^#[0-9a-f]{6}$/i.test(v.background) ||
    !["top", "bottom"].includes(v.position) ||
    !["left", "center"].includes(v.align) ||
    !Number.isFinite(v.scale) ||
    v.scale < 0.6 ||
    v.scale > 1.5
  )
    throw new Error("文字排版参数无效。");
  return { ...v };
}
export async function renderPoster(
  source: Blob,
  raw: PosterLayout,
): Promise<Blob> {
  const layout = validatePosterLayout(raw);
  if (!layout.title && !layout.subtitle) return source;
  const bitmap = await createImageBitmap(source);
  try {
    if (
      !bitmap.width ||
      !bitmap.height ||
      bitmap.width * bitmap.height > 32_000_000
    )
      throw new Error("图片尺寸超过排版上限。");
    await document.fonts?.ready;
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前环境不支持文字排版。");
    ctx.drawImage(bitmap, 0, 0);
    const w = canvas.width,
      h = canvas.height,
      pad = w * 0.055;
    const lines = (text: string, size: number, weight: number) => {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      const result: string[] = [];
      let line = "";
      for (const char of text) {
        if (
          char === "\n" ||
          (line && ctx.measureText(line + char).width > w - pad * 2)
        ) {
          result.push(line);
          line = char === "\n" ? "" : char;
        } else line += char;
      }
      if (line) result.push(line);
      return result;
    };
    let size = w * 0.058 * layout.scale;
    let title: string[] = [],
      subtitle: string[] = [],
      height = 0;
    for (let n = 0; n < 24; n++) {
      title = lines(layout.title, size, 700);
      subtitle = lines(layout.subtitle, size * 0.5, 400);
      height =
        pad * 2 +
        title.length * size * 1.25 +
        subtitle.length * size * 0.7 +
        (title.length && subtitle.length ? size * 0.35 : 0);
      if (height <= h * 0.42) break;
      size *= 0.9;
    }
    if (height > h * 0.42) throw new Error("文案过长，请缩短后再保存。");
    const top = layout.position === "top" ? 0 : h - height;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = layout.background;
    ctx.fillRect(0, top, w, height);
    ctx.globalAlpha = 1;
    ctx.fillStyle = layout.color;
    ctx.textBaseline = "top";
    ctx.textAlign = layout.align;
    const x = layout.align === "center" ? w / 2 : pad;
    let y = top + pad;
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    for (const line of title) {
      ctx.fillText(line, x, y);
      y += size * 1.25;
    }
    if (title.length && subtitle.length) y += size * 0.35;
    ctx.font = `400 ${size * 0.5}px system-ui, sans-serif`;
    for (const line of subtitle) {
      ctx.fillText(line, x, y);
      y += size * 0.7;
    }
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b ? resolve(b) : reject(new Error("排版导出失败，原图已保留。")),
        "image/png",
      ),
    );
  } finally {
    bitmap.close();
  }
}
