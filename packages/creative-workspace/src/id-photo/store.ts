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
export const idPhotoJobs = new EcommerceJobStore(
  storage,
  undefined,
  localforage.createInstance({
    name: "tuzi-history-order",
    storeName: "photos",
  }),
);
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
const failed = new Map<string, unknown>();
let outstanding = 0;
export function hasUnsavedPhotoDraft() {
  return outstanding > 0 || failed.size > 0;
}

async function waitForDraftWrites(key?: string) {
  // Edits and the source draft share the queue. A later write to a different
  // key cannot make a failed save safe to discard on restart.
  let tail;
  do {
    tail = writing;
    await tail.catch(() => {});
  } while (tail !== writing);
  if (key === undefined) {
    if (failed.size) throw failed.values().next().value;
  } else if (failed.has(key)) throw failed.get(key);
}

export function flushPhotoDraft() {
  return waitForDraftWrites();
}
// Keep one queued snapshot per key while a write is in flight. Each caller
// awaits the durable write of its snapshot or its newer replacement.
const pending = new Map<string, { value: unknown; done: Promise<unknown> }>();
const remove = Symbol("remove");
function queueDraft(key: string, value: unknown) {
  const snapshot = value === remove ? remove : structuredClone(value);
  const existing = pending.get(key);
  if (existing && existing.value !== remove && value !== remove) {
    existing.value = snapshot;
    return existing.done;
  }
  const entry = { value: snapshot, done: writing };
  outstanding++;
  writing = entry.done = writing
    .catch(() => {})
    .then(async () => {
      if (pending.get(key) === entry) pending.delete(key);
      try {
        const saved =
          entry.value === remove
            ? await drafts.removeItem(key)
            : await drafts.setItem(key, entry.value);
        failed.delete(key);
        return saved;
      } catch (error) {
        failed.set(key, error);
        throw error;
      } finally {
        outstanding--;
      }
    });
  pending.set(key, entry);
  return writing;
}
export function savePhotoDraft(draft: PhotoDraft) {
  return queueDraft("current", draft);
}
export async function loadPhotoDraft(): Promise<PhotoDraft | null> {
  await waitForDraftWrites("current");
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
        ? // Detach from WebKit's IndexedDB-backed file before autosave replaces
          // this record. Wrapping the Blob directly retains the old backing file,
          // which can disappear after the write and break preview/upload/export.
          new File(
            [await value.source.arrayBuffer()],
            "portrait-reference.png",
            {
              type: value.source.type,
            },
          )
        : undefined,
    model: typeof value.model === "string" ? value.model : "",
    count: [1, 2, 3, 4].includes(value.count) ? value.count : 1,
  };
}
export async function clearPhotoDraft() {
  await queueDraft("current", remove);
}
export async function savePhotoEdit(
  id: string,
  crop: PhotoCrop,
  recipe: PhotoRecipe,
) {
  return queueDraft(`edit:${id}`, { version: 1, crop, recipe });
}
export async function loadPhotoEdit(
  id: string,
): Promise<{ crop: PhotoCrop; recipe: PhotoRecipe } | null> {
  await waitForDraftWrites(`edit:${id}`);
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
  await idPhotoJobs.remove(id);
  await Promise.all(itemIds.map((item) => queueDraft(`edit:${item}`, remove)));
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
