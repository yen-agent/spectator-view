import { PaintClock } from "../sdk/cadence";
import { cover } from "./pose";
import { CameraDelay } from "./sync";
import { Panel, type Look } from "./panel";
import type { ReplayCapture } from "./replay-capture";
import { timestamp } from "../sdk/protocol";
import type { Tracker } from "./tracker";

type CameraSample = {
  at: number;
  image: HTMLCanvasElement | VideoFrame;
  w: number;
  h: number;
};
// Safari can hand a phone camera frame over unrotated, with the turn kept
// as metadata that drawing ignores; such a frame would land sideways.
function upright(frame: VideoFrame, video: HTMLVideoElement) {
  const turn = Number((frame as { rotation?: number }).rotation ?? 0) % 180;
  return (
    turn === 0 &&
    frame.displayWidth > frame.displayHeight ===
      video.videoWidth > video.videoHeight
  );
}
export class Composite extends Panel {
  replay?: ReplayCapture;
  lightPreview = false;
  private cameraClock = new PaintClock(15);
  get display() {
    return this.latest;
  }
  private latest?: HTMLCanvasElement;
  uiDelay = 0;
  private history: { at: number; image: HTMLCanvasElement }[] = [];
  private camera: CameraSample[] = [];
  private lastFrame = -1;
  private cameraCallback?: number;
  private lastCallback = -Infinity;
  private cameraTimes: number[] = [];
  private shownTimes: number[] = [];
  private shownAt = -Infinity;
  private pendingAt?: number;
  private drawTimes: number[] = [];
  private uiTimes: number[] = [];
  rates(now: number, tracking: boolean) {
    const count = (times: number[]) =>
      times.filter((at) => at > now - 1000).length;
    return (
      "UI " +
      count(this.uiTimes) +
      " fps · Studio " +
      count(this.drawTimes) +
      " fps" +
      (tracking ? " · Tracking " + this.tracker.rate(now) + " Hz" : "") +
      (this.camera.length
        ? " · Camera " +
          count(this.cameraTimes) +
          " fps · Shown " +
          count(this.shownTimes) +
          " fps"
        : "")
    );
  }
  private mark(times: number[], now: number) {
    times.push(now);
    while (times.length && times[0] <= now - 1000) times.shift();
  }
  trackCameraTime() {
    if (!this.video.requestVideoFrameCallback) return;
    if (this.cameraCallback != null)
      this.video.cancelVideoFrameCallback(this.cameraCallback);
    this.lastCallback = -Infinity;
    const onFrame: VideoFrameRequestCallback = (now, meta) => {
      // Use exposure time when available so camera pipeline latency isn't
      // added to the requested delay a second time.
      const validCaptureTime =
        meta.captureTime != null &&
        meta.captureTime > 0 &&
        meta.captureTime <= now &&
        now - meta.captureTime < 1000;
      this.cameraCallback = this.video.requestVideoFrameCallback(onFrame);
      // Capture on the camera clock. Two camera frames can arrive between
      // Studio draws, even when both nominally run at 30 Hz.
      this.lastCallback = now;
      if (
        this.video.readyState >= 2 &&
        this.video.srcObject &&
        !document.hidden
      )
        this.captureCamera(
          performance.timeOrigin + (validCaptureTime ? meta.captureTime! : now),
        );
    };
    this.cameraCallback = this.video.requestVideoFrameCallback(onFrame);
  }
  delay = new CameraDelay();
  lag: number[] = [];
  constructor(
    private output: HTMLCanvasElement,
    private video: HTMLVideoElement,
    private tracker: Tracker,
  ) {
    super();
  }
  add(at: number, image: HTMLCanvasElement, timed: boolean) {
    this.latest = image;
    this.replay?.display(image, timed ? at : timestamp());
    this.mark(this.uiTimes, performance.now());
    const now = timestamp();
    // Keep only one previous frame in live mode. A manual UI delay can
    // require 24 distinct frames at 30 Hz, plus a little delivery jitter.
    if (!this.uiDelay) this.history.length = 0;
    this.history.push({ at: now, image });
    while (
      this.history.length > 32 ||
      (this.history.length > 1 && this.history[1].at < now - 900)
    )
      this.history.shift();
    this.pendingAt = timed ? at : undefined;
  }
  private measureDelivery(now: number) {
    if (this.pendingAt == null) return;
    const lag = now - this.pendingAt;
    this.pendingAt = undefined;
    if (lag >= 0 && lag < 2000) {
      this.lag.push(lag);
      if (this.lag.length > 60) this.lag.shift();
      this.delay.observe(lag);
    }
  }
  clear() {
    this.pendingAt = undefined;
    this.uiTimes = [];
    this.drawTimes = [];
    this.latest = undefined;
    this.history = [];
    this.uiDelay = 0;
    this.lag = [];
    this.delay.reset();
    this.resetCamera();
  }
  private framesSideways = false;
  resetCamera() {
    this.framesSideways = false;
    for (const sample of this.camera)
      if ("close" in sample.image) sample.image.close();
    this.camera = [];
    this.lastFrame = this.shownAt = this.lastCallback = -Infinity;
    this.cameraTimes = [];
    this.shownTimes = [];
    this.tracker.reset();
  }
  private captureCamera(capturedAt: number) {
    const video = this.video,
      w = this.output.width,
      h = this.output.height;
    const now = timestamp(),
      at = now - this.delay.current;
    this.lastFrame = video.currentTime;
    this.mark(this.cameraTimes, performance.now());
    // The full-size camera track is recorded independently. Only copy
    // and track samples that the low-power preview can actually show.
    if (
      this.lightPreview &&
      this.camera.length &&
      !this.cameraClock.ready(capturedAt)
    )
      return;
    // Only recycle samples older than the playback cursor. Changing the
    // delay during a take must never overwrite a queued video frame.
    let reuse: HTMLCanvasElement | undefined;
    while (
      this.camera.length > 1 &&
      (this.camera[1].at <= at || this.camera.length >= 28)
    ) {
      const expired = this.camera.shift()!.image;
      if ("close" in expired) expired.close();
      else reuse = expired;
    }
    // Keep decoder-native frames where possible. A queued 4K RGBA
    // canvas would allocate 32 MiB for each sample of camera delay.
    let image: CameraSample["image"] | undefined;
    if (
      typeof VideoFrame !== "undefined" &&
      Math.min(w, h) >= 1080 &&
      !this.framesSideways
    ) {
      try {
        const frame = new VideoFrame(video, {
          timestamp: Math.round(now * 1000),
        });
        if (upright(frame, video)) image = frame;
        else {
          // Stop wrapping frames this camera hands over sideways.
          frame.close();
          this.framesSideways = true;
        }
      } catch {
        /* Older video sources may only support drawImage. */
      }
    }
    if (!image) {
      image = reuse ?? document.createElement("canvas");
      const crop = cover(video.videoWidth, video.videoHeight, w, h);
      // Never enlarge a camera buffer beyond its native detail.
      const scale = Math.min(1, 1 / crop.scale);
      const bw = Math.round(w * scale),
        bh = Math.round(h * scale);
      if (image.width !== bw || image.height !== bh) {
        image.width = bw;
        image.height = bh;
      }
      image
        .getContext("2d")!
        .drawImage(
          video,
          crop.x * scale,
          crop.y * scale,
          video.videoWidth * crop.scale * scale,
          video.videoHeight * crop.scale * scale,
        );
    }
    const prior = this.camera.at(-1)?.at ?? -Infinity;
    const cameraAt = capturedAt > prior ? capturedAt : now;
    this.camera.push({
      at: cameraAt,
      image,
      w: video.videoWidth,
      h: video.videoHeight,
    });
    if (!(document.getElementById("fixed") as HTMLInputElement).checked)
      void this.tracker.detect(
        video,
        cameraAt - performance.timeOrigin,
        this.lightPreview,
      );
  }
  draw(faceMode: boolean, ready: boolean) {
    const checked = (id: string) =>
      (document.getElementById(id) as HTMLInputElement).checked;
    const value = (id: string) =>
      Number((document.getElementById(id) as HTMLInputElement).value);
    const output = this.output.getContext("2d")!,
      w = this.output.width,
      h = this.output.height;
    const now = timestamp(),
      flipped = checked("mirror");
    this.mark(this.drawTimes, performance.now());
    this.measureDelivery(now);
    const ctx = output;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    let sample: CameraSample | undefined,
      at = now - this.delay.current;
    if (faceMode && ready && this.video.readyState >= 2) {
      const video = this.video;
      if (
        (!this.camera.length || performance.now() - this.lastCallback > 150) &&
        this.lastFrame !== video.currentTime
      )
        this.captureCamera(now);
      // Playback advances even between camera updates on low-frame-rate feeds.
      sample = this.camera[0];
      if (!sample) return;
      for (const candidate of this.camera) {
        if (Math.abs(candidate.at - at) > Math.abs(sample.at - at)) break;
        sample = candidate;
      }
      // Prefer the next fresh camera frame when jitter puts two samples
      // near the same playback instant. Don't rewind as auto sync settles.
      const next = this.camera.find((entry) => entry.at > this.shownAt);
      if (next && Math.abs(next.at - at) < (this.lightPreview ? 48 : 24))
        sample = next;
      if (sample.at < this.shownAt)
        sample =
          this.camera.find((entry) => entry.at === this.shownAt) ?? sample;
      if (sample.at !== this.shownAt) {
        this.shownAt = sample.at;
        this.mark(this.shownTimes, performance.now());
      }
      at = sample.at;
      ctx.save();
      if (flipped) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      if ("close" in sample.image) {
        const crop = cover(sample.w, sample.h, w, h);
        ctx.drawImage(
          sample.image,
          crop.x,
          crop.y,
          sample.w * crop.scale,
          sample.h * crop.scale,
        );
      } else ctx.drawImage(sample.image, 0, 0, w, h);
      ctx.restore();
    }
    let frame = this.latest;
    if (this.uiDelay) {
      frame = this.history[0]?.image;
      for (const entry of this.history)
        if (entry.at <= now - this.uiDelay) frame = entry.image;
    }
    const look: Look = {
      flipped,
      fixed: checked("fixed"),
      mirrorUI: checked("mirror-ui"),
      audience:
        (document.getElementById("perspective") as HTMLSelectElement).value ===
        "audience",
      size: value("scale"),
      horizontal: value("offset-x"),
      vertical: value("offset-y"),
      tiltDegrees: value("tilt"),
      distance: value("distance"),
      glow: value("glow"),
      blend:
        (document.getElementById("blend") as HTMLSelectElement).value === "add"
          ? "lighter"
          : "screen",
      tint: faceMode && ready ? value("tint") : 0,
      color:
        document.querySelector<HTMLInputElement>(
          "input[name=tint-color]:checked",
        )?.value || "#000000",
      stability: value("stability"),
    };
    this.replay?.sample(
      now,
      look,
      this.tracker.anchor.pose,
      this.delay.current,
      this.delay.automatic,
      this.uiDelay,
    );
    this.composite(output, frame, look, at, this.tracker.poseAt(at), sample);
  }
}
