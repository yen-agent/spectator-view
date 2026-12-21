import { relayOrigin } from "./endpoints";
import { Recovery } from "./recovery";
import { recoveryId } from "../sdk/recovery-wire";
import {
  DisplayDecoder,
  MissingReference,
  videoCapabilities,
} from "./display-decoder";
import { AVC, VP8, unpackVideo, type VideoSample } from "../sdk/video-packet";
import { ClockSync, type Sound } from "./sync";
import {
  timestamp,
  validScene,
  isRaster,
  unpackJpeg,
  type CaptureFrame,
  type Session,
} from "../sdk/protocol";
type Still = Exclude<CaptureFrame, { view: number }>;
type Update = { seq: number; scene: Still | VideoSample };
export class Receiver {
  session: Session | null = null;
  socket: WebSocket | null = null;
  status = "Disconnected";
  source = false;
  private generation = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private lastHeartbeat = 0;
  // Only monitor continuous sources. A static app can go minutes without a change.
  private lastViewAt?: number;
  private lastResync = -Infinity;
  private lastGap = 0;
  get gapInfo() {
    if (this.lastViewAt === undefined) return "";
    const silence = performance.now() - this.lastViewAt;
    if (silence > 1500)
      return " · No frames for " + (silence / 1000).toFixed(1) + " s";
    return this.lastGap
      ? " · Last gap " + (this.lastGap / 1000).toFixed(1) + " s"
      : "";
  }
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private started = false;
  private audio = false;
  private lightPreview = false;
  readonly legacy =
    new URLSearchParams(location.search).get("legacy") === "mrbd";
  readonly sync = new ClockSync();
  private probes = new Set<number>();
  private lastProbe = 0;
  private decoding = false;
  private newest = -1;
  private presentedThisRefresh = false;
  transport = "Waiting";
  private queue: Update[] = [];
  private arrivals: number[] = [];
  private stats?: { at: number; samples: number; buffered: number };
  private recovered = 0;
  private recoveryLimited = false;
  capturePacket?: (
    data: ArrayBuffer,
    seq: number,
    key: boolean,
    at: number,
  ) => void;

