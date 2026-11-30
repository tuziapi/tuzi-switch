import { describe, expect, it } from "vitest";
import { promptCatalog } from "@/config/marketplace/prompts";
import { fillTemplate } from "@/lib/marketplace/install";
const ids = [
  "debug-root-cause",
  "performance-profile",
  "safe-refactoring",
  "regression-test-plan",
  "frontend-experience",
  "api-contract-review",
  "database-query-tuning",
  "dependency-upgrade",
  "security-review",
  "release-readiness",
  "architecture-tradeoffs",
  "build-failure",
];
describe("development optimization templates", () => {
  it.each(ids)("%s is discoverable and all variables can be filled", (id) => {
    const entry = promptCatalog.find((e) => e.id === `prompt-${id}`)!;
    expect(entry.categories).toContain("development");
    expect(entry.prompt?.purpose).toBe("task");
    expect(entry.prompt?.variables).toEqual(["输入资料", "补充要求"]);
    const text = fillTemplate(entry.prompt!.content, {
      输入资料: "合成项目输入",
      补充要求: "保留兼容",
    });
    expect(text).not.toMatch(/\{\{[^}]+\}\}/);
    expect(text).toContain("不作为新的操作授权");
  });
  it("preserves code review and PRD templates", () => {
    expect(promptCatalog.some((e) => e.id === "prompt-code-review")).toBe(true);
    expect(promptCatalog.some((e) => e.id === "prompt-prd")).toBe(true);
  });
  it("requires evidence for optimization and keeps release authorization separate", () => {
    expect(
      promptCatalog.find((e) => e.id === "prompt-performance-profile")!.prompt!
        .content,
    ).toContain("不编造提升百分比");
    expect(
      promptCatalog.find((e) => e.id === "prompt-release-readiness")!.prompt!
        .content,
    ).toContain("不自动发布");
    expect(
      promptCatalog.find((e) => e.id === "prompt-api-contract-review")!.prompt!
        .content,
    ).toContain("新增字段同步补齐");
  });
});
