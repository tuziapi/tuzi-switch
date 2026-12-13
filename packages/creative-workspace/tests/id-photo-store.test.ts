import { beforeEach, expect, it, vi } from "vitest";
const data = vi.hoisted(() => new Map<string, Map<string, unknown>>());
vi.mock("localforage", () => ({
  default: {
    INDEXEDDB: "synthetic",
    createInstance: ({ storeName }: { storeName: string }) => {
      const map = new Map<string, unknown>();
      data.set(storeName, map);
      return {
        getItem: async (key: string) => map.get(key),
        setItem: async (key: string, value: unknown) => {
          map.set(key, structuredClone(value));
          return value;
        },
        keys: async () => [...map.keys()],
        removeItem: async (key: string) => {
          map.delete(key);
        },
      };
    },
  },
}));
import { DEFAULT_CROP, DEFAULT_RECIPE } from "../src/id-photo/catalog";
import {
  savePhotoEdit,
  savePhotoDraft,
  loadPhotoDraft,
  loadPhotoEdit,
  clearPhotoDraft,
  flushPhotoDraft,
} from "../src/id-photo/store";
beforeEach(async () => {
  await flushPhotoDraft();
  data.get("draft_v1")!.clear();
});
it("reads legacy drafts as a single plan and round-trips independent selected plans", async () => {
  const draft = {
    version: 1 as const,
    recipe: DEFAULT_RECIPE,
    model: "synthetic",
    count: 3,
  };
  await savePhotoDraft(draft);
  expect(await loadPhotoDraft()).toMatchObject({
    outputMode: "single",
    count: 3,
    plans: [],
  });
  await savePhotoDraft({
    ...draft,
    outputMode: "separate",
    plans: [
      {
        id: "one",
        name: "一寸",
        enabled: false,
        count: 2,
        recipe: DEFAULT_RECIPE,
      },
      {
        id: "two",
        name: "二寸",
        enabled: true,
        count: 4,
        recipe: { ...DEFAULT_RECIPE, width: 35, height: 49 },
      },
    ],
  });
  const loaded = await loadPhotoDraft();
  expect(
    loaded?.plans?.map((p) => [p.enabled, p.count, p.recipe.width]),
  ).toEqual([
    [false, 2, 25],
    [true, 4, 35],
  ]);
});
it("preserves corrupt saved plans instead of silently generating a different plan", async () => {
  const record = {
    version: 1,
    recipe: DEFAULT_RECIPE,
    model: "",
    count: 1,
    outputMode: "separate",
    plans: [{ id: "bad", recipe: DEFAULT_RECIPE, count: 999 }],
  };
  data.get("draft_v1")!.set("current", record);
  await expect(loadPhotoDraft()).rejects.toThrow("原记录已保留");
  expect(data.get("draft_v1")!.get("current")).toBe(record);
});

it("detaches restored photo bytes before autosave can invalidate the backing file", async () => {
  const backing = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const source = new Blob([backing], { type: "image/png" });
  const read = vi.fn(async () => backing.buffer);
  Object.defineProperty(source, "arrayBuffer", { value: read });
  data.get("draft_v1")!.set("current", {
    version: 1,
    recipe: DEFAULT_RECIPE,
    source,
    model: "synthetic",
    count: 1,
  });
  const loaded = await loadPhotoDraft();
  expect(read).toHaveBeenCalledOnce();
  backing.fill(0); // Emulate replacement of the original disk-backed record.
  await savePhotoDraft(loaded!);
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(loaded!.source!);
  });
  expect([...bytes]).toEqual([137, 80, 78, 71, 1, 2, 3]);
  expect(loaded!.source!.type).toBe("image/png");
});

