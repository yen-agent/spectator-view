export type Landmark = { x: number; y: number; z?: number };
type Vector = { x: number; y: number; z: number };
export type Pose = {
  x: number;
  y: number;
  width: number;
  right: Vector;
  down: Vector;
  seenAt: number;
};
function unit(v: Vector): Vector | null {
  const length = Math.hypot(v.x, v.y, v.z);
  return length > 0.0001
    ? { x: v.x / length, y: v.y / length, z: v.z / length }
    : null;
}
function cross(a: Vector, b: Vector): Vector {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function poseFromFace(
  points: Landmark[],
  now: number,
  aspect = 1,
): Pose | null {
  if (points.length < 455) return null;
  // Express all landmark deltas in image-width units before computing rotation.
  const delta = (a: Landmark, b: Landmark) => ({
    x: b.x - a.x,
    y: (b.y - a.y) / aspect,
    z: (b.z ?? 0) - (a.z ?? 0),
  });
  const a = points[33],
    b = points[263];
  const right = unit(delta(a, b));
  if (!right) return null;
  const normal = unit(cross(right, delta(points[10], points[152])));
  const cheeks = delta(points[234], points[454]);
  const width = Math.hypot(cheeks.x, cheeks.y, cheeks.z);
  if (!normal || !Number.isFinite(width) || width < 0.018) return null;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    width,
    right,
    down: cross(normal, right),
    seenAt: now,
  };
}
function smoothAxis(a: Vector, b: Vector, t: number) {
  return (
    unit({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    }) ?? b
  );
}
// Convert a displacement to a time-based low-pass gain. Small residuals
// are mostly landmark noise. At larger displacements, track in one frame.
function gain(
  delta: number,
  quiet: number,
  moving: number,
  dt: number,
  smoothing: number,
  tau: number,
) {
  if (smoothing === 0) return 1;
  const t = Math.max(0, Math.min(1, (delta - quiet) / (moving - quiet)));
  const follow = t * t * (3 - 2 * t);
  const rest = 1 - Math.exp(-dt / (tau * smoothing));
  // Keep a small amount of damping even on fast movements.
  const fast = 1 - Math.exp(-dt / 7);
  return rest + (Math.max(rest, fast) - rest) * follow;
}
function axisChange(a: Vector, b: Vector) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
export function blendPose(
  p: Pose,
  target: Pose,
  position: number,
  rotation: number,
  scale: number,
  seenAt: number,
): Pose {
  const right = smoothAxis(p.right, target.right, rotation);
  const normal = unit(cross(right, smoothAxis(p.down, target.down, rotation)));
  return {
    x: p.x + (target.x - p.x) * position,
    y: p.y + (target.y - p.y) * position,
    width: p.width + (target.width - p.width) * scale,
    right,
    down: normal ? cross(normal, right) : target.down,
    seenAt,
  };
}
export class FaceAnchor {
  pose: Pose | null = null;
  smoothing = 0.65;
  update(faces: Landmark[][], now: number, aspect = 1) {
    const candidates = faces
      .map((f) => poseFromFace(f, now, aspect))
      .filter((p): p is Pose => !!p);
    // After a complete fade, the old location must no longer lock out a returning wearer.
    if (this.pose && now - this.pose.seenAt >= 1000) this.pose = null;
    let target: Pose | undefined;
    if (!this.pose) target = candidates.sort((a, b) => b.width - a.width)[0];
    else
      target = candidates
        .filter((p) => Math.hypot(p.x - this.pose!.x, p.y - this.pose!.y) < 0.2)
        .sort(
          (a, b) =>
            Math.hypot(a.x - this.pose!.x, a.y - this.pose!.y) -
            Math.hypot(b.x - this.pose!.x, b.y - this.pose!.y),
        )[0];
    if (!target) return;
    const p = this.pose;
    if (!p) {
      this.pose = target;
      return;
    }
    const dt = now - p.seenAt;
    if (dt <= 0) return;
    const shift =
      Math.hypot(target.x - p.x, (target.y - p.y) / aspect) / p.width;
    const rotation = Math.max(
      axisChange(target.right, p.right),
      axisChange(target.down, p.down),
    );
    const zoom = Math.abs(target.width / p.width - 1);
    // Small faces have proportionally more landmark jitter. Use a little
    // extra damping without making large movements slower.
    const strength =
      this.smoothing * Math.min(1.6, Math.max(1, 0.12 / p.width));
    this.pose = blendPose(
      p,
      target,
      gain(shift, 0.006, 0.055, dt, strength, 230),
      gain(rotation, 0.014, 0.095, dt, strength, 350),
      gain(zoom, 0.009, 0.06, dt, strength, 400),
      now,
    );
  }
  opacity(now: number) {
    return this.pose
      ? Math.max(0, Math.min(1, 1 - (now - this.pose.seenAt - 300) / 700))
      : 0;
  }
  reset() {
    this.pose = null;
  }
}
export function cover(
  sourceW: number,
  sourceH: number,
  width: number,
  height: number,
) {
  const scale = Math.max(width / sourceW, height / sourceH);
  return {
    scale,
    x: (width - sourceW * scale) / 2,
    y: (height - sourceH * scale) / 2,
  };
}

// Scaled perspective around the panel center. The physical units are relative
// to the wearer's estimated cheek-to-cheek width. Camera intrinsics are approximate.
export function displayTransform(
  pose: Pose,
  cameraWidth: number,
  cameraHeight: number,
  mirrored: boolean,
  distance: number,
  size: number,
  horizontal: number,
  vertical: number,
  tilt = 0,
) {
  const { right } = pose;
  const back = cross(right, pose.down); // camera z increases away from the lens
  // Tilt rotates the panel about its own horizontal axis; positive leans the top away.
  const t = (tilt * Math.PI) / 180,
    cos = Math.cos(t),
    sin = Math.sin(t);
  const down = {
    x: pose.down.x * cos - back.x * sin,
    y: pose.down.y * cos - back.y * sin,
    z: pose.down.z * cos - back.z * sin,
  };
  const side = mirrored ? -1 : 1;
  const face = pose.width * cameraWidth;
  const focal = Math.max(cameraWidth, cameraHeight);
  const local = (axis: keyof Vector) =>
    face *
    (-distance * back[axis] +
      side * horizontal * right[axis] +
      vertical * pose.down[axis]);
  const depth = focal + local("z");
  if (depth < focal * 0.12) return null;
  const zoom = focal / depth;
  const x = ((pose.x - 0.5) * cameraWidth + local("x")) * zoom;
  const y = ((pose.y - 0.5) * cameraHeight + local("y")) * zoom;
  const extent = face * size * zoom;
  // A point (u,v) on the physical panel has relative depth 1 + du*u + dv*v.
  // Its displacement from the projected center is (a*u+c*v, b*u+d*v) / depth.
  // Positive u runs toward the wearer's right, as seen from behind the display.
  return {
    du: (-side * extent * right.z) / focal,
    dv: (extent * down.z) / focal,
    a: -extent * (right.x - (x / focal) * right.z),
    b: -side * extent * (right.y - (y / focal) * right.z),
    c: side * extent * (down.x - (x / focal) * down.z),
    d: extent * (down.y - (y / focal) * down.z),
    x: cameraWidth / 2 + side * x,
    y: cameraHeight / 2 + y,
  };
}
