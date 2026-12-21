import { test } from "node:test";
import assert from "node:assert/strict";
import { FaceAnchor, displayTransform, type Pose } from "../src/pose";
import { quad } from "../src/project";

function face(x: number, yaw: number, scale: number, pitch: number) {
  const points = Array.from({ length: 478 }, () => ({ x, y: 0.5, z: 0 }));
  const r = scale * 0.35;
  points[33] = { x: x - r * Math.cos(yaw), y: 0.5, z: -r * Math.sin(yaw) };
  points[263] = { x: x + r * Math.cos(yaw), y: 0.5, z: r * Math.sin(yaw) };
  points[234].x -= scale / 2;
  points[454].x += scale / 2;
  points[10].y -= scale * 0.8;
  points[152].y += scale * 0.8;
  points[152].z = scale * 1.6 * pitch;
  return points;
}
function projected(p: Pose) {
  const m = displayTransform(p, 1280, 720, false, 1, 1.6, 0, 0)!;
  return quad(m, 1).flatMap((v) => [v.x / v.depth, v.y / v.depth]);
}
function jitter(anchor: FaceAnchor) {
  let seed = 123;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 31 - 1;
  };
  let sum = 0,
    n = 0,
    prev: number[] = [];
  for (let i = 0; i < 180; i++) {
    anchor.update(
      [
        face(
          0.5 + noise() * 0.001,
          noise() * 0.016,
          0.16 + noise() * 0.0014,
          noise() * 0.017,
        ),
      ],
      (i * 1000) / 30,
    );
    const px = projected(anchor.pose!);
    if (i >= 30)
      px.forEach((v, j) => {
        sum += (v - prev[j]) ** 2;
        n++;
      });
    prev = px;
  }
  return Math.sqrt(sum / n);
}
test("static landmark noise is damped in the projected image", () => {
  const raw = new FaceAnchor();
  raw.smoothing = 0;
  const before = jitter(raw),
    after = jitter(new FaceAnchor());
  console.log("Projected corner RMS jitter in pixels", { before, after });
  assert.ok(after < before * 0.35);
});
test("the overlay follows a deliberate turn and translation promptly", () => {
  const f = new FaceAnchor();
  f.update([face(0.5, 0, 0.2, 0)], 0);
  f.update([face(0.56, 0.28, 0.22, 0.11)], 33);
  assert.ok(Math.abs(f.pose!.right.z - Math.sin(0.28)) < 0.005);
  assert.ok(Math.abs(f.pose!.width - 0.22) < 0.001);
  assert.ok(Math.abs(f.pose!.x - 0.56) < 0.001);
});
test("a turn does not suddenly amplify noise in display scale", () => {
  const f = new FaceAnchor();
  f.update([face(0.5, 0, 0.2, 0)], 0);
  f.update([face(0.5, 0.4, 0.201, 0)], 33);
  assert.ok(Math.abs(f.pose!.width - 0.2) < 0.00025);
});
