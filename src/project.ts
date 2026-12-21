import { surface } from "./surface";
import type { displayTransform } from "./pose";
type Plane = NonNullable<ReturnType<typeof displayTransform>>;

// Camera coordinates to output pixels. Audience framing fits the projected
// corners using a uniform scale, preserving the vanishing points.
export function screenPlane(
  p: Plane,
  crop: { scale: number; x: number; y: number },
  w: number,
  h: number,
  aspect: number,
  fit: boolean,
) {
  const { scale: s } = crop;
  const plane = {
    ...p,
    x: p.x * s + crop.x,
    y: p.y * s + crop.y,
    a: p.a * s,
    b: p.b * s,
    c: p.c * s,
    d: p.d * s,
  };
  if (!fit) return plane;
  const corners = quad(plane, aspect);
  if (corners.some((q) => q.depth <= 0.02)) return plane;
  const xs = corners.map((q) => q.x / q.depth - plane.x),
    ys = corners.map((q) => q.y / q.depth - plane.y);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys);
  const k = Math.min(1, (0.92 * w) / (right - left), (h - 24) / (bottom - top));
  return {
    ...plane,
    a: plane.a * k,
    b: plane.b * k,
    c: plane.c * k,
    d: plane.d * k,
    x: Math.max(-left * k, Math.min(w - right * k, plane.x)),
    y: Math.max(12 - top * k, Math.min(h - 12 - bottom * k, plane.y)),
  };
}

export function quad(p: Plane, aspect: number) {
  return [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([s, t]) => {
    const u = s - 0.5,
      v = (t - 0.5) * aspect,
      depth = 1 + p.du * u + p.dv * v;
    return {
      x: p.x * depth + p.a * u + p.c * v,
      y: p.y * depth + p.b * u + p.d * v,
      depth,
      s,
      t,
    };
  });
}

function gpuRenderer() {
  const canvas = surface();
  const options: WebGLContextAttributes = {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
  };
  // WebGL 2 can filter non-power-of-two displays at reduced scales. This
  // keeps fine strokes from flickering during subpixel head movement.
  const gl2 = canvas.getContext("webgl2", options);
  const gl = gl2 ?? canvas.getContext("webgl", options);
  if (!gl) return null;
  const program = gl.createProgram()!;
  function shader(type: number, source: string) {
    const shader = gl!.createShader(type)!;
    gl!.shaderSource(shader, source);
    gl!.compileShader(shader);
    gl!.attachShader(program, shader);
    gl!.deleteShader(shader);
  }
  shader(
    gl.VERTEX_SHADER,
    `
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 coord;
  void main(){
   coord=uv;
   gl_Position=vec4(position.xy,0.,position.z);
  }`,
  );
  shader(
    gl.FRAGMENT_SHADER,
    `
  precision mediump float;
  uniform sampler2D panel;
  varying vec2 coord;
  void main(){ gl_FragColor=texture2D(panel,coord); }`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  for (const [name, n, offset] of [
    ["position", 3, 0],
    ["uv", 2, 12],
  ] as const) {
    const i = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 20, offset);
  }
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let last: HTMLCanvasElement | undefined;
  let lost = false;
  canvas.addEventListener("webglcontextlost", () => {
    lost = true;
  });
  return (
    ctx: CanvasRenderingContext2D,
    image: HTMLCanvasElement,
    p: Plane,
    mirror: boolean,
  ) => {
    if (lost || gl.isContextLost()) return false;
    // Rasterize the projected panel at output pixel density, limited to
    // its visible bounds. Round allocations up so minor motion can reuse them.
    const corners = quad(p, image.height / image.width);
    const { width, height } = ctx.canvas;
    let x0 = 0,
      y0 = 0,
      x1 = width,
      y1 = height;
    if (corners.every((q) => q.depth > 0)) {
      const xs = corners.map((v) => v.x / v.depth),
        ys = corners.map((v) => v.y / v.depth);
      x0 = Math.max(0, Math.floor(Math.min(...xs)) - 1);
      y0 = Math.max(0, Math.floor(Math.min(...ys)) - 1);
      x1 = Math.min(width, Math.ceil(Math.max(...xs)) + 1);
      y1 = Math.min(height, Math.ceil(Math.max(...ys)) + 1);
    }
    if (x1 <= x0 || y1 <= y0) return true;
    const w = x1 - x0,
      h = y1 - y0;
    if (canvas.width < w || canvas.width > width)
      canvas.width = Math.min(width, Math.ceil(w / 256) * 256);
    if (canvas.height < h || canvas.height > height)
      canvas.height = Math.min(height, Math.ceil(h / 256) * 256);
    gl.viewport(0, canvas.height - h, w, h);
    if (last !== image) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image,
      );
      gl2?.generateMipmap(gl.TEXTURE_2D);
      last = image;
    }
    // Supplying clip-space w lets the GPU interpolate texture coordinates
    // correctly across the entire panel, even across the triangle diagonal.
    const vertices = corners.flatMap(({ x, y, depth, s, t }) => [
      (2 * (x - x0 * depth)) / w - depth,
      depth - (2 * (y - y0 * depth)) / h,
      depth,
      mirror ? s : 1 - s,
      t,
    ]);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STREAM_DRAW);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ctx.drawImage(canvas, 0, 0, w, h, x0, y0, w, h);
    return true;
  };
}

