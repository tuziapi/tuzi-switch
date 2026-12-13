import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it, vi } from "vitest";
import {
  EcommerceJobStore,
  planEcommerceImages,
  type BatchExecutor,
  type EcommerceBatch,
} from "../src/ecommerce-jobs";

function memory() {
  const data = new Map<string, any>();
  // Node's structuredClone cannot clone jsdom Blob objects. IndexedDB can;
  // preserve immutable Blob values while cloning the surrounding records.
  const clone = (value: any): any => value instanceof Blob ? value
    : Array.isArray(value) ? value.map(clone)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]))
    : value;
  return {
    data,
    keys: async () => [...data.keys()],
    getItem: async <T>(key: string) => data.get(key) as T,
    setItem: async <T>(key: string, value: T) => {
      data.set(key, clone(value));
      return value;
    },
  };
}
const input = () => ({
  title: "Synthetic",
  tool: "product-set",
  modelRef: { modelId: "synthetic" },
  owner: null,
  size: "1024x1024",
  references: [],
  items: [
    { label: "主图", prompt: "hero" },
    { label: "细节", prompt: "detail" },
  ],
});
const image = () => new Blob(["synthetic"], { type: "image/png" });
const waitIdle = async (store: EcommerceJobStore) =>
  vi.waitFor(() => expect(store.getSnapshot().activeId).toBe(""));

