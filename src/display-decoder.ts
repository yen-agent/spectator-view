import { surface } from "./surface";
import {
  AVC,
  VP8,
  WEBP,
  codecName,
  type VideoSample,
} from "../sdk/video-packet";

export async function videoCapabilities() {
  let mask = typeof createImageBitmap === "function" ? WEBP : 0;
  if (
    typeof VideoDecoder === "undefined" ||
    typeof EncodedVideoChunk === "undefined"
  )
    return mask;
  await Promise.all(
    ([AVC, VP8] as const).map(async (codec) => {
      try {
        if (
          (
            await VideoDecoder.isConfigSupported({
              codec: codecName(codec),
              optimizeForLatency: true,
            })
          ).supported
        )
          mask |= codec;
      } catch {
        /* Image-only Studio. */
      }
    }),
  );
  return mask;
}

export class MissingReference extends Error {}

// Decode in send order. A lost delta invalidates the chain through the next
// key frame. Never draw a partial image or replay cached video on reconnect.
export class DisplayDecoder {
  private decoder?: VideoDecoder;
  private base?: HTMLCanvasElement;
  private config = "";
  private previous = -1;
  private resolve?: (frame: VideoFrame | null) => void;

  reset() {
    this.resolve?.(null);
    this.resolve = undefined;
    if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
    this.decoder = undefined;
    this.previous = -1;
    this.base = undefined;
    this.config = "";
  }

  private async decodeVideo(seq: number, sample: VideoSample) {
    const { width, height, codec, key, bytes } = sample;
    const config = [codec, width, height].join("/");
    if (!key && (this.previous !== seq - 1 || this.config !== config))
      throw new MissingReference();
    if (this.config !== config || this.decoder?.state !== "configured") {
      this.reset();
      if (!key) throw new MissingReference();
      const decoder: VideoDecoder = new VideoDecoder({
        error: () => {
          if (this.decoder === decoder) this.resolve?.(null);
        },
        output: (frame) => {
          if (decoder !== this.decoder || !this.resolve) frame.close();
          else this.resolve(frame);
        },
      });
      this.decoder = decoder;
      decoder.configure({
        codec: codecName(codec),
        codedWidth: width,
        codedHeight: height,
        optimizeForLatency: true,
      });
      this.config = config;
    }
    const chunk = new EncodedVideoChunk({
      type: key ? "key" : "delta",
      timestamp: Math.round(sample.capturedAt * 1000),
      data: bytes,
    });
    let timer: number | undefined;
    try {
      const result = new Promise<VideoFrame | null>((resolve) => {
        this.resolve = resolve;
        timer = self.setTimeout(() => resolve(null), 650);
      });
      this.decoder.decode(chunk);
      const frame = await result;
      if (!frame) throw Error("Display decoder stalled");
      this.previous = seq;
      return frame;
    } finally {
      clearTimeout(timer);
      this.resolve = undefined;
    }
  }

  async draw(seq: number, sample: VideoSample, present: () => boolean) {
    const { width, height } = sample;
    const webp = sample.codec === WEBP;
    if (
      webp &&
      !sample.key &&
      (this.previous !== seq - 1 ||
        this.base?.width !== width ||
        this.base.height !== height)
    )
      throw new MissingReference();
    const image = webp
      ? await createImageBitmap(
          new Blob([sample.bytes], { type: "image/webp" }),
        )
      : await this.decodeVideo(seq, sample);
    try {
      const w = "displayWidth" in image ? image.displayWidth : image.width;
      const h = "displayHeight" in image ? image.displayHeight : image.height;
      if (w !== width || h !== height) throw Error("Wrong display dimensions");
      if (!webp && !present()) return;
      const canvas = surface();
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      if (webp && !sample.key) ctx.drawImage(this.base!, 0, 0);
      ctx.drawImage(image, 0, 0);
      if (webp) {
        this.base = canvas;
        this.previous = seq;
        if (!present()) return;
      } else this.base = undefined;
      return canvas;
    } finally {
      image.close();
    }
  }
}
