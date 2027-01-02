import { describe, expect, it } from "vitest";
import {
  patchNativeConnection,
  readNativeConnection,
} from "@/components/providers/NativeProviderConnectionFields";

describe("native provider connection editing", () => {
  it("reads and updates the active MiniMax list key without losing other keys", () => {
    const source = {
      options: {
        apiKey: "synthetic-stale",
        apiKeys: [
          { id: "disabled", key: "synthetic-disabled", enabled: false },
          {
            id: "active",
            key: "synthetic-active",
            enabled: true,
            name: "keep",
          },
        ],
        baseURL: "https://synthetic.invalid/v1",
      },
      models: { original: { context: 100 } },
    };
    const raw = JSON.stringify(source);
    expect(readNativeConnection("mcode", raw)?.apiKey).toBe("synthetic-active");
    const next = JSON.parse(
      patchNativeConnection("mcode", raw, "apiKey", "synthetic-new")!,
    );
    expect(next.options.apiKeys).toEqual([
      source.options.apiKeys[0],
      { key: "synthetic-new", enabled: true, name: "keep" },
    ]);
    expect(next.options.apiKey).toBe("synthetic-new");
    expect(next.models).toEqual(source.models);
    expect(next.options.baseURL).toBe(source.options.baseURL);
  });
  it("preserves Pi model metadata and alternative models", () => {
    const source = {
      baseUrl: "https://synthetic.example",
      apiKey: "synthetic",
      extra: true,
      models: [
        { id: "old", contextWindow: 100 },
        { id: "other", cost: {} },
      ],
    };
    const next = JSON.parse(
      patchNativeConnection("pi", JSON.stringify(source), "model", "new")!,
    );
    expect(next).toEqual({
      ...source,
      models: [{ id: "new", contextWindow: 100 }, source.models[1]],
    });
  });
  it("preserves MiniMax options and rejects a model-name collision", () => {
    const raw = JSON.stringify({
      options: {
        baseURL: "https://synthetic.example",
        apiKey: "synthetic",
        headers: { custom: "keep" },
      },
      models: { old: { context: 100 }, other: {} },
    });
    expect(patchNativeConnection("mcode", raw, "model", "other")).toBeNull();
    const next = JSON.parse(
      patchNativeConnection("mcode", raw, "baseUrl", "https://new.example")!,
    );
    expect(next.options.headers).toEqual({ custom: "keep" });
    expect(next.options.apiKey).toBe("synthetic");
    expect(next.options.baseURL).toBe("https://new.example");
    expect(Object.keys(next.models)).toEqual(["old", "other"]);
  });
  it("uses Grok native keys and does not replace invalid raw JSON", () => {
    const raw = JSON.stringify({
      name: "demo",
      base_url: "",
      api_key: "synthetic",
      model: "old",
      opaque: { keep: true },
    });
    const next = patchNativeConnection("grokbuild", raw, "model", "new")!;
    expect(readNativeConnection("grokbuild", next)?.model).toBe("new");
    expect(JSON.parse(next).opaque).toEqual({ keep: true });
    expect(patchNativeConnection("pi", "{invalid", "model", "new")).toBeNull();
  });
  it("preserves every MiniMax model through clearing and retyping its first ID", () => {
    const source = {
      options: { apiKey: "synthetic", custom: { keep: true } },
      models: {
        old: { context: 100, output: 25, extra: { keep: true } },
        other: { context: 200 },
      },
    };
    let raw = JSON.stringify(source);
    for (const id of ["", "n", "ne", "new"]) {
      raw = patchNativeConnection("mcode", raw, "model", id)!;
      expect(JSON.parse(raw)).toEqual({
        ...source,
        models: { [id]: source.models.old, other: source.models.other },
      });
      expect(readNativeConnection("mcode", raw)?.model).toBe(id);
      expect(patchNativeConnection("mcode", raw, "model", "other")).toBeNull();
    }
  });
  it("can create the first MiniMax model in an empty catalog", () => {
    const next = patchNativeConnection(
      "mcode",
      '{"models":{}}',
      "model",
      "new",
    )!;
    expect(JSON.parse(next)).toEqual({ models: { new: {} } });
  });
  it("renames an explicit editing target after integer keys reorder and rejects a stale target", () => {
    const raw = JSON.stringify({
      models: { "1": { context: 100 }, "2": { context: 200 } },
    });
    const first = patchNativeConnection("mcode", raw, "model", "first", "1")!;
    const next = patchNativeConnection(
      "mcode",
      first,
      "model",
      "first-model",
      "first",
    )!;
    expect(JSON.parse(next).models).toEqual({
      "first-model": { context: 100 },
      "2": { context: 200 },
    });
    expect(
      patchNativeConnection("mcode", next, "model", "new", "missing"),
    ).toBeNull();
  });
});
