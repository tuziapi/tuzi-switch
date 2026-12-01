import {
  BACKGROUNDS,
  OUTFITS,
  photoDimensions,
  photoPrompt,
  readRecipe,
  validateRecipe,
  type PhotoRecipe,
} from "./catalog";

export const MAX_PHOTO_PLANS = 12;
export type PhotoPlan = {
  id: string;
  name: string;
  enabled: boolean;
  count: number;
  recipe: PhotoRecipe;
};
export type PhotoOutputMode = "single" | "separate";

export function photoPlanSummary(recipe: PhotoRecipe) {
  const size = photoDimensions(recipe);
  return [
    BACKGROUNDS.find((b) => b.value === recipe.background)?.name ||
      recipe.background,
    OUTFITS.find((o) => o.id === recipe.outfit)?.name || recipe.outfit,
    `${size.width} × ${size.height} px`,
  ].join(" · ");
}

export function readPhotoPlans(value: unknown): PhotoPlan[] {
  if (value === undefined) return []; // Existing v1 drafts have no plans.
  if (!Array.isArray(value) || value.length > MAX_PHOTO_PLANS)
    throw new Error("多方案记录无效，原记录已保留。");
  const ids = new Set<string>();
  return value.map((entry) => {
    const recipe = readRecipe(entry?.recipe);
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !entry.id ||
      entry.id.length > 100 ||
      ids.has(entry.id) ||
      typeof entry.name !== "string" ||
      !entry.name.trim() ||
      entry.name.length > 80 ||
      typeof entry.enabled !== "boolean" ||
      !Number.isInteger(entry.count) ||
      entry.count < 1 ||
      entry.count > 4 ||
      !recipe ||
      validateRecipe(recipe).length
    )
      throw new Error("多方案记录无效，原记录已保留。");
    ids.add(entry.id);
    return {
      id: entry.id,
      name: entry.name,
      enabled: entry.enabled,
      count: entry.count,
      recipe,
    };
  });
}

export function planPhotoOutputs(
  mode: PhotoOutputMode,
  recipe: PhotoRecipe,
  count: number,
  plans: PhotoPlan[],
) {
  const selected =
    mode === "single"
      ? [{ id: "single", name: "当前方案", enabled: true, recipe, count }]
      : readPhotoPlans(plans).filter((p) => p.enabled);
  if (!selected.length) throw new Error("请添加并勾选至少一个出图方案。");
  return selected.flatMap((plan) => {
    const errors = validateRecipe(plan.recipe);
    if (errors.length) throw new Error(`${plan.name}：${errors[0]}`);
    if (!Number.isInteger(plan.count) || plan.count < 1 || plan.count > 4)
      throw new Error("每个方案请选择 1–4 张。");
    return Array.from({ length: plan.count }, (_, index) => ({
      label:
        mode === "single"
          ? `候选 ${index + 1}`
          : `${plan.name} · ${index + 1}/${plan.count}`,
      prompt: photoPrompt(plan.recipe, index + 1),
      photoRecipe: structuredClone(plan.recipe),
    }));
  });
}
