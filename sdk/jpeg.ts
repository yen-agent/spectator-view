import type { BinaryRaster, RasterScene } from "./protocol.js";

/** Snapshot the current canvas without converting the JPEG into a string.
 * Older recorders still negotiate the data URL representation. */
export async function captureCanvas(
  canvas: HTMLCanvasElement,
  capturedAt: number,
  quality = 0.9,
  binary = false,
): Promise<RasterScene | BinaryRaster> {
  const size = { width: canvas.width, height: canvas.height, capturedAt };
  if (binary && typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob?.type === "image/jpeg")
      return { ...size, image: new Uint8Array(await blob.arrayBuffer()) };
  }
  return { ...size, image: canvas.toDataURL("image/jpeg", quality) };
}
