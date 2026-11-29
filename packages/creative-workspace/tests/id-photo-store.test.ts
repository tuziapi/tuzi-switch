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
import { DEFAULT_RECIPE } from "../src/id-photo/catalog";
import {
  savePhotoDraft,
  loadPhotoDraft,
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
