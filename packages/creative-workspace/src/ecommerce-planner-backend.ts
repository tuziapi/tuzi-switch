import { readEcommerceImage, waitForEcommerceRequest } from "./ecommerce-request";
export type PlannerSource = "supplier" | "codex";
const KEY = "tuzi-ecommerce-planner-preferences-v1";
export function readPlannerPreferences(): { source: PlannerSource; selected: string } {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "null");
    return { source: value?.source === "codex" ? "codex" : "supplier",
      selected: typeof value?.selected === "string" && value.selected.length <= 1024 ? value.selected : "" };
  } catch { return { source: "supplier", selected: "" }; }
}
export function savePlannerPreferences(value: { source: PlannerSource; selected: string }) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); return true; } catch { return false; }
}
type PlannerModel = { id: string; label?: string; sourceProfileId?: string | null; recommendedScore?: number; tags?: string[] };
// User-selected planning default. Only use a route that is actually configured;
// this preference is not evidence of image support or upstream availability.
const DEFAULT_PLANNER_MODEL_ID = "deepseek-v4.1-flash-1017";
// Official exact model IDs, verified 2026-12-06:
// https://api-docs.deepseek.com/quick_start/pricing (Vision row).
// Provider metadata takes precedence for explicitly remapped routes.
const DEEPSEEK_IMAGE_SUPPORT: Record<string, "yes" | "no"> = {
  "deepseek-flash": "yes",
  "deepseek-v4-flash": "yes",
  "deepseek-v4-flash-vision-exp": "yes",
  "deepseek-v4-pro": "no",
};
export function plannerImageSupport(model?: PlannerModel): "yes" | "no" | "unknown" {
  if (model?.tags?.some(tag => ["text-only", "no-vision"].includes(tag))) return "no";
  if (model?.tags?.some(tag => ["vision", "image-input", "multimodal"].includes(tag))) return "yes";
  return DEEPSEEK_IMAGE_SUPPORT[model?.id.toLowerCase() || ""] || "unknown";
}
export function defaultPlannerModel<T extends PlannerModel>(
  models: T[], preset?: { modelId: string; profileId?: string | null } | null,
  needsImages = false,
): T | undefined {
  const eligible = models.filter(m => !needsImages || plannerImageSupport(m) !== "no");
  const preferred = eligible.find(m => m.id === preset?.modelId && (!preset.profileId || m.sourceProfileId === preset.profileId));
  const requested = eligible.filter(m => m.id === DEFAULT_PLANNER_MODEL_ID).sort((a, b) =>
    Number(b === preferred) - Number(a === preferred) ||
    (b.recommendedScore || 0) - (a.recommendedScore || 0) ||
    (a.sourceProfileId || "").localeCompare(b.sourceProfileId || ""));
  if (requested[0]) return requested[0];
  const imageRank = (m: T) => needsImages && plannerImageSupport(m) === "yes" ? 1 : 0;
  const deepseek = eligible.filter(m => /deepseek/i.test(m.id)).sort((a, b) =>
    imageRank(b) - imageRank(a) || (b.recommendedScore || 0) - (a.recommendedScore || 0) || a.id.localeCompare(b.id) || (a.sourceProfileId || "").localeCompare(b.sourceProfileId || ""));
  return preferred && /deepseek/i.test(preferred.id) && (!deepseek[0] || imageRank(preferred) >= imageRank(deepseek[0]))
    ? preferred : deepseek[0] || preferred || eligible.find(m => imageRank(m)) || eligible[0];
}

/** Compress planning copies only; original files remain available for generation/export. */
export async function readCodexPlanningImages(files: File[], signal: AbortSignal): Promise<string[]> {
  if (files.length > 12) throw new Error("商品原图最多九张，策划图片合计最多十二张。");
  const images: string[] = [];
  const allowance = Math.floor(16 * 1024 ** 2 / Math.max(1, files.length));
  for (const file of files) {
    signal.throwIfAborted();
    let data = await readEcommerceImage(file, signal);
    if (data.length > allowance) {
      const image = new Image();
      const loaded = new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("策划图片解码失败，请重新上传。"));
      });
      image.src = data;
      try {
        await waitForEcommerceRequest(loaded, signal);
        const canvas = document.createElement("canvas");
        try {
          for (const edge of [2048, 1600, 1200, 900]) {
            signal.throwIfAborted();
            const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("无法准备策划图片，请重启应用后重试。");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            data = canvas.toDataURL("image/jpeg", 0.88);
            if (data.length <= allowance) break;
          }
        } finally { canvas.width = canvas.height = 0; }
      } finally { image.onload = image.onerror = null; image.src = ""; }
    }
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(data) || data.length > allowance)
      throw new Error("策划图片超过本地 Codex 输入限制，请压缩后重试；未删减原图。");
    images.push(data);
  }
  signal.throwIfAborted();
  return images;
}
