import { unpackJpeg } from "../sdk/protocol";
import { unpackVideo } from "../sdk/video-packet";
import { DisplayDecoder } from "./display-decoder";
import {
  DISPLAYS,
  indexAt,
  exportCadence,
  type Controls,
  type DisplayTime,
} from "./replay-data";
import { store } from "./store";
import { surface } from "./surface";

type Entry = DisplayTime & { index: number };

async function raster(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = surface();
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export class ReplayDisplay {
  private stream: Entry[] = [];
  private fallback: Entry[] = [];
  private decoder = new DisplayDecoder();
  private cursor = -1;
  private image?: HTMLCanvasElement;
  private backup?: HTMLCanvasElement;
  private backupIndex = -1;
  private needKey = true;

  constructor(
    private key: string,
    displays: DisplayTime[],
  ) {
    for (const [index, frame] of displays.entries()) {
      const timeline = frame.packet ? this.stream : this.fallback;
      timeline.push({ ...frame, index });
    }
    this.stream.sort((a, b) => a.packet!.seq - b.packet!.seq);
    // Recovered packets didn't have a live arrival. For manual sync use
    // the most recent measured network delay, bounded by the next arrival.
    let latest = Infinity;
    for (let i = this.stream.length - 1; i >= 0; i--) {
      const frame = this.stream[i];
      if (!frame.recovered) latest = frame.arrival;
      else frame.arrival = latest;
    }
    // Packet capture times may predate the first preview image, or move
    // slightly after another clock probe. Preserve decode order.
    let lag = 0,
      priorCapture = -Infinity,
      priorArrival = -Infinity;
    for (const frame of this.stream) {
      frame.capture = Math.max(priorCapture, frame.capture);
      if (frame.recovered)
        frame.arrival = Math.min(frame.arrival, frame.capture + lag);
      else lag = Math.max(0, frame.arrival - frame.capture);
      frame.arrival = Math.max(priorArrival, frame.arrival);
      priorCapture = frame.capture;
      priorArrival = frame.arrival;
    }
  }

  cadence(cameraFps: number) {
    return exportCadence(cameraFps, this.stream);
  }

  private fragment(entry: Entry) {
    return store.fragment(this.key, DISPLAYS, entry.slot ?? entry.index);
  }

  async draw(ms: number, cameraAt: number, settings: Controls) {
    const time = settings.auto ? cameraAt : ms - settings.uiDelay;
    const field = (item: Entry) =>
      settings.auto ? item.capture : item.arrival;
    const target = indexAt(this.stream, time, field);
    if (target < this.cursor) {
      this.decoder.reset();
      this.needKey = true;
      this.image = undefined;
      this.cursor = target;
      while (this.cursor >= 0 && !this.stream[this.cursor].packet!.key)
        this.cursor--;
      if (this.cursor >= 0) this.cursor--;
    }
    // Every reference frame must reach the decoder, even when several
    // packets map to just one output frame.
    while (this.cursor < target) {
      const entry = this.stream[++this.cursor];
      if (this.needKey && !entry.packet!.key) continue;
      try {
        const bytes = await (await this.fragment(entry)).arrayBuffer();
        const video = unpackVideo(bytes);
        if (video) {
          this.image = await this.decoder.draw(
            video.seq,
            video.scene,
            () => true,
          );
        } else {
          const jpeg = unpackJpeg(bytes);
          if (!jpeg) throw Error("Invalid display data");
          this.image = await raster(
            new Blob([jpeg.scene.image], { type: "image/jpeg" }),
          );
        }
        this.needKey = false;
      } catch {
        this.decoder.reset();
        this.needKey = true;
      }
    }
    if (!this.needKey && this.image) return this.image;
    if (!this.fallback.length) return this.image;
    const index = Math.max(0, indexAt(this.fallback, time, field));
    if (index !== this.backupIndex) {
      this.backup = await raster(await this.fragment(this.fallback[index]));
      this.backupIndex = index;
    }
    return this.backup;
  }
  close() {
    this.decoder.reset();
  }
}
