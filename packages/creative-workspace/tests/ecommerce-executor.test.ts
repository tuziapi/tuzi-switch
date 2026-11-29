import { describe, expect, it, vi } from "vitest";
import { Blob as NativeBlob } from "node:buffer";
const mocks = vi.hoisted(() => ({ generate: vi.fn(), media: vi.fn() }));
vi.mock("../src/ecommerce-generation", () => ({
  generateEcommerceImage: mocks.generate,
}));
vi.mock("../upstream/packages/drawnix/src/services/provider-routing", () => ({
  resolveInvocationPlanFromRoute: () => ({
    provider: { apiKey: "synthetic-key", baseUrl: "https://example.invalid" },
    binding: {},
    modelRef: { modelId: "synthetic" },
  }),
}));
vi.mock("../upstream/packages/drawnix/src/services/assistant-account", () => ({
  fetchOutputMedia: mocks.media,
}));
import { createEcommerceExecutor } from "../src/ecommerce-executor";
import type { EcommerceBatch } from "../src/ecommerce-jobs";
import { planEcommerceImages } from "../src/ecommerce-jobs";

describe("ecommerce model execution", () => {
  it("submits each selected direction's actual prompt with the same frozen product references", async () => {
    mocks.generate.mockReset();
    mocks.generate.mockResolvedValue(["https://synthetic.invalid/output.png"]);
    const items = planEcommerceImages({
      tool: "product-set",
      structure: "smart",
      labels: [
        "首图主视觉",
        "核心卖点图",
        "使用场景图",
        "多角度图",
        "细节特写图",
        "尺寸规格图",
      ],
      apparelTypes: [],
      counts: {},
      prompt: "synthetic same product",
    });
    const batch = {
      references: [
        new File(["synthetic"], "product.png", { type: "image/png" }),
      ],
      modelRef: { modelId: "synthetic" },
      size: "1024x1024",
    } as EcommerceBatch;
    const executor = createEcommerceExecutor();
    for (const [index, item] of items.entries()) {
      await executor.generate(
        batch,
        {
          ...item,
          id: String(index),
          status: "running",
          attempts: [
            {
              requestId: `synthetic-${index}`,
              startedAt: 1,
              stage: "preparing",
            },
          ],
        },
        new AbortController().signal,
        async () => {},
      );
    }
    expect(mocks.generate).toHaveBeenCalledTimes(6);
    mocks.generate.mock.calls.forEach(([request], index) => {
      expect(request.prompt).toBe(items[index].prompt);
      expect(request.referenceImages).toEqual([
        "data:image/png;base64,c3ludGhldGlj",
      ]);
      expect(request.count).toBe(1);
      expect(request.requestId).toBe(`synthetic-${index}`);
    });
    mocks.generate.mockReset();
  });
  it("requests only one image with a per-item id and separates submitting from network acknowledgement", async () => {
    const batch: EcommerceBatch = {
      version: 1,
      id: "batch",
      createdAt: 1,
      title: "synthetic",
      tool: "product-set",
      modelRef: { modelId: "synthetic" },
      owner: null,
      references: [
        new File(["synthetic"], "reference.png", { type: "image/png" }),
      ],
      size: "1024x1024",
      items: [],
    };
    const item = {
      id: "item",
      label: "hero",
      prompt: "only hero",
      status: "running" as const,
      attempts: [
        {
          requestId: "synthetic-id",
          startedAt: 1,
          stage: "preparing" as const,
        },
      ],
    };
    const report = vi.fn(async () => {});
    mocks.generate.mockImplementation(async (params) => {
      expect(params.count).toBe(1);
      expect(params.requestId).toBe("synthetic-id");
      expect(params.prompt).toBe("only hero");
      expect(params.referenceImages).toEqual([
        "data:image/png;base64,c3ludGhldGlj",
      ]);
      await params.onSubmissionAttempt();
      expect(report.mock.calls.at(-1)?.[0]).toEqual({ stage: "submitting" });
      window.dispatchEvent(
        new CustomEvent("tuzi:creative-request-status", {
          detail: { requestId: "different", stage: "sending" },
        }),
      );
      expect(report).toHaveBeenCalledTimes(1);
      window.dispatchEvent(
        new CustomEvent("tuzi:creative-request-status", {
          detail: { requestId: "synthetic-id", stage: "sending" },
        }),
      );
      expect(report.mock.calls.at(-1)?.[0]).toEqual({ stage: "sending" });
      await params.onResponse(
        new Response("{}", {
          status: 200,
          headers: { "x-request-id": "synthetic-server-id" },
        }),
      );
      return ["data:image/png;base64,c3ludGhldGlj"];
    });
    const executor = createEcommerceExecutor();
    expect(
      await executor.generate(
        batch,
        item,
        new AbortController().signal,
        report,
      ),
    ).toContain("data:image/png");
    expect(report.mock.calls.at(-1)?.[0]).toMatchObject({
      stage: "receiving",
      httpStatus: 200,
      upstreamId: "synthetic-server-id",
    });
    const length = report.mock.calls.length;
    window.dispatchEvent(
      new CustomEvent("tuzi:creative-request-status", {
        detail: { requestId: "synthetic-id", stage: "sending" },
      }),
    );
    expect(report).toHaveBeenCalledTimes(length);
  });
  it("downloads result media through the credential-free output transport", async () => {
    // jsdom's Blob lacks arrayBuffer; keep this fixture equivalent to a browser Response.
    const resultBlob = new NativeBlob(
      [
        Uint8Array.from(
          atob(
            "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAXklEQVR4nO3QMQ0AMAwDwbAogdIqyOIokcIIhgzeTvrdOtffJ9q6L1oBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIwB6YH0QQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4xqp5OFaPsrjbQAAAABJRU5ErkJggg==",
          ),
          (c) => c.charCodeAt(0),
        ),
      ],
      { type: "image/png" },
    );
    mocks.media.mockResolvedValue({ ok: true, blob: async () => resultBlob });
    const signal = new AbortController().signal;
    const blob = await createEcommerceExecutor().download(
      "https://example.invalid/image.png",
      signal,
    );
    expect(blob.size).toBeGreaterThan(0);
    expect(mocks.media).toHaveBeenCalledWith(
      "https://example.invalid/image.png",
      signal,
      "image/*",
    );
  });
});
