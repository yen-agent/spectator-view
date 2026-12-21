import { test } from "node:test";
import assert from "node:assert/strict";
import { encoding, exportSize, takeEstimate } from "../src/quality";

test("Auto uses Full HD if the cropped camera supports it and stays at HD for small inputs", () => {
  const full = { width: 1920, height: 1080 };
  const hd = { width: 1280, height: 720 };
  assert.deepEqual(exportSize("auto", false, full), full);
  assert.deepEqual(exportSize("auto", false, hd), hd);
  assert.deepEqual(
    exportSize("auto", false, { width: 3840, height: 2160 }),
    full,
  );
  assert.deepEqual(exportSize("auto", false), full);
  assert.deepEqual(exportSize("auto", true, full), {
    width: 720,
    height: 1280,
  });
  assert.deepEqual(exportSize("auto", true, { width: 1080, height: 1920 }), {
    width: 1080,
    height: 1920,
  });
});
test("video and audio targets reflect quality, independent of orientation", () => {
  for (const [choice, balanced, high] of [
    ["720", 5, 9],
    ["1080", 12, 20],
    ["2160", 32, 48],
  ] as const) {
    const { width: w, height: h } = exportSize(choice, false);
    assert.deepEqual(exportSize(choice, true), { width: h, height: w });
    assert.equal(encoding(w, h, false).videoBitsPerSecond, balanced * 1e6);
    assert.equal(encoding(w, h, true).videoBitsPerSecond, high * 1e6);
    assert.deepEqual(encoding(h, w, true), encoding(w, h, true));
    assert.equal(encoding(w, h, true).audioBitsPerSecond, 256000);
  }
});
test("take size estimates include the camera and overlay encoders", () => {
  assert.equal(
    takeEstimate(1920, 1080, false, false, false),
    "12 Mbps · About 90 MB/min",
  );
  assert.match(takeEstimate(3840, 2160, true, false, true), /362 MB\/min/);
  assert.match(
    takeEstimate(3840, 2160, true, true, true),
    /1082 MB\/min total/,
  );
});
