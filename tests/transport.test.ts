import { test } from "node:test";
import assert from "node:assert/strict";
import { FrameWindow } from "../sdk/window";
import {
  bytes64,
  isViewFrame,
  packJpeg,
  unpackJpeg,
  MAX_FRAME_BYTES,
} from "../sdk/protocol";

test("frame window adapts to a stable delay and recovers when the connection improves", () => {
  const window = new FrameWindow(30);
  let seq = 0,
    now = 0;
  function sample(ms: number) {
    window.mark(++seq, now);
    now += ms;
    window.ack(seq, now);
  }
  for (let i = 0; i < 6; i++) sample(20);
  assert.equal(window.limit, 2);
  for (let i = 0; i < 6; i++) sample(206);
  assert.equal(window.limit, 8);
  for (let i = 0; i < 6; i++) sample(405);
  assert.equal(window.limit, 14);
  for (let i = 0; i < 6; i++) sample(35);
  assert.equal(window.limit, 3);
  window.reset();
  assert.equal(window.limit, 3);
});
test("cumulative acknowledgments free slots, unknown acknowledgments do not", () => {
  const w = new FrameWindow(30);
  [1, 2, 3].forEach((seq) => w.mark(seq, seq * 33));
  assert.equal(w.full, true);
  w.ack(999, 101);
  assert.equal(w.full, true);
  w.ack(2, 103);
  assert.equal(w.full, false);
  assert.equal(w.stalled(2080), false);
  assert.equal(w.stalled(2100), true);
  w.reset();
  assert.equal(w.stalled(2300), false);
});
test("socket pressure and sustained queue growth reduce the window", () => {
  const w = new FrameWindow(30);
  w.mark(1, 0);
  w.ack(1, 200);
  assert.equal(w.limit, 7);
  w.pressure(230);
  assert.equal(w.limit, 5);
  w.pressure(240);
  assert.equal(w.limit, 5);
  for (let i = 2; i <= 4; i++) {
    w.mark(i, i * 300);
    w.ack(i, i * 300 + 200 + i * 50);
  }
  assert.ok(w.limit < 5);
});
test("the binary envelope preserves JPEG bytes and capture metadata at 25% savings", () => {
  const image = new Uint8Array(46000);
  image.set([255, 216, 255]);
  image.set([255, 217], image.length - 2);
  const scene = {
    capturedAt: 1790000000123.25,
    width: 600,
    height: 600,
    image,
  };
  const legacy = {
    ...scene,
    image: "data:image/jpeg;base64," + bytes64(image),
  };
  const packet = packJpeg(10, scene);
  assert.deepEqual(unpackJpeg(packet), { type: "frame", seq: 10, scene });
  assert.deepEqual(packJpeg(10, legacy), packet);
  const oldSize = JSON.stringify({
    type: "frame",
    seq: 10,
    scene: legacy,
  }).length;
  assert.ok(packet.byteLength / oldSize < 0.751);
  assert.equal(unpackJpeg(packet.slice(0, 19)), null);
  assert.equal(unpackJpeg(packet.slice(0, -1)), null);
  assert.equal(unpackJpeg(new ArrayBuffer(MAX_FRAME_BYTES + 1)), null);
  for (const offset of [0, 16, 18, 20]) {
    const invalid = packet.slice(0);
    new DataView(invalid).setUint8(offset, 254);
    assert.equal(unpackJpeg(invalid), null);
  }
});

test("a temporary backlog does not keep a jittery 200 ms link at two frames", () => {
  const window = new FrameWindow(30);
  window.pressure(0);
  assert.equal(window.limit, 2);
  for (let seq = 1; seq <= 30; seq++) {
    const sent = seq * 110;
    window.mark(seq, sent);
    window.ack(seq, sent + (seq % 2 === 0 ? 215 : 200));
  }
  assert.ok(window.limit >= 7);
});

