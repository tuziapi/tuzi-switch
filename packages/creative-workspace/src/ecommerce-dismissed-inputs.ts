// UI-only exclusions. Batch references remain immutable for history/retries.
// Persist indices, not images, names or provider credentials.
const PREFIX = "opentu-ecommerce-dismissed-inputs-v1:";
export function dismissedInputs(batchId: string): Set<number> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PREFIX + batchId) || "[]");
    return new Set(Array.isArray(value) ? value.filter((v) => Number.isInteger(v) && v >= 0 && v < 100) : []);
  } catch { return new Set(); }
}
export function dismissInput(batchId: string, referenceIndex: number): boolean {
  if (referenceIndex < 0) return true;
  try {
    const indices = dismissedInputs(batchId);
    indices.add(referenceIndex);
    localStorage.setItem(PREFIX + batchId, JSON.stringify([...indices]));
    return true;
  } catch { return false; }
}
