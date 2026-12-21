import { test } from "node:test";
import assert from "node:assert/strict";
import { videoFile } from "../src/video-range";

function box(type: string, ...parts: Buffer[]) {
  const size = Buffer.alloc(4);
  const bytes = Buffer.concat([size, Buffer.from(type), ...parts]);
  bytes.writeUInt32BE(bytes.length);
  return bytes;
}

// Short AVC parameter sets only. No user imagery or audio in these fixtures.
const quick = "2742c01f898a300a00b74d40808081e10084d0";
const high = "27420028ab403c0113f2a0";
const full = "2764001fac566014016e9b80868081";
const limited = "27640028ac56501e0089f966a021a02040";

function mp4(sps: string, compressor = "Mediabunny", flag = 128) {
  const sample = Buffer.alloc(78);
  sample[42] = compressor.length;
  sample.write(compressor, 43);
  const sequence = Buffer.from(sps, "hex");
  const config = box(
    "avcC",
    Buffer.from([1, ...sequence.subarray(1, 4), 255, 225, 0, sequence.length]),
    sequence,
    Buffer.from([1, 0, 4, 0x28, 0xce, 0x3c, 0x80]),
  );
  const color = box(
    "colr",
    Buffer.from("nclx"),
    Buffer.from([0, 1, 0, 13, 0, 1, flag]),
  );
  const stsd = box(
    "stsd",
    Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]),
    box("avc1", sample, config, color),
  );
  const track = box("trak", box("mdia", box("minf", box("stbl", stsd))));
  return Buffer.concat([
    box("ftyp", Buffer.from("iso5")),
    box("moov", box("trak", box("mdia")), track),
    box("mdat", color, Buffer.alloc(100000, 127)),
  ]);
}
const prepare = (bytes: Buffer, type = "video/mp4;codecs=avc1") =>
  videoFile(new Blob([bytes]), { name: "take.mp4", type });

test("fix only the MP4 range flag for conflicting Quick and unmarked High output", async () => {
  for (const [sps, compressor] of [
    [quick, ""],
    [high, "Mediabunny"],
    [limited, "Mediabunny"],
  ]) {
    const bytes = mp4(sps, compressor);
    const file = await prepare(bytes);
    assert.equal(file.name, "take.mp4");
    assert.equal(file.size, bytes.length);
    assert.equal(file.type, "video/mp4;codecs=avc1");
    const expected = Buffer.from(bytes);
    expected[expected.indexOf("nclx") + 10] = 0;
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), expected);
    const second = await videoFile(file, file);
    assert.deepEqual(Buffer.from(await second.arrayBuffer()), expected);
  }
});
test("preserve full-range signals, already-correct clips and unknown or incomplete inputs", async () => {
  for (const bytes of [
    mp4(full),
    mp4(high, "Other"),
    mp4(high, "Mediabunny", 0),
    mp4("27420028ff"),
    mp4(quick).subarray(0, 128),
    box("mdat", mp4(quick)),
  ]) {
    assert.deepEqual(
      Buffer.from(await (await prepare(bytes)).arrayBuffer()),
      bytes,
    );
  }
  const bytes = mp4(quick);
  assert.deepEqual(
    Buffer.from(await (await prepare(bytes, "video/webm")).arrayBuffer()),
    bytes,
  );
});
