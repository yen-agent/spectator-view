// For browsers without WebCodecs, preserve the native pixels of unchanged
// regions. WebP alpha is a mask: opaque tiles replace the prior frame,
// transparent tiles keep it. Changed pixels can turn completely black.
export class WebpEncoder {
  private surface?: CanvasRenderingContext2D;
  private previous?: Uint32Array;
  private keyAt = -Infinity;

  async encode(
    input: HTMLCanvasElement,
    force: boolean,
    quality: number,
    recording = false,
  ) {
    const { width, height } = input;
    const c = (this.surface ??= document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!);
    if (width !== c.canvas.width || height !== c.canvas.height) {
      c.canvas.width = width;
      c.canvas.height = height;
      this.previous = undefined;
    }
    const now = performance.now();
    const previous = this.previous;
    const key = force || !previous || now - this.keyAt >= 2000;
    c.fillStyle = "#000";
    c.fillRect(0, 0, width, height);
    c.drawImage(input, 0, 0);
    const pixels = new Uint32Array(
      c.getImageData(0, 0, width, height).data.buffer,
    );
    if (!key && previous) {
      const tile = 32;
      for (let y = 0; y < height; y += tile) {
        const bottom = Math.min(height, y + tile);
        nextTile: for (let x = 0; x < width; x += tile) {
          const right = Math.min(width, x + tile);
          for (let row = y; row < bottom; row++) {
            const end = row * width + right;
            for (let i = row * width + x; i < end; i++)
              if (pixels[i] !== previous[i]) continue nextTile;
          }
          c.clearRect(x, y, tile, tile);
        }
      }
    }
    const blob = await new Promise<Blob | null>((resolve) =>
      c.canvas.toBlob(
        resolve,
        "image/webp",
        recording ? 0.94 : key ? 0.84 : 0.5 + 0.28 * quality,
      ),
    );
    if (blob?.type !== "image/webp") throw Error("No WebP encoder");
    this.previous = pixels;
    if (key) this.keyAt = now;
    return { key, bytes: new Uint8Array(await blob.arrayBuffer()) };
  }
}
