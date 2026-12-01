import { describe, it, expect, vi } from "vitest";
import {
  DEFAULT_RECIPE,
  DEFAULT_CROP,
  PHOTO_SIZES,
  PURPOSES,
  OUTFITS,
  photoDimensions,
  photoMillimeters,
  photoPrompt,
  readRecipe,
  validateRecipe,
} from "../src/id-photo/catalog";
import { cropGeometry, sheetLayout, withDpi } from "../src/id-photo/image";
import { EcommerceJobStore } from "../src/ecommerce-jobs";

const bytesBlob = (bytes: number[] | Uint8Array, type: string) =>
  ({ type, arrayBuffer: async () => new Uint8Array(bytes).buffer }) as Blob;
const readBlob = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = reject;
    r.readAsArrayBuffer(blob);
  });
describe("ID photo specs and prompts", () => {
  it("converts physical sizes to exact pixels without treating DPI as pixels", () => {
    expect(photoDimensions(DEFAULT_RECIPE)).toEqual({
      width: 295,
      height: 413,
    });
    expect(
      photoDimensions({
        ...DEFAULT_RECIPE,
        unit: "px",
        width: 480,
        height: 640,
        dpi: 600,
      }),
    ).toEqual({ width: 480, height: 640 });
    expect(
      photoMillimeters({
        ...DEFAULT_RECIPE,
        unit: "px",
        width: 300,
        height: 600,
        dpi: 300,
      }),
    ).toEqual({ width: 25.4, height: 50.8 });
  });
  it.each(PHOTO_SIZES)(
    "accepts generic size $name with explicit dimensions",
    (size) => {
      expect(
        validateRecipe({
          ...DEFAULT_RECIPE,
          sizeId: size.id,
          width: size.width,
          height: size.height,
        }),
      ).toEqual([]);
    },
  );
  it.each(PURPOSES)(
    "builds identity-preserving prompts for $name",
    (purpose) => {
      const prompt = photoPrompt({ ...DEFAULT_RECIPE, purpose: purpose.id }, 1);
      expect(prompt).toContain(purpose.name);
      expect(prompt).toContain("不瘦脸");
      expect(prompt).toContain("不拼版");
      expect(prompt).toContain("295×413");
    },
  );
  it.each(OUTFITS)(
    "uses chosen clothing $name without inventing identities",
    (outfit) => {
      const p = photoPrompt(
        {
          ...DEFAULT_RECIPE,
          outfit: outfit.id,
          clothingDetail: "藏青西装、无领带",
        },
        2,
      );
      expect(p).toContain(outfit.prompt);
      expect(p).toContain("第 2 张");
      if (outfit.id === "original") expect(p).not.toContain("藏青西装");
    },
  );
  it("rejects invalid dimensions, ranges, colors and unknown versions", () => {
    for (const patch of [
      { width: NaN },
      { height: 0 },
      { unit: "px", width: 100000 },
      { minKB: 100, maxKB: 50 },
      { background: "red" },
      { dpi: 0 },
      { headPercent: 90 },
      { outfit: "custom", clothingDetail: "" },
    ])
      expect(
        validateRecipe({ ...DEFAULT_RECIPE, ...patch } as any).length,
      ).toBeGreaterThan(0);
    expect(readRecipe({ ...DEFAULT_RECIPE, version: 2 })).toBeNull();
    expect(
      readRecipe({ ...DEFAULT_RECIPE, apiKey: "synthetic-secret" }),
    ).not.toHaveProperty("apiKey");
  });
  it("rejects impossible crop values and covers without stretching", () => {
    const g = cropGeometry(1000, 1000, 295, 413, DEFAULT_CROP);
    expect(g.width).toBe(413);
    expect(g.height).toBe(413);
    expect(() =>
      cropGeometry(1000, 1000, 295, 413, { ...DEFAULT_CROP, zoom: 0 }),
    ).toThrow();
  });
  it("lays out physical paper and rejects oversize photos", () => {
    const sheet = sheetLayout(DEFAULT_RECIPE, "six");
    expect(sheet.count).toBe(10);
    expect(sheet.width).toBe(152.4);
    expect(() =>
      sheetLayout({ ...DEFAULT_RECIPE, width: 300, height: 400 }, "six"),
    ).toThrow();
    expect(() => sheetLayout(DEFAULT_RECIPE, "six", NaN)).toThrow();
  });
  it("writes JPEG resolution metadata without altering image data", async () => {
    const output = await readBlob(
      await withDpi(bytesBlob([255, 216, 255, 217], "image/jpeg"), 300),
    );
    expect(output.slice(2, 6)).toEqual(new Uint8Array([255, 224, 0, 16]));
    expect(output[13]).toBe(1);
    expect(output[14] * 256 + output[15]).toBe(300);
    expect(output.slice(-2)).toEqual(new Uint8Array([255, 217]));
    const second = await readBlob(
      await withDpi(bytesBlob(output, "image/jpeg"), 600),
    );
    expect(second.length).toBe(output.length);
    expect(second[14] * 256 + second[15]).toBe(600);
  });
  it("inserts PNG physical dimensions and replaces previous pHYs", async () => {
    const bytes = new Uint8Array(45);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    new DataView(bytes.buffer).setUint32(8, 13);
    bytes.set([73, 72, 68, 82], 12);
    bytes.set([73, 69, 78, 68], 37);
    const first = await readBlob(
      await withDpi(bytesBlob(bytes, "image/png"), 300),
    );
    expect(String.fromCharCode(...first.slice(37, 41))).toBe("pHYs");
    expect(new DataView(first.buffer).getUint32(41)).toBe(11811);
    const next = await readBlob(
      await withDpi(bytesBlob(first, "image/png"), 600),
    );
    expect(next.length).toBe(first.length);
    expect(new DataView(next.buffer).getUint32(41)).toBe(23622);
  });
});
function memory() {
  const map = new Map<string, unknown>();
  return {
    map,
    keys: async () => [...map.keys()],
    getItem: async <T>(k: string) => (map.get(k) || null) as T | null,
    setItem: async <T>(k: string, v: T) => {
      map.set(k, structuredClone(v));
      return v;
    },
    removeItem: vi.fn(async (k: string) => {
      map.delete(k);
    }),
  };
}
const eventually = async (fn: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("timed out");
};
describe("ID photo job lifecycle", () => {
  it("persists the recipe before submission, does not auto-rebill on restart, and deletes history", async () => {
    const storage = memory();
    const jobs = new EcommerceJobStore(storage, 10000);
    const executor = {
      generate: vi.fn(
        async (batch: any, _item: any, signal: AbortSignal, report: any) => {
          expect(
            (storage.map.get(`batch:${batch.id}`) as any).photoRecipe.width,
          ).toBe(25);
          await report({ stage: "sending" });
          return new Promise<string>((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          );
        },
      ),
      download: vi.fn(),
    };
    const recipe = { ...DEFAULT_RECIPE };
    const id = await jobs.start(
      {
        title: "synthetic photo",
        tool: "id-photo",
        modelRef: { profileId: null, modelId: "synthetic-image" },
        owner: null,
        size: "auto",
        references: [],
        photoRecipe: structuredClone(recipe),
        items: [
          {
            label: "one",
            prompt: photoPrompt(recipe, 1),
            photoRecipe: structuredClone(recipe),
          },
          {
            label: "two",
            prompt: photoPrompt({ ...recipe, width: 35, height: 49 }, 1),
            photoRecipe: { ...recipe, width: 35, height: 49 },
          },
        ],
      },
      executor,
    );
    recipe.width = 99;
    await eventually(() => executor.generate.mock.calls.length === 1);
    await expect(jobs.remove(id)).rejects.toThrow("暂停");
    jobs.pause();
    await eventually(() => !jobs.getSnapshot().activeId);
    const restored = new EcommerceJobStore(storage);
    await restored.load();
    expect(restored.getSnapshot().batches[0].photoRecipe?.width).toBe(25);
    expect(
      restored
        .getSnapshot()
        .batches[0].items.map((item) => item.photoRecipe?.width),
    ).toEqual([25, 35]);
    expect(executor.generate).toHaveBeenCalledTimes(1);
    expect(executor.generate).toHaveBeenCalledTimes(1);
    expect(restored.getSnapshot().activeId).toBe("");
    await restored.remove(id);
    expect(restored.getSnapshot().batches).toEqual([]);
    expect(storage.map.has(`batch:${id}`)).toBe(false);
  });
});
