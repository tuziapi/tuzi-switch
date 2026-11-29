import { describe, expect, it } from "vitest";
import { DEFAULT_RECIPE } from "../src/id-photo/catalog";
import {
  planPhotoOutputs,
  readPhotoPlans,
  type PhotoPlan,
} from "../src/id-photo/plans";
const plan = (id: string, patch = {}): PhotoPlan => ({
  id,
  name: id,
  enabled: true,
  count: 2,
  recipe: { ...DEFAULT_RECIPE },
  ...patch,
});
describe("photo output plans", () => {
  it("expands selected plans with independent prompts and frozen export specifications", () => {
    const a = plan("白底原衣");
    const b = plan("蓝底西装", {
      count: 3,
      recipe: {
        ...DEFAULT_RECIPE,
        background: "#438edb",
        outfit: "suit",
        width: 35,
        height: 49,
      },
    });
    const items = planPhotoOutputs("separate", DEFAULT_RECIPE, 1, [
      a,
      b,
      plan("不生成", { enabled: false }),
    ]);
    expect(items).toHaveLength(5);
    expect(items[0].photoRecipe.background).toBe("#ffffff");
    expect(items[0].prompt).toContain("295×413");
    expect(items[2].photoRecipe.outfit).toBe("suit");
    expect(items[2].prompt).toContain("#438edb");
    expect(items[2].prompt).toContain("413×579");
    expect(items[4].label).toBe("蓝底西装 · 3/3");
    b.recipe.width = 80;
    items[2].photoRecipe.height = 100;
    expect(items[3].photoRecipe.width).toBe(35);
    expect(items[3].photoRecipe.height).toBe(49);
  });
  it("accepts at most 12 plans and 4 candidates each, rejecting malformed saved input", () => {
    const plans = Array.from({ length: 12 }, (_, i) =>
      plan(String(i), { count: 4 }),
    );
    expect(planPhotoOutputs("separate", DEFAULT_RECIPE, 1, plans)).toHaveLength(
      48,
    );
    expect(() => readPhotoPlans([...plans, plan("extra")])).toThrow();
    for (const bad of [
      [plan("a", { count: 5 })],
      [plan("a", { count: 0 })],
      [plan("a", { count: 1.5 })],
      [plan("a"), plan("a")],
      [plan("a", { recipe: { ...DEFAULT_RECIPE, width: 0 } })],
    ])
      expect(() => readPhotoPlans(bad)).toThrow();
    expect(() =>
      planPhotoOutputs("separate", DEFAULT_RECIPE, 1, [
        plan("a", { enabled: false }),
      ]),
    ).toThrow("勾选");
    expect(readPhotoPlans(undefined)).toEqual([]);
  });
});
