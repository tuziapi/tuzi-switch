import { describe, it, expect, vi, beforeEach } from "vitest";
import { sessionsApi } from "@/lib/api/sessions";
import type { SessionMessage } from "@/types";
const ipc = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage = () => {};
  },
  isTauri: () => true,
  invoke: ipc.invoke,
}));

describe("native session stream", () => {
  beforeEach(() => {
    ipc.invoke.mockReset();
  });
  it("renders the first page, waits for late IPC and keeps message order", async () => {
    const preview = vi.fn();
    let deliver!: (batch: SessionMessage[]) => void;
    const first = { role: "user", content: "synthetic" };
    const last = { role: "assistant", content: "合成" };
    ipc.invoke.mockImplementation(async (_, { onChunk }) => {
      onChunk.onmessage([first]);
      deliver = (batch) => onChunk.onmessage(batch);
      return 2;
    });
    const pending = sessionsApi.streamMessages(
      "codex",
      "synthetic",
      new AbortController().signal,
      preview,
    );
    await Promise.resolve();
    expect(preview).toHaveBeenCalledWith([first]);
    deliver([last]);
    expect(await pending).toEqual([first, last]);
  });

  it("detaches the preview on cancellation and signals the same read", async () => {
    const preview = vi.fn();
    const controller = new AbortController();
    ipc.invoke.mockResolvedValue(1);
    const pending = sessionsApi.streamMessages(
      "codex",
      "synthetic",
      controller.signal,
      preview,
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const { requestId, onChunk } = ipc.invoke.mock.calls[0][1];
    expect(ipc.invoke).toHaveBeenLastCalledWith("cancel_session_read", {
      requestId,
    });
    onChunk.onmessage([{ role: "user", content: "late" }]);
    expect(preview).not.toHaveBeenCalled();
  });

  it("handles empty history and propagates native errors", async () => {
    ipc.invoke
      .mockResolvedValueOnce(0)
      .mockRejectedValueOnce(Error("synthetic failure"));
    const read = () =>
      sessionsApi.streamMessages(
        "codex",
        "synthetic",
        new AbortController().signal,
        vi.fn(),
      );
    await expect(read()).resolves.toEqual([]);
    await expect(read()).rejects.toThrow("synthetic failure");
  });
});
