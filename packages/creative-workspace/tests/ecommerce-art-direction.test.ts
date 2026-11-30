import { describe, expect, it } from "vitest";
import {
  artDirectionPrompt,
  DEFAULT_ART_DIRECTION,
  detailModules,
  productSetModules,
  PRODUCT_CATEGORIES,
  readArtDirection,
} from "../src/ecommerce-art-direction";
import { planEcommerceImages } from "../src/ecommerce-jobs";
import {
  readEcommercePreferences,
  saveEcommercePreferences,
} from "../src/ecommerce-preferences";

describe("category art direction", () => {
  it("sends distinct seafood compositions and shared facts into actual job prompts", () => {
    const direction = {
      ...DEFAULT_ART_DIRECTION,
      category: "seafood",
      style: "appetizing",
      facts: "商品：带鱼段。净含量500克，已有礼盒，需充分加热。",
    };
    const modules = detailModules(direction.category);
    const plan = planEcommerceImages({
      tool: "detail-page",
      structure: "smart",
      labels: modules.map((m) => m.label),
      apparelTypes: [],
      counts: {},
      prompt: artDirectionPrompt(direction, true),
    });
    for (const item of plan) {
      expect(item.prompt).toContain(direction.facts);
      expect(item.prompt).toContain("不移植其中商品、品牌、数字");
      expect(item.prompt).toContain("独立模块");
      expect(item.prompt).toContain("白底、去背景和局部修图任务优先");
    }
    expect(plan.find((i) => i.label === "食材质感特写")?.prompt).toContain(
      "微距特写",
    );
    expect(plan.find((i) => i.label === "食用场景图")?.prompt).toContain(
      "侧逆光",
    );
    expect(plan.find((i) => i.label === "保鲜工艺展示")?.prompt).toContain(
      "不生成虚构急冻温度",
    );
    expect(plan.find((i) => i.label === "规格选购指南")?.prompt).toContain(
      "不存在的款式",
    );
  });
  it.each(PRODUCT_CATEGORIES.map((c) => c.id))(
    "retains old module choices and valid defaults for %s",
    (category) => {
      const modules = detailModules(category);
      for (const id of [
        "hero",
        "selling-point",
        "scene",
        "angle",
        "brand",
        "comparison",
        "craft",
        "size",
        "spec",
        "accessories",
        "series",
        "ingredient",
        "after-sale",
        "usage",
      ])
        expect(modules.some((m) => m.id === id)).toBe(true);
      expect(new Set(modules.map((m) => m.id)).size).toBe(modules.length);
      expect(modules.filter((m) => m.defaultSelected)).toHaveLength(5);
    },
  );
  it("restores old preferences and bounds new untrusted preference values", () => {
    expect(
      readArtDirection({
        category: "bogus",
        style: "bad",
        facts: 5,
        brandColor: "red",
        textMode: "bad",
      }),
    ).toEqual(DEFAULT_ART_DIRECTION);
    expect(readArtDirection({ facts: "x".repeat(7000) }).facts).toHaveLength(
      6000,
    );
    const artDirection = {
      ...DEFAULT_ART_DIRECTION,
      category: "beauty",
      textMode: "none" as const,
    };
    saveEcommercePreferences({
      selectedModels: { image: "", video: "" },
      prompt: "",
      quickSelections: {},
      videoDuration: "5",
      videoSize: "720p",
      videoRatio: "16:9",
      artDirection,
    });
    expect(readEcommercePreferences().artDirection).toEqual(artDirection);
    expect(artDirectionPrompt(artDirection)).toContain("画面不生成新增文字");
    expect(artDirectionPrompt(artDirection)).toContain("不虚构成分浓度");
  });
});

it("uses category-specific directions in quick generation and detail prompts", () => {
  for (const [category, label] of [["electronics", "接口按键特写"], ["apparel", "面料走线特写"], ["beauty", "瓶身膏体特写"], ["produce", "果皮果肉特写"]]) {
    expect(productSetModules(category).find(m => m.id === "detail")?.label).toBe(label);
    expect(detailModules(category).find(m => m.id === "texture")?.label).toBe(label);
    expect(productSetModules(category).filter(m => m.defaultSelected)).toHaveLength(4);
  }
  expect(detailModules("electronics").some(m => m.label === "商品成分图")).toBe(false);
  expect(detailModules("home").find(m => m.id === "packaging")?.label).toBe("商品包装陈列");
});
