/** Four timestamps in epoch milliseconds, each sampled on its own monotonic clock. */
export class ClockSync {
  private samples: { rtt: number; offset: number }[] = [];
  get best() {
    return this.samples.reduce<{ rtt: number; offset: number } | undefined>(
      (a, b) => (!a || a.rtt > b.rtt ? b : a),
      undefined,
    );
  }
  add(t0: number, t1: number, t2: number, t3: number) {
    const rtt = t3 - t0 - (t2 - t1);
    if (
      ![t0, t1, t2, t3, rtt].every(Number.isFinite) ||
      t2 < t1 ||
      rtt < 0 ||
      rtt > 2000
    )
      return;
    this.samples.push({ rtt, offset: (t1 - t0 + (t2 - t3)) / 2 });
    if (this.samples.length > 8) this.samples.shift();
  }
  clear() {
    this.samples = [];
  }
  localTime(remote: number, arrival: number) {
    const best = this.best;
    return best ? Math.min(arrival, remote - best.offset) : arrival;
  }
  buffer(platform: string) {
    // Initial estimate until display delivery samples are available.
    return Math.min(
      500,
      Math.ceil(
        ((this.best?.rtt ?? 150) / 2 + (platform === "mrbd" ? 150 : 100)) / 25,
      ) * 25,
    );
  }
}
export class Timeline<T> {
  private items: { at: number; value: T }[] = [];
  constructor(private limit: number) {}
  put(at: number, value: T) {
    if (this.items.length && at < this.items[this.items.length - 1].at) return;
    this.items.push({ at, value });
    if (this.items.length > this.limit) this.items.shift();
  }
  sample(at: number) {
    for (let i = this.items.length - 1; i >= 0; i--)
      if (this.items[i].at <= at) return this.items[i];
    return undefined;
  }
  next(at: number) {
    return this.items.find((item) => item.at > at);
  }
  clear() {
    this.items = [];
  }
}
export type Sound =
  | { type: "cue"; sound: "select" | "success" | "error"; at: number }
  | { type: "audio"; rate: number; data: string; at: number };

// Hold the camera and microphone only. The latest decoded UI is presented
// immediately. Small changes in delivery time should not modulate narration.
export class CameraDelay {
  current = 0;
  target = 0;
  automatic = true;
  private last = 0;
  private samples: number[] = [];
  set(ms: number, automatic: boolean, immediate = false) {
    this.automatic = automatic;
    if (automatic && this.samples.length >= 5) ms = this.estimate();
    this.target = Math.min(800, Math.max(0, ms));
    if (immediate) this.current = this.target;
  }
  observe(ms: number) {
    if (ms < 0 || ms > 2000 || !Number.isFinite(ms)) return;
    this.samples.push(ms);
    if (this.samples.length > 9) this.samples.shift();
    if (!this.automatic || this.samples.length < 5) return;
    const target = this.estimate();
    if (Math.abs(target - this.target) >= 20) this.target = target;
  }
  private estimate() {
    const sorted = this.samples.slice().sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    return Math.min(800, Math.round(median / 10) * 10);
  }
  tick(now: number) {
    const step =
      Math.max(0, Math.min(100, now - this.last)) *
      (this.automatic
        ? Math.abs(this.target - this.current) > 80
          ? 0.12
          : 0.04
        : 0.25);
    this.last = now;
    this.current += Math.max(-step, Math.min(step, this.target - this.current));
    return this.current;
  }
  reset() {
    this.samples = [];
    this.current = this.target = this.last = 0;
  }
}
