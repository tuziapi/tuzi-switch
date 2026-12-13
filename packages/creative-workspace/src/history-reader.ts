/** Keep the number of outstanding IndexedDB transactions bounded. Never delete
 * records on a read failure. A directory-level failure still rejects keys(). */
export async function readHistory<T>(
  keys: string[],
  read: (key: string) => Promise<T | null>,
  valid: (value: T, key: string) => boolean,
) {
  const records: T[] = [];
  let skipped = 0;
  for (let offset = 0; offset < keys.length; offset += 8) {
    const page = await Promise.allSettled(
      keys.slice(offset, offset + 8).map(async (key) => {
        const value = await read(key);
        if (!value || !valid(value, key)) throw new Error("invalid_history");
        return value;
      }),
    );
    for (const result of page) {
      if (result.status === "fulfilled") records.push(result.value);
      else skipped++;
    }
  }
  return { records, skipped };
}

type Entry = { key: string; createdAt: number; tool: string; group?: string };
export type HistoryIndex = {
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<T>;
};
type Row = { createdAt: number; tool: string; batchId?: string };
const pageSize = 24;

/** Only immutable sort/group data goes into a disposable sidecar. Source keys
 * always win, including after a rollback, a deletion, or an interrupted write. */
export class HistoryPager<T extends Row> {
  private remaining: Entry[] = [];
  private order: Entry[] = [];
  private positions = new Map<string, number>();
  // Only rows successfully read from disk can return to the pager. A WeakMap
  // cannot keep any of the media alive after its workbench releases it.
  private loaded = new WeakMap<T, Entry>();
  constructor(
    private read: (key: string) => Promise<T | null>,
    private valid: (value: T, key: string) => boolean,
    private index?: HistoryIndex,
  ) {}

  async open(keys: string[]) {
    const stored = await this.index
      ?.getItem<Entry[]>("order-v1")
      .catch(() => null);
    const entries = new Map<string, Entry>();
    const live = new Set(keys);
    const positions = new Map(keys.map((key, i) => [key, i]));
    this.positions = positions;
    const byRecency = (a: Entry, b: Entry) =>
      b.createdAt - a.createdAt ||
      positions.get(a.key)! - positions.get(b.key)!;
    // Retain only candidates for the first page, including ties in key order.
    const recent: Entry[] = [];
    const warm = new Map<string, T>();
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        if (
          entry &&
          live.has(entry.key) &&
          Number.isFinite(entry.createdAt) &&
          typeof entry.tool === "string" &&
          (entry.group === undefined || typeof entry.group === "string")
        ) {
          const { key, createdAt, tool, group } = entry;
          entries.set(key, { key, createdAt, tool, group });
        }
      }
    }
    let skipped = 0;
    const missing = keys.filter((key) => !entries.has(key));
    // A first-run v1 backfill needs one pass, but never holds all old media.
    for (let i = 0; i < missing.length; i += 8) {
      await Promise.all(
        missing.slice(i, i + 8).map(async (key) => {
          try {
            const row = await this.read(key);
            if (!row || !this.valid(row, key)) {
              skipped++;
              return;
            }
            const entry = {
              key,
              createdAt: Number.isFinite(row.createdAt) ? row.createdAt : 0,
              tool: typeof row.tool === "string" ? row.tool : "",
              group: typeof row.batchId === "string" ? row.batchId : undefined,
            };
            entries.set(key, entry);
            recent.push(entry);
            warm.set(key, row);
            if (recent.length > pageSize) {
              recent.sort(byRecency);
              warm.delete(recent.pop()!.key);
            }
          } catch {
            skipped++;
          }
        }),
      );
    }
    this.order = this.remaining = keys
      .flatMap((key) => entries.get(key) || [])
      .sort(byRecency);
    if (
      missing.length ||
      (Array.isArray(stored) && stored.length !== entries.size)
    ) {
      await this.index?.setItem("order-v1", this.remaining).catch(() => {});
    }
    const first = await this.readPage(undefined, warm);
    return { ...first, skipped: skipped + first.skipped };
  }

  // Reinsert reloaded rows at their original position on equal timestamps.
  // New (in-memory) jobs stay ahead of restored jobs on a tie.
  compare = (a: T, b: T) => {
    const delta = b.createdAt - a.createdAt;
    if (delta) return delta;
    const left = this.loaded.get(a);
    const right = this.loaded.get(b);
    return (
      (left ? this.positions.get(left.key)! : -1) -
      (right ? this.positions.get(right.key)! : -1)
    );
  };

  // Called on editor unmount only. Preserve original tie ordering and keep
  // a whole video group if any sibling is recent, selected or unfinished.
  releaseOlder(rows: T[], pinned: (row: T) => boolean) {
    if (rows.length <= pageSize) return;
    const groups = new Set<string>();
    const candidates = new Set<Entry>();
    rows.forEach((row, i) => {
      const entry = this.loaded.get(row);
      if (i < pageSize || !entry || pinned(row)) {
        if (row.batchId) groups.add(row.batchId);
      } else {
        candidates.add(entry);
      }
    });
    const remaining = new Set(this.remaining);
    const retained = rows.filter((row) => {
      const entry = this.loaded.get(row);
      if (
        !entry ||
        !candidates.has(entry) ||
        (entry.group && groups.has(entry.group))
      )
        return true;
      remaining.add(entry);
      return false;
    });
    if (rows.length === retained.length) return;
    this.remaining = this.order.filter((entry) => remaining.has(entry));
    return { retained, more: [...new Set(this.remaining.map((e) => e.tool))] };
  }

  next(tool?: string) {
    return this.readPage(tool);
  }

  private async readPage(tool?: string, warm?: Map<string, T>) {
    const page = this.remaining
      .filter((entry) => tool === undefined || entry.tool === tool)
      .slice(0, pageSize);
    // Never strand pending siblings when resuming a multi-video request.
    const groups = new Set(page.map((e) => e.group).filter(Boolean));
    const entries = new Map(page.map((e) => [e.key, e]));
    if (groups.size) {
      for (const entry of this.remaining) {
        if (entry.group && groups.has(entry.group))
          entries.set(entry.key, entry);
      }
    }
    const result = await readHistory(
      [...entries.keys()],
      async (key) => warm?.get(key) ?? this.read(key),
      (row, key) => {
        if (!this.valid(row, key)) return false;
        this.loaded.set(row, entries.get(key)!);
        return true;
      },
    );
    this.remaining = this.remaining.filter((e) => !entries.has(e.key));
    return { ...result, more: [...new Set(this.remaining.map((e) => e.tool))] };
  }
}
