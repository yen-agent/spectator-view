import { getTextWidth } from "@evenrealities/pretext";
import { from64, type Scene, type Layer, type Box } from "../sdk/protocol";
export function wrapText(text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (getTextWidth(line + word) <= width) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = "";
      for (const char of Array.from(word)) {
        if (line && getTextWidth(line + char) > width) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
export class Mirror {
  canvas = document.createElement("canvas");
  private generation = 0;
  private images = new Map<
    number,
    { data: string; bitmap: CanvasImageSource }
  >();
  scene: Scene | null = null;
  constructor() {
    this.canvas.width = 576;
    this.canvas.height = 288;
  }
  async update(scene: Scene) {
    const generation = ++this.generation;
    const images = new Map<
      number,
      { data: string; bitmap: CanvasImageSource }
    >();
    for (const l of scene.layers) {
      if (l.kind !== "image" || !l.data) continue;
      const cached = this.images.get(l.id);
      if (cached?.data === l.data) {
        images.set(l.id, cached);
        continue;
      }
      if (l.format === "gray4") {
        const canvas = document.createElement("canvas");
        canvas.width = l.width;
        canvas.height = l.height;
        const c = canvas.getContext("2d")!,
          out = c.createImageData(l.width, l.height),
          bytes = from64(l.data);
        for (let i = 0; i < l.width * l.height; i++) {
          const level = (i % 2 ? bytes[i >> 1] & 15 : bytes[i >> 1] >> 4) * 17;
          out.data[i * 4] = Math.round(level * 0.2);
          out.data[i * 4 + 1] = level;
          out.data[i * 4 + 2] = Math.round(level * 0.32);
          out.data[i * 4 + 3] = 255;
        }
        c.putImageData(out, 0, 0);
        images.set(l.id, { data: l.data, bitmap: canvas });
      } else {
        const bytes = from64(l.data);
        if (
          !(
            (bytes[0] === 137 && bytes[1] === 80) ||
            (bytes[0] === 255 && bytes[1] === 216) ||
            (bytes[0] === 82 && bytes[1] === 73)
          )
        )
          continue;
        try {
          const blob = new Blob([bytes as BlobPart]);
          const bitmap = await createImageBitmap(blob);
          if (generation !== this.generation) {
            bitmap.close();
            return;
          }
          const converted = document.createElement("canvas");
          converted.width = l.width;
          converted.height = l.height;
          const cc = converted.getContext("2d")!;
          cc.drawImage(bitmap, 0, 0, l.width, l.height);
          const pixels = cc.getImageData(0, 0, l.width, l.height);
          for (let i = 0; i < pixels.data.length; i += 4) {
            const level =
              Math.round(
                (pixels.data[i] * 0.299 +
                  pixels.data[i + 1] * 0.587 +
                  pixels.data[i + 2] * 0.114) /
                  17,
              ) * 17;
            pixels.data[i] = level * 0.2;
            pixels.data[i + 1] = level;
            pixels.data[i + 2] = level * 0.32;
          }
          cc.putImageData(pixels, 0, 0);
          bitmap.close();
          images.set(l.id, { data: l.data, bitmap: converted });
        } catch {
          /* A bad image does not erase the other layers. */
        }
      }
    }
    if (generation !== this.generation) return;
    for (const [id, entry] of this.images)
      if (images.get(id) !== entry && "close" in entry.bitmap)
        (entry.bitmap as ImageBitmap).close();
    this.images = images;
    this.scene = scene;
    this.draw();
  }
  private clip(c: CanvasRenderingContext2D, b: Box) {
    c.beginPath();
    c.rect(b.x, b.y, b.width, b.height);
    c.clip();
    if (b.border) {
      c.lineWidth = b.border;
      c.strokeStyle = `rgba(65,255,90,${b.borderColor / 15})`;
      c.strokeRect(
        b.x + b.border / 2,
        b.y + b.border / 2,
        b.width - b.border,
        b.height - b.border,
      );
    }
  }
  private line(
    c: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
  ) {
    for (const char of Array.from(text)) {
      const width = getTextWidth(char);
      c.fillText(char, x, y, width || undefined);
      x += width;
    }
  }
  draw() {
    const c = this.canvas.getContext("2d")!;
    c.clearRect(0, 0, 576, 288);
    if (!this.scene || this.scene.ended) return;
    c.font = "22px Arial, sans-serif";
    c.textBaseline = "top";
    for (const l of [...this.scene.layers].sort((a, b) => a.z - b.z)) {
      c.save();
      this.clip(c, l);
      const inset = l.border + l.padding;
      if (l.kind === "text") {
        c.fillStyle = `rgba(65,255,90,${[0.18, 0.32, 0.5, 0.75, 1][Math.max(0, Math.min(4, l.brightness))]})`;
        const lines = wrapText(l.text, l.width - inset * 2);
        lines.forEach((text, i) =>
          this.line(c, text, l.x + inset, l.y + inset + i * 27),
        );
      } else if (l.kind === "image") {
        const image = this.images.get(l.id)?.bitmap;
        if (image) c.drawImage(image, l.x, l.y, l.width, l.height);
      } else {
        c.fillStyle = "#41ff5a";
        const first = Math.max(0, l.selected - Math.floor(l.height / 40) + 1);
        l.items.slice(first).forEach((text, i) => {
          const y = l.y + i * 40;
          if (i + first === l.selected) {
            c.strokeStyle = "#41ff5a";
            c.lineWidth = 1;
            c.strokeRect(l.x + 1, y + 1, l.width - 2, 38);
          }
          this.line(c, text, l.x + 12, y + 6);
        });
      }
      c.restore();
    }
  }
}
