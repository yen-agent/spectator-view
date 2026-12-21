/** MRBD frames may be in transit or decoding while later frames are captured.
 * Keep enough work in flight for a stable high-latency path, but don't
 * interpret a growing queue as a reason to keep sending more data. */
export class FrameWindow {
  private sent = new Map<number, number>();
  private samples: number[] = [];
  private ceiling = 14;
  private slow = 0;
  private nextRecovery = 0;
  lastPressure = -Infinity;
  private lastAck = 0;
  limit = 3;

  constructor(readonly fps: number) {}

  get full() {
    return this.sent.size >= this.limit;
  }
  mark(seq: number, now: number) {
    this.sent.set(seq, now);
  }
  reset() {
    this.sent.clear();
    this.samples = [];
    this.limit = 3;
    this.ceiling = 14;
    this.slow = this.nextRecovery = this.lastAck = 0;
    this.lastPressure = -Infinity;
  }
  stalled(now: number) {
    const first = this.sent.values().next().value;
    return first !== undefined && now - first > 2000;
  }
  pressure(now: number) {
    if (now - this.lastPressure < 200) return;
    this.ceiling = Math.max(2, Math.floor(this.limit * 0.75));
    this.limit = this.ceiling;
    this.lastPressure = now;
    this.slow = 0;
    this.nextRecovery = now + 600;
  }
  ack(seq: number, now: number) {
    const start = this.sent.get(seq);
    if (start === undefined) return;
    for (const n of this.sent.keys()) if (n <= seq) this.sent.delete(n);
    const rtt = now - start;
    if (rtt <= 0 || rtt > 2000) return;
    if (now - this.lastAck > 2000) {
      this.samples = [];
      this.ceiling = 14;
      this.slow = this.nextRecovery = 0;
    }
    this.lastAck = now;
    const previous = this.samples.at(-1) ?? rtt;
    this.samples.push(rtt);
    if (this.samples.length > 5) this.samples.shift();
    const sorted = this.samples.slice().sort((a, b) => a - b);
    const baseline = sorted[Math.floor(sorted.length / 2)];
    const interval = 1000 / this.fps;
    const desired = Math.max(2, Math.ceil(baseline / interval) + 1);
    // A longer but steady return path needs a larger window. Back off
    // only when delay keeps climbing or unsent bytes accumulate.
    if (rtt - previous > Math.max(5, interval * 0.2)) {
      if (++this.slow >= 3) this.pressure(now);
    } else {
      this.slow = 0;
      // Probe for capacity on a timer. Requiring a streak of similar
      // ACKs can strand the sender at two frames on a jittery network.
      if (this.ceiling < 14 && now >= this.nextRecovery) {
        this.ceiling++;
        this.nextRecovery = now + Math.max(250, baseline);
      }
    }
    this.limit = Math.min(this.ceiling, desired);
  }
}
