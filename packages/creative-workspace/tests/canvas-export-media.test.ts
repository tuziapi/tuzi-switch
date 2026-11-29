// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ toImage: vi.fn(), media: vi.fn() }));
vi.mock("@plait/core", () => ({ IS_APPLE: false, IS_MAC: false, PlaitBoard: {}, PlaitElement: { hasMounted: () => false }, toImage: mocks.toImage }));
vi.mock("../upstream/packages/drawnix/src/services/assistant-account", () => ({ fetchOutputMedia: mocks.media, getAssistantAccount: () => ({ requestManual: mocks.media }) }));
import { safeToImage } from "../upstream/packages/drawnix/src/utils/common";
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
it.each(["data:image/png;base64,c3ludGhldGlj", "https://synthetic.invalid/result.png"])("preserves %s canvas image bytes instead of a transparent fallback", async (url) => {
  const network = vi.fn(async () => { throw new Error("blocked by CSP"); });
  vi.stubGlobal("window", { fetch: network, location: { href: "tauri://localhost" } });
  mocks.media.mockResolvedValue(new Response("synthetic"));
  mocks.toImage.mockImplementation(async () => (await window.fetch(url)).text());
  expect(await safeToImage({ children: [{ url }] } as never)).toBe("synthetic");
  expect(network).not.toHaveBeenCalled();
  expect(window.fetch).toBe(network);
  expect(mocks.media).toHaveBeenCalledTimes(url.startsWith("data:") ? 0 : 1);
});
