import {
  AppendOnlyStreamTarget,
  BlobSource,
  canEncodeVideo,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  WEBM,
  WebMOutputFormat,
  type VideoSample,
} from "mediabunny";
import { encoding, frameRate as targetFps } from "./quality";
import { store, type StoredClip } from "./store";
import type { RecoveredFrame } from "./recovery";
import { ReplayDisplay } from "./replay-display";
import { Panel } from "./panel";
import { cover } from "./pose";
import { surface } from "./surface";
import {
  FINISHED,
  ORIGINAL,
  TIMELINE,
  indexAt,
  refinedPose,
  type Page,
  type Replay,
} from "./replay-data";

let resume: (() => void) | undefined;
let paused: Promise<void> | undefined;
self.onmessage = ({ data }: MessageEvent) => {
  if ("pause" in data) {
    if (data.pause)
      paused ??= new Promise<void>((resolve) => {
        resume = resolve;
      });
    else {
      resume?.();
      paused = undefined;
    }
    return;
  }
  // A second tab opening Takes must not start another writer for this file.
  const job = () => run(data.key, data.frames);
  const task = navigator.locks
    ? navigator.locks.request("finish:" + data.key, job)
    : job();
  void task
    .then((clip) => self.postMessage({ clip }))
    .catch((error) => {
      console.error("High-quality export", error);
      self.postMessage({ error: true });
    });
};

async function run(
  key: string,
  frames?: RecoveredFrame[],
): Promise<StoredClip | undefined> {
  const take = (await store.takes()).find((t) => t.key === key);
  if (!take?.replay) return take?.clips.find((c) => c.slot === FINISHED);
  try {
    // The local take remains independently renderable if storage fills
    // before the extra packets have been committed.
    if (frames?.length) {
      take.replay =
        (await store.addRecovery(key, frames).catch(() => undefined)) ??
        take.replay;
      frames.length = 0;
    }
    const { type, count } = await render(key, take.replay);
    const file = await store.clip(key, FINISHED, type, count);
    if (!file.size) throw Error("Empty export");
    const name = take.clips[0].name.replace(
      /-video\.[^.]+$/,
      "-high." + (type === "video/mp4" ? "mp4" : "webm"),
    );
    const level = Math.min(take.replay.width, take.replay.height);
    const label = "High quality · " + (level === 2160 ? "4K" : level + "p");
    const clip = { slot: FINISHED, label, name, type };
    await store.finishReplay(key, clip);
    return clip;
  } catch (error) {
    await store.clearOutput(key);
    throw error;
  }
}

async function render(key: string, replay: Replay) {
  const { width, height } = replay;
  const raw = await store.clip(key, ORIGINAL, replay.type, replay.cameraChunks);
  const input = new Input({
    formats: [MP4, WEBM],
    source: new BlobSource(raw),
  });
  const timeline: Page = { controls: [], poses: [], displays: [] };
  const delayLine: VideoSample[] = [];
  let display: ReplayDisplay | undefined;
  try {
    for (let i = 0; i < replay.pages; i++) {
      if (paused) await paused;
      const blob = await store.fragment(key, TIMELINE, i);
      const page: Page = JSON.parse(await blob.text());
      timeline.controls.push(...page.controls);
      timeline.poses.push(...page.poses);
      timeline.displays.push(...page.displays);
    }
    const { controls, poses, displays } = timeline;
    if (!controls.length || displays.length !== replay.frames)
      throw Error("Incomplete timeline");
    display = new ReplayDisplay(key, displays);
    const frameRate = display.cadence(replay.fps);
    const { videoBitsPerSecond } = encoding(width, height, replay.high);
    // Keep the same target bits per frame for faster display recordings.
    const bitrate = Math.round(
      videoBitsPerSecond * Math.max(1, frameRate / targetFps),
    );
    const mp4 = await canEncodeVideo("avc", { width, height, bitrate });
    const format = mp4
      ? new Mp4OutputFormat({ fastStart: "fragmented" })
      : new WebMOutputFormat({ appendOnly: true });
    const codec = mp4
      ? "avc"
      : (await canEncodeVideo("vp9", { width, height, bitrate }))
        ? "vp9"
        : "vp8";
    await store.clearOutput(key);
    let seq = 0;
    const target = new AppendOnlyStreamTarget(
      new WritableStream<Uint8Array>({
        async write(data) {
          if (paused) await paused;
          if (data.length)
            await store.outputChunk(
              key,
              seq++,
              new Blob([data as Uint8Array<ArrayBuffer>]),
            );
        },
      }),
    );
    const output = new Output({ format, target });
    const canvas = surface();
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const panel = new Panel();
    let rendered = 0;
    const conversion = await Conversion.init({
      input,
      output,
      showWarnings: false,
      video: {
        codec,
        bitrate,
        frameRate,
        processedWidth: width,
        processedHeight: height,
        allowTransformationMetadata: false,
        async process(sample) {
          if (paused) await paused;
          const ms = sample.timestamp * 1000;
          const settings =
            controls[
              Math.max(
                0,
                indexAt(controls, ms, (c) => c.at),
              )
            ];
          const { look, delay } = settings;
          // The original camera is undelayed. Replay the recorded mic delay
          // on the video clock so that the original audio mix can be copied.
          delayLine.push(sample.clone());
          const desired = ms - delay;
          while (
            delayLine.length > 1 &&
            (delayLine.length > Math.ceil(frameRate * 0.8) + 4 ||
              (delayLine[0].timestamp + delayLine[1].timestamp) * 500 <=
                desired)
          )
            delayLine.shift()!.close();
          const source = delayLine[0];
          const at = source.timestamp * 1000;
          const w = source.displayWidth,
            h = source.displayHeight;
          const crop = cover(w, h, width, height);
          ctx.save();
          if (look.flipped) {
            ctx.translate(width, 0);
            ctx.scale(-1, 1);
          }
          source.draw(ctx, crop.x, crop.y, w * crop.scale, h * crop.scale);
          ctx.restore();
          const image = await display!.draw(ms, at, settings);
          if (image) rendered++;
          panel.composite(
            ctx,
            image,
            look,
            at,
            refinedPose(poses, at, look.stability),
            { w, h },
          );
          return canvas;
        },
      },
    });
    if (
      !conversion.isValid ||
      !conversion.utilizedTracks.some((t) => t.isVideoTrack()) ||
      (replay.audio && !conversion.utilizedTracks.some((t) => t.isAudioTrack()))
    )
      throw Error("Unsupported recording format");
    let lastProgress = -1;
    conversion.onProgress = (fraction) => {
      const percent = Math.min(99, Math.floor(fraction * 100));
      if (percent > lastProgress)
        self.postMessage({ percent: (lastProgress = percent) });
    };
    await conversion.execute();
    if (!seq || !rendered) throw Error("Empty export");
    return { type: mp4 ? "video/mp4" : "video/webm", count: seq };
  } finally {
    for (const sample of delayLine) sample.close();
    display?.close();
    input.dispose();
  }
}
