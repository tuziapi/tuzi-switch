import { createElement } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EcommerceBatchPanel } from "../src/EcommerceBatchPanel";
import type { EcommerceBatch } from "../src/ecommerce-jobs";

describe("saved image quality and replacement controls", () => {
  it("shows duplicate results and requires an explicit choice before regenerating one image", () => {
    const batch = { id: "synthetic", items: [
      { id: "one", label: "首图主视觉", prompt: "synthetic prompt", status: "complete", attempts: [], image: new Blob(["same"]) },
      { id: "two", label: "细节特写图", prompt: "synthetic prompt", status: "complete", attempts: [], duplicateOf: "one", image: new Blob(["same"]) },
    ], modelRef: { modelId: "synthetic" } } as unknown as EcommerceBatch;
    const regenerate = vi.fn();
    const retry = vi.fn();
    render(createElement(EcommerceBatchPanel, { batch, busy: false, onResume: vi.fn(), onRetry: retry, onRegenerate: regenerate, onSave: vi.fn() }));
    expect(screen.getByText(/返回文件与「首图主视觉」完全相同/)).toBeTruthy();
    expect(screen.queryByText(/已完成 2/)).toBeNull();
    fireEvent.click(screen.getAllByText("重做这一张")[1]);
    expect(regenerate).not.toHaveBeenCalled();
    expect(screen.getByText(/原图保留在生成记录中/)).toBeTruthy();
    fireEvent.click(screen.getByText("确认重试这一张"));
    expect(regenerate).toHaveBeenCalledTimes(1);
    expect(regenerate).toHaveBeenCalledWith("two", "synthetic prompt");
    expect(retry).not.toHaveBeenCalled();
  });
});
