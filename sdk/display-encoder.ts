import { WebpEncoder } from "./webp.js";
import { captureCanvas } from "./jpeg.js";
import { MAX_FRAME_BYTES, timestamp } from "./protocol.js";
import {
  AVC,
  VP8,
  WEBP,
  HEADER,
  codecName,
  type Codec,
  type VideoSample,
} from "./video-packet.js";

// Only one capture is active at a time. Never feed an encoder a queue of
// stale canvases. Encoder output must arrive promptly, even for static UIs.
export class DisplayEncoder {
  private webp?: WebpEncoder;
  private failed = 0;
  private encoder?: VideoEncoder;
  private config = "";
  private keyAt = -Infinity;
  private resolve?: (chunk: EncodedVideoChunk | null) => void;
  private quality = 1;
  private changedAt = -Infinity;
  private lastPressure = -Infinity;
  private strikes = 0;

  private reset() {
    this.resolve?.(null);
    this.resolve = undefined;
    if (this.encoder && this.encoder.state !== "closed") this.encoder.close();
    this.encoder = undefined;
    this.config = "";
  }
  close() {
    this.webp = undefined;
    this.failed = AVC | VP8 | WEBP;
    this.reset();
  }

  private async encode(
    canvas: HTMLCanvasElement,
    codec: Codec,
    force: boolean,
    recording: boolean,
  ) {
    const { width, height } = canvas;
    // High uses these exact pixels later. Preserve detail even when the
    // preview falls behind. Reconfiguration produces a new key frame.
    const bitrate = recording
      ? Math.max(1_000_000, width * height * 12)
      : Math.round(
          Math.min(2_000_000, Math.max(450_000, width * height * 4.5)) *
            this.quality,
        );
    const config = [codec, width, height, bitrate].join("/");
    if (config !== this.config || this.encoder?.state !== "configured") {
      this.reset();
      const encoder: VideoEncoder = new VideoEncoder({
        output: (chunk) => {
          if (encoder === this.encoder) this.resolve?.(chunk);
        },
        error: () => {
          if (encoder === this.encoder) this.resolve?.(null);
        },
      });
      this.encoder = encoder;
      encoder.configure({
        codec: codecName(codec),
        width,
        height,
        bitrate,
        latencyMode: "realtime",
        ...(codec === AVC ? { avc: { format: "annexb" as const } } : {}),
      });
      this.config = config;
      force = true;
    }
    const now = performance.now();
    const frame = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = new Promise<EncodedVideoChunk | null>((resolve) => {
        this.resolve = resolve;
        timer = setTimeout(() => resolve(null), 600);
      });
      const keyFrame = force || now - this.keyAt >= 1000;
      this.encoder.encode(frame, { keyFrame });
      const chunk = await result;
      if (
        !chunk ||
        (keyFrame && chunk.type !== "key") ||
        chunk.byteLength + HEADER > MAX_FRAME_BYTES
      )
        throw Error("No usable display frame");
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      if (chunk.type === "key") this.keyAt = now;
      return { bytes, key: chunk.type === "key" };
    } finally {
      clearTimeout(timer);
      this.resolve = undefined;
      frame.close();
    }
  }

  async capture(
    canvas: HTMLCanvasElement,
    capturedAt: number,
    force: boolean,
    binary: boolean,
    codecs: number,
    continuous: boolean,
    pressure: number,
    recording = false,
  ) {
    const { width, height } = canvas;
    if (width < 1 || height < 1 || width > 1024 || height > 1024)
      throw Error("Use a display canvas up to 1024 pixels per side");
    const now = performance.now();
    if (pressure > this.lastPressure) {
      this.strikes = pressure - this.lastPressure < 700 ? this.strikes + 1 : 1;
      this.lastPressure = pressure;
    }
    if (
      this.strikes >= 3 &&
      now - pressure < 700 &&
      now - this.changedAt > 1500
    ) {
      this.quality = Math.max(0.35, this.quality * 0.75);
      this.strikes = 0;
      this.changedAt = now;
    } else if (
      this.quality < 1 &&
      now - this.changedAt > 5000 &&
      now - pressure > 5000
    ) {
      this.quality = Math.min(1, this.quality + 0.1);
      this.changedAt = now;
    }
    const common = { width, height, capturedAt, continuous };
    if (
      binary &&
      typeof VideoEncoder !== "undefined" &&
      typeof VideoFrame !== "undefined"
    ) {
      for (const codec of [AVC, VP8] as const) {
        if (!(codecs & codec) || this.failed & codec) continue;
        if (codec === AVC && (width | height) & 1) continue;
        try {
          const encoded = await this.encode(canvas, codec, force, recording);
          this.webp = undefined;
          return { ...common, codec, ...encoded } satisfies VideoSample;
        } catch {
          this.failed |= codec;
          this.reset();
        }
      }
    }
    if (this.encoder) this.reset();
    if (binary && codecs & WEBP && !(this.failed & WEBP)) {
      try {
        this.webp ??= new WebpEncoder();
        const encoded = await this.webp.encode(
          canvas,
          force,
          this.quality,
          recording,
        );
        if (encoded.bytes.length + HEADER <= MAX_FRAME_BYTES)
          return { ...common, codec: WEBP, ...encoded } satisfies VideoSample;
      } catch {
        /* Continue with JPEG. */
      }
      this.failed |= WEBP;
    }
    this.webp = undefined;
    return captureCanvas(canvas, capturedAt, recording ? 0.95 : 0.88, binary);
  }
}

/** Attach to the application's final, readable canvas. A timestamp supplier
 * can suppress unchanged frames. Mark continuous only for ongoing animation. */
export function canvasAdapter(
  canvas: HTMLCanvasElement,
  options: {
    capturedAt?: () => number;
    continuous?: boolean;
    jpegOnly?: boolean;
  } = {},
) {
  const encoder = new DisplayEncoder();
  let last = -Infinity;
  return {
    async capture(
      force: boolean,
      binary: boolean,
      _view: boolean,
      codecs = 0,
      pressure = -Infinity,
      recording = false,
    ) {
      const at = options.capturedAt?.() ?? timestamp();
      if (!force && at === last) return null;
      last = at;
      return encoder.capture(
        canvas,
        at,
        force,
        binary,
        options.jpegOnly ? 0 : codecs,
        !!options.continuous,
        pressure,
        recording,
      );
    },
    close() {
      encoder.close();
    },
  };
}
