/** Serialize snapshots in issue order. A successful write for another job
 * must never clear a failed result. Only durable job snapshots are retried,
 * never a user edit/delete that the UI reported as rolled back. */
export class CreativeWriteQueue {
  private tail = Promise.resolve();
  private failed = new Map<string, () => Promise<unknown>>();
  private pending = 0;
  get unsettled() {
    return this.pending > 0 || this.failed.size > 0;
  }
  get hasFailures() {
    return this.failed.size > 0;
  }
  forget(key: string) {
    this.failed.delete(key);
  }

  write(key: string, save: () => Promise<unknown>, retry = true) {
    this.pending++;
    const operation = this.tail.then(async () => {
      try {
        await save();
        this.failed.delete(key);
      } catch (error) {
        if (retry) this.failed.set(key, save);
        throw error;
      } finally {
        this.pending--;
      }
    });
    this.tail = operation.catch(() => {});
    return operation;
  }

  async drain() {
    let current;
    do {
      current = this.tail;
      await current;
    } while (current !== this.tail);
  }

  async flush() {
    await this.drain();
    // Queue synchronously so a later save always wins over its retry.
    await Promise.all(
      [...this.failed].map(([key, save]) => this.write(key, save)),
    );
    await this.drain();
    if (this.failed.size) throw new Error("unsaved");
  }
}