test("the built-in View scene accepts only finite animation times and known gestures", () => {
  const pulse = { kind: "right", at: 2, count: 1 };
  const scene = { view: 1, capturedAt: 123, time: 3, pulse };
  assert.ok(isViewFrame(scene));
  assert.ok(isViewFrame({ ...scene, pulse: null }));
  for (const bad of [
    null,
    {},
    { ...scene, view: 2 },
    { ...scene, time: Infinity },
    { ...scene, pulse: { ...pulse, at: 10 } },
    { ...scene, pulse: { ...pulse, kind: "invalid" } },
    { ...scene, pulse: { ...pulse, count: -1 } },
    { ...scene, image: "unknown" },
  ])
    assert.equal(isViewFrame(bad), false);
});

test("binary video preserves timing and validates the packet header before forwarding", async () => {
  const { packVideo, unpackVideo, VP8, AVC } =
    await import("../sdk/video-packet");
  const sample = {
    width: 600,
    height: 600,
    codec: VP8,
    key: true,
    continuous: true,
    capturedAt: 123.5,
    bytes: new Uint8Array([0x50, 0, 0, 0x9d, 1, 0x2a, 88, 2, 88, 2]),
  } as const;
  const packet = packVideo(7, sample);
  assert.deepEqual(unpackVideo(packet), {
    type: "frame",
    seq: 7,
    scene: sample,
  });
  assert.equal(unpackJpeg(packet), null);
  assert.equal(unpackVideo(packet.slice(0, 22)), null);
  assert.equal(unpackVideo(packVideo(0, sample)), null);
  for (const invalid of [
    { codec: AVC },
    { width: 0 },
    { width: 1025 },
    { height: 599 },
    { key: false },
    { capturedAt: NaN },
  ]) {
    assert.equal(unpackVideo(packVideo(7, { ...sample, ...invalid })), null);
  }
  for (const pos of [0, 20, 21, 25]) {
    const bad = packet.slice(0);
    new DataView(bad).setUint8(pos, 255);
    assert.equal(unpackVideo(bad), null);
  }
});

test("recovery keeps more than 360 frames and 8 MiB until sent, with ordered retries", async () => {
  const { RecoveryBuffer } = await import("../sdk/recovery");
  const { recoveryId } = await import("../sdk/recovery-wire");
  const buffer = new RecoveryBuffer();
  const data = new Map<number, ArrayBuffer>();
  const log = {
    async put(i: number, packet: ArrayBuffer) {
      data.set(i, packet);
    },
    async read(i: number) {
      return data.get(i)!;
    },
    async clear() {
      data.clear();
    },
  };
  buffer.start(13, log);
  for (let i = 0; i < 421; i++) {
    const packet = new ArrayBuffer(24576);
    new DataView(packet).setUint32(0, i);
    await buffer.retain(packet);
  }
  assert.equal(buffer.count, 421);
  assert.equal(buffer.collecting, true);
  buffer.flush();
  await buffer.pump(
    () => false,
    () => false,
  );
  assert.equal(buffer.count, 421);
  let index = 0,
    done = 0;
  while (buffer.flushing)
    await buffer.pump(
      (packet) => {
        assert.equal(recoveryId(packet), 13);
        assert.equal(new DataView(packet).getUint32(8), index++);
        return true;
      },
      (id) => {
        done = id;
        return true;
      },
    );
  assert.equal(index, 421);
  assert.equal(done, 13);
  assert.equal(data.size, 0);
  buffer.start(14, log);
  await buffer.retain(new ArrayBuffer(60));
  buffer.start(15, log);
  assert.equal(data.size, 0);
  assert.equal(buffer.count, 0);
  assert.equal(buffer.needsKey, false);
  buffer.clear();
  assert.equal(buffer.collecting, false);
});

