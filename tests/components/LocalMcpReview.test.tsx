import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, vi, expect, afterEach } from "vitest";
import { LocalMcpReview } from "@/components/mcp/LocalMcpReview";
import { mcpApi } from "@/lib/api/mcp";

afterEach(() => {
  vi.restoreAllMocks();
});
it("only sends selected names and revisions after explicit confirmation", async () => {
  const items = [
    { id: "a", revision: "rev1" },
    { id: "b", revision: "rev2" },
  ];
  const review = vi
    .spyOn(mcpApi, "reviewLocal")
    .mockResolvedValueOnce(items)
    .mockResolvedValueOnce(items.slice(1));
  const done = vi.fn();
  render(<LocalMcpReview onImported={done} />);
  expect(review).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("MCP 来源"), {
    target: { value: "codex" },
  });
  fireEvent.click(screen.getByText("扫描服务"));
  fireEvent.click(await screen.findByLabelText("b"));
  expect(review).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("导入所选（1）"));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(review).toHaveBeenLastCalledWith("codex", [items[1]]);
});
it("clears stale selections when switching tools", async () => {
  vi.spyOn(mcpApi, "reviewLocal").mockResolvedValue([
    { id: "synthetic", revision: "1" },
  ]);
  render(<LocalMcpReview onImported={vi.fn()} />);
  fireEvent.click(screen.getByText("扫描服务"));
  fireEvent.click(await screen.findByLabelText("synthetic"));
  fireEvent.change(screen.getByLabelText("MCP 来源"), {
    target: { value: "pi" },
  });
  expect(screen.queryByText("导入所选（1）")).toBeNull();
});
