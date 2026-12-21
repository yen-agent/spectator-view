import { Timeline } from "./sync";
import { FaceAnchor, blendPose, type Pose, type Landmark } from "./pose";
export class Tracker {
  anchor = new FaceAnchor();
  poses = new Timeline<Pose>(36);
  private tracked: number[] = [];
  rate(now: number) {
    return this.tracked.filter((at) => at > now - 1000).length;
  }
  reset() {
    this.sideways = false;
    this.anchor.reset();
    this.generation++;
    this.last = -Infinity;
    this.poses.clear();
    this.tracked = [];
  }
  ready = false;
  private worker: Worker | null = null;
  private busy = false;
  private generation = 0;
  private inFlightGeneration = 0;
  private last = -Infinity;
  private stopped = false;
  private local?: Awaited<
    ReturnType<typeof import("./browser-tracker").openBrowserTracker>
  >;
  private cancelStartup?: () => void;
  private startup = 0;
  failure = "";
  get status() {
    if (!this.ready) return this.failure || "Tracking inactive";
    return this.local ? "Browser fallback" : "Background tracker";
  }
  private accept(faces: Landmark[][], time: number, aspect: number) {
    this.anchor.update(faces, time, aspect);
    const pose = this.anchor.pose;
    if (!pose || pose.seenAt !== time) return;
    const now = performance.now();
    this.tracked.push(now);
    while (this.tracked[0] <= now - 1000) this.tracked.shift();
    const seenAt = performance.timeOrigin + time;
    this.poses.put(seenAt, { ...pose, seenAt });
  }
  async init() {
    if (this.ready) return;
    this.stopped = false;
    this.failure = "";
    const request = ++this.startup;
    try {
      await this.startWorker();
    } catch (error) {
      if (this.stopped || this.startup !== request) return;
      this.worker?.terminate();
      this.worker = null;
      const reason = String(error);
      if (reason.includes("Face model download failed")) {
        this.failure = "Face model download failed. Check your connection.";
        throw error;
      }
      if (reason.includes("too long")) {
        this.failure = "Face tracking timed out.";
        throw error;
      }
      // This engine runs synchronously. Limit it to 15 Hz so mobile
      // browsers can still draw the preview and handle controls.
      let timer: number | undefined;
      const loading = import("./browser-tracker").then((m) =>
        m.openBrowserTracker(),
      );
      try {
        const model = await Promise.race([
          loading,
          new Promise<never>((_, reject) => {
            this.cancelStartup = () => reject(Error("Canceled"));
            timer = window.setTimeout(() => reject(Error("Timed out")), 20000);
          }),
        ]);
        if (this.stopped || this.startup !== request) {
          model.close();
          return;
        }
        this.local = model;
        this.ready = true;
      } catch (e) {
        void loading.then(
          (model) => model.close(),
          () => {},
        );
        if (this.stopped || this.startup !== request) return;
        this.failure = String(e).includes("Timed out")
          ? "Face tracking timed out."
          : "This browser couldn’t start face tracking.";
        throw e;
      } finally {
        window.clearTimeout(timer);
        if (this.startup === request) this.cancelStartup = undefined;
      }
    }
  }
  private async startWorker() {
    this.worker = new Worker(new URL("./face-worker.ts", import.meta.url), {
      type: "module",
    });
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () =>
          reject(
            Error(
              "Face tracking took too long to start. Try Display only mode.",
            ),
          ),
        30000,
      );
      this.cancelStartup = () => {
        clearTimeout(timeout);
        reject(Error("Canceled"));
      };
      this.worker!.onerror = (e) => {
        clearTimeout(timeout);
        reject(Error(e.message || "Face tracking unavailable."));
      };
      this.worker!.onmessage = (e) => {
        if (e.data.type === "ready") {
          this.cancelStartup = undefined;
          this.ready = true;
          clearTimeout(timeout);
          resolve();
        } else if (e.data.type === "faces") {
          this.busy = false;
          if (this.inFlightGeneration !== this.generation) return;
          this.accept(e.data.faces, e.data.time, e.data.aspect);
        } else if (e.data.type === "error") {
          this.busy = false;
          clearTimeout(timeout);
          if (!this.ready) reject(Error(e.data.message));
        }
      };
      this.worker!.postMessage({ type: "init", base: location.origin });
    });
  }
  // Interpolate landmarks at the selected camera timestamp, never at UI arrival.
  poseAt(at: number) {
    const prev = this.poses.sample(at),
      next = this.poses.next(at);
    if (!prev || !next || next.at - prev.at > 200) return prev?.value;
    const t = (at - prev.at) / (next.at - prev.at);
    return blendPose(prev.value, next.value, t, t, t, at);
  }
  async detect(video: HTMLVideoElement, now: number, lightPreview = false) {
    if (
      !this.ready ||
      this.busy ||
      now <= this.last ||
      video.readyState < 2 ||
      this.stopped
    )
      return;
    if (this.local) {
      if (now - this.last < 1000 / 15 - 1) return;
      this.last = now;
      try {
        this.accept(
          this.local.detect(video, now),
          now,
          video.videoWidth / video.videoHeight,
        );
      } catch {
        /* A camera transition may temporarily have no usable pixels. */
      }
      return;
    }
    const worker = this.worker;
    this.inFlightGeneration = this.generation;
    this.last = now;
    this.busy = true;
    try {
      // Tracking does not need to transport the full 4K frame to the worker.
      const scale = Math.min(
        1,
        (lightPreview && this.anchor.pose && now - this.anchor.pose.seenAt < 200
          ? 960
          : 1280) / Math.max(video.videoWidth, video.videoHeight),
      );
      // A camera that came out sideways once always will: go upright directly.
      let bitmap = this.sideways
        ? await this.upright(video, scale)
        : scale === 1
          ? await createImageBitmap(video)
          : await createImageBitmap(video, {
              resizeWidth: Math.round(video.videoWidth * scale),
              resizeHeight: Math.round(video.videoHeight * scale),
              resizeQuality: "low",
            }).catch(() => createImageBitmap(video));
      // Safari may return the raw sensor frame, turned on its side, where no
      // face can be found; draw it upright through a canvas instead.
      if (
        bitmap.width > bitmap.height !==
        video.videoWidth > video.videoHeight
      ) {
        bitmap.close();
        this.sideways = true;
        bitmap = await this.upright(video, scale);
      }
      if (this.stopped || worker !== this.worker) {
        bitmap.close();
        return;
      }
      worker!.postMessage({ type: "frame", bitmap, time: now }, [bitmap]);
    } catch {
      if (worker === this.worker) this.busy = false;
    }
  }
  private canvas?: HTMLCanvasElement;
  private sideways = false;
  private upright(video: HTMLVideoElement, scale: number) {
    const canvas = (this.canvas ??= document.createElement("canvas"));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas
      .getContext("2d")!
      .drawImage(video, 0, 0, canvas.width, canvas.height);
    return createImageBitmap(canvas);
  }
  close() {
    this.stopped = true;
    this.startup++;
    this.cancelStartup?.();
    this.cancelStartup = undefined;
    this.local?.close();
    this.local = undefined;
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.busy = false;
    this.reset();
  }
}