// Inverse perspective map for browsers without WebGL. Sample only pixels
// inside the projected bounding box and keep the result in the recording.
export class PanelRenderer {
  private gpu: ReturnType<typeof gpuRenderer> | undefined;
  private surface?: CanvasRenderingContext2D;
  private pixels?: ImageData;
  private last?: HTMLCanvasElement;
  draw(
    ctx: CanvasRenderingContext2D,
    image: HTMLCanvasElement,
    p: Plane,
    mirror: boolean,
  ) {
    if (this.gpu === undefined) this.gpu = gpuRenderer();
    if (this.gpu?.(ctx, image, p, mirror)) return;
    const c = (this.surface ??= surface().getContext("2d")!);
    const { width: w, height: h } = ctx.canvas;
    if (c.canvas.width !== w || c.canvas.height !== h) {
      c.canvas.width = w;
      c.canvas.height = h;
    }
    const aspect = image.height / image.width;
    const corners = quad(p, aspect);
    let x0 = 0,
      y0 = 0,
      x1 = w,
      y1 = h;
    if (corners.every((q) => q.depth > 0)) {
      const xs = corners.map((q) => q.x / q.depth),
        ys = corners.map((q) => q.y / q.depth);
      x0 = Math.max(0, Math.floor(Math.min(...xs)));
      x1 = Math.min(w, Math.ceil(Math.max(...xs)));
      y0 = Math.max(0, Math.floor(Math.min(...ys)));
      y1 = Math.min(h, Math.ceil(Math.max(...ys)));
    }
    if (x0 >= x1 || y0 >= y1) return;
    if (this.last !== image) {
      this.pixels = image
        .getContext("2d")!
        .getImageData(0, 0, image.width, image.height);
      this.last = image;
    }
    const input = new Uint32Array(this.pixels!.data.buffer);
    const out = c.createImageData(x1 - x0, y1 - y0),
      data = new Uint32Array(out.data.buffer);
    const det = p.a * p.d - p.b * p.c;
    if (Math.abs(det) < 0.001) return;
    let i = 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++, i++) {
        const dx = x + 0.5 - p.x,
          dy = y + 0.5 - p.y;
        const a = (p.d * dx - p.c * dy) / det,
          b = (p.a * dy - p.b * dx) / det;
        const invDepth = 1 - p.du * a - p.dv * b;
        if (invDepth <= 0) continue;
        const s = 0.5 + ((mirror ? 1 : -1) * a) / invDepth,
          t = 0.5 + b / (invDepth * aspect);
        if (s >= 0 && s < 1 && t >= 0 && t < 1)
          data[i] =
            input[
              Math.floor(t * image.height) * image.width +
                Math.floor(s * image.width)
            ];
      }
    c.putImageData(out, x0, y0);
    ctx.drawImage(c.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  }
}
