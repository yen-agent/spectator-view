import { frameRate } from "./quality";
import type { Recovery } from "./recovery";
import type { Receiver } from "./connection";
import type { Composite } from "./composite";
import type { Look } from "./panel";
import type { Pose } from "./pose";
import {
  ORIGINAL,
  TIMELINE,
  DISPLAYS,
  type Replay,
  type Page,
} from "./replay-data";
import { store } from "./store";
import { timestamp } from "../sdk/protocol";

export type CapturePlan = {
  camera: MediaStreamTrack;
  width: number;
  height: number;
  composite: Composite;
  receiver: Receiver;
};

export function canFinishLocally() {
  try {
    return (
      typeof Worker !== "undefined" &&
      typeof OffscreenCanvas !== "undefined" &&
      typeof VideoEncoder !== "undefined" &&
      typeof VideoDecoder !== "undefined" &&
      typeof indexedDB !== "undefined" &&
      typeof createImageBitmap === "function" &&
      !!navigator.locks
    );
  } catch {
    return false;
  }
}

const emptyPage = (): Page => ({ controls: [], poses: [], displays: [] });

export class ReplayCapture {
  private start = timestamp();
  recovery?: Recovery;
  private page = emptyPage();
  private lastPose = -Infinity;
  private lastDisplay = -Infinity;
  private lastSnapshot = -Infinity;
  private receivedKey = false;
  private packetWrites = 0;
  private pendingBytes = 0;
  private waiting?: { frame: HTMLCanvasElement; at: number; arrival: number };
  private lastLook = "";
  private frames = 0;
  private cameraChunks = 0;
  private pages = 0;
  private cameraType = "";
  private stopped: Promise<void>;
  private writes = new Set<Promise<void>>();
  private failed = false;
  private closed = false;

  constructor(
    private key: string,
    private plan: CapturePlan,
    private recorder: MediaRecorder,
    private high: boolean,
  ) {
    this.stopped = new Promise((resolve) => {
      recorder.onstop = () => {
        if (!this.closed) this.failed = true;
        this.release();
        resolve();
      };
    });
    recorder.ondataavailable = ({ data }) => {
      if (!data.size || this.failed) return;
      this.cameraType ||= data.type || recorder.mimeType;
      this.write(ORIGINAL, this.cameraChunks++, data);
    };
    recorder.onerror = () => this.abort();
    try {
      recorder.start(1000);
      plan.composite.replay = this;
      const frame = plan.composite.display;
      if (frame) this.display(frame, this.start);
      plan.receiver.capturePacket = this.packet;
      this.recovery = plan.receiver.beginRecovery(this.key, this.start);
    } catch (e) {
      this.abort();
      throw e;
    }
  }