describe("durable sequential ecommerce images", () => {
  it("owns restored reference and result bytes before a resumed batch overwrites its backing files", async () => {
    const storage = memory();
    const backing = new Uint8Array([1, 2, 3]);
    const reference = new File([backing], "synthetic.png", { type: "image/png" });
    const result = new Blob([backing], { type: "image/png" });
    Object.defineProperty(reference, "arrayBuffer", { value: async () => backing.buffer });
    Object.defineProperty(result, "arrayBuffer", { value: async () => backing.buffer });
    storage.data.set("batch:restored", {
      ...input(), id: "restored", version: 1, createdAt: 1, references: [reference],
      items: [
        { id: "saved", label: "saved", prompt: "", status: "complete", attempts: [], image: result },
        { id: "pending", label: "pending", prompt: "", status: "pending", attempts: [] },
      ],
    });
    const store = new EcommerceJobStore(storage);
    await store.load();
    backing.fill(0);
    const read = (blob: Blob) => new Promise<number[]>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve([...new Uint8Array(reader.result as ArrayBuffer)]);
      reader.onerror = reject;
      reader.readAsArrayBuffer(blob);
    });
    const batch = store.getSnapshot().batches[0];
    expect(await read(batch.references[0])).toEqual([1, 2, 3]);
    expect(await read(batch.items[0].image!)).toEqual([1, 2, 3]);
    const generate = vi.fn(async (loaded: EcommerceBatch) => {
      expect(await read(loaded.references[0])).toEqual([1, 2, 3]);
      return "synthetic-result";
    });
    await store.resume("restored", { generate, download: async () => image() }, null);
    await waitIdle(store);
    expect(generate).toHaveBeenCalledOnce();
    expect(store.getSnapshot().batches[0].items[1].status).toBe("complete");
  });
  it("grounds commercial claims and avoids fabricated before/after degradation", () => {
    const plan = planEcommerceImages({
      tool: "detail-page",
      structure: "smart",
      labels: ["效果对比图", "多角度图"],
      apparelTypes: [],
      counts: {},
      prompt: "synthetic shoes",
    });
    expect(plan.find((item) => item.label === "效果对比图")?.prompt).toContain(
      "不得把任何一款商品画旧、损坏或贬低",
    );
    expect(plan.find((item) => item.label === "多角度图")?.prompt).toContain(
      "只展示有参考依据的视角",
    );
    expect(
      plan.every((item) =>
        item.prompt.includes("不得虚构材质成分、尺寸、耐用性、舒适度"),
      ),
    ).toBe(true);
  });
  it("plans selected modules instead of hidden eight-image count; custom counts stay exact", () => {
    const base = {
      tool: "product-set",
      structure: "smart",
      labels: ["主图", "场景"],
      apparelTypes: [],
      counts: { scene: 3, sellingPoint: 3, whiteBackground: 1, other: 1 },
      prompt: "synthetic",
    };
    expect(planEcommerceImages(base)).toHaveLength(2);
    expect(planEcommerceImages({ ...base, structure: "custom" })).toHaveLength(
      8,
    );
    expect(
      planEcommerceImages({
        ...base,
        tool: "detail-page",
        labels: ["细节图"],
      }).map((i) => i.label),
    ).toEqual(["首屏主视觉", "细节图"]);
    expect(planEcommerceImages(base)[0].prompt).toContain("仅生成一张独立");
  });
  it("persists the first result before submitting the next; progress survives subscriber removal", async () => {
    const storage = memory();
    const store = new EcommerceJobStore(storage);
    let finish!: (url: string) => void;
    const generate = vi
      .fn()
      .mockResolvedValueOnce("first")
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      );
    const executor = { generate, download: vi.fn(async () => image()) };
    const unsubscribe = store.subscribe(vi.fn());
    await store.start(input(), executor);
    unsubscribe();
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    expect(store.getSnapshot().batches[0].items[0].status).toBe("complete");
    expect([...storage.data.values()][0].items[0].image).toBeTruthy();
    finish("second");
    await waitIdle(store);
    expect(store.getSnapshot().batches[0].items.map((i) => i.status)).toEqual([
      "complete",
      "complete",
    ]);
  });
  it("retry targets only a failed item, keeps history and never regenerates successful images", async () => {
    const store = new EcommerceJobStore(memory());
    const generate = vi
      .fn<BatchExecutor["generate"]>()
      .mockResolvedValueOnce("first")
      .mockRejectedValueOnce(new Error("synthetic"));
    const executor = { generate, download: vi.fn(async () => image()) };
    const id = await store.start(input(), executor);
    await waitIdle(store);
    const batch = store.getSnapshot().batches[0];
    generate.mockResolvedValueOnce("second");
    await store.resume(id, executor, null, batch.items[1].id);
    await waitIdle(store);
    expect(generate).toHaveBeenCalledTimes(3);
    expect(generate.mock.calls.map((call) => call[1].label)).toEqual([
      "主图",
      "细节",
      "细节",
    ]);
    expect(batch.items[1].attempts).toHaveLength(2);
    expect(new Set(batch.items[1].attempts.map((a) => a.requestId)).size).toBe(
      2,
    );
  });
  it("restart restores completed images and marks in-flight unknown without submitting anything", async () => {
    const storage = memory();
    const saved: EcommerceBatch = {
      ...input(),
      id: "saved",
      version: 1,
      createdAt: 1,
      items: [
        {
          id: "a",
          label: "主图",
          prompt: "hero",
          status: "complete",
          image: image(),
          attempts: [],
        },
        {
          id: "b",
          label: "细节",
          prompt: "detail",
          status: "running",
          attempts: [
            { requestId: "synthetic", startedAt: 1, stage: "sending" },
          ],
        },
        {
          id: "c",
          label: "场景",
          prompt: "scene",
          status: "pending",
          attempts: [],
        },
      ],
    };
    await storage.setItem("batch:saved", saved);
    const store = new EcommerceJobStore(storage);
    await store.load();
    expect(store.getSnapshot().activeId).toBe("");
    expect(store.getSnapshot().batches[0].items.map((i) => i.status)).toEqual([
      "complete",
      "unknown",
      "pending",
    ]);
    const generate = vi.fn(async () => "scene");
    await store.resume(
      "saved",
      { generate, download: async () => image() },
      null,
    );
    await waitIdle(store);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][1].id).toBe("c");
  });
  it("pause bounds stalled work, discards late output, and leaves later images unsent", async () => {
    const store = new EcommerceJobStore(memory());
    let finish!: (url: string) => void;
    const generate = vi.fn<BatchExecutor["generate"]>(
      async (_batch, _item, _signal, report) => {
        await report({ stage: "sending" });
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    );
    await store.start(input(), { generate, download: async () => image() });
    await vi.waitFor(() => expect(finish).toBeDefined());
    store.pause();
    await waitIdle(store);
    expect(store.getSnapshot().batches[0].items.map((i) => i.status)).toEqual([
      "unknown",
      "pending",
    ]);
    finish("late");
    await Promise.resolve();
    expect(store.getSnapshot().batches[0].items[0].image).toBeUndefined();
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("timeout ends waiting without replay and blocks another run while busy", async () => {
    const store = new EcommerceJobStore(memory(), 40);
    const generate = vi.fn<BatchExecutor["generate"]>(
      async (_batch, _item, _signal, report) => {
        await report({ stage: "sending" });
        return new Promise(() => {});
      },
    );
    const executor = { generate, download: async () => image() };
    await store.start(input(), executor);
    await expect(store.start(input(), executor)).rejects.toThrow("已有");
    await waitIdle(store);
    expect(store.getSnapshot().batches[0].items[0].status).toBe("unknown");
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("download retry never submits or bills the model again", async () => {
    const store = new EcommerceJobStore(memory());
    const generate = vi.fn(async () => "https://example.invalid/result.png");
    const download = vi
      .fn()
      .mockRejectedValueOnce(new Error("synthetic download failure"))
      .mockResolvedValueOnce(image());
    const id = await store.start(input(), { generate, download });
    await waitIdle(store);
    const item = store.getSnapshot().batches[0].items[0];
    await store.resume(id, { generate, download }, null, item.id);
    await waitIdle(store);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledTimes(2);
    expect(item.status).toBe("complete");
  });
  it("storage failure prevents paid submission and rejects cross-account resume", async () => {
    const storage = memory();
    storage.setItem = vi.fn().mockRejectedValue(new Error("quota"));
    const store = new EcommerceJobStore(storage);
    const generate = vi.fn();
    const id = await store.start(
      { ...input(), owner: "synthetic-user" },
      { generate, download: async () => image() },
    );
    await waitIdle(store);
    expect(generate).not.toHaveBeenCalled();
    expect(store.getSnapshot().storageError).toContain("保存失败");
    await expect(
      store.resume(id, { generate, download: async () => image() }, "other"),
    ).rejects.toThrow("切回");
  });
  it("a failed final disk write retains the Blob and retries saving without another model call", async () => {
    const storage = memory();
    const write = storage.setItem;
    let blockComplete = true;
    storage.setItem = async (key, value) => {
      if (
        blockComplete &&
        (value as EcommerceBatch).items.some(
          (item) => item.status === "complete",
        )
      )
        throw new Error("quota");
      return write(key, value);
    };
    const store = new EcommerceJobStore(storage);
    const generate = vi.fn(async () => "synthetic-result");
    const download = vi.fn(async () => image());
    const id = await store.start(input(), { generate, download });
    await waitIdle(store);
    const item = store.getSnapshot().batches[0].items[0];
    expect(item.status).not.toBe("complete");
    expect(item.image).toBeTruthy();
    expect(store.getSnapshot().batches[0].items[1].status).toBe("pending");
    blockComplete = false;
    await store.resume(id, { generate, download }, null, item.id);
    await waitIdle(store);
    expect(item.status).toBe("complete");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledTimes(1);
  });
});

it("saves editable text without losing the original or rebilling and restores it on reload", async () => {
  vi.stubGlobal("Blob", NodeBlob);
  const storage = memory(); const store = new EcommerceJobStore(storage);
  const generate = vi.fn(async () => "synthetic-result");
  const id = await store.start(input() as any, { generate, download: async () => image() }); await waitIdle(store);
  const original = store.getSnapshot().batches[0].items[0].image;
  const itemId = store.getSnapshot().batches[0].items[0].id;
  const layout = { title: "用户标题", subtitle: "", color: "#ffffff", background: "#123456", position: "top" as const, align: "left" as const, scale: 1 };
  await expect(store.savePoster(id, itemId, layout, image(), "other-account")).rejects.toThrow();
  await store.savePoster(id, itemId, layout, new Blob(["edited"]), null);
  expect(store.getSnapshot().batches[0].items[0].originalImage).toBe(original);
  await store.savePoster(id, itemId, { ...layout, title: "第二次" }, new Blob(["edited-again"]), null);
  expect(store.getSnapshot().batches[0].items[0].originalImage).toBe(original);
  const restored = new EcommerceJobStore(storage); await restored.load();
  expect(restored.getSnapshot().batches[0].items[0].posterLayout?.title).toBe("第二次");
  expect(restored.getSnapshot().batches[0].items[0].originalImage?.size).toBe(original?.size);
  expect(generate).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});

it("keeps 100 completed batches as Blob handles and isolates broken history", async () => {
  const storage = memory();
  const photo = image();
  const read = vi.fn(async () => new ArrayBuffer(1));
  Object.defineProperty(photo, "arrayBuffer", { value: read });
  for (let i = 0; i < 100; i++) {
    storage.data.set(`batch:${i}`, {
      ...input(), version: 1, id: String(i), createdAt: i, references: [photo],
      items: [0, 1, 2].map(id => ({id: String(id), image: photo, status: "complete"})),
    });
  }
  storage.data.set("batch:bad", {});
  const get = storage.getItem;
  storage.getItem = async key => {
    if (key === "batch:bad") throw new Error("synthetic read failure");
    return get(key);
  };
  const store = new EcommerceJobStore(storage);
  await store.load();
  expect(store.getSnapshot()).toMatchObject({ ready: true, skipped: 1 });
  expect(store.getSnapshot().batches).toHaveLength(24);
  await Promise.all([store.loadMore("product-set"), store.loadMore("product-set")]);
  expect(store.getSnapshot().batches).toHaveLength(48);
  for (let i = 0; i < 3; i++) await store.loadMore("product-set");
  expect(store.getSnapshot().batches).toHaveLength(100);
  expect(store.getSnapshot().more).toEqual([]);
  expect(read).not.toHaveBeenCalled();
  expect(storage.data.has("batch:bad")).toBe(true);
});

it("reopens indexed history with 24 reads, reconciles legacy inserts and ignores deleted keys", async () => {
  const storage = memory(), index = memory();
  const add = (id: number) => storage.data.set(`batch:${id}`, {
    ...input(), version: 1, createdAt: id, id: String(id),
    items: [{ id: "item", status: "running", prompt: "private-synthetic" }],
  });
  for (let i=0; i<180; i++) add(i);
  const read = vi.spyOn(storage, "getItem");
  await new EcommerceJobStore(storage, undefined, index).load();
  expect(read).toHaveBeenCalledTimes(180);
  read.mockClear();
  expect(JSON.stringify(index.data.get("order-v1"))).not.toContain("private-synthetic");
  const reopened = new EcommerceJobStore(storage, undefined, index);
  await reopened.load();
  expect(read).toHaveBeenCalledTimes(24);
  expect(reopened.getSnapshot().batches[0].id).toBe("179");
  storage.data.delete("batch:179");
  add(181);
  const next = new EcommerceJobStore(storage, undefined, index);
  await next.load();
  expect(next.getSnapshot().batches.slice(0,2).map(b => b.id)).toEqual(["181","178"]);
  await next.loadMore("product-set");
  expect(next.getSnapshot().batches[47].items[0].status).toBe("unknown");
});

it.each(["id-photo", "product-set"])("releases only safe %s pages and restores them in order", async (tool) => {
  const db = memory();
  for (let i = 0; i < 180; i++) db.data.set(`batch:${i}`, {
    ...input(), version: 1, tool, id: String(i), createdAt: 1,
    items: [{ id: "item", status: i === 72 ? "pending" : "complete", image: image() }],
  });
  const store = new EcommerceJobStore(db);
  await store.load();
  const read = vi.spyOn(db, "getItem");
  for (let pass = 0; pass < 3; pass++) {
    while (store.getSnapshot().more.includes(tool)) await store.loadMore(tool);
    expect(store.getSnapshot().batches).toHaveLength(180);
    expect(new Set(store.getSnapshot().batches.map((b) => b.id)).size).toBe(180);
    read.mockClear();
    store.releaseHistory(new Set(["179"]));
    const kept = store.getSnapshot().batches;
    expect(kept).toHaveLength(26);
    expect(kept.slice(-2).map((b) => b.id)).toEqual(["72", "179"]);
    expect(read).not.toHaveBeenCalled();
    expect(db.data.size).toBe(180);
    await store.loadMore(tool);
    expect(read).toHaveBeenCalledTimes(24);
    expect(store.getSnapshot().batches[24].id).toBe("24");
  }
});
