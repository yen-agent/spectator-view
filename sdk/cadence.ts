export const defaultFps = 30;

// Align sampling to display refreshes. Carry fractional time across paints
// so 59.94 Hz and variable-refresh screens don't drift. After a stall,
// sample the current scene once instead of trying to catch up.
export class PaintClock {
  private due = -Infinity;
  private readonly interval: number;

  constructor(fps = defaultFps) {
    this.interval = 1000 / fps;
  }

  ready(now: number) {
    if (now + 1 < this.due) return false;
    this.due =
      (now - this.due >= this.interval ? now : this.due) + this.interval;
    return true;
  }
}
