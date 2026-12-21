export type Gesture =
  | "up"
  | "down"
  | "left"
  | "right"
  | "select"
  | "tap"
  | "double"
  | "hold"
  | "release"
  | "back";
const labels: Record<Gesture, string> = {
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  select: "Pinch",
  tap: "Tap",
  double: "Double tap",
  hold: "Hold",
  release: "Release",
  back: "Back",
};
export type Pulse = { kind: Gesture; at: number; count: number };
type C = CanvasRenderingContext2D;
const tau = Math.PI * 2;
export function visibility(age: number) {
  return Math.max(0, Math.min(1, (1350 - age) / 650));
}
function line(c: C, x: number, y: number, a: number, b: number) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(a, b);
  c.stroke();
}
function dot(c: C, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
function label(
  c: C,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 600,
) {
  c.fillStyle = color;
  c.font = weight + " " + size + "px Arial, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, x, y);
}
function logo(c: C, x: number, y: number, r: number) {
  c.save();
  c.translate(x, y);
  c.lineWidth = r * 0.14;
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.moveTo(-r * 0.45, -r * 0.87);
    c.lineTo(-r, -r * 0.87);
    c.lineTo(-r, -r * 0.36);
    c.stroke();
    c.rotate(Math.PI / 2);
  }
  c.beginPath();
  c.ellipse(0, 0, r * 0.64, r * 0.41, 0, 0, tau);
  c.stroke();
  dot(c, 0, 0, r * 0.2);
  c.restore();
}
export function heading(c: C, g2: boolean) {
  const accent = g2 ? "#ffffff" : "#cdff73",
    sz = g2 ? 30 : 47;
  c.save();
  c.fillStyle = c.strokeStyle = accent;
  c.lineCap = "round";
  c.font = "700 " + sz + "px Arial, sans-serif";
  const a = c.measureText("Spectator ").width,
    b = c.measureText("View").width;
  const left = (c.canvas.width - a - b - sz * 1.38) / 2;
  const y = c.canvas.height / 2;
  logo(c, left + sz * 0.52, y, sz * 0.5);
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = "#fff";
  c.fillText("Spectator ", left + sz * 1.38, y + 2);
  c.fillStyle = accent;
  c.fillText("View", left + sz * 1.38 + a, y + 2);
  c.restore();
}
export function wing(c: C, reverse: boolean, g2: boolean) {
  const w = c.canvas.width,
    h = c.canvas.height;
  c.save();
  if (reverse) {
    c.translate(w, 0);
    c.scale(-1, 1);
  }
  c.translate(0, h / 2);
  c.lineWidth = 1.5;
  c.strokeStyle = g2 ? "#999" : "#719487";
  c.fillStyle = g2 ? "white" : "#d5ffac";
  for (let i = -5; i <= 5; i++) {
    const len = i === 0 ? 18 : i % 3 === 0 ? 10 : 4;
    line(c, 0, i * 11, len, i * 11);
  }
  for (let i = 0; i < 9; i++) {
    c.globalAlpha = 0.35 + Math.abs(4 - i) * 0.12;
    dot(c, 30 + i * 9, 0, i === 4 ? 2 : 1);
  }
  c.globalAlpha = 1;
  c.lineWidth = 1.4;
  line(c, 60, -32, 68, -32);
  line(c, 64, -36, 64, -28);
  line(c, 60, 32, 68, 32);
  line(c, 64, 28, 64, 36);
  c.restore();
}
// One independently animated 288 × 144 region keeps G2 transfers serial and small.
export function motion(c: C, ms: number, pulse: Pulse | null, g2: boolean) {
  const w = c.canvas.width,
    h = c.canvas.height,
    t = ms / 1000;
  c.fillStyle = "#000";
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(w / 2, h / 2);
  const unit = Math.min(w / 288, h / 144);
  c.scale(unit, unit);
  c.lineCap = "round";
  c.lineJoin = "round";
  const age = pulse ? Math.max(0, ms - pulse.at) : Infinity,
    alpha = visibility(age);
  const accent = g2 ? "#fff" : "#caff69";
  c.save();
  c.globalAlpha = 1 - alpha * 0.91;
  // A slowly precessing ellipse bundle, with two independently travelling beacons.
  for (let i = 0; i < 17; i++) {
    const k = i / 16,
      phase = t * 0.59 + k * 2.35;
    const rx = 94 + Math.cos(phase) * 13,
      ry = 30 + 12 * Math.sin(phase * 1.2);
    const rotation = 0.49 * Math.sin(phase) + 0.12 * Math.cos(t * 0.32);
    c.beginPath();
    c.ellipse(0, 0, rx, ry, rotation, 0, tau);
    c.lineWidth = g2 ? 1.15 : 1.04;
    c.strokeStyle = g2 ? "#fff" : i < 9 ? "#7fdadc" : accent;
    c.globalAlpha =
      (0.16 + 0.62 * Math.pow(Math.sin(k * Math.PI + 0.4 + t * 0.6), 4)) *
      (1 - alpha * 0.91);
    c.stroke();
    if (i === 2 || i === 14) {
      const u = t * 1.8 + (i === 2 ? 0 : Math.PI),
        x = Math.cos(u) * rx,
        y = Math.sin(u) * ry;
      c.save();
      c.rotate(rotation);
      c.globalAlpha = 1 - alpha * 0.94;
      c.fillStyle = "#fff";
      dot(c, x, y, 3.8);
      c.restore();
    }
  }
  c.globalAlpha = 1 - alpha * 0.95;
  c.fillStyle = c.strokeStyle = accent;
  logo(c, 0, 0, 13 + Math.sin(t * 2) * 1.5);
  c.restore();
  if (pulse && alpha > 0) {
    const kind = pulse.kind;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = c.strokeStyle = accent;
    c.translate(0, -19);
    const scale = 1 + 0.09 * Math.sin(Math.min(1, age / 230) * Math.PI);
    c.scale(scale, scale);
    c.lineWidth = 8;
    if (["up", "down", "right", "left", "back"].includes(kind)) {
      const a =
        kind === "up"
          ? -Math.PI / 2
          : kind === "down"
            ? Math.PI / 2
            : kind === "right"
              ? 0
              : Math.PI;
      c.rotate(a);
      line(c, -34, 0, 34, 0);
      c.beginPath();
      c.moveTo(6, -28);
      c.lineTo(34, 0);
      c.lineTo(6, 28);
      c.stroke();
    } else if (kind === "hold") {
      line(c, -13, -24, -13, 24);
      line(c, 13, -24, 13, 24);
    } else {
      const offset = kind === "double" ? 23 : 0;
      for (const x of offset ? [-offset, offset] : [0]) {
        const r = offset ? 17 : 25;
        c.lineWidth = 5;
        c.beginPath();
        c.arc(x, 0, r, 0, tau);
        c.stroke();
        if (kind !== "release") dot(c, x, 0, r * 0.46);
      }
    }
    c.restore();
    c.globalAlpha = alpha;
    label(c, labels[kind], 0, 43, kind === "double" ? 35 : 41, "#fff", 700);
  }
  c.restore();
}
export function frame(
  c: C,
  w: number,
  h: number,
  inset: number,
  color: string,
) {
  c.save();
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.globalAlpha = 0.63;
  c.strokeRect(inset, inset, w - 2 * inset, h - 2 * inset);
  c.globalAlpha = 1;
  c.lineWidth = 4;
  c.lineCap = "square";
  for (const x of [inset, w - inset])
    for (const y of [inset, h - inset]) {
      line(c, x, y, x + (x === inset ? 24 : -24), y);
      line(c, x, y, x, y + (y === inset ? 24 : -24));
    }
  c.restore();
}
export function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d", { willReadFrequently: true })!;
}
export function paintMRBD(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d")!,
    head = makeCanvas(600, 82),
    center = makeCanvas(560, 280),
    left = makeCanvas(106, 144),
    right = makeCanvas(106, 144);
  heading(head, false);
  wing(left, false, false);
  wing(right, true, false);
  return (now: number, pulse: Pulse | null) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, 600, 600);
    frame(c, 600, 600, 12, "#cbfb8a");
    c.drawImage(head.canvas, 0, 50);
    motion(center, now, pulse, false);
    c.drawImage(center.canvas, 20, 156);
    c.drawImage(left.canvas, 20, 224, 66, 144);
    c.drawImage(right.canvas, 514, 224, 66, 144);
    label(c, "Swipe or pinch", 300, 494, 26, "#eef6ee", 500);
    const count = String(pulse?.count ?? 0).padStart(3, "0");
    label(c, "INPUTS  /  " + count, 300, 543, 18, "#bcdbbc");
    for (let i = 0; i < 11; i++) {
      const a = 0.5 + 0.5 * Math.sin(now * 0.004 - i * 0.65);
      c.fillStyle = "rgba(200,255,140," + (0.35 + 0.65 * a) + ")";
      const h = 4 + a * 13;
      c.fillRect(75 + i * 7, 543 - h / 2, 3, h);
      c.fillRect(522 - i * 7, 543 - h / 2, 3, h);
    }
  };
}
