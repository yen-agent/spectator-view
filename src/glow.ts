import { surface } from "./surface";
/** Two blurred copies of the entire projected panel. No brightness cutoff
 * and no camera pixels. Progressive scaling supplies the blur on browsers without filters.
 */
export class PanelGlow {
  private buffers: HTMLCanvasElement[] = [];
  private surface(level: number, width: number, height: number) {
    const c = (this.buffers[level] ??= surface());
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
    }
    return c.getContext("2d")!;
  }
  // Each bilinear 2:1 reduction averages adjacent pixels, preserving even
  // one-pixel strokes that disappear with a single large downsample.
  private half(source: HTMLCanvasElement, index: number) {
    const w = Math.ceil(source.width / 2),
      h = Math.ceil(source.height / 2);
    const c = this.surface(index, w, h);
    c.drawImage(source, 0, 0, w, h);
    return c.canvas;
  }
  apply(ctx: CanvasRenderingContext2D, intensity: number) {
    if (intensity <= 0) return;
    const { width, height } = ctx.canvas;
    const half = this.half(ctx.canvas, 0);
    const near = this.half(half, 1);
    // Combine the tight and broad halos here so the camera render path
    // only pays for one full-screen additive blend.
    const soft = this.surface(2, near.width, near.height);
    soft.save();
    soft.globalCompositeOperation = "copy";
    if (typeof ctx.filter === "string") {
      soft.filter = "blur(1.2px)";
      soft.drawImage(near, 0, 0);
    } else {
      const far = this.half(near, 3);
      soft.drawImage(far, 0, 0, near.width, near.height);
    }
    soft.restore();
    const c = near.getContext("2d")!;
    c.save();
    c.globalCompositeOperation = "lighter";
    c.drawImage(soft.canvas, 0, 0);
    c.restore();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = intensity;
    ctx.drawImage(near, 0, 0, width, height);
    ctx.restore();
  }
}
