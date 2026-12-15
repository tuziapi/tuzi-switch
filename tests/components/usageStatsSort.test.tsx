import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { sortStats } from "@/components/usage/statsSort";
import { ModelStatsTable } from "@/components/usage/ModelStatsTable";
import { ProviderStatsTable } from "@/components/usage/ProviderStatsTable";
import { UsageDateRangePicker } from "@/components/usage/UsageDateRangePicker";

const models = [
  {
    model: "A10",
    requestCount: 1,
    totalTokens: 40,
    totalCost: "10",
    avgCostPerRequest: "10",
  },
  {
    model: "A2",
    requestCount: 2,
    totalTokens: 15,
    totalCost: "2",
    avgCostPerRequest: "1",
  },
];
vi.mock("@/lib/query/usage", () => ({
  useModelStats: () => ({ data: models }),
  useProviderStats: () => ({
    data: models.map((row, i) => ({
      ...row,
      providerId: row.model,
      providerName: row.model,
      successRate: 100,
      avgLatencyMs: i + 1,
    })),
  }),
}));
const props = { range: { preset: "today" as const }, refreshIntervalMs: 0 };

it("sorts numeric strings, ties and missing values without mutating cached rows", () => {
  const rows = [...models, { ...models[0], model: "B", totalCost: "--" }];
  for (const ascending of [true, false]) {
    const sorted = sortStats(rows, { column: "totalCost", ascending });
    expect(sorted.at(-1)?.model).toBe("B");
    expect(sorted[0].model).toBe(ascending ? "A2" : "A10");
  }
  expect(sortStats(rows, { column: "name", ascending: true })[0].model).toBe(
    "A2",
  );
  expect(rows[0].model).toBe("A10");
});

it("orders models by requests and toggles the cost column with accessible state", () => {
  render(<ModelStatsTable {...props} />);
  const first = () => screen.getAllByRole("cell")[0].textContent;
  expect(first()).toBe("A2");
  const cost = screen.getAllByRole("button")[3];
  fireEvent.click(cost);
  expect(first()).toBe("A10");
  expect(cost.closest("th")).toHaveAttribute("aria-sort", "descending");
  fireEvent.click(cost);
  expect(first()).toBe("A2");
});
it("shows the lowest provider latency first", () => {
  render(<ProviderStatsTable {...props} />);
  fireEvent.click(screen.getAllByRole("button")[5]);
  expect(screen.getAllByRole("cell")[0]).toHaveTextContent("A10");
});
it("selects the full local day from a preset and keeps explicit time edits", () => {
  const onApply = vi.fn();
  render(
    <UsageDateRangePicker
      selection={{ preset: "7d" }}
      onApply={onApply}
      triggerLabel="7d"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "7d" }));
  const start = document.querySelectorAll("input[type=date]")[0];
  fireEvent.change(start, { target: { value: "2025-03-09" } });
  const times = document.querySelectorAll("input[type=time]");
  expect(times[0]).toHaveValue("00:00");
  expect(times[1]).toHaveValue("23:59");
  fireEvent.change(times[0], { target: { value: "09:30" } });
  fireEvent.click(screen.getByRole("button", { name: "common.confirm" }));
  expect(onApply).toHaveBeenCalledWith({
    preset: "custom",
    customStartDate: new Date(2025, 2, 9, 9, 30).getTime() / 1000,
    customEndDate: new Date(2025, 2, 10).getTime() / 1000 - 1,
  });
});
