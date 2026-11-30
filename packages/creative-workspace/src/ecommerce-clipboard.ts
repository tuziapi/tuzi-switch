async function clipboardPng(blob: Blob) {
  if (!blob.size || blob.size > 64 * 1024 * 1024)
    throw new Error("图片为空或超过 64 MB，请使用下载。");
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width * bitmap.height > 32_000_000)
      throw new Error("图片尺寸过大，请使用下载。");
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法转换图片，请使用下载。");
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("复制图片转换失败。"))),
        "image/png",
      ),
    );
  } finally {
    bitmap.close();
  }
}
export function copyEcommerceImage(blob: Blob): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    return Promise.reject(
      new Error("当前环境不支持复制图片，请使用保存图片。"),
    );
  // Begin write in the user gesture; Safari permits the promised PNG payload.
  return navigator.clipboard.write([
    new ClipboardItem({ "image/png": clipboardPng(blob) }),
  ]);
}
