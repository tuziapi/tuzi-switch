import { describe, expect, it } from "vitest";
import {
  detailExportSections,
  detailLayout,
  detailRoot,
} from "../src/ecommerce-detail-export";
import type { EcommerceBatch } from "../src/ecommerce-jobs";
const batch = (
  id: string,
  createdAt: number,
  labels: string[],
  sourceItem?: EcommerceBatch["sourceItem"],
): EcommerceBatch => ({
  version: 1,
  id,
  createdAt,

  title: "synthetic",
  tool: "detail-page",
  owner: null,
  size: "1024x1024",
  modelRef: { profileId: null, modelId: "synthetic" },
  references: [],
  sourceItem,
  items: labels.map((label, i) => ({
    id: `${id}-${i}`,
    label,
    prompt: "synthetic",
    status: "complete",
    attempts: [],
    image: new Blob([id]),
  })),
});
describe("detail page export", () => {
  it("joins independent modules and replacements without importing unrelated owners", () => {
    const root = batch("root", 1, [
      "主视觉 · 方案 1",
      "主视觉 · 方案 2",
      "细节",
      "规格",
    ]);
    root.items[3].status = "pending";
    const redo = batch("redo", 2, ["细节"], {
      batchId: root.id,
      itemId: root.items[2].id,
    });
    const nested = batch("nested", 3, ["细节"], {
      batchId: redo.id,
      itemId: redo.items[0].id,
    });
    const foreign = {
      ...batch("foreign", 4, ["细节"], {
        batchId: root.id,
        itemId: root.items[2].id,
      }),
      owner: "other",
    };
    const all = [root, redo, nested, foreign, batch("unrelated", 5, ["细节"])];
    const sections = detailExportSections(nested, all);
    expect(sections.map((s) => s.label)).toEqual(["主视觉", "细节", "规格"]);
    expect(sections[0].candidates).toHaveLength(2);
    expect(sections[1].candidates.map((c) => c.id)).toEqual([
      "nested-0",
      "redo-0",
      "root-2",
    ]);
    expect(sections[2].candidates).toHaveLength(0);
    expect(detailRoot(foreign, all).id).toBe("foreign");
  });
  it("tolerates missing parents and corrupt cycles", () => {
    const a = batch("a", 1, ["主视觉"], { batchId: "b", itemId: "b-0" });
    const b = batch("b", 2, ["细节"], { batchId: "a", itemId: "a-0" });
    expect(detailRoot(a, [a]).id).toBe("a");
    expect(() => detailExportSections(a, [a, b])).not.toThrow();
  });
  it("preserves aspect ratios and establishes exact stacked positions", () => {
    expect(
      detailLayout(
        [
          { width: 1000, height: 500 },
          { width: 400, height: 800 },
        ],
        750,
      ),
    ).toEqual({
      width: 750,
      height: 1875,
      rows: [
        { y: 0, height: 375 },
        { y: 375, height: 1500 },
      ],
    });
  });
  it("rejects invalid, excessive source or excessive output dimensions before canvas allocation", () => {
    for (const dimensions of [
      [],
      [{ width: 0, height: 1 }],
      [{ width: NaN, height: 1 }],
      [{ width: 10000, height: 10000 }],
      [{ width: 1, height: 30000 }],
      Array.from({ length: 49 }, () => ({ width: 1, height: 1 })),
    ])
      expect(() => detailLayout(dimensions, 750)).toThrow();
    expect(() => detailLayout([{ width: 1, height: 1 }], 999)).toThrow();
    expect(() =>
      detailLayout([{ width: 1000, height: 11000 }], 1500),
    ).toThrow();
  });
});
