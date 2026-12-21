import { relayOrigin as apiUrl } from "./endpoints";
import { timestamp } from "../sdk/protocol";
import { paintMRBD, visibility, type Gesture, type Pulse } from "./view/visual";
const params = new URLSearchParams(location.search);
const platform = params.get("platform") === "g2" ? "g2" : "mrbd";
const record = params.get("record") === "1";
const root = document.querySelector("main")!,
  canvas = document.querySelector("canvas")!,
  status = document.querySelector("#gesture")!;
root.dataset.platform = platform;

async function runMRBD() {
  document.querySelector("#gate")?.remove();
  const { startMRBD, canvasAdapter } = await import("../sdk/mrbd");
  canvas.width = canvas.height = 600;
  const paint = paintMRBD(canvas);
  const raster = params.get("transport") === "jpeg";
  let pulse: Pulse | null = null,
    frame = 0,
    stopped = false;
  const capture = await startMRBD(root, () => {}, {
    apiUrl,
    studioUrl: location.origin,
  });
  let capturedAt = timestamp();
  // Use exactly the public canvas integration. Studio receives pixels only.
  capture?.attach(
    canvasAdapter(canvas, {
      capturedAt: () => capturedAt,
      continuous: true,
      jpegOnly: raster,
    }),
  );
  function render(now: number) {
    if (document.hidden || stopped) return;
    paint(now, pulse);
    capturedAt = timestamp();
    if (canvas.dataset.input && pulse && visibility(now - pulse.at) === 0) {
      delete canvas.dataset.input;
      status.textContent = "";
    }
    frame = requestAnimationFrame(render);
  }
  function show(kind: Gesture) {
    if (stopped || document.hidden) return;
    const count = Number(canvas.dataset.count ?? 0) + 1;
    pulse = { kind, count, at: performance.now() };
    canvas.dataset.count = String(count);
    canvas.dataset.input = kind;
    status.textContent = kind;
    capture?.cue("select");
    paint(pulse.at, pulse);
    capturedAt = timestamp();
  }
  const keymap: Record<string, Gesture> = {
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
    Enter: "select",
    " ": "select",
    Escape: "back",
    BrowserBack: "back",
    Backspace: "back",
  };
  let lastKey = -Infinity;
  window.addEventListener("keydown", (e) => {
    const kind = keymap[e.key];
    if (!kind) return;
    if (kind !== "back") e.preventDefault();
    if (e.repeat) return;
    if (kind === "select") lastKey = performance.now();
    show(kind);
  });
  canvas.onclick = () => {
    if (performance.now() - lastKey > 180) show("select");
  };
  window.addEventListener(
    "pagehide",
    () => {
      stopped = true;
      cancelAnimationFrame(frame);
      capture?.close();
    },
    { once: true },
  );
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(frame);
    if (!document.hidden) render(performance.now());
  });
  canvas.dataset.device = "MRBD";
  canvas.focus();
  render(performance.now());
}
try {
  if (platform === "g2") {
    const { runG2 } = await import("./view/g2");
    await runG2(canvas, apiUrl, record);
  } else await runMRBD();
} catch (error) {
  root.textContent =
    error instanceof Error ? error.message : "Please reopen Spectator View.";
}
