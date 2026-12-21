// Some browser encoders label limited-range AVC samples as full-range in
// the MP4 container. Only change the nclx range bit, never the pictures.
// Studio writes fragmented files with a small moov before the media data.
const headerLimit = 64 * 1024;

type Box = { start: number; end: number; type: string };
function* boxes(data: DataView, start: number, end: number): Generator<Box> {
  while (start + 8 <= end) {
    const size = data.getUint32(start);
    if (size < 8 || start + size > end) return;
    const type = String.fromCharCode(
      ...new Uint8Array(data.buffer, start + 4, 4),
    );
    yield { start: start + 8, end: start + size, type };
    start += size;
  }
}

// Read the range signalled by the encoder in the AVC sequence parameter
// set. Unsupported profiles, custom scaling lists and truncated data are
// left alone. All reads and loops are bounded by the parameter set.
function signalRange(
  sps: Uint8Array,
): "limited" | "full" | "unspecified" | undefined {
  if ((sps[0] & 31) !== 7 || sps.length < 5) return;
  const bytes = sps.filter(
    (x, i) => !(x === 3 && sps[i - 1] === 0 && sps[i - 2] === 0),
  );
  let pos = 32; // NAL header, profile, constraint flags and level
  function bits(n: number) {
    if (pos + n > bytes.length * 8) throw Error("Truncated AVC header");
    let value = 0;
    for (let i = 0; i < n; i++, pos++)
      value = value * 2 + ((bytes[pos >> 3] >> (7 - (pos & 7))) & 1);
    return value;
  }
  function ue() {
    let n = 0;
    while (!bits(1)) if (++n > 30) throw Error("Invalid AVC integer");
    return 2 ** n - 1 + bits(n);
  }
  ue(); // sequence id
  if (bytes[1] === 100) {
    const chroma = ue();
    if (chroma > 3) return;
    if (chroma === 3) bits(1);
    ue();
    ue();
    bits(1);
    if (bits(1)) return; // custom scaling matrix
  } else if (![66, 77, 88].includes(bytes[1])) return;
  ue(); // frame number
  const order = ue();
  if (order === 0) ue();
  else if (order === 1) {
    bits(1);
    ue();
    ue();
    const cycle = ue();
    if (cycle > 255) return;
    for (let i = 0; i < cycle; i++) ue();
  } else if (order !== 2) return;
  ue();
  bits(1); // reference frames and gaps
  ue();
  ue(); // dimensions
  if (!bits(1)) bits(1);
  bits(1); // direct 8x8 inference
  if (bits(1)) for (let i = 0; i < 4; i++) ue(); // cropping
  if (!bits(1)) return "unspecified"; // no VUI
  if (bits(1) && bits(8) === 255) bits(32); // aspect ratio
  if (bits(1)) bits(1); // overscan
  if (!bits(1)) return "unspecified";
  bits(3); // video format
  return bits(1) ? "full" : "limited";
}

function correction(data: DataView, entry: Box) {
  // A VisualSampleEntry has 78 bytes before its child boxes.
  const children = [...boxes(data, entry.start + 78, entry.end)];
  const color = children.find((b) => b.type === "colr");
  const config = children.find((b) => b.type === "avcC");
  if (
    !color ||
    !config ||
    color.end - color.start !== 11 ||
    config.end - config.start < 9
  )
    return;
  const c = color.start,
    a = config.start;
  if (data.getUint32(c) !== 0x6e636c78 || !(data.getUint8(c + 10) & 128))
    return;
  if (data.getUint8(a) !== 1 || (data.getUint8(a + 5) & 31) !== 1) return;
  const length = data.getUint16(a + 6);
  if (!length || a + 8 + length > config.end) return;
  const sps = new Uint8Array(data.buffer, a + 8, length);
  const range = signalRange(sps);
  // A second known case: the Studio re-render has no AVC range signal,
  // but inherits the canvas's full-range sRGB tag. Restrict this fallback
  // to the observed encoder signature, never infer range from scene content.
  const canvasTag =
    data.getUint16(c + 4) === 1 &&
    data.getUint16(c + 6) === 13 &&
    data.getUint16(c + 8) === 1;
  const compressor = String.fromCharCode(
    ...new Uint8Array(data.buffer, entry.start + 43, 10),
  );
  if (
    range === "limited" ||
    (range === "unspecified" &&
      canvasTag &&
      compressor === "Mediabunny" &&
      sps[0] === 0x27 &&
      sps[1] === 66 &&
      sps[2] === 0)
  )
    return c + 10;
}

function rangeByte(data: DataView) {
  const path = ["moov", "trak", "mdia", "minf", "stbl", "stsd"];
  let parents: Box[] = [{ start: 0, end: data.byteLength, type: "" }];
  for (const type of path)
    parents = parents.flatMap((parent) =>
      [...boxes(data, parent.start, parent.end)].filter((b) => b.type === type),
    );
  for (const stsd of parents) {
    for (const entry of boxes(data, stsd.start + 8, stsd.end)) {
      if (entry.type !== "avc1") continue;
      const offset = correction(data, entry);
      if (offset !== undefined) return offset;
    }
  }
}

export async function videoFile(
  blob: Blob,
  { name, type }: { name: string; type: string },
) {
  if (/^video\/mp4\b/i.test(type)) {
    try {
      const header = new DataView(
        await blob.slice(0, headerLimit).arrayBuffer(),
      );
      const offset = rangeByte(header);
      if (offset !== undefined) {
        const flag = Uint8Array.of(header.getUint8(offset) & 0x7f);
        return new File(
          [blob.slice(0, offset), flag, blob.slice(offset + 1)],
          name,
          { type },
        );
      }
    } catch {
      // Even if metadata is unreadable, preserve the original download.
    }
  }
  return new File([blob], name, { type });
}
