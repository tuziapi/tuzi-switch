import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import EndpointSpeedTest from "@/components/providers/forms/EndpointSpeedTest";
import { vscodeApi } from "@/lib/api/vscode";

vi.mock("@/lib/api/vscode", () => ({
  vscodeApi: { testApiEndpoints: vi.fn() },
}));
it("does not let a late speed test override a newly selected endpoint", async () => {
  let finish!: (results: Array<{ url: string; latency: number }>) => void;
  vi.mocked(vscodeApi.testApiEndpoints).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const onChange = vi.fn();
  const props = {
    appId: "codex" as const,
    value: "https://first.example",
    onChange,
    initialEndpoints: [
      { url: "https://first.example" },
      { url: "https://second.example" },
    ],
    variant: "inline" as const,
    onClose: vi.fn(),
    autoSelect: true,
    onAutoSelectChange: vi.fn(),
  };
  const view = render(<EndpointSpeedTest {...props} />);
  fireEvent.click(
    screen.getByRole("button", { name: "endpointTest.testSpeed" }),
  );
  view.rerender(
    <EndpointSpeedTest {...props} value="https://second.example" />,
  );
  await act(async () =>
    finish([
      { url: "https://first.example", latency: 1 },
      { url: "https://second.example", latency: 50 },
    ]),
  );
  expect(onChange).not.toHaveBeenCalled();
});
