// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { planEcommerceImages, EcommerceJobStore } from "../src/ecommerce-jobs";

const directions = [
  "首图主视觉",
  "核心卖点图",
  "使用场景图",
  "多角度图",
  "细节特写图",
  "尺寸规格图",
];
const planInput = {
  tool: "product-set",
  structure: "smart",
  labels: directions,
  apparelTypes: [],
  counts: {},
  prompt: "同一款奶油白商品，长度20厘米。",
};

describe("distinct ecommerce image directions", () => {
  it("gives six deliverables explicit, different composition requirements with shared product facts", () => {
    const plan = planEcommerceImages(planInput);
    expect(plan.map((item) => item.label)).toEqual(directions);
    [
      "主体不裁切",
      "卖点说明分区布局",
      "生活环境",
      "多视角并列版式",
      "近距离展示纹理",
      "不从照片估算尺寸",
    ].forEach((brief, i) => {
      expect(plan[i].prompt).toContain(brief);
      expect(plan[i].prompt).toContain(planInput.prompt);
      expect(plan[i].prompt).toContain(
        "保持参考商品的形状、颜色、标识和材质一致",
      );
    });
    expect(plan[5].prompt).toContain("不要编造数字");
    expect(plan[3].prompt).toContain("只有一个可确认视角");
  });
  it("varies composition for repeated directions and custom-count scenes, not product identity", () => {
    const repeated = planEcommerceImages({
      ...planInput,
      labels: ["使用场景图"],
      outputCount: 3,
    });
    expect(repeated[0].prompt).toContain("均衡居中");
    expect(repeated[1].prompt).toContain("偏左主体");
    expect(repeated[2].prompt).toContain("偏右主体");
    expect(
      repeated.every((item) => item.prompt.includes("不靠换商品颜色")),
    ).toBe(true);
    const custom = planEcommerceImages({
      ...planInput,
      structure: "custom",
      counts: { scene: 2 },
    });
    expect(custom[0].prompt).toContain("生活环境");
    expect(custom[1].prompt).toContain("偏左主体");
  });
  it("flags identical returned bytes across different URLs, persists the warning and never retries generation", async () => {
    const data = new Map<string, unknown>();
    const storage = {
      keys: async () => [...data.keys()],
      getItem: async <T>(key: string) => structuredClone(data.get(key)) as T,
      setItem: async <T>(key: string, value: T) => {
        data.set(key, structuredClone(value));
        return value;
      },
    };
    const generate = vi.fn(
      async (_batch, item) => `https://synthetic.invalid/${item.id}`,
    );
    let n = 0;
    const download = vi.fn(
      async () => new Blob([++n < 3 ? "same" : "diff"], { type: "image/png" }),
    );
    const jobs = new EcommerceJobStore(storage);
    await jobs.start(
      {
        title: "synthetic",
        tool: "product-set",
        modelRef: { profileId: null, modelId: "synthetic" },
        owner: null,
        size: "1024x1024",
        references: [],
        items: planEcommerceImages(planInput).slice(0, 3),
      },
      { generate, download },
    );
    await vi.waitFor(() => expect(jobs.getSnapshot().activeId).toBe(""));
    const restored = new EcommerceJobStore(storage);
    await restored.load();
    const [hero, selling, scene] = restored.getSnapshot().batches[0].items;
    expect([hero.status, selling.status, scene.status]).toEqual([
      "complete",
      "complete",
      "complete",
    ]);
    expect(selling.duplicateOf).toBe(hero.id);
    expect(scene.duplicateOf).toBeUndefined();
    expect(selling.image).toBeTruthy();
    expect(hero.imageDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(generate).toHaveBeenCalledTimes(3);
    expect(download).toHaveBeenCalledTimes(3);
    await expect(
      restored.regenerateItem(
        restored.getSnapshot().batches[0].id,
        selling.id,
        { generate, download },
        "wrong-owner",
      ),
    ).rejects.toThrow("账户");
    const originalBatch = restored.getSnapshot().batches[0];
    const originalBytes = await selling.image!.text();
    download.mockImplementation(
      async () => new Blob(["same"], { type: "image/png" }),
    );
    const replacementId = await restored.regenerateItem(
      originalBatch.id,
      selling.id,
      { generate, download },
      null,
    );
    await vi.waitFor(() => expect(restored.getSnapshot().activeId).toBe(""));
    const replacement = restored
      .getSnapshot()
      .batches.find((b) => b.id === replacementId)!;
    expect(replacement.items).toHaveLength(1);
    expect(replacement.items[0].label).toBe(selling.label);
    expect(replacement.items[0].duplicateOf).toBe(selling.id);
    expect(await originalBatch.items[1].image!.text()).toBe(originalBytes);
    expect(generate).toHaveBeenCalledTimes(4);
  });
});
