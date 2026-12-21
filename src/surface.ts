// The renderer only uses width, height, getContext and event listeners.
// Keep the identical draw code for DOM canvases and the export worker.
export function surface(): HTMLCanvasElement {
  return typeof document === "undefined"
    ? (new OffscreenCanvas(1, 1) as unknown as HTMLCanvasElement)
    : document.createElement("canvas");
}