  get deliveryInfo() {
    if (this.platform !== "mrbd") return "";
    const now = performance.now();
    const fps = this.arrivals.filter((t) => t > now - 1000).length;
    const stats =
      this.stats && now - this.stats.at < 3000 ? this.stats : undefined;
    return (
      (stats ? " · Captured " + stats.samples + " fps" : "") +
      " · Received " +
      fps +
      " fps" +
      (stats?.buffered ? " · " + stats.buffered + " buffered" : "") +
      (this.recovered ? " · " + this.recovered + " recovered" : "") +
      (this.recoveryLimited ? " · Recovery limit reached" : "")
    );
  }
  private recovery?: Recovery;
  releaseRecovery(handle: Recovery) {
    if (this.recovery === handle) {
      this.recovered = handle.count;
      this.recoveryLimited ||= handle.limited;
      this.recovery = undefined;
    }
  }
  beginRecovery(key: string, start: number) {
    this.recovery?.cancel();
    this.recovered = 0;
    this.recoveryLimited = false;
    if (
      this.platform === "mrbd" &&
      !this.legacy &&
      this.socket?.readyState === 1
    )
      return (this.recovery = new Recovery(
        this.socket,
        key,
        start,
        this.sync.best?.offset ?? 0,
      ));
    return undefined;
  }
  private video = new DisplayDecoder();
  private codecs = 0;
  private rejected = 0;
  private lastKeyRequest = -Infinity;
  platform = "g2";
  sound?: (m: Sound, localTime: number) => void;
  readonly api = this.legacy
    ? "https://record-mrbd-api.coob1113.workers.dev"
    : relayOrigin;
  constructor(
    private frame: (
      scene: Still | { canvas: HTMLCanvasElement; capturedAt: number },
      at: number,
      present: () => boolean,
    ) => Promise<void>,
    private changed: () => void,
    private lost: () => void,
  ) {}
  async join(pin: string) {
    if (!/^\d{4}$/.test(pin))
      throw Error("Enter the four-digit PIN shown on the glasses.");
    const r = await fetch(`${this.api}/api/sessions/${pin}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const d = await r.json();
    if (!r.ok) throw Error(d.message ?? "Could not connect.");
    this.session = d;
    this.platform = this.legacy ? "mrbd" : (d.platform ?? "g2");
    this.sync.clear();
    this.probes.clear();
    this.stopped = false;
    this.rejected = 0;
    this.codecs =
      this.platform === "mrbd" && !this.legacy ? await videoCapabilities() : 0;
    await this.connect();
  }
  private async connect() {
    if (!this.session) return;
    const generation = ++this.generation;
    this.status = "Connecting";
    this.changed();
    const url = new URL(`${this.api}/api/sessions/${this.session.pin}/socket`);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("id", this.session.id);
    const ws = new WebSocket(url, [
      this.legacy ? "mrbd-record.v1" : "spectator.v1",
      `viewer.${this.session.token}`,
    ]);
    this.socket = ws;
    ws.binaryType = "arraybuffer";
    this.queue = [];
    this.video.reset();
    this.newest = -1;
    this.lastResync = -Infinity;
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        ws.close();
        reject(Error("Connection timed out."));
      }, 10000);
      ws.onopen = () => {
        clearTimeout(timeout);
        if (generation !== this.generation) return;
        this.status = "Connected";
        this.lastHeartbeat = Date.now();
        this.changed();
        resolve();
        this.watchdog = setInterval(() => {
          if (
            this.source &&
            !this.legacy &&
            performance.now() - this.lastProbe > 10000
          )
            this.probe();
          const now = performance.now();
          if (
            this.started &&
            this.lastViewAt !== undefined &&
            now - this.lastViewAt > 1500 &&
            now - this.lastResync >= 2000 &&
            ws.readyState === 1
          ) {
            this.lastResync = now;
            ws.send(JSON.stringify({ type: "resync" }));
            if (this.source) {
              this.status = "Waiting for display";
              this.changed();
            }
          }
          if (this.source && Date.now() - this.lastHeartbeat > 15000) {
            this.source = false;
            this.recovery?.cancel();
            this.status = "Glasses paused";
            this.lost();
            this.changed();
          }
        }, 500);
      };
      ws.onmessage = (e) => {
        if (generation !== this.generation || e.data === "pong") return;
        let m: any;
        const binary = e.data instanceof ArrayBuffer;
        if (binary) {
          if (this.platform !== "mrbd" || this.legacy) return;
          const id = recoveryId(e.data);
          if (id) {
            this.recovery?.receive(id, e.data.slice(8));
            return;
          }
          m = unpackJpeg(e.data) ?? unpackVideo(e.data);
          if (!m) return;
        } else {
          try {
            m = JSON.parse(e.data);
          } catch {
            return;
          }
          if (!m || typeof m !== "object") return;
        }
        if (m.type === "recovery") {
          this.recovery?.status(m.id, m.state, m.limited === true);
          return;
        }
        if (m.type === "clock" && this.probes.delete(m.t0))
          this.sync.add(m.t0, m.t1, m.t2, timestamp());
        if ((m.type === "audio" || m.type === "cue") && this.started)
          this.sound?.(m, this.sync.localTime(m.at, timestamp()));
        if (m.type === "frame") {
          if (this.legacy && m.scene && typeof m.scene === "object")
            m.scene.capturedAt = timestamp();
          if (
            !binary &&
            (!(this.platform === "mrbd"
              ? isRaster(m.scene)
              : validScene(m.scene)) ||
              "codec" in m.scene ||
              "canvas" in m.scene)
          )
            return;
          if (!this.legacy) {
            if (!Number.isSafeInteger(m.seq) || m.seq <= this.newest) return;
            this.newest = m.seq;
          }
          const video: VideoSample | undefined =
            binary && "codec" in m.scene ? m.scene : undefined;
          if (
            video &&
            (!(this.codecs & video.codec) || this.rejected & video.codec)
          ) {
            ws.send(JSON.stringify({ type: "ack", seq: m.seq }));
            return;
          }
          const continuous = video?.continuous;
          const now = performance.now();
          if (this.platform === "mrbd") {
            this.arrivals.push(now);
            while (this.arrivals[0] <= now - 1000) this.arrivals.shift();
            // Keep the original display packets independently of the live
            // decoder, which may coalesce bursts to stay responsive.
            if (binary && this.capturePacket)
              this.capturePacket(
                e.data,
                m.seq,
                video?.key ?? true,
                this.sync.localTime(m.scene.capturedAt, timestamp()),
              );
          }
          if (
            continuous &&
            this.lastViewAt !== undefined &&
            now - this.lastViewAt > 1500
          )
            this.lastGap = now - this.lastViewAt;
          this.lastViewAt = continuous ? now : undefined;
          this.transport = video
            ? video.codec === AVC
              ? "H.264"
              : video.codec === VP8
                ? "VP8"
                : "WebP"
            : binary
              ? "Binary JPEG"
              : this.platform === "mrbd"
                ? "Base64 JPEG"
                : "G2 scene";
          const resumed = !this.source || this.status !== "Connected";
          this.lastHeartbeat = Date.now();
          this.source = true;
          this.status = "Connected";
          // Keep the newest independent sample. Deltas must be decoded in
          // sequence, but never let playback fall a whole second behind.
          if (!video || video.key || this.queue.length >= 5)
            this.queue.length = 0;
          this.queue.push(m);
          if (!this.decoding) void this.drain(ws, generation);
          if (resumed) this.changed();
        }
        if (m.type === "heartbeat") {
          if (this.recovery && m.limited === true) this.recoveryLimited = true;
          if (Number.isInteger(m.samples) && Number.isInteger(m.buffered))
            this.stats = {
              at: performance.now(),
              samples: m.samples,
              buffered: m.buffered,
            };
          this.lastHeartbeat = Date.now();
          if (this.lastViewAt === undefined) {
            this.source = true;
            this.status = "Connected";
          }
        }
        if (m.type === "peer") {
          this.source = m.source;
          this.lastHeartbeat = Date.now();
          if (!m.source) {
            this.recovery?.cancel();
            this.status = "Glasses paused";
            this.lost();
          } else if (this.lastViewAt === undefined) this.status = "Connected";
          this.changed();
        }
        if (m.type === "ended") {
          clearInterval(this.watchdog);
          this.status = "Session ended";
          this.source = false;
          this.stopped = true;
          this.lost();
          this.changed();
        }
      };
      ws.onerror = () => {
        clearTimeout(timeout);
        reject(Error("Could not reach the recorder service."));
      };
      ws.onclose = (e) => {
        reject(Error("Recorder connection closed."));
        clearTimeout(timeout);
        if (generation !== this.generation || this.stopped) return;
        clearInterval(this.watchdog);
        this.recovery?.cancel();
        this.source = false;
        this.lost();
        this.status =
          e.code === 4001
            ? "Session ended"
            : e.code === 4000
              ? "Connected in another window"
              : "Reconnecting";
        this.changed();
        if (e.code !== 4001 && e.code !== 4000)
          this.retry = setTimeout(() => {
            void this.connect()
              .then(async () => {
                if (this.started) {
                  await this.calibrate();
                  this.ready();
                }
              })
              .catch(() => {});
          }, 1500);
      };
    });
  }
  private async drain(ws: WebSocket, generation: number) {
    this.decoding = true;
    try {
      while (this.queue.length && generation === this.generation) {
        const { seq, scene } = this.queue.shift()!;
        const at = this.sync.localTime(scene.capturedAt, timestamp());
        // Don't starve the preview if the decode queue never empties.
        // High has all original packets, including coalesced live updates.
        const present = () => {
          if (generation !== this.generation || ws !== this.socket)
            return false;
          if (this.presentedThisRefresh) return !this.queue.length;
          this.presentedThisRefresh = true;
          requestAnimationFrame(() => {
            this.presentedThisRefresh = false;
          });
          return true;
        };
        try {
          if ("codec" in scene) {
            const canvas = await this.video.draw(seq, scene, present);
            if (canvas)
              await this.frame(
                { canvas, capturedAt: scene.capturedAt },
                at,
                () => true,
              );
          } else await this.frame(scene, at, present);
        } catch (error) {
          if (generation !== this.generation) return;
          this.status = "Frame skipped";
          if ("codec" in scene && ws.readyState === 1) {
            this.video.reset();
            const broken = !(error instanceof MissingReference);
            if (broken) {
              this.rejected |= scene.codec;
              this.queue = this.queue.filter(
                ({ scene: s }) => !("codec" in s) || s.codec !== scene.codec,
              );
            }
            if (broken || performance.now() - this.lastKeyRequest > 500) {
              this.lastKeyRequest = performance.now();
              ws.send(
                JSON.stringify({
                  type: "resync",
                  disableCodec: broken ? scene.codec : undefined,
                }),
              );
            }
          }
        }
        if (generation !== this.generation) return;
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "ack", seq }));
        if ("ended" in scene && scene.ended) {
          this.status = "App ended";
          this.lost();
        }
      }
    } finally {
      this.decoding = false;
      if (this.queue.length && this.socket?.readyState === 1)
        void this.drain(this.socket, this.generation);
    }
  }
  private probe() {
    if (this.socket?.readyState !== 1 || this.legacy) return;
    const t0 = timestamp();
    this.lastProbe = performance.now();
    this.probes.add(t0);
    if (this.probes.size > 10) this.probes.delete([...this.probes][0]);
    this.socket.send(JSON.stringify({ type: "probe", t0 }));
  }
  async calibrate() {
    if (this.legacy) return;
    const generation = this.generation;
    for (let i = 0; i < 5 && generation === this.generation; i++) {
      this.probe();
      await new Promise((r) => setTimeout(r, 65));
    }
    for (
      let i = 0;
      i < 10 && !this.sync.best && generation === this.generation;
      i++
    )
      await new Promise((r) => setTimeout(r, 50));
  }
  async waitForSource() {
    const until = Date.now() + 10000;
    while (!this.source && Date.now() < until)
      await new Promise((r) => setTimeout(r, 80));
    if (!this.source)
      throw Error(
        "Glasses are not connected. Keep the glasses app open and try again.",
      );
  }
  configureStream(enabled: boolean, lightPreview: boolean) {
    this.lightPreview = lightPreview;
    this.audio = enabled;
    if (!this.legacy && this.socket?.readyState === 1 && this.started)
      this.socket.send(
        JSON.stringify({ type: "audioEnabled", audio: enabled, lightPreview }),
      );
  }
  ready() {
    this.started = true;
    this.socket?.send(
      JSON.stringify({
        type: "ready",
        audio: this.audio,
        lightPreview: this.lightPreview,
        codecs: this.codecs & ~this.rejected,
        binaryJpeg: this.platform === "mrbd" && !this.legacy,
      }),
    );
  }
  close() {
    this.recovery?.cancel();
    this.recovery = undefined;
    this.started = false;
    this.transport = "Waiting";
    this.arrivals = [];
    this.stats = undefined;
    this.recovered = 0;
    this.recoveryLimited = false;
    this.lastViewAt = undefined;
    this.lastGap = 0;
    this.queue = [];
    this.video.reset();
    this.sync.clear();
    this.probes.clear();
    this.stopped = true;
    ++this.generation;
    clearTimeout(this.retry);
    clearInterval(this.watchdog);
    if (this.socket?.readyState === 1)
      this.socket.send(JSON.stringify({ type: "end" }));
    this.socket?.close();
    this.socket = null;
    this.session = null;
    this.source = false;
    this.status = "Disconnected";
    this.changed();
  }
}
