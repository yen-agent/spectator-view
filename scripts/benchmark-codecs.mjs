// Run against the local demo with the dev server running. All samples stay
// in this browser. No pairing, camera, microphone or network relay is used.
import { chromium } from "playwright";
const browser = await chromium.launch(
  process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
  await page.goto(
    (process.env.BASE_URL || "http://localhost:5190") +
      "/demo.html?platform=mrbd",
  );
  await page.locator("canvas[data-device]").waitFor();
  const results = await page.evaluate(async () => {
    const canvas = document.querySelector("canvas");
    const { width, height } = canvas;
    const fps = 30,
      frames = 120;
    const rows = [];
    const now = () => performance.now();
    function report(codec, sizes, elapsed, decoded) {
      const sum = sizes.reduce((a, b) => a + b, 0);
      elapsed.sort((a, b) => a - b);
      rows.push({
        codec,
        frames: sizes.length,
        decoded,
        mbpsAt30: +((sum * 8 * fps) / frames / 1e6).toFixed(2),
        p90EncodeMs: +elapsed[Math.floor(elapsed.length * 0.9)].toFixed(1),
      });
    }
    const pipelines = [];
    if (
      typeof VideoEncoder !== "undefined" &&
      typeof VideoDecoder !== "undefined"
    ) {
      for (const codec of ["avc1.42001f", "vp8"]) {
        const config = {
          codec,
          width,
          height,
          bitrate: 2_000_000,
          framerate: fps,
          latencyMode: "realtime",
          ...(codec.startsWith("avc") ? { avc: { format: "annexb" } } : {}),
        };
        if (
          !(await VideoEncoder.isConfigSupported(config)).supported ||
          !(await VideoDecoder.isConfigSupported({ codec })).supported
        )
          continue;
        const sizes = [],
          elapsed = [],
          started = new Map();
        let decoded = 0;
        const error = (e) => {
          throw e;
        };
        const decoder = new VideoDecoder({
          error,
          output(frame) {
            decoded++;
            frame.close();
          },
        });
        decoder.configure({ codec });
        const encoder = new VideoEncoder({
          error,
          output(chunk) {
            sizes.push(chunk.byteLength);
            elapsed.push(now() - started.get(chunk.timestamp));
            decoder.decode(chunk);
          },
        });
        encoder.configure(config);
        pipelines.push({
          encode(frame, i) {
            started.set(frame.timestamp, now());
            encoder.encode(frame, { keyFrame: i % fps === 0 });
          },
          async finish() {
            await encoder.flush();
            await decoder.flush();
            encoder.close();
            decoder.close();
            report(codec, sizes, elapsed, decoded);
          },
        });
      }
    }
    const jpeg = [],
      base64 = [],
      elapsed = [],
      pending = [];
    const start = now();
    for (let i = 0; i < frames; i++) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, start + (i * 1000) / fps - now())),
      );
      if (i === 30 || i === 90)
        dispatchEvent(
          new KeyboardEvent("keydown", {
            key: i === 30 ? "ArrowUp" : "ArrowRight",
          }),
        );
      if (pipelines.length) {
        const frame = new VideoFrame(canvas, {
          timestamp: Math.round((i * 1e6) / fps),
        });
        for (const pipeline of pipelines) pipeline.encode(frame, i);
        frame.close();
      }
      const t = now();
      pending.push(
        new Promise((resolve, reject) =>
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(Error("JPEG capture failed"));
                return;
              }
              jpeg.push(blob.size);
              base64.push(Math.ceil(blob.size / 3) * 4);
              elapsed.push(now() - t);
              resolve();
            },
            "image/jpeg",
            0.88,
          ),
        ),
      );
    }
    await Promise.all(pending);
    report("JPEG", jpeg, elapsed, "—");
    for (const pipeline of pipelines) await pipeline.finish();
    return {
      rows,
      base64Mbps: +(
        (base64.reduce((a, b) => a + b) * 8 * fps) /
        frames /
        1e6
      ).toFixed(2),
    };
  });
  console.table(results.rows);
  console.log("Base64 JPEG at 30 fps (Mbps)", results.base64Mbps);
} finally {
  await browser.close();
}
