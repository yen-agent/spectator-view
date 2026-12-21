import { blendPose, type Pose } from "./pose";
import type { Look } from "./panel";

// Slots 0–2 are the existing user-facing downloads. The private streams are
// removed together when the rendered clip is committed, or on cancellation.
export const ORIGINAL = 10,
  DISPLAYS = 11,
  TIMELINE = 12,
  FINISHED = 13;
export type Replay = {
  width: number;
  height: number;
  high: boolean;
  fps: number;
  type: string;
  audio: boolean;
  cameraChunks: number;
  frames: number;
  pages: number;
};
export type DisplayTime = {
  capture: number;
  arrival: number;
  // Older takes and G2 only have image snapshots. Video samples need the
  // preceding keyframe even when that frame wasn't visible in the preview.
  packet?: { seq: number; key: boolean };
  recovered?: boolean;
  slot?: number;
};
export type Controls = {
  at: number;
  look: Look;
  delay: number;
  auto: boolean;
  uiDelay: number;
};
export type Page = {
  controls: Controls[];
  poses: Pose[];
  displays: DisplayTime[];
};

// Estimate the fastest sustained display cadence from capture timestamps
// after merging live and delayed packets. A 60 Hz refresh can put 61
// samples in a second when either endpoint jitters. Those are 60 intervals.
export function exportCadence(cameraFps: number, stream: DisplayTime[]) {
  let first = 0,
    rate = cameraFps;
  for (let i = 1; i < stream.length; i++) {
    while (
      first + 1 < i &&
      stream[i].capture - stream[first + 1].capture >= 1000
    )
      first++;
    const span = stream[i].capture - stream[first].capture;
    // Use a full second where possible. For a short clip, measure once
    // across the entire clip. Ignore bursts with no meaningful timebase.
    if (span < 1000 && (i !== stream.length - 1 || span < 100)) continue;
    // A delayed paint followed by an on-time one can put one extra
    // interval inside this window. Keep the requested output rate unless
    // the source supplies more than a frame of additional motion.
    const intervals = i - first;
    if (intervals <= (span * cameraFps) / 1000 + 1) continue;
    rate = Math.max(rate, Math.round((intervals * 1000) / span));
  }
  return rate;
}

export function indexAt<T>(items: T[], ms: number, time: (item: T) => number) {
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (time(items[mid]) <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// Symmetric filtering uses future observations without adding playback lag.
// Don't smooth over a lost face or across a new face lock.
export function refinedPose(poses: Pose[], ms: number, strength: number) {
  const i = indexAt(poses, ms, (p) => p.seenAt);
  if (i < 0) return undefined;
  const smooth = (j: number) => {
    const a = poses[j - 1],
      b = poses[j],
      c = poses[j + 1];
    if (!strength || !a || !c || c.seenAt - a.seenAt > 180) return b;
    const movement = Math.hypot(a.x - c.x, a.y - c.y) / Math.max(b.width, 0.01);
    const k = strength * 0.5 * Math.max(0, 1 - movement * 3);
    const t = (b.seenAt - a.seenAt) / (c.seenAt - a.seenAt);
    const center = blendPose(a, c, t, t, t, b.seenAt);
    return blendPose(b, center, k, k, k, b.seenAt);
  };
  const p = smooth(i),
    next = poses[i + 1];
  if (!next || next.seenAt - p.seenAt > 200) return p;
  const t = (ms - p.seenAt) / (next.seenAt - p.seenAt);
  return blendPose(p, smooth(i + 1), t, t, t, ms);
}

export function displayAt(
  frames: DisplayTime[],
  ms: number,
  cameraAt: number,
  settings: Controls,
) {
  // Automatic sync uses the glasses clock mapped to the camera clock.
  // Manual sync intentionally follows the user's chosen arrival offset.
  return Math.max(
    0,
    settings.auto
      ? indexAt(frames, cameraAt, (frame) => frame.capture)
      : indexAt(frames, ms - settings.uiDelay, (frame) => frame.arrival),
  );
}
