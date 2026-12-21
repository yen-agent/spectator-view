export const WIDTH = 576,
  HEIGHT = 288,
  MAX_FRAME_BYTES = 768 * 1024;
export type Box = {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  border: number;
  borderColor: number;
  padding: number;
  radius: number;
};
export type TextBox = Box & { kind: "text"; text: string; brightness: number };
export type ListBox = Box & {
  kind: "list";
  items: string[];
  selected: number;
  selectionKnown: boolean;
};
export type ImageBox = Box & {
  kind: "image";
  data: string;
  format: "gray4" | "encoded";
};
export type Layer = TextBox | ListBox | ImageBox;
export type Scene = {
  version: 1;
  width: 576;
  height: 288;
  revision: number;
  capturedAt: number;
  layers: Layer[];
  ended: boolean;
};
export type Session = {
  pin: string;
  id: string;
  token: string;
  expiresAt: number;
};
export function emptyScene(): Scene {
  return {
    version: 1,
    width: 576,
    height: 288,
    revision: 0,
    capturedAt: Date.now(),
    layers: [],
    ended: false,
  };
}
export function validScene(value: unknown): value is Scene {
  const s = value as Scene;
  if (
    !s ||
    s.version !== 1 ||
    s.width !== WIDTH ||
    s.height !== HEIGHT ||
    !Number.isSafeInteger(s.revision) ||
    s.revision < 0 ||
    !Number.isFinite(s.capturedAt) ||
    typeof s.ended !== "boolean" ||
    !Array.isArray(s.layers) ||
    s.layers.length > 12
  )
    return false;
  const ids = new Set<number>();
  let text = 0,
    images = 0;
  for (const l of s.layers) {
    if (
      !l ||
      !Number.isInteger(l.id) ||
      ids.has(l.id) ||
      typeof l.name !== "string" ||
      l.name.length > 64
    )
      return false;
    ids.add(l.id);
    if (
      ![
        l.x,
        l.y,
        l.width,
        l.height,
        l.z,
        l.border,
        l.borderColor,
        l.padding,
        l.radius,
      ].every(Number.isFinite) ||
      l.x < 0 ||
      l.y < 0 ||
      l.width < 0 ||
      l.height < 0 ||
      l.x + l.width > 576 ||
      l.y + l.height > 288 ||
      l.border < 0 ||
      l.border > 5 ||
      l.padding < 0 ||
      l.padding > 32
    )
      return false;
    if (l.kind === "text") {
      if (
        ++text > 8 ||
        typeof l.text !== "string" ||
        l.text.length > 4000 ||
        !Number.isFinite(l.brightness)
      )
        return false;
    } else if (l.kind === "list") {
      if (
        ++text > 8 ||
        !Array.isArray(l.items) ||
        l.items.length > 20 ||
        l.items.some((v) => typeof v !== "string" || v.length > 128) ||
        !Number.isInteger(l.selected) ||
        typeof l.selectionKnown !== "boolean"
      )
        return false;
    } else if (l.kind === "image") {
      if (
        ++images > 4 ||
        typeof l.data !== "string" ||
        l.data.length > 350000 ||
        !["gray4", "encoded"].includes(l.format) ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(l.data)
      )
        return false;
      if (
        l.format === "gray4" &&
        l.data &&
        Math.floor((l.data.length * 3) / 4) -
          (l.data.endsWith("==") ? 2 : l.data.endsWith("=") ? 1 : 0) !==
          Math.ceil((l.width * l.height) / 2)
      )
        return false;
    } else return false;
  }
  return true;
}
export function bytes64(value: Uint8Array) {
  let out = "";
  for (let i = 0; i < value.length; i += 16384)
    out += String.fromCharCode(...value.subarray(i, i + 16384));
  return btoa(out);
}
export function from64(value: string) {
  const s = atob(value),
    bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

export type Platform = "g2" | "mrbd";
export type RasterScene = {
  capturedAt: number;
  width: number;
  height: number;
  image: string;
};
// A closed, versioned schema for the built-in MRBD animation. Only the
// renderer bundled with Studio runs. No drawing commands or scripts on the wire.
export type ViewFrame = {
  view: 1;
  capturedAt: number;
  time: number;
  pulse: {
    kind: "up" | "down" | "left" | "right" | "back" | "select";
    at: number;
    count: number;
  } | null;
};
export function isViewFrame(value: unknown): value is ViewFrame {
  const s = value as ViewFrame;
  if (
    !s ||
    s.view !== 1 ||
    Object.keys(s).length !== 4 ||
    !Number.isFinite(s.capturedAt) ||
    !Number.isFinite(s.time) ||
    s.time < 0
  )
    return false;
  const p = s.pulse;
  return (
    p === null ||
    (!!p &&
      Object.keys(p).length === 3 &&
      ["up", "down", "left", "right", "back", "select"].includes(p.kind) &&
      Number.isFinite(p.at) &&
      p.at >= 0 &&
      p.at <= s.time &&
      Number.isSafeInteger(p.count) &&
      p.count > 0)
  );
}
export type DisplayFrame = Scene | RasterScene | ViewFrame;
export function isRaster(v: unknown): v is RasterScene {
  if (!v || typeof v !== "object") return false;
  const s = v as RasterScene;
  return (
    Number.isFinite(s.capturedAt) &&
    [s.width, s.height].every(
      (n) => Number.isInteger(n) && n > 0 && n <= 1024,
    ) &&
    typeof s.image === "string" &&
    s.image.length < MAX_FRAME_BYTES &&
    /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(s.image)
  );
}
export function timestamp() {
  return performance.timeOrigin + performance.now();
}

// SVJ1 WebSocket packet, big endian. One complete JPEG per message, so
// any older picture can be skipped without invalidating the next picture.
const JPEG_MAGIC = 0x53564a31;
export const JPEG_HEADER = 20;
export type BinaryRaster = {
  width: number;
  height: number;
  capturedAt: number;
  image: Uint8Array<ArrayBuffer>;
};
export type CaptureFrame = DisplayFrame | BinaryRaster;

export function packJpeg(seq: number, scene: RasterScene | BinaryRaster) {
  const bytes =
    typeof scene.image === "string"
      ? from64(scene.image.slice(scene.image.indexOf(",") + 1))
      : scene.image;
  if (bytes.byteLength + JPEG_HEADER > MAX_FRAME_BYTES)
    throw Error("Display frame too large");
  const packet = new ArrayBuffer(JPEG_HEADER + bytes.byteLength);
  const view = new DataView(packet);
  view.setUint32(0, JPEG_MAGIC);
  view.setUint32(4, seq);
  view.setFloat64(8, scene.capturedAt);
  view.setUint16(16, scene.width);
  view.setUint16(18, scene.height);
  new Uint8Array(packet, JPEG_HEADER).set(bytes);
  return packet;
}

export function unpackJpeg(packet: ArrayBuffer) {
  if (
    packet.byteLength > MAX_FRAME_BYTES ||
    packet.byteLength < JPEG_HEADER + 5
  )
    return null;
  const view = new DataView(packet);
  if (view.getUint32(0) !== JPEG_MAGIC) return null;
  const seq = view.getUint32(4),
    capturedAt = view.getFloat64(8),
    width = view.getUint16(16),
    height = view.getUint16(18);
  if (
    !seq ||
    !Number.isFinite(capturedAt) ||
    !width ||
    width > 1024 ||
    !height ||
    height > 1024
  )
    return null;
  const image = new Uint8Array(packet, JPEG_HEADER);
  if (
    image[0] !== 255 ||
    image[1] !== 216 ||
    image[2] !== 255 ||
    image.at(-2) !== 255 ||
    image.at(-1) !== 217
  )
    return null;
  return {
    type: "frame" as const,
    seq,
    scene: { width, height, capturedAt, image },
  };
}