  private release() {
    if (this.plan.receiver.capturePacket === this.packet)
      this.plan.receiver.capturePacket = undefined;
    this.recorder.stream.getVideoTracks().forEach((track) => track.stop());
    if (this.plan.composite.replay === this)
      this.plan.composite.replay = undefined;
  }
  private abort() {
    this.failed = true;
    this.stop();
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    const handle = this.recovery;
    if (handle) {
      if (this.failed) handle.cancel();
      void handle
        .flush()
        .then(() => this.plan.receiver.releaseRecovery(handle));
    }
    if (this.recorder.state !== "inactive") this.recorder.stop();
    this.release();
  }
  private write(slot: number, index: number, data: Blob | Promise<Blob>) {
    // Limit unfinished image encodes and writes, including on a slow phone.
    // The independent quick recording continues if the source cannot be saved.
    if (this.writes.size - this.packetWrites >= 24) this.abort();
    const pending = Promise.resolve(data)
      .then((blob) => {
        if (!this.failed) return store.putChunk(this.key, slot, index, blob);
      })
      .catch(() => this.abort())
      .finally(() => {
        this.writes.delete(pending);
        if (
          !this.closed &&
          this.waiting &&
          this.writes.size - this.packetWrites < 10
        )
          this.saveDisplay(this.waiting);
      });
    this.writes.add(pending);
  }
  private packet = (
    data: ArrayBuffer,
    seq: number,
    key: boolean,
    at: number,
  ) => {
    if (this.closed || (!this.receivedKey && !key)) return;
    if (
      this.packetWrites >= 120 ||
      this.pendingBytes + data.byteLength > 16 * 1024 * 1024
    ) {
      this.receivedKey = false;
      return;
    }
    this.receivedKey = true;
    const index = this.frames++;
    this.page.displays.push({
      capture: at - this.start,
      arrival: timestamp() - this.start,
      packet: { seq, key },
    });
    this.pendingBytes += data.byteLength;
    this.packetWrites++;
    const pending = store
      .putChunk(this.key, DISPLAYS, index, new Blob([data]))
      .catch(() => this.abort())
      .finally(() => {
        this.writes.delete(pending);
        this.packetWrites--;
        this.pendingBytes -= data.byteLength;
      });
    this.writes.add(pending);
  };
  display(frame: HTMLCanvasElement, at: number) {
    if (this.closed) return;
    // Keep occasional independent snapshots for browsers where the worker
    // can't decode a codec available in the foreground.
    if (this.receivedKey && timestamp() - this.lastSnapshot < 500) return;
    this.lastSnapshot = timestamp();
    // Keep at most one waiting image during a burst. Leave space for
    // camera and timing data and always include the last static screen.
    this.waiting = { frame, at, arrival: timestamp() - this.start };
    if (this.writes.size - this.packetWrites < 10)
      this.saveDisplay(this.waiting);
  }
  private saveDisplay({
    frame,
    at,
    arrival,
  }: {
    frame: HTMLCanvasElement;
    at: number;
    arrival: number;
  }) {
    this.waiting = undefined;
    this.lastDisplay = Math.max(this.lastDisplay, at - this.start);
    this.page.displays.push({
      capture: this.lastDisplay,
      arrival,
    });
    // Save exactly the received pixels before perspective, tint or glow.
    this.write(
      DISPLAYS,
      this.frames++,
      new Promise<Blob>((resolve, reject) =>
        frame.toBlob(
          (b) => (b ? resolve(b) : reject(Error("Snapshot failed"))),
          "image/png",
        ),
      ),
    );
  }
  sample(
    now: number,
    look: Look,
    pose: Pose | null,
    delay: number,
    auto: boolean,
    uiDelay: number,
  ) {
    const at = now - this.start;
    const control = { look, delay: Math.round(delay), auto, uiDelay };
    const signature = JSON.stringify(control);
    if (signature !== this.lastLook) {
      this.page.controls.push({ at, ...control });
      this.lastLook = signature;
    }
    if (pose && pose.seenAt > this.lastPose) {
      this.lastPose = pose.seenAt;
      this.page.poses.push({
        ...pose,
        seenAt: performance.timeOrigin + pose.seenAt - this.start,
      });
    }
    if (at >= (this.pages + 1) * 1000) this.flush();
  }
  private flush() {
    this.write(TIMELINE, this.pages++, new Blob([JSON.stringify(this.page)]));
    this.page = emptyPage();
  }
  async finish(): Promise<Replay | undefined> {
    this.stop();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.stopped,
      new Promise<void>((resolve) => {
        timeout = setTimeout(() => {
          this.failed = true;
          resolve();
        }, 5000);
      }),
    ]);
    clearTimeout(timeout);
    if (!this.failed && this.waiting) this.saveDisplay(this.waiting);
    if (!this.failed) this.flush();
    await Promise.all(this.writes);
    if (this.failed || !this.cameraChunks || !this.frames) return;
    return {
      width: this.plan.width,
      height: this.plan.height,
      high: this.high,
      fps: frameRate,
      type: this.cameraType,
      audio: !!this.recorder.stream.getAudioTracks().length,
      cameraChunks: this.cameraChunks,
      frames: this.frames,
      pages: this.pages,
    };
  }
}
