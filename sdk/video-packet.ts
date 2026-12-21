import { MAX_FRAME_BYTES } from "./protocol.js";

// SVV1. Codecs are single bits so Studio can advertise a supported subset.
export const AVC = 1,
  VP8 = 2,
  WEBP = 4;
export type Codec = typeof AVC | typeof VP8 | typeof WEBP;
export const codecName = (codec: Codec) =>
  codec === AVC ? "avc1.42001f" : codec === VP8 ? "vp8" : "image/webp";
export type VideoSample = {
  codec: Codec;
  key: boolean;
  continuous: boolean;
  width: number;
  height: number;
  capturedAt: number;
  bytes: Uint8Array<ArrayBuffer>;
};
const MAGIC = 0x53565631;
export const HEADER = 22;
export function packVideo(seq: number, sample: VideoSample) {
  const packet = new ArrayBuffer(HEADER + sample.bytes.length);
  const v = new DataView(packet);
  v.setUint32(0, MAGIC);
  v.setUint32(4, seq);
  v.setFloat64(8, sample.capturedAt);
  v.setUint16(16, sample.width);
  v.setUint16(18, sample.height);
  v.setUint8(20, sample.codec);
  v.setUint8(21, Number(sample.key) | (Number(sample.continuous) << 1));
  new Uint8Array(packet, HEADER).set(sample.bytes);
  return packet;
}

export function unpackVideo(packet: ArrayBuffer) {
  if (packet.byteLength < HEADER + 5 || packet.byteLength > MAX_FRAME_BYTES)
    return null;
  const v = new DataView(packet);
  if (v.getUint32(0) !== MAGIC) return null;
  const seq = v.getUint32(4),
    capturedAt = v.getFloat64(8),
    width = v.getUint16(16),
    height = v.getUint16(18),
    codec = v.getUint8(20),
    flags = v.getUint8(21);
  if (
    !seq ||
    !Number.isFinite(capturedAt) ||
    !width ||
    width > 1024 ||
    !height ||
    height > 1024 ||
    flags > 3 ||
    (codec !== AVC && codec !== VP8 && codec !== WEBP)
  )
    return null;
  const key = !!(flags & 1),
    continuous = !!(flags & 2);
  const bytes = new Uint8Array(packet, HEADER);
  if (codec === AVC) {
    // Annex B start code, including the optional leading zero.
    if (
      bytes[0] ||
      bytes[1] ||
      !(bytes[2] === 1 || (bytes[2] === 0 && bytes[3] === 1))
    )
      return null;
  } else if (codec === VP8) {
    if (key !== !(bytes[0] & 1)) return null;
    if (
      key &&
      (bytes.length < 10 ||
        bytes[3] !== 0x9d ||
        bytes[4] !== 1 ||
        bytes[5] !== 0x2a ||
        (v.getUint16(HEADER + 6, true) & 0x3fff) !== width ||
        (v.getUint16(HEADER + 8, true) & 0x3fff) !== height)
    )
      return null;
  } else if (
    bytes.length < 20 ||
    v.getUint32(HEADER) !== 0x52494646 ||
    v.getUint32(HEADER + 8) !== 0x57454250 ||
    v.getUint32(HEADER + 4, true) + 8 !== bytes.length
  )
    return null;
  const scene: VideoSample = {
    codec,
    key,
    continuous,
    capturedAt,
    width,
    height,
    bytes,
  };
  return { type: "frame" as const, seq, scene };
}
