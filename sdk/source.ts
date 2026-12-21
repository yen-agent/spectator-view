import { defaultFps, PaintClock } from "./cadence.js";
import { packVideo, type VideoSample } from "./video-packet.js";
import { RecoveryBuffer } from "./recovery.js";
import { validRecoveryId } from "./recovery-wire.js";
import { FrameWindow } from "./window.js";
import {
  bytes64,
  timestamp,
  MAX_FRAME_BYTES,
  type Session,
  packJpeg,
  type CaptureFrame,
  type Platform,
} from "./protocol.js";
export type Timers = Pick<typeof globalThis, "setTimeout" | "clearTimeout">;
export type RecorderOptions = {
  apiUrl?: string;
  timers?: Timers;
  /** MRBD samples at 30 fps by default. */
  maxFps?: number;
  onStatus?: (message: string, pin?: string) => void;
};
type Adapter = {
  capture(
    force: boolean,
    binary: boolean,
    viewV1: boolean,
    codecs: number,
    pressure: number,
    recording?: boolean,
  ): Promise<CaptureFrame | VideoSample | null>;
  close(): void;
};
export class SpectatorSource {
  session: Session | null = null;
  private socket?: WebSocket;
  private adapter?: Adapter;
  protected closed = false;
  private ready = false;
  private paired = false;
  private force = true;
  private pending: FrameWindow;
  private recovery = new RecoveryBuffer();
  private flushTimer?: ReturnType<typeof setTimeout>;
  private archiveWaiting = false;
  private static readonly relayBudget = 48;
  private resetRecovery() {
    this.archiveWaiting = false;
    this.timers.clearTimeout(this.flushTimer);
    this.recovery.clear();
  }
  private async flushRecovery() {
    const id = this.recovery.id;
    const ws = this.socket;
    if (!this.recovery.flushing || !this.paired || ws?.readyState !== 1) return;
    await this.recovery.pump(
      (packet) => {
        // If live traffic used the last socket slot, let this packet go
        // first on the next opportunity. Neither stream can starve the other.
        const sent =
          ws.bufferedAmount < 16384 && this.send({ type: "archive" }, packet);
        this.archiveWaiting = !sent;
        return sent;
      },
      (id) =>
        this.send({
          type: "recovery",
          id,
          state: "done",
          limited: this.recovery.limited,
        }),
    );
    if (
      this.closed ||
      ws !== this.socket ||
      (this.recovery.id && id !== this.recovery.id)
    )
      return;
    if (this.recovery.flushing)
      this.flushTimer = this.timers.setTimeout(
        () => this.flushRecovery(),
        this.archiveWaiting ? 8 : 1000 / SpectatorSource.relayBudget,
      );
    else {
      this.archiveWaiting = false;
      this.invalidate();
    }
  }
  private binary = false;
  private rejectedCodecs = 0;
  private codecs = 0;
  private lastBytes = 0;
  private blockedSince?: number;
  private lastCongestion = -Infinity;
  private epoch = 0;
  private sequence = 0;
  private lastBeat = -Infinity;
  private samples: number[] = [];
  private lastCapture = -Infinity;
  private recentSends: number[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private retry?: ReturnType<typeof setTimeout>;
  private running = false;
  private audioEnabled = false;
  private timers: Timers;
  private url: string;
  private waiters = new Set<{
    resolve: () => void;
    reject: (error: Error) => void;
  }>();
  private cleanupAudio = new Set<() => void>();
  constructor(
    public readonly platform: Platform,
    protected options: RecorderOptions = {},
  ) {
    this.pending = new FrameWindow(
      options.maxFps && options.maxFps > 0 ? options.maxFps : defaultFps,
    );
    this.url = (
      options.apiUrl ?? "https://er-record-api.coob1113.workers.dev"
    ).replace(/\/$/, "");
    this.timers = options.timers ?? {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
  }
  attach(adapter: Adapter) {
    this.adapter?.close();
    this.adapter = adapter;
    this.invalidate();
  }
  protected invalidate() {
    this.force = true;
    this.schedule();
  }
  private paintClock = new PaintClock();
  private previewClock = new PaintClock(15);
  private lightPreview = false;
  private nextPaint?: number;
  private cancelSchedule() {
    this.timers.clearTimeout(this.timer);
    if (this.nextPaint !== undefined) cancelAnimationFrame(this.nextPaint);
    this.nextPaint = undefined;
  }
  private schedule() {
    if (this.running || this.closed || this.socket?.readyState !== 1) return;
    this.timers.clearTimeout(this.timer);
    const active =
      this.ready &&
      this.paired &&
      this.adapter &&
      (!this.pending.full || this.recovery.collecting) &&
      (this.force || this.platform === "mrbd");
    // Pace default capture before rasterizing or encoding. Leave explicit
    // adapter timing and event-driven G2 updates on their existing timers.
    if (
      active &&
      this.platform === "mrbd" &&
      !this.options.maxFps &&
      typeof requestAnimationFrame === "function"
    ) {
      if (this.nextPaint === undefined)
        this.nextPaint = requestAnimationFrame((now) => {
          this.nextPaint = undefined;
          const clock =
            this.lightPreview && !this.recovery.collecting
              ? this.previewClock
              : this.paintClock;
          if (clock.ready(now) || this.force) void this.tick();
          else this.schedule();
        });
      return;
    }
    this.cancelSchedule();
    const delay = active
      ? Math.max(
          0,
          this.lastCapture + 1000 / this.pending.fps - performance.now(),
        )
      : 200;
    this.timer = this.timers.setTimeout(() => void this.tick(), delay);
  }
  async create() {
    if (this.closed || this.session)
      throw Error("Create a fresh plugin for a new take.");
    const ctl = new AbortController(),
      timeout = this.timers.setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetch(
        this.url + "/api/sessions?platform=" + this.platform,
        { method: "POST", signal: ctl.signal },
      );
      const d = await r.json();
      if (!r.ok || this.closed) throw Error(d.message ?? "Pairing cancelled");
      this.session = d;
      this.options.onStatus?.("Waiting for Studio", d.pin);
      if (this.platform === "mrbd")
        document.addEventListener("visibilitychange", this.visibility);
      this.connect();
      return this.session!;
    } finally {
      this.timers.clearTimeout(timeout);
    }
  }
  waitUntilReady(signal?: AbortSignal) {
    if (this.closed || signal?.aborted)
      return Promise.reject(Error("Pairing cancelled"));
    if (this.ready) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const done = () => {
        this.waiters.delete(waiter);
        signal?.removeEventListener("abort", cancel);
      };
      const cancel = () => {
        done();
        reject(Error("Pairing cancelled"));
      };
      const waiter = {
        resolve: () => {
          done();
          resolve();
        },
        reject: (err: Error) => {
          done();
          reject(err);
        },
      };
      this.waiters.add(waiter);
      signal?.addEventListener("abort", cancel, { once: true });
    });
  }
  private visibility = () => {
    if (document.hidden) this.socket?.close();
    else if (!this.socket || this.socket.readyState >= 2) this.connect();
  };
  private connect() {
    const s = this.session;
    if (!s || this.closed || (this.platform === "mrbd" && document.hidden))
      return;
    this.timers.clearTimeout(this.retry);
    const u = new URL(this.url + "/api/sessions/" + s.pin + "/socket");
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
    u.searchParams.set("id", s.id);
    const ws = (this.socket = new WebSocket(u, [
      "spectator.v1",
      "source." + s.token,
    ]));
    ws.onopen = () => {
      this.pending.reset();
      this.blockedSince = undefined;
      this.lastCongestion = -Infinity;
      this.recentSends = [];
      this.binary = false;
      this.codecs = 0;
      this.paired = false;
      this.ready = false;
      this.epoch++;
      this.invalidate();
    };
    ws.onmessage = (e) => {
      if (ws !== this.socket || this.closed) return;
      const t1 = timestamp();
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      switch (m.type) {
        case "probe":
          this.send({ type: "clock", t0: m.t0, t1, t2: timestamp() });
          break;
        case "ready":
          this.binary = this.platform === "mrbd" && m.binaryJpeg === true;
          this.codecs = this.binary ? m.codecs & 7 & ~this.rejectedCodecs : 0;
          this.epoch++;
          this.lightPreview = m.lightPreview === true;
          this.audioEnabled = m.audio === true;
          this.ready = true;
          this.paired = true;
          for (const w of this.waiters) w.resolve();
          this.options.onStatus?.("Studio connected");
          this.invalidate();
          break;
        case "audioEnabled":
          this.lightPreview = m.lightPreview === true;
          this.audioEnabled = m.audio === true;
          break;
        case "peer":
          this.epoch++;
          this.paired = !!m.viewer;
          if (!this.paired) this.resetRecovery();
          this.pending.reset();
          if (this.paired) this.invalidate();
          else if (this.ready) this.options.onStatus?.("Studio disconnected");
          break;
        case "resync":
          if (this.binary && validRecoveryId(m.recovery?.id)) {
            const { id, action } = m.recovery;
            if (action === "start") {
              this.resetRecovery();
              this.recovery.start(id);
              this.send({ type: "recovery", id, state: "armed" });
            } else if (
              id === this.recovery.id &&
              action === "flush" &&
              !this.recovery.flushing
            ) {
              this.recovery.flush();
              this.flushRecovery();
              return;
            } else if (id === this.recovery.id && action === "cancel")
              this.resetRecovery();
          }
          if (m.disableCodec && this.codecs & m.disableCodec) {
            this.rejectedCodecs |= m.disableCodec;
            this.codecs &= ~m.disableCodec;
            this.epoch++;
            this.pending.reset();
          }
          this.invalidate();
          break;
        case "ack":
          this.pending.ack(m.seq, performance.now());
          this.schedule();
          break;
      }
    };
    ws.onclose = (e) => {
      if (this.closed || ws !== this.socket) return;
      this.cancelSchedule();
      this.paired = false;
      this.resetRecovery();
      if ([4000, 4001, 1008, 1009].includes(e.code)) {
        this.options.onStatus?.("Session ended");
        this.close();
        return;
      }
      this.options.onStatus?.("Reconnecting", this.ready ? undefined : s.pin);
      this.retry = this.timers.setTimeout(() => this.connect(), 1200);
    };
  }
  private send(
    value: { type: string; [key: string]: unknown },
    packet?: ArrayBuffer,
  ) {
    if (
      this.socket?.readyState !== 1 ||
      this.socket.bufferedAmount >= MAX_FRAME_BYTES
    )
      return false;
    // Leave room under the relay's 55 messages/s limit for clock and
    // heartbeat traffic, even with app audio. Coalesce UI under pressure.
    const now = performance.now();
    while (this.recentSends.length && this.recentSends[0] <= now - 1000)
      this.recentSends.shift();
    if (
      ((value.type === "frame" || value.type === "archive") &&
        this.recentSends.length >= SpectatorSource.relayBudget) ||
      (this.recentSends.length >= 52 &&
        (value.type === "cue" || value.type === "audio"))
    )
      return false;
    const data = packet ?? JSON.stringify(value);
    const size =
      typeof data === "string"
        ? new TextEncoder().encode(data).length
        : data.byteLength;
    if (size > MAX_FRAME_BYTES) {
      this.options.onStatus?.("Display frame too large");
      return false;
    }
    this.socket.send(data);
    if (value.type === "frame") this.lastBytes = size;
    this.recentSends.push(now);
    return true;
  }
  private async tick() {
    if (this.running || this.closed || this.socket?.readyState !== 1) return;
    const ws = this.socket,
      now = performance.now();
    this.running = true;
    try {
      const reporting = this.platform === "mrbd" && this.paired && this.ready;
      if (now - this.lastBeat > (reporting ? 1000 : 5000)) {
        this.samples = this.samples.filter((at) => now - at < 1000);
        this.send(
          reporting
            ? {
                type: "heartbeat",
                samples: this.samples.length,
                buffered: this.recovery.count,
                limited: this.recovery.limited,
              }
            : { type: "heartbeat" },
        );
        this.lastBeat = now;
      }
      if (this.pending.stalled(now)) {
        this.pending.reset();
        this.force = true;
      }
      if (
        !this.paired ||
        !this.ready ||
        !this.adapter ||
        (this.pending.full && !this.recovery.collecting) ||
        (!this.force && this.platform === "g2")
      )
        return;
      const congested =
        this.platform === "mrbd" &&
        ws.bufferedAmount >= Math.max(16384, this.lastBytes);
      if (congested) {
        this.blockedSince ??= now;
        this.lastCongestion = now;
        if (now - this.blockedSince > 150) this.pending.pressure(now);
        if (!this.recovery.collecting) {
          this.lastCapture = now - 1000 / this.pending.fps + 8;
          return;
        }
      } else this.blockedSince = undefined;
      const busy =
        this.recentSends.length >= SpectatorSource.relayBudget &&
        now - this.recentSends[0] < 1000;
      if (this.archiveWaiting || (busy && !this.recovery.collecting)) {
        this.lastCapture = now;
        return;
      }
      // The first live sample after an omitted delta must be a keyframe.
      const retain =
        this.recovery.collecting && (congested || this.pending.full || busy);
      const take = this.recovery.id;
      const force = this.force || (!retain && this.recovery.needsKey),
        epoch = this.epoch;
      this.force = false;
      this.lastCapture = now;
      const scene = await this.adapter.capture(
        force,
        this.binary,
        false,
        this.codecs,
        Math.max(this.pending.lastPressure, this.lastCongestion),
        this.recovery.collecting,
      );
      if (
        !scene ||
        ws !== this.socket ||
        epoch !== this.epoch ||
        !this.paired ||
        this.closed
      )
        return;
      if (this.platform === "mrbd") this.samples.push(performance.now());
      const seq = ++this.sequence;
      const packet =
        "codec" in scene
          ? packVideo(seq, scene)
          : this.binary && "image" in scene
            ? packJpeg(seq, scene)
            : undefined;
      const payload =
        !packet && "image" in scene && typeof scene.image !== "string"
          ? {
              ...scene,
              image: "data:image/jpeg;base64," + bytes64(scene.image),
            }
          : scene;
      // Congestion may change while the encoder is working. Also retain a
      // packet rejected by send() so the offline decoder has every delta.
      if (
        !retain &&
        this.send({ type: "frame", seq, scene: payload }, packet)
      ) {
        this.pending.mark(seq, performance.now());
        this.recovery.needsKey = false;
      } else if (
        packet &&
        take === this.recovery.id &&
        this.recovery.collecting &&
        packet.byteLength + 8 <= MAX_FRAME_BYTES
      ) {
        await this.recovery.retain(packet);
      } else this.force = true;
    } catch {
      this.force = true;
      this.options.onStatus?.("Capture interrupted");
    } finally {
      this.running = false;
      this.schedule();
    }
  }
  /** Opt-in tap on an app-owned Web Audio bus. Never requests a microphone. */
  attachAudio(bus: AudioNode) {
    const ctx = bus.context as AudioContext;
    const tap = ctx.createScriptProcessor(4096, 1, 1);
    tap.onaudioprocess = (e) => {
      if (!this.audioEnabled || !this.ready || !this.paired || this.closed)
        return;
      const samples = e.inputBuffer.getChannelData(0);
      const pcm = new Int16Array(samples.length);
      for (let i = 0; i < pcm.length; i++)
        pcm[i] = Math.round(32767 * Math.max(-1, Math.min(1, samples[i])));
      this.send({
        type: "audio",
        at: timestamp() - e.inputBuffer.duration * 1000,
        rate: ctx.sampleRate,
        data: bytes64(new Uint8Array(pcm.buffer)),
      });
    };
    bus.connect(tap);
    tap.connect(ctx.destination);
    const stop = () => {
      tap.onaudioprocess = null;
      bus.disconnect(tap);
      tap.disconnect();
      this.cleanupAudio.delete(stop);
    };
    this.cleanupAudio.add(stop);
    return stop;
  }
  cue(sound: "select" | "success" | "error") {
    if (this.audioEnabled && this.ready && this.paired)
      this.send({ type: "cue", sound, at: timestamp() });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.resetRecovery();
    if (this.platform === "mrbd")
      document.removeEventListener("visibilitychange", this.visibility);
    this.cancelSchedule();
    this.timers.clearTimeout(this.retry);
    for (const w of this.waiters) w.reject(Error("Session ended"));
    for (const stop of this.cleanupAudio) stop();
    this.adapter?.close();
    if (this.socket?.readyState === 1) this.send({ type: "end" });
    this.socket?.close();
  }
}