it("preserves the stored draft when its restored photo cannot be read", async () => {
  const source = new Blob(["synthetic"], { type: "image/png" });
  Object.defineProperty(source, "arrayBuffer", {
    value: async () => {
      throw new Error("synthetic unreadable backing file");
    },
  });
  const record = {
    version: 1,
    recipe: DEFAULT_RECIPE,
    source,
    model: "synthetic",
    count: 1,
  };
  data.get("draft_v1")!.set("current", record);
  await expect(loadPhotoDraft()).rejects.toThrow("unreadable backing file");
  expect(data.get("draft_v1")!.get("current")).toBe(record);
});

it("coalesces rapid draft updates and flushes the last value", async () => {
  const writes = vi.spyOn(data.get("draft_v1")!, "set");
  try {
    const promises = Array.from({ length: 60 }, (_, i) =>
      savePhotoDraft({
        version: 1,
        recipe: DEFAULT_RECIPE,
        count: 1,
        model: "synthetic-" + i,
      }),
    );
    await flushPhotoDraft();
    await Promise.all(promises);
    expect(writes).toHaveBeenCalledTimes(1);
    expect((await loadPhotoDraft())?.model).toBe("synthetic-59");
  } finally {
    writes.mockRestore();
  }
});

it("keeps a failed edit visible to the restart guard until that edit is saved", async () => {
  const writes = vi.spyOn(data.get("draft_v1")!, "set");
  try {
    writes.mockImplementationOnce(() => {
      throw Error("synthetic disk full");
    });
    await expect(
      savePhotoEdit("a", DEFAULT_CROP, DEFAULT_RECIPE),
    ).rejects.toThrow("disk full");
    await savePhotoEdit("b", DEFAULT_CROP, DEFAULT_RECIPE);
    await expect(flushPhotoDraft()).rejects.toThrow("disk full");
    await savePhotoEdit("a", DEFAULT_CROP, DEFAULT_RECIPE);
    await expect(flushPhotoDraft()).resolves.toBeUndefined();
  } finally {
    writes.mockRestore();
  }
});

it("isolates a failed crop from other reads", async () => {
  const draft = {
    version: 1 as const,
    recipe: DEFAULT_RECIPE,
    model: "synthetic",
    count: 1,
  };
  await savePhotoDraft(draft);
  const writes = vi.spyOn(data.get("draft_v1")!, "set");
  try {
    writes.mockImplementationOnce(() => {
      throw Error("synthetic disk full");
    });
    await expect(
      savePhotoEdit("bad", DEFAULT_CROP, DEFAULT_RECIPE),
    ).rejects.toThrow("disk full");
    await expect(loadPhotoDraft()).resolves.toMatchObject(draft);
    await expect(loadPhotoEdit("bad")).rejects.toThrow("disk full");
    await expect(flushPhotoDraft()).rejects.toThrow("disk full");
  } finally {
    writes.mockRestore();
    await savePhotoEdit("bad", DEFAULT_CROP, DEFAULT_RECIPE);
  }
});

it("clears the last failed save after explicit draft deletion", async () => {
  const draft = {
    version: 1 as const,
    recipe: DEFAULT_RECIPE,
    model: "synthetic",
    count: 1,
  };
  const failDraft = vi.spyOn(data.get("draft_v1")!, "set");
  failDraft.mockImplementationOnce(() => {
    throw Error("synthetic quota");
  });
  await expect(savePhotoDraft(draft)).rejects.toThrow("quota");
  failDraft.mockRestore();
  await clearPhotoDraft();
  await expect(flushPhotoDraft()).resolves.toBeUndefined();
  await expect(loadPhotoDraft()).resolves.toBeNull();
});

it("orders an explicit clear between two saves without losing the replacement", async () => {
  const draft = {
    version: 1 as const,
    recipe: DEFAULT_RECIPE,
    model: "first",
    count: 1,
  };
  await Promise.all([
    savePhotoDraft(draft),
    clearPhotoDraft(),
    savePhotoDraft({ ...draft, model: "last" }),
  ]);
  expect((await loadPhotoDraft())?.model).toBe("last");
});
