import { SpectatorSource, type RecorderOptions } from "./source.js";
export { canvasAdapter } from "./display-encoder.js";
export { captureCanvas } from "./jpeg.js";
export { domAdapter } from "./dom.js";
export class DisplayRecorder extends SpectatorSource {
  constructor(options: RecorderOptions = {}) {
    super("mrbd", options);
  }
}
import { pair } from "./gate.js";
import { domAdapter } from "./dom.js";
/** Call before mounting application UI. Nothing is captured on ordinary launches. */
export async function startMRBD(
  root: HTMLElement,
  launch: () => void,
  options: RecorderOptions & {
    studioUrl?: string;
    canvasLayer?: string;
    paintedAt?: (canvas: HTMLCanvasElement) => number | undefined;
    styleProperties?: string[];
  } = {},
) {
  if (new URLSearchParams(location.search).get("record") !== "1") {
    launch();
    return null;
  }
  const source = new DisplayRecorder(options);
  const ok = await pair(source, (pin, skip) => {
    const gate = document.createElement("section");
    gate.style.cssText =
      "position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:24px;background:black;color:white;font:22px system-ui;z-index:2147483647";
    const label = document.createElement("div");
    label.textContent = "Spectator View";
    const code = document.createElement("output");
    code.textContent = pin;
    code.style.cssText = "font-size:64px;letter-spacing:10px";
    const url = document.createElement("div");
    url.textContent = new URL(
      options.studioUrl ?? "https://spectatorview.com/",
    ).host;
    const cancel = document.createElement("button");
    cancel.textContent = "Continue without recording";
    cancel.style.cssText =
      "font:inherit;padding:18px;background:#1a1e22;color:white;border:2px solid white;border-radius:20px";
    cancel.onclick = skip;
    gate.append(label, code, url, cancel);
    document.body.append(gate);
    cancel.focus();
    return () => gate.remove();
  });
  launch();
  if (!ok) return null;
  source.attach(
    domAdapter(
      root,
      options.canvasLayer,
      options.paintedAt,
      options.styleProperties,
    ),
  );
  window.addEventListener("pagehide", () => source.close(), { once: true });
  return source;
}
