import { cover, displayTransform, type Pose } from "./pose";
import { PanelGlow } from "./glow";
import { PanelRenderer, screenPlane, quad } from "./project";
import { surface } from "./surface";

export type Look = {
  flipped: boolean;
  fixed: boolean;
  mirrorUI: boolean;
  audience: boolean;
  size: number;
  horizontal: number;
  vertical: number;
  tiltDegrees: number;
  distance: number;
  glow: number;
  blend: "lighter" | "screen";
  tint: number;
  color: string;
  stability: number;
};

export class Panel {
  private panel = new PanelRenderer();
  readonly cameraLayer = surface();
  readonly overlay = surface();
  private glow = new PanelGlow();
  separate = false;
  clipped = false;
  // Screen-space derivatives of panel position per unit of slider offset.
  basis = [1, 0, 0, 1];
  private fit(c: HTMLCanvasElement, w: number, h: number) {
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c.getContext("2d")!;
  }

  composite(
    output: CanvasRenderingContext2D,
    frame: HTMLCanvasElement | undefined,
    look: Look,
    at: number,
    pose: Pose | undefined,
    sample?: { w: number; h: number },
  ) {
    const { width: w, height: h } = output.canvas;
    const {
      flipped,
      fixed,
      mirrorUI,
      audience,
      size,
      horizontal,
      vertical,
      tiltDegrees,
      distance,
      glow,
      blend,
      tint,
      color,
    } = look;
    const faceMode = !!sample;
    if (tint > 0) {
      output.save();
      output.globalAlpha = Math.min(0.9, tint);
      output.fillStyle = color;
      output.fillRect(0, 0, w, h);
      output.restore();
    }
    if (this.separate)
      this.fit(this.cameraLayer, w, h).drawImage(output.canvas, 0, 0);
    // Without a separate layer or bloom, composite directly. This avoids
    // drawing an additional full-resolution texture on every video frame.
    const panel =
      this.separate || glow > 0 ? this.fit(this.overlay, w, h) : output;
    if (panel !== output) {
      panel.fillStyle = "#000";
      panel.fillRect(0, 0, w, h);
    }
    this.clipped = false;
    if (!frame) return;
    const aspect = frame.height / frame.width;
    panel.save();
    if (panel === output) panel.globalCompositeOperation = blend;
    this.basis = [w * 0.15, 0, 0, h * 0.12];
    if (faceMode && !fixed) {
      if (pose && sample) {
        const opacity = Math.min(
          1,
          Math.max(0, 1 - (at - pose.seenAt - 300) / 700),
        );
        const plane = displayTransform(
          pose,
          sample.w,
          sample.h,
          flipped,
          distance,
          size,
          horizontal,
          vertical,
          tiltDegrees,
        );
        if (plane && opacity > 0) {
          const crop = cover(sample.w, sample.h, w, h);
          panel.globalAlpha = opacity;
          const projected = screenPlane(plane, crop, w, h, aspect, audience);
          this.basis = [
            -projected.a / size,
            -projected.b / size,
            projected.c / size,
            projected.d / size,
          ];
          this.clipped = quad(projected, aspect).some(
            (q) =>
              q.depth <= 0 ||
              q.x < 0 ||
              q.y < 0 ||
              q.x > w * q.depth ||
              q.y > h * q.depth,
          );
          this.panel.draw(panel, frame, projected, mirrorUI);
        }
      }
    } else {
      const width = Math.min(
          w * 0.92,
          (h - 24) / aspect,
          (w * (faceMode ? 0.65 : 0.86) * size) / 1.6,
        ),
        height = width * aspect;
      const x = Math.max(
        width / 2,
        Math.min(w - width / 2, w * (0.5 + horizontal * 0.15)),
      );
      const y = Math.max(
        height / 2,
        Math.min(
          h - height / 2,
          h * ((faceMode ? 0.4 : 0.5) + vertical * 0.12),
        ),
      );
      const tilt = (tiltDegrees * Math.PI) / 180;
      if (tilt) {
        // Fixed placement has no head pose: tilt a flat panel about its centre
        // with a mild perspective, through the same projective renderer.
        const focal = 1.6 * Math.max(w, h);
        this.panel.draw(
          panel,
          frame,
          {
            x,
            y,
            a: -width,
            b: 0,
            c: 0,
            d: width * Math.cos(tilt),
            du: 0,
            dv: -(width * Math.sin(tilt)) / focal,
          },
          mirrorUI,
        );
      } else {
        panel.translate(x, y);
        if (mirrorUI) panel.scale(-1, 1);
        panel.drawImage(frame, -width / 2, -height / 2, width, height);
      }
    }
    panel.restore();
    if (panel === output) return;
    this.glow.apply(panel, glow);
    output.save();
    output.globalCompositeOperation = blend;
    output.drawImage(this.overlay, 0, 0);
    output.restore();
  }
}
