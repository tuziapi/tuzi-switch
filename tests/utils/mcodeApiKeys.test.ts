import { describe, expect, it } from "vitest";
import { getMcodeApiKey, setMcodeApiKey } from "@/utils/mcodeApiKeys";

describe("MiniMax Code API key selection", () => {
  it("uses the first enabled key and falls back to a disabled key", () => {
    expect(
      getMcodeApiKey({
        apiKey: "stale",
        apiKeys: [
          { id: "a", key: "disabled", enabled: false },
          { id: "b", key: "active" },
        ],
      }),
    ).toBe("active");
    expect(
      getMcodeApiKey({ apiKeys: [{ id: "a", key: "only", enabled: false }] }),
    ).toBe("only");
    expect(
      getMcodeApiKey({
        apiKey: "legacy",
        apiKeys: [
          { id: "empty", key: "" },
          { id: "active", key: "actual" },
        ],
      }),
    ).toBe("actual");
  });

  it("replaces only the active key and preserves other entries", () => {
    const options = {
      apiKey: "stale",
      apiKeys: [
        { id: "old-id", key: "old", enabled: false, label: "keep" },
        { id: "active-id", key: "active", enabled: true, extra: 1 },
      ],
    };
    expect(setMcodeApiKey(options, "new")).toEqual({
      apiKey: "new",
      apiKeys: [options.apiKeys[0], { key: "new", enabled: true, extra: 1 }],
    });
  });

  it("uses the legacy single key when no key list exists", () => {
    expect(getMcodeApiKey({ apiKey: "legacy" })).toBe("legacy");
    expect(setMcodeApiKey({ apiKey: "legacy", keep: true }, "new")).toEqual({
      apiKey: "new",
      keep: true,
    });
  });
});
