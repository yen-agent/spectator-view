import { zlibSync } from "fflate";

// PNG supports the display's 4-bit grayscale natively. Keep two pixels per
// byte, with filter 0 on each scanline, instead of expanding to an RGBA PNG.
export function grayPng(pixels: Uint8Array, width: number, height: number) {
  const stride = width / 2;
  if (width % 2 || pixels.length !== stride * height)
    throw Error("Invalid G2 scanline size");
  const rows = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++)
    rows.set(
      pixels.subarray(y * stride, (y + 1) * stride),
      y * (stride + 1) + 1,
    );
  const data = zlibSync(rows, { level: 2 });
  const header = new Uint8Array(13);
  const dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, width);
  dimensions.setUint32(4, height);
  header[8] = 4;
  const bytes = new Uint8Array(8 + 3 * 12 + header.length + data.length);
  const view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let pos = 8;
  function chunk(name: string, body: Uint8Array) {
    view.setUint32(pos, body.length);
    pos += 4;
    const start = pos;
    for (const char of name) bytes[pos++] = char.charCodeAt(0);
    bytes.set(body, pos);
    pos += body.length;
    let crc = -1;
    for (let i = start; i < pos; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    view.setUint32(pos, ~crc);
    pos += 4;
  }
  chunk("IHDR", header);
  chunk("IDAT", data);
  chunk("IEND", new Uint8Array());
  return bytes;
}
