import { readPhotoPlans, type PhotoPlan, type PhotoOutputMode } from "./plans";
import localforage from "localforage";
import { invoke } from "@tauri-apps/api/core";
import { EcommerceJobStore } from "../ecommerce-jobs";
import {
  DEFAULT_CROP,
  readRecipe,
  type PhotoRecipe,
  type PhotoCrop,
} from "./catalog";
const storage = localforage.createInstance({
  name: "tuzi-id-photo",
  storeName: "jobs_v1",
  driver: localforage.INDEXEDDB,
});
export const idPhotoJobs = new EcommerceJobStore(storage);
// Native quit bypasses beforeunload. Keep this subscription alive across tabs.
if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
  let previous: boolean | undefined;
  idPhotoJobs.subscribe(() => {
    const active = Boolean(idPhotoJobs.getSnapshot().activeId);
    if (active === previous) return;
    previous = active;
    void invoke("creative_photo_activity", { active }).catch(() => {
      previous = undefined;
    });
  });
}
const drafts = localforage.createInstance({
  name: "tuzi-id-photo",
  storeName: "draft_v1",
  driver: localforage.INDEXEDDB,
});
export type PhotoDraft = {
  version: 1;
  recipe: PhotoRecipe;
  source?: File;
  model: string;
  count: number;
  outputMode?: PhotoOutputMode;
  plans?: PhotoPlan[];
  crop?: PhotoCrop;
  parameters?: Record<string, string>;
};
let writing: Promise<unknown> = Promise.resolve();
export function flushPhotoDraft() {
  return writing;
}
export function savePhotoDraft(draft: PhotoDraft) {
  const value = structuredClone(draft);
  writing = writing
    .catch(() => {})
    .then(() => drafts.setItem("current", value));
  return writing;
}
export async function loadPhotoDraft(): Promise<PhotoDraft | null> {
  await writing;
  const value = await drafts.getItem<PhotoDraft>("current");
  if (!value) return null;
  if (value.version !== 1 || !readRecipe(value.recipe))
    throw new Error("草稿版本或规格无效，原记录已保留。");
  if (
    value.outputMode !== undefined &&
    !["single", "separate"].includes(value.outputMode)
  )
    throw new Error("出图方式无效，原记录已保留。");
  return {
    version: 1,
    crop: validCrop(value.crop),
    outputMode: value.outputMode === undefined ? "single" : value.outputMode,
    plans: readPhotoPlans(value.plans),
    parameters: Object.fromEntries(
      Object.entries(value.parameters || {}).filter(
        ([key, v]) =>
          ["size", "quality", "gpt_quality", "resolution", "thinking"].includes(
            key,
          ) &&
          typeof v === "string" &&
          v.length < 80,
      ),
    ),
    recipe: readRecipe(value.recipe)!,
    source:
      value.source instanceof Blob
        // Detach from WebKit's IndexedDB-backed file before autosave replaces
        // this record. Wrapping the Blob directly retains the old backing file,
        // which can disappear after the write and break preview/upload/export.
        ? new File([await value.source.arrayBuffer()], "portrait-reference.png", {
            type: value.source.type,
          })
        : undefined,
    model: typeof value.model === "string" ? value.model : "",
    count: [1, 2, 3, 4].includes(value.count) ? value.count : 1,
  };
}
export async function clearPhotoDraft() {
  await writing.catch(() => {});
  await drafts.removeItem("current");
}
export async function savePhotoEdit(
  id: string,
  crop: PhotoCrop,
  recipe: PhotoRecipe,
) {
  const value = structuredClone({ version: 1, crop, recipe });
  writing = writing
    .catch(() => {})
    .then(() => drafts.setItem(`edit:${id}`, value));
  return writing;
}
export async function loadPhotoEdit(
  id: string,
): Promise<{ crop: PhotoCrop; recipe: PhotoRecipe } | null> {
  await writing;
  const value = await drafts.getItem<{
    version: number;
    crop: PhotoCrop;
    recipe: PhotoRecipe;
  }>(`edit:${id}`);
  if (!value || value.version !== 1 || !readRecipe(value.recipe)) return null;
  const c = value.crop || DEFAULT_CROP;
  const crop =
    [c.zoom, c.x, c.y, c.rotation].every(Number.isFinite) &&
    c.zoom >= 1 &&
    c.zoom <= 3 &&
    c.x >= 0 &&
    c.x <= 1 &&
    c.y >= 0 &&
    c.y <= 1 &&
    Math.abs(c.rotation) <= 10
      ? c
      : DEFAULT_CROP;
  return { crop, recipe: readRecipe(value.recipe)! };
}
export async function removePhotoHistory(id: string, itemIds: string[]) {
  await writing.catch(() => {});
  await idPhotoJobs.remove(id);
  await Promise.all(itemIds.map((item) => drafts.removeItem(`edit:${item}`)));
}

function validCrop(c?: PhotoCrop): PhotoCrop {
  return c &&
    [c.zoom, c.x, c.y, c.rotation].every(Number.isFinite) &&
    c.zoom >= 1 &&
    c.zoom <= 3 &&
    c.x >= 0 &&
    c.x <= 1 &&
    c.y >= 0 &&
    c.y <= 1 &&
    Math.abs(c.rotation) <= 10
    ? c
    : { ...DEFAULT_CROP };
}

// The job store outlives the visible page. Keep the exit warning active on other tabs too.
if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (event) => {
    if (idPhotoJobs.getSnapshot().activeId) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
