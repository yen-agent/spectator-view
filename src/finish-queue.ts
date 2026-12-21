import { videoFile } from "./video-range";
import { FINISHED } from "./replay-data";
import { store, type StoredClip } from "./store";
import type { Take } from "./recording";

export class FinishQueue {
  private jobs: Take[] = [];
  private worker?: Worker;
  private active?: Take;
  private paused = false;
  constructor(private changed: () => void) {}

  pause(value: boolean) {
    this.paused = value;
    this.worker?.postMessage({ pause: value });
    if (!value) this.next();
  }
  enqueue(take: Take) {
    if (!take.replay || this.jobs.includes(take) || this.active === take)
      return;
    take.renderProgress = 0;
    this.jobs.push(take);
    this.next();
    this.changed();
  }
  cancel(take: Take) {
    this.jobs = this.jobs.filter((t) => t !== take);
    if (this.active === take) this.release();
    take.recovery?.cancel();
    take.recovery = undefined;
    take.replay = undefined;
    take.renderProgress = undefined;
  }
  private release() {
    this.worker?.terminate();
    this.worker = undefined;
    this.active = undefined;
    this.next();
  }
  private next() {
    if (this.paused || this.active) return;
    const take = this.jobs.shift();
    if (!take?.replay) return;
    this.active = take;
    const fail = () => {
      if (this.active !== take) return;
      take.renderProgress = -1;
      this.release();
      this.changed();
    };
    try {
      const worker = (this.worker = new Worker(
        new URL("./finish-worker.ts", import.meta.url),
        { type: "module" },
      ));
      worker.onerror = fail;
      worker.onmessage = async ({ data }) => {
        if (this.worker !== worker) return;
        if (data.error) return fail();
        if (data.percent !== undefined) {
          take.renderProgress = data.percent;
          this.changed();
          return;
        }
        try {
          const meta: StoredClip | undefined = data.clip;
          if (meta) {
            const blob = await store.clip(take.key, FINISHED, meta.type);
            if (!blob.size) throw Error("Empty export");
            if (this.worker !== worker) return;
            const file = await videoFile(blob, meta);
            if (this.worker !== worker) return;
            take.clips.push({
              file,
              label: meta.label,
              saved: false,
              url: URL.createObjectURL(file),
            });
          }
          take.replay = undefined;
          take.renderProgress = undefined;
          this.release();
          this.changed();
        } catch {
          fail();
        }
      };
      if (take.recovery) {
        void take.recovery
          .flush()
          .then((frames) => {
            if (worker !== this.worker) return;
            take.recovery = undefined;
            worker.postMessage({ key: take.key, frames });
            this.changed();
          })
          .catch(fail);
      } else worker.postMessage({ key: take.key });
    } catch {
      fail();
    }
  }
}
