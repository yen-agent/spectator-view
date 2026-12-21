import { test } from "node:test";
import assert from "node:assert/strict";
import {
  displayAt,
  exportCadence,
  refinedPose,
  type Controls,
} from "../src/replay-data";
import type { Pose } from "../src/pose";

const pose = (seenAt: number, x: number): Pose => ({
  seenAt,
  x,
  y: 0.4,
  width: 0.2,
  right: { x: 1, y: 0, z: 0 },
  down: { x: 0, y: 1, z: 0 },
});
test("the second pass uses capture time even for a frame that arrived very late", () => {
  const frames = [
    { capture: 0, arrival: 0 },
    { capture: 100, arrival: 350 },
    { capture: 400, arrival: 450 },
  ];
  const timing = { auto: true, uiDelay: 0 } as Controls;
  assert.equal(displayAt(frames, 300, 150, timing), 1);
  assert.equal(displayAt(frames, 300, 99, timing), 0);
  assert.equal(
    displayAt(frames, 490, 300, { ...timing, auto: false, uiDelay: 100 }),
    1,
  );
  assert.equal(displayAt(frames, 490, 300, { ...timing, auto: false }), 2);
});
test("pose refinement uses both neighbors and respects stabilization and gaps", () => {
  const poses = [pose(0, 0.5), pose(33, 0.51), pose(66, 0.5), pose(500, 0.8)];
  assert.equal(refinedPose(poses, 33, 0)?.x, 0.51);
  assert.equal(refinedPose(poses, 33, 1)?.x, 0.505);
  assert.equal(refinedPose(poses, 250, 1)?.seenAt, 66);
  assert.equal(refinedPose(poses, -1, 1), undefined);
  assert.equal(refinedPose([pose(0, 0.5), pose(100, 0.65)], 50, 1)?.x, 0.575);
});

test("export follows fast UI bursts and never slows the camera for a quiet display", () => {
  for (const fps of [5, 30, 60, 90, 120]) {
    const stream = Array.from({ length: fps * 3 }, (_, i) => ({
      capture: (i * 1000) / fps,
      arrival: 5000,
    }));
    assert.equal(exportCadence(30, stream), Math.max(30, fps));
    assert.equal(exportCadence(60, stream), Math.max(60, fps));
  }
});

test("endpoint jitter does not add a duplicate frame every second", () => {
  for (const fps of [30, 60, 90, 120]) {
    const stream = Array.from({ length: fps * 3 }, (_, i) => ({
      capture: (i * 1000) / fps + (i % fps === 0 && i !== 0 ? -2 : 0),
      arrival: 8000,
    }));
    assert.equal(exportCadence(30, stream), fps);
    assert.equal(exportCadence(30, stream.slice(0, fps / 2)), fps);
  }
  assert.equal(
    exportCadence(30, Array(150).fill({ capture: 0, arrival: 0 })),
    30,
  );
});

test("one delayed paint does not raise a 30 fps take to 31 fps", () => {
  const stream = Array.from({ length: 60 }, (_, i) => ({
    capture: (i * 1000) / 30 + (i === 0 ? 21 : 0),
    arrival: 5000,
  }));
  assert.equal(exportCadence(30, stream), 30);
});
