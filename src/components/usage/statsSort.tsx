import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { parseFiniteNumber } from "./format";
import type { ModelStats, ProviderStats } from "@/types/usage";

// CC Switch 1bedc2bb, adapted to the assistant's existing usage DTOs.
type Row = ModelStats | ProviderStats;
type Column =
  | Exclude<
      keyof ModelStats | keyof ProviderStats,
      "providerId" | "providerName" | "model"
    >
  | "name";
type Order = { column: Column; ascending: boolean };
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
function name(row: Row) {
  return "model" in row ? row.model : row.providerName;
}
function value(row: Row, key: Exclude<Column, "name">) {
  return parseFiniteNumber(Reflect.get(row, key));
}
export function sortStats<T extends Row>(
  rows: readonly T[],
  { column, ascending }: Order,
) {
  const sign = ascending ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (column === "name")
      return (
        sign * collator.compare(name(a), name(b)) ||
        b.requestCount - a.requestCount
      );
    const left = value(a, column),
      right = value(b, column);
    if (left === null && right !== null) return 1;
    if (right === null && left !== null) return -1;
    return (
      sign * ((left ?? 0) - (right ?? 0)) ||
      b.requestCount - a.requestCount ||
      collator.compare(name(a), name(b))
    );
  });
}

export function useStatsSort<T extends Row>(stats: readonly T[] | undefined) {
  const [order, setOrder] = useState<Order>({
    column: "requestCount",
    ascending: false,
  });
  const rows = useMemo(() => sortStats(stats ?? [], order), [stats, order]);
  function header(column: Column, label: string) {
    const active = order.column === column;
    const Icon = !active ? ArrowUpDown : order.ascending ? ArrowUp : ArrowDown;
    return (
      <TableHead
        aria-sort={
          active ? (order.ascending ? "ascending" : "descending") : undefined
        }
        className={column === "name" ? undefined : "text-right"}
      >
        <button
          type="button"
          className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground"
          onClick={() =>
            setOrder((current) => ({
              column,
              ascending:
                current.column === column
                  ? !current.ascending
                  : column === "name" || column === "avgLatencyMs",
            }))
          }
        >
          {label}
          <Icon aria-hidden className="size-3" />
        </button>
      </TableHead>
    );
  }
  return { rows, header };
}