test("storage failure preserves the previous packets and allows live-only fallback", async () => {
  const { RecoveryBuffer } = await import("../sdk/recovery");
  const buffer = new RecoveryBuffer();
  buffer.start(7, {
    async put(i) {
      if (i) throw Error("Full");
    },
    async read() {
      return new ArrayBuffer(40);
    },
    async clear() {},
  });
  await buffer.retain(new ArrayBuffer(40));
  await buffer.retain(new ArrayBuffer(40));
  assert.equal(buffer.count, 1);
  assert.equal(buffer.collecting, false);
  buffer.flush();
  await buffer.pump(
    () => true,
    () => false,
  );
  assert.equal(buffer.count, 0);
  buffer.clear();
});

test("recording samples about 30 paints per second without changing app refresh", async () => {
  const { PaintClock } = await import("../sdk/cadence");
  for (const hz of [15, 30, 50, 59.94, 60, 90, 120, 144]) {
    const clock = new PaintClock();
    let frames = 0;
    for (let i = 0; i < 10 * hz; i++)
      if (clock.ready((i * 1000) / hz)) frames++;
    assert.ok(
      Math.abs(frames - Math.min(hz, 30) * 10) <= 1,
      hz + " Hz: " + frames,
    );
    assert.equal(clock.ready(20000), true);
    assert.equal(clock.ready(20001), false);
  }
});

test("the 200 MB recovery budget stops before an oversized packet and resets on the next take", async () => {
  const { RecoveryBuffer } = await import("../sdk/recovery");
  const buffer = new RecoveryBuffer();
  const packet = new ArrayBuffer(500000);
  let writes = 0;
  const log = {
    async put() {
      writes++;
    },
    async read() {
      return packet;
    },
    async clear() {},
  };
  buffer.start(11, log);
  for (let i = 0; i < 399; i++) await buffer.retain(packet);
  await buffer.retain(new ArrayBuffer(500001));
  assert.equal(writes, 399);
  assert.equal(buffer.limited, true);
  assert.equal(buffer.collecting, false);
  buffer.flush();
  await buffer.pump(
    () => true,
    () => false,
  );
  assert.equal(buffer.count, 398);
  buffer.start(12, log);
  for (let i = 0; i < 400; i++) await buffer.retain(packet);
  assert.equal(buffer.count, 400);
  assert.equal(buffer.limited, true);
  buffer.start(13, log);
  assert.equal(buffer.count, 0);
  assert.equal(buffer.limited, false);
  buffer.clear();
});

test("recovery accepts exactly 36,000 small packets", async () => {
  const { RecoveryBudget } = await import("../sdk/recovery-wire");
  const budget = new RecoveryBudget();
  for (let i = 0; i < 36000; i++) assert.ok(budget.reserve(64));
  assert.equal(budget.full, true);
  assert.equal(budget.reserve(64), false);
});

test("the twenty minute recovery timeout starts after Stop and releases both endpoints", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { RecoveryBuffer } = await import("../sdk/recovery");
  const { Recovery } = await import("../src/recovery");
  const commands: any[] = [];
  const ws = {
    readyState: 1,
    send: (s: string) => commands.push(JSON.parse(s).recovery),
  } as WebSocket;
  const viewer = new Recovery(ws, "expired", performance.timeOrigin, 0);
  const id = commands[0].id;
  viewer.status(id, "armed");
  const buffer = new RecoveryBuffer();
  const packet = new ArrayBuffer(64);
  let cleared = false;
  buffer.start(id, {
    async put() {},
    async read() {
      return packet;
    },
    async clear() {
      cleared = true;
    },
  });
  await buffer.retain(packet);
  t.mock.timers.tick(1500000);
  assert.equal(buffer.collecting, true);
  const result = viewer.flush();
  buffer.flush();
  t.mock.timers.tick(1199999);
  await buffer.pump(
    () => false,
    () => false,
  );
  assert.equal(buffer.count, 1);
  assert.equal(commands.at(-1).action, "flush");
  t.mock.timers.tick(1);
  await buffer.pump(
    () => assert.fail(),
    (done) => done === id,
  );
  assert.equal(cleared, true);
  assert.equal(buffer.count, 0);
  assert.equal(commands.at(-1).action, "cancel");
  assert.equal(viewer.limited, true);
  assert.deepEqual(await result, []);
});
