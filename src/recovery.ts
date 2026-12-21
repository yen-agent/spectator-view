import {
  RecoveryBudget,
  recoveryMs,
  type RecoveryCommand,
} from "../sdk/recovery-wire";
import { store } from "./store";
import { timestamp, unpackJpeg } from "../sdk/protocol";
import { unpackVideo } from "../sdk/video-packet";

export type RecoveredFrame = {
  capture: number;
  packet: { seq: number; key: boolean };
  slot: number;
};

// Write late video to the take as it arrives. All times are on the
// take's timebase, not the time when the delayed packet reached Studio.
export class Recovery {
  private id = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  private until = 0;
  private budget = new RecoveryBudget();
  private timer?: ReturnType<typeof setTimeout>;
  limited = false;
  private writes = new Set<Promise<void>>();
  private received = new Set<number>();
  count = 0;
  private armed = false;
  private closed = false;
  private frames: RecoveredFrame[] = [];
  private resolve!: (frames: RecoveredFrame[]) => void;
  private result = new Promise<RecoveredFrame[]>((resolve) => {
    this.resolve = resolve;
  });
  constructor(
    private ws: WebSocket,
    private key: string,
    private start: number,
    private offset: number,
  ) {
    this.command("start");
  }
  private command(action: RecoveryCommand["action"]) {
    if (this.ws.readyState === 1)
      this.ws.send(
        JSON.stringify({ type: "resync", recovery: { id: this.id, action } }),
      );
  }
  status(id: number, state: string, limited = false) {
    if (id !== this.id || this.closed) return;
    this.limited ||= limited;
    if (state === "armed") this.armed = true;
    if (state === "done" && this.until) this.complete();
  }
  receive(id: number, packet: ArrayBuffer) {
    if (id !== this.id || this.closed || !this.until) return;
    const frame = unpackVideo(packet) ?? unpackJpeg(packet);
    if (!frame) return;
    const capture = frame.scene.capturedAt - this.offset - this.start;
    if (capture < 0 || capture > this.until) return;
    if (this.received.has(frame.seq)) return;
    if (!this.budget.reserve(packet.byteLength)) {
      this.limited = true;
      this.cancel();
      return;
    }
    this.received.add(frame.seq);
    const slot = -frame.seq;
    const pending = store
      .recoveryChunk(this.key, slot, new Blob([packet]))
      .then(() => {
        this.count++;
        this.frames.push({
          capture,
          slot,
          packet: {
            seq: frame.seq,
            key: "key" in frame.scene ? frame.scene.key : true,
          },
        });
      })
      .catch(() => {
        this.limited = true;
        this.cancel();
      })
      .finally(() => this.writes.delete(pending));
    this.writes.add(pending);
  }
  flush() {
    if (!this.closed && !this.until) {
      this.until = timestamp() - this.start;
      if (this.armed && this.ws.readyState === 1) {
        // The deadline begins at Stop. Keep already committed frames if
        // the connection stalls or an older sender never finishes.
        this.timer = setTimeout(() => {
          this.limited = true;
          this.cancel();
        }, recoveryMs);
        this.command("flush");
      } else this.cancel();
    }
    return this.result;
  }
  cancel() {
    if (!this.closed) {
      this.command("cancel");
      this.complete();
    }
  }
  private complete() {
    this.closed = true;
    clearTimeout(this.timer);
    void Promise.all(this.writes).then(() => {
      this.resolve(this.frames);
      this.frames = [];
      this.received.clear();
    });
  }
}
