// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
vi.mock("../src/ecommerce-generation", () => ({
  generateEcommerceImage: vi.fn(() => {
    throw new Error("Must not generate again");
  }),
}));
vi.mock("../upstream/packages/drawnix/src/services/provider-routing", () => ({
  resolveInvocationPlanFromRoute: vi.fn(),
}));
import { createEcommerceExecutor } from "../src/ecommerce-executor";
import { EcommerceJobStore, type EcommerceBatch } from "../src/ecommerce-jobs";
import { generateEcommerceImage } from "../src/ecommerce-generation";
import { setAssistantAccount } from "../upstream/packages/drawnix/src/services/assistant-account";
import type { CreativeAccountBridge } from "../src/bridge-types";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSfoAAAAASUVORK5CYII=",
  "base64",
);
afterEach(() => vi.unstubAllGlobals());
it.each(["base64", "url"])(
  "recovers saved v1 %s result, persists a Blob and reloads without generation",
  async (kind) => {
    vi.stubGlobal("window", new EventTarget());
    const download = vi.fn(
      async () =>
        new Response(png, {
          headers: { "content-type": "application/octet-stream" },
        }),
    );
    setAssistantAccount({
      requestManual: download,
    } as unknown as CreativeAccountBridge);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw new Error("WebView fetch must not handle this result");
      }),
    );
    const batch: EcommerceBatch = {
      version: 1,
      id: "synthetic-saved",
      createdAt: 1,
      title: "recovery",
      tool: "product-set",
      modelRef: { profileId: null, modelId: "synthetic" },
      owner: null,
      size: "1024x1024",
      references: [],
      items: [
        {
          id: "one",
          label: "首图",
          prompt: "synthetic",
          status: "unknown",
          resultUrl:
            kind === "base64"
              ? `data:image/png;base64,${png.toString("base64")}`
              : "https://cdn.example.invalid/result",
          attempts: [
            {
              requestId: "synthetic",
              startedAt: 1,
              stage: "saving",
              httpStatus: 200,
            },
          ],
        },
        {
          id: "two",
          label: "卖点",
          prompt: "synthetic",
          status: "pending",
          attempts: [],
        },
      ],
    };
    const data = new Map<string, unknown>([["batch:synthetic-saved", batch]]);
    const storage = {
      keys: async () => [...data.keys()],
      getItem: async <T>(key: string) => structuredClone(data.get(key)) as T,
      setItem: async <T>(key: string, value: T) => {
        data.set(key, structuredClone(value));
        return value;
      },
    };
    try {
      const jobs = new EcommerceJobStore(storage);
      await jobs.load();
      await jobs.resume(batch.id, createEcommerceExecutor(), null, "one");
      await vi.waitFor(() => expect(jobs.getSnapshot().activeId).toBe(""));
      const reloaded = new EcommerceJobStore(storage);
      await reloaded.load();
      const [first, second] = reloaded.getSnapshot().batches[0].items;
      expect(first.status).toBe("complete");
      expect(first.resultUrl).toBeUndefined();
      expect(first.image?.type).toBe("image/png");
      expect(Buffer.from(await first.image!.arrayBuffer())).toEqual(png);
      expect(first.attempts).toHaveLength(1);
      expect(second.status).toBe("pending");
      expect(generateEcommerceImage).not.toHaveBeenCalled();
      expect(download).toHaveBeenCalledTimes(kind === "url" ? 1 : 0);
    } finally {
      setAssistantAccount(undefined);
    }
  },
);
