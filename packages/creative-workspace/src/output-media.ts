/** Only these local, credential-free messages may be persisted in job errors. */
export class OutputMediaError extends Error {}

/** Decode inline results locally: WebView connect-src need not allow data: fetch. */
export async function decodeOutputDataUrl(
  url: string,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  const comma = url.indexOf(",");
  if (comma < 5 || comma > 512)
    throw new OutputMediaError("图片内联数据格式无效。");
  const metadata = url.slice(5, comma);
  const base64 = /;base64$/i.test(metadata);
  const type =
    (base64 ? metadata.slice(0, -7) : metadata) ||
    "text/plain;charset=US-ASCII";
  if (/[\r\n]/.test(type)) throw new OutputMediaError("图片内联数据格式无效。");
  const parts: BlobPart[] = [];
  const limit = 64 * 1024 * 1024;
  let size = 0;
  const append = (bytes: Uint8Array<ArrayBuffer>) => {
    size += bytes.byteLength;
    if (size > limit)
      throw new OutputMediaError("返回图片超过 64 MB，无法保存。");
    parts.push(bytes);
  };
  let payload = url.slice(comma + 1);
  if (base64) {
    // Percent escapes are valid in data URLs, even within a Base64 payload.
    try {
      if (payload.includes("%")) payload = decodeURIComponent(payload);
    } catch {
      throw new OutputMediaError("图片内联数据格式无效。");
    }
    payload = payload.replace(/[\t\n\f\r ]/g, "");
    if (payload.length > Math.ceil(limit / 3) * 4)
      throw new OutputMediaError("返回图片超过 64 MB，无法保存。");
    if (
      !/^[A-Za-z0-9+/]*={0,2}$/.test(payload) ||
      payload.length % 4 === 1 ||
      (payload.includes("=") && payload.length % 4 !== 0)
    )
      throw new OutputMediaError("图片 Base64 数据损坏，无法读取。");
    for (let i = 0; i < payload.length; i += 32768) {
      signal?.throwIfAborted();
      const binary = atob(payload.slice(i, i + 32768));
      append(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
      if (i && i % (32768 * 32) === 0)
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } else {
    // Decode percent-encoded bytes without treating binary data as UTF-8 text.
    const encoder = new TextEncoder();
    let chunk = new Uint8Array(32768),
      used = 0;
    for (let i = 0; i < payload.length; ) {
      let bytes: Uint8Array<ArrayBuffer>;
      if (
        payload[i] === "%" &&
        /^[\da-f]{2}$/i.test(payload.slice(i + 1, i + 3))
      ) {
        bytes = Uint8Array.of(parseInt(payload.slice(i + 1, i + 3), 16));
        i += 3;
      } else {
        const char = String.fromCodePoint(payload.codePointAt(i)!);
        bytes = encoder.encode(char);
        i += char.length;
      }
      if (used + bytes.length > chunk.length) {
        append(chunk.slice(0, used));
        chunk = new Uint8Array(32768);
        used = 0;
        if (size % (32768 * 32) === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
      chunk.set(bytes, used);
      used += bytes.length;
    }
    append(chunk.slice(0, used));
  }
  signal?.throwIfAborted();
  if (!size) throw new OutputMediaError("返回图片内容为空。");
  return new Blob(parts, { type });
}

/** Some CDNs omit Content-Type or return octet-stream; inspect actual bytes. */
export async function normalizeOutputImage(
  blob: Blob,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  if (!blob.size) throw new OutputMediaError("返回图片内容为空。");
  if (blob.size > 64 * 1024 * 1024)
    throw new OutputMediaError("返回图片超过 64 MB，无法保存。");
  const bytes = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  signal?.throwIfAborted();
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.slice(start, end));
  let type = "";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n))
    type = "image/png";
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    type = "image/jpeg";
  else if (/^GIF8[79]a$/.test(ascii(0, 6))) type = "image/gif";
  else if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    type = "image/webp";
  else if (ascii(4, 8) === "ftyp" && /avif|avis/.test(ascii(8, 64)))
    type = "image/avif";
  else if (ascii(0, 2) === "BM") type = "image/bmp";
  else if (blob.type.split(";", 1)[0] === "image/svg+xml") {
    const prefix = await blob.slice(0, 4096).text();
    if (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(prefix))
      type = "image/svg+xml";
  }
  // An image MIME/extension alone must not disguise an HTML/JSON error page.
  if (!type) throw new OutputMediaError("返回内容不是图片。");
  return type && blob.type !== type ? new Blob([blob], { type }) : blob;
}
