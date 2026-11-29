// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeOutputDataUrl, normalizeOutputImage } from "../src/output-media";
import {
  fetchOutputMedia,
  setAssistantAccount,
} from "../upstream/packages/drawnix/src/services/assistant-account";
import type { CreativeAccountBridge } from "../src/bridge-types";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSfoAAAAASUVORK5CYII=",
  "base64",
);
const data = `data:image/png;base64,${png.toString("base64")}`;
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("output media transport under restrictive desktop CSP", () => {
  it("rejects a provider error page even if it is mislabeled image/png", async () => {
    await expect(
      normalizeOutputImage(
        new Blob(["<html>expired</html>"], { type: "image/png" }),
      ),
    ).rejects.toThrow("不是图片");
  });
  it("decodes complete inline bytes without fetch or native HTTP", async () => {
    const fetch = vi.fn(() => {
      throw new TypeError("CSP blocks data: fetch");
    });
    vi.stubGlobal("fetch", fetch);
    const response = await fetchOutputMedia(data);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    "data:image/png;base64,@@@",
    "data:image/png;base64,A",
    "data:image/png;base64,AA=",
    "data:image/png;base64,",
    "data:image/png;base64",
  ])("rejects malformed or empty inline result %s", async (value) => {
    await expect(decodeOutputDataUrl(value)).rejects.toThrow();
  });
  it("supports MIME parameters, whitespace, unpadded and percent-escaped Base64", async () => {
    const blob = await decodeOutputDataUrl(
      "DATA:image/png;charset=utf-8;BASE64,Y Q%3D%3D\n",
    );
    expect(await blob.text()).toBe("a");
    expect(blob.type).toBe("image/png;charset=utf-8");
    expect(
      await (await decodeOutputDataUrl("data:image/png;base64,YQ")).text(),
    ).toBe("a");
  });
  it("preserves commas, Unicode and percent-encoded binary bytes", async () => {
    expect(
      await (
        await decodeOutputDataUrl(
          "data:image/svg+xml,%3Csvg%3E你好,a%3C/svg%3E",
        )
      ).text(),
    ).toBe("<svg>你好,a</svg>");
    expect(
      Buffer.from(
        await (
          await decodeOutputDataUrl("data:image/png,%89PNG%0D%0A%1A%0A")
        ).arrayBuffer(),
      ),
    ).toEqual(png.subarray(0, 8));
  });
  it("checks cancellation before and during large inline conversion", async () => {
    const stopped = new AbortController();
    stopped.abort();
    await expect(fetchOutputMedia(data, stopped.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 0);
    await expect(
      decodeOutputDataUrl(
        `data:image/png;base64,${"AAAA".repeat(400000)}`,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("uses a credential-free native GET for signed URLs and preserves their query bytes", async () => {
    vi.stubGlobal("window", new EventTarget());
    const requestManual = vi.fn(
      async () =>
        new Response(png, { headers: { "content-type": "image/png" } }),
    );
    setAssistantAccount({ requestManual } as unknown as CreativeAccountBridge);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      const signal = new AbortController().signal;
      const url = "https://cdn.example.invalid/image?sig=a+b%2F&expires=123";
      await fetchOutputMedia(url, signal, "image/*");
      expect(requestManual).toHaveBeenCalledWith(url, {
        method: "GET",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        redirect: "follow",
        signal,
        headers: { Accept: "image/*" },
      });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      setAssistantAccount(undefined);
    }
  });
  it("keeps browser URL and local Blob URL fetching available", async () => {
    const fetch = vi.fn(async () => new Response(png));
    vi.stubGlobal("fetch", fetch);
    await fetchOutputMedia("blob:https://example.invalid/synthetic");
    await fetchOutputMedia("https://example.invalid/image.png");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: "omit" });
  });
  it.each([
    "",
    "application/octet-stream",
    "binary/octet-stream",
    "text/plain",
  ])("recognizes actual PNG bytes with CDN Content-Type %s", async (type) => {
    const blob = await normalizeOutputImage(new Blob([png], { type }));
    expect(blob.type).toBe("image/png");
    expect(Buffer.from(await blob.arrayBuffer())).toEqual(png);
  });
  it.each(["<html>expired link</html>", '{"error":"expired"}', ""])(
    "rejects error and empty bodies",
    async (body) => {
      await expect(
        normalizeOutputImage(
          new Blob([body], { type: "application/octet-stream" }),
        ),
      ).rejects.toThrow();
    },
  );
});
