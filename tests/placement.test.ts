import { quad, screenPlane } from "../src/project";
import { test } from "node:test";
import assert from "node:assert/strict";
import { displayTransform, poseFromFace, type Pose } from "../src/pose";
const pose: Pose = {
  x: 0.5,
  y: 0.5,
  width: 0.15,
  right: { x: 0.8, y: 0, z: 0.6 },
  down: { x: 0, y: 1, z: 0 },
  seenAt: 0,
};
test("distance moves the display along the head normal; size changes extent without translating its center", () => {
  const near = displayTransform(pose, 1280, 720, false, 0, 1, 0, 0)!;
  const far = displayTransform(pose, 1280, 720, false, 1, 1, 0, 0)!;
  const bigger = displayTransform(pose, 1280, 720, false, 1, 2, 0, 0)!;
  const flipped = displayTransform(pose, 1280, 720, true, 1, 1, 0, 0)!;
  assert.ok(far.x > near.x);
  assert.equal(flipped.x, 1280 - far.x);
  assert.equal(bigger.x, far.x);
  assert.equal(bigger.y, far.y);
  assert.equal(bigger.a, far.a * 2);
  assert.ok(
    far.a < 0 && flipped.a < 0 && far.d > 0,
    "camera sees reverse of wearer-facing plane",
  );
  const pitched = {
    ...pose,
    right: { x: 1, y: 0, z: 0 },
    down: { x: 0, y: 0.8, z: -0.6 },
  };
  assert.ok(displayTransform(pitched, 1280, 720, false, 1, 1, 0, 0)!.y < 360);
});
test("landmark axes account for camera aspect ratio and missing/degenerate faces", () => {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[33] = { x: 0.4, y: 0.4, z: 0 };
  points[263] = { x: 0.6, y: 0.6, z: 0 };
  points[10] = { x: 0.5, y: 0.2, z: 0 };
  points[152] = { x: 0.5, y: 0.8, z: 0 };
  points[234] = { x: 0.3, y: 0.5, z: 0 };
  points[454] = { x: 0.7, y: 0.5, z: 0 };
  const p = poseFromFace(points, 0, 2)!;
  assert.ok(Math.abs(p.right.y / p.right.x - 0.5) < 1e-8);
  assert.equal(poseFromFace([], 0), null);
  assert.equal(
    poseFromFace(
      Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })),
      0,
    ),
    null,
  );
  const front = {
    ...pose,
    width: 0.4,
    right: { x: 1, y: 0, z: 0 },
    down: { x: 0, y: 1, z: 0 },
  };
  assert.equal(
    displayTransform(front, 1280, 720, false, 3, 1, 0, 0),
    null,
    "plane behind camera is not drawn",
  );
  const plane = displayTransform(front, 1280, 720, false, 0, 1, 0, 0)!;
  assert.equal(
    Math.abs(plane.a) / Math.abs(plane.d * 0.5),
    2,
    "G2 frame stays 2:1 on the plane",
  );
});

test("yaw and pitch produce unequal edge lengths, and audience fit keeps perspective", () => {
  for (const mirrored of [false, true]) {
    const p = displayTransform(pose, 1280, 720, mirrored, 1, 1.8, 0, 0)!;
    const project = (plane: typeof p) =>
      quad(plane, 1).map(({ x, y, depth }) => ({ x: x / depth, y: y / depth }));
    const edgeRatio = (corners: ReturnType<typeof project>) =>
      (corners[2].y - corners[0].y) / (corners[3].y - corners[1].y);
    const corners = project(p);
    const ratio = edgeRatio(corners);
    // The first two vertices run from screen right to left in wearer coordinates.
    assert.ok(mirrored ? ratio > 1.1 : ratio < 0.9);
    const fitted = project(
      screenPlane(p, { x: -300, y: -600, scale: 3 }, 720, 1280, 1, true),
    );
    assert.ok(
      fitted.every(
        ({ x, y }) => x >= -1e-6 && x <= 720.01 && y > 11 && y < 1269,
      ),
    );
    assert.ok(Math.abs(edgeRatio(fitted) - ratio) < 1e-6);
  }
  const pitch = {
    ...pose,
    right: { x: 1, y: 0, z: 0 },
    down: { x: 0, y: 0.8, z: 0.6 },
  };
  const [tl, tr, bl, br] = quad(
    displayTransform(pitch, 1280, 720, false, 1, 2, 0, 0)!,
    1,
  );
  assert.ok(
    Math.abs((tl.x - tr.x) / tl.depth) >
      Math.abs((bl.x - br.x) / bl.depth) * 1.1,
  );
});

import { FaceAnchor } from "../src/pose";
test("brief losses preserve the wearer, a distant returning face can be reacquired", () => {
  const face = (x: number) => {
    const a = Array.from({ length: 478 }, () => ({ x, y: 0.5, z: 0 }));
    a[33].x -= 0.008;
    a[263].x += 0.008;
    a[10].y -= 0.02;
    a[152].y += 0.02;
    a[234].x -= 0.013;
    a[454].x += 0.013;
    return a;
  };
  const f = new FaceAnchor();
  f.update([face(0.28)], 100);
  f.update([face(0.72)], 400);
  assert.equal(f.pose?.x, 0.28);
  f.update([], 1300);
  f.update([face(0.72)], 1400);
  assert.equal(f.pose?.x, 0.72);
  assert.equal(f.opacity(1400), 1);
});
