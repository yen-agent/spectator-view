import type { BinaryRaster, RasterScene } from "../sdk/protocol";

// A few mobile browsers implement createImageBitmap only for some sources.
// Keep the Blob URL path available without recreating a base64 string.
export async function decodeRaster(
  scene: RasterScene | BinaryRaster,
  present: () => boolean,
): Promise<HTMLCanvasElement | undefined> {
  const blob =
    typeof scene.image === "string"
      ? undefined
      : new Blob([scene.image], { type: "image/jpeg" });
  let url: string | undefined;
  let bitmap: ImageBitmap | undefined;
  try {
    if (blob && typeof createImageBitmap === "function")
      bitmap = await createImageBitmap(blob).catch(() => undefined);
    let image: ImageBitmap | HTMLImageElement;
    if (bitmap) image = bitmap;
    else {
      image = new Image();
      image.src =
        typeof scene.image === "string"
          ? scene.image
          : (url = URL.createObjectURL(blob!));
      await image.decode();
    }
    if (image.width !== scene.width || image.height !== scene.height)
      throw Error("Incorrect image dimensions");
    if (!present()) return;
    const canvas = document.createElement("canvas");
    canvas.width = scene.width;
    canvas.height = scene.height;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return canvas;
  } finally {
    bitmap?.close();
    if (url) URL.revokeObjectURL(url);
  }
}
