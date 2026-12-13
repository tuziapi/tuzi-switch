import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";

/** Compare delivered bytes, so URL and Base64 wrappers cannot hide duplicates. */
export async function ecommerceImageDigest(blob: Blob): Promise<string> {
  const buffer =
    typeof blob.arrayBuffer === "function"
      ? await blob.arrayBuffer()
      : await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(blob);
        });
  // WebCrypto hashes large exports off the UI thread in the native WebView.
  if (globalThis.crypto?.subtle) {
    try {
      return bytesToHex(
        new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
      );
    } catch {
      /* Older WebViews may expose only part of SubtleCrypto. */
    }
  }
  return bytesToHex(sha256(new Uint8Array(buffer)));
}
