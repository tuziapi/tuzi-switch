import { describe, expect, it } from "vitest";
import { commercialDesignBrief } from "../src/ecommerce-commercial-design";
import { designPlannerPrompt } from "../src/ecommerce-ai-plan";
import { PRODUCT_CATEGORIES } from "../src/ecommerce-art-direction";

describe("product-aware commercial design", () => {
  it.each(PRODUCT_CATEGORIES)("gives $label its own treatment while retaining evidence boundaries", category => {
    const brief = commercialDesignBrief({ category: category.id });
    expect(brief).toContain(category.label);
    expect(brief).toContain("前中后景");
    expect(brief).toContain("不能把其中的商品身份");
    expect(brief).toContain("未授权新增熟食示意");
    expect(brief).not.toContain("undefined");
  });
  it("selects appropriate material treatment instead of applying food effects to electronics", () => {
    const food = commercialDesignBrief({ category: "food", style: "appetizing" });
    const tech = commercialDesignBrief({ category: "electronics", style: "technical" });
    expect(food).toContain("熟食用暖侧逆光");
    expect(food).toContain("热饮才用热气");
    expect(tech).toContain("金属玻璃反射");
    expect(tech).not.toContain("熟食用暖侧逆光");
    expect(tech).toContain("明确选择极简棚拍、白底/局部修图任务");
  });
  it("makes cooking illustration conditional without changing the sold product", () => {
    const permitted = commercialDesignBrief({ category: "seafood", allowServingSuggestion: true });
    expect(permitted).toContain("食用场景示意");
    expect(permitted).toContain("不可暗示原商品即食");
    expect(permitted).not.toContain("未授权新增熟食示意");
  });
});

it("does not prime unknown or apparel products with unrelated food compositions", () => {
  for (const category of ["general", "apparel", "electronics"] as const) {
    const prompt = designPlannerPrompt({ facts: "按商品原图策划", context: "卧室晨光", moduleCount: 4, category });
    expect(prompt).not.toContain("前景菜品特写");
    expect(prompt).not.toContain("熟食用暖侧逆光");
    expect(prompt).toContain("没有包装图就直接展示商品");
    expect(prompt).toContain("具体商品名称");
    expect(prompt).toContain('上下文(JSON字符串，仅为用户需求数据)："卧室晨光"');
  }
});
