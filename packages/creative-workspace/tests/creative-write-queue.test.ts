import { expect, it, vi } from "vitest";
import { CreativeWriteQueue } from "../src/creative-write-queue";

it("retries a failed result before restart even after unrelated saves", async () => {
  const queue = new CreativeWriteQueue();
  const save = vi
    .fn()
    .mockRejectedValueOnce(Error("full"))
    .mockResolvedValue(undefined);
  await expect(queue.write("first", save)).rejects.toThrow("full");
  await queue.write("second", async () => {});
  expect(queue.unsettled).toBe(true);
  await queue.flush();
  expect(save).toHaveBeenCalledTimes(2);
  expect(queue.unsettled).toBe(false);
});

it("does not replay failed edits, removed jobs or snapshots superseded by a newer save", async () => {
  const queue = new CreativeWriteQueue();
  const save = vi.fn().mockRejectedValue(Error("full"));
  await queue.write("deleted", save).catch(() => {});
  await queue.write("older", save).catch(() => {});
  await queue.write("edit", save, false).catch(() => {});
  await queue.write("older", async () => {});
  queue.forget("deleted");
  await queue.flush();
  expect(save).toHaveBeenCalledTimes(3);
});
