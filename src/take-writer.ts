import { videoFile } from "./video-range";
import { store, type StoredTake } from "./store";

const MiB = 1024 * 1024;
const maxPending = 48 * MiB;
const memoryOnlyLimit = 128 * MiB;
const reserve = 32 * MiB;

/** One ordered queue for the composite and any separate layers. */
export class TakeWriter {
  private queue: Promise<void>;
  private pending = 0;
  private written: number[] = [];
  private tail: Blob[][] = [];
  private lastCheck = -Infinity;
  private closed = false;
  private bytes = 0;
  private memoryOnly = false;
  stored = true;
  warning = "";
  notice = "";
  progress = 0;

  constructor(
    private key: string,
    private stop: () => void,
  ) {
    this.queue = store.available().then((ok) => {
      if (!ok) {
        this.memoryOnly = true;
        this.stored = false;
        this.warning = "Temporary recording · 128 MiB max";
      }
    });
  }

  private halt(message: string) {
    if (this.notice) return;
    this.notice = message;
    this.stop();
  }

  private async checkSpace() {
    if (
      this.closed ||
      !navigator.storage?.estimate ||
      performance.now() - this.lastCheck < 5000
    )
      return;
    this.lastCheck = performance.now();
    try {
      const { usage, quota } = await navigator.storage.estimate();
      if (this.closed || !this.stored || !quota || usage === undefined) return;
      const left = quota - usage - reserve - this.pending;
      this.progress = this.bytes / (this.bytes + Math.max(0, left));
      if (left <= 0)
        this.halt("Low storage. Save your take and free up space.");
    } catch {
      // Quota reporting is optional. Writes can still succeed.
    }
  }

  append(i: number, data: Blob, checkpoint?: StoredTake) {
    this.pending += data.size;
    this.bytes += data.size;
    this.queue = this.queue.then(async () => {
      if (this.stored) {
        const seq = this.written[i] ?? 0;
        try {
          await store.putChunk(this.key, i, seq, data, checkpoint);
          this.written[i] = seq + 1;
        } catch {
          // Keep the failed fragment and everything flushed by stop() so
          // this tab can still download the complete, ordered recording.
          this.stored = false;
          this.halt("Storage write failed.");
        }
      }
      this.pending -= data.size;
      if (this.stored) void this.checkSpace();
      else (this.tail[i] ??= []).push(data);
      if (this.memoryOnly) {
        this.progress = Math.min(1, this.bytes / memoryOnlyLimit);
        if (this.progress >= 1) this.halt("Temporary recording full.");
      }
    });
    // A single large encoder flush is not itself a backlog.
    if (this.pending > maxPending && this.pending > data.size)
      this.halt("Storage couldn't keep up. Try a lower resolution.");
  }

  async finish(meta: StoredTake) {
    this.closed = true;
    await this.queue;
    if (this.stored) {
      try {
        await store.putTake(meta);
        store.persist();
      } catch {
        this.stored = false;
        this.notice = "Couldn’t save this take in the browser.";
      }
    }
  }

  async file(i: number, clip: StoredTake["clips"][number]) {
    const parts: Blob[] = [];
    if (this.written[i])
      parts.push(await store.clip(this.key, i, clip.type, this.written[i]));
    parts.push(...(this.tail[i] ?? []));
    return videoFile(new Blob(parts), clip);
  }
}
