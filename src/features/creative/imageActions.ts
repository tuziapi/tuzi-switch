import { invoke } from "@tauri-apps/api/core";
import type { CreativeAccountBridge } from "@tuzi/creative-workspace";

import { encodeMediaName, readMediaBytes } from "./mediaSave";

const MAX_IMAGE_BYTES = 64 * 1024 * 1024;

export const nativeImageAction: NonNullable<
  CreativeAccountBridge["imageAction"]
> = async (action, blob, name) => {
  if (!blob.size || blob.size > MAX_IMAGE_BYTES) {
    throw new Error("图片为空或超过 64 MB，无法处理。");
  }
  // Raw IPC preserves the original bytes while avoiding a second Base64-sized
  // string allocation (about 85 MiB for a 64 MiB image).
  const bytes = await readMediaBytes(blob);
  try {
    return await invoke("creative_image_action", bytes, {
      headers: {
        "x-image-action": action,
        ...(name ? { "x-media-name": encodeMediaName(name) } : {}),
      },
    });
  } catch (error) {
    throw new Error(
      typeof error === "string" ? error : "图片操作失败，请重试。",
    );
  }
};
