import { test } from "node:test";
import assert from "node:assert/strict";
import { SceneModel } from "../sdk/scene";
import { validScene, bytes64, from64 } from "../sdk/protocol";
import { G2Recorder } from "../sdk";
import { FaceAnchor, poseFromFace, cover } from "../src/pose";
const layout = {
  textObject: [
    {
      containerID: 1,
      containerName: "title",
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 32,
      content: "Hello",
    },
  ],
  imageObject: [
    {
      containerID: 2,
      containerName: "image",
      xPosition: 0,
      yPosition: 50,
      width: 20,
      height: 20,
    },
  ],
};
test("scene preserves layout, partial/full text, accepted image bytes and clears old tiles on rebuild", () => {
  const m = new SceneModel();
  m.apply("createStartUpPageContainer", layout);
  assert.ok(validScene(m.scene));
  m.apply("textContainerUpgrade", {
    containerID: 1,
    contentOffset: 1,
    contentLength: 2,
    content: "i",
  });
  assert.equal((m.scene.layers[0] as any).text, "Hilo");
  m.apply("textContainerUpgrade", {
    containerID: 1,
    content: "New",
    contentOffset: 0,
    contentLength: 0,
  });
  m.apply("updateImageRawData", {
    containerID: 2,
    imageData: new Uint8Array(200).fill(0xf1),
  });
  assert.ok(validScene(m.scene));
  assert.equal((m.scene.layers[1] as any).format, "gray4");
  assert.equal(from64((m.scene.layers[1] as any).data)[0], 0xf1);
  m.apply("rebuildPageContainer", { textObject: layout.textObject });
  assert.equal(m.scene.layers.length, 1);
  m.apply("shutDownPageContainer", { exitMode: 1 });
  assert.equal(m.scene.ended, false);
  m.apply("shutDownPageContainer", { exitMode: 0 });
  assert.equal(m.scene.ended, true);
});
test("bridge wrapper leaves failures and sensor calls out, preserves native this, and reuses PIN page", async () => {
  const recorder = new G2Recorder({ apiUrl: "https://example.test" });
  let rebuilds = 0;
  const native = {
    secret: 42,
    createStartUpPageContainer: async () => 0,
    rebuildPageContainer: async () => {
      rebuilds++;
      return true;
    },
    textContainerUpgrade: async () => false,
    getDeviceInfo() {
      return this.secret;
    },
    onEvenHubEvent(fn: (e: any) => void) {
      fn({
        audioEvent: { audioPcm: [1, 2] },
        sysEvent: { imuData: { x: 99 } },
      });
      return () => {};
    },
  };
  const b = recorder.wrapBridge(native);
  recorder.useExistingPage();
  assert.equal(await b.createStartUpPageContainer(layout), 0);
  assert.equal(rebuilds, 1);
  const before = recorder.model.snapshot();
  await b.textContainerUpgrade({ containerID: 1, content: "Failed" } as never);
  assert.deepEqual(recorder.model.scene, before);
  assert.equal(b.getDeviceInfo(), 42);
  b.onEvenHubEvent(() => {});
  assert.equal(
    JSON.stringify(recorder.model.scene).includes("audioPcm"),
    false,
  );
  assert.equal(JSON.stringify(recorder.model.scene).includes("imuData"), false);
  recorder.close();
});
test("malformed scene cannot exceed bounds or inject external image URLs", () => {
  const m = new SceneModel();
  m.apply("rebuildPageContainer", layout);
  const bad = m.snapshot();
  bad.layers[0].width = 10000;
  assert.equal(validScene(bad), false);
  const img = m.scene.layers[1] as any;
  img.data = "https://private.example/image";
  assert.equal(validScene(m.scene), false);
  assert.equal(bytes64(new Uint8Array([0, 255])), "AP8=");
});
test("face anchor smooths movement, refuses a distant replacement and fades on tracking loss", () => {
  const face = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  face[10] = { x: 0.5, y: 0.2 };
  face[152] = { x: 0.5, y: 0.8 };
  face[33] = { x: 0.4, y: 0.4 };
  face[263] = { x: 0.6, y: 0.4 };
  face[234] = { x: 0.3, y: 0.5 };
  face[454] = { x: 0.7, y: 0.5 };
  const p = poseFromFace(face, 100)!;
  assert.equal(p.x, 0.5);
  assert.ok(Math.abs(p.width - 0.4) < 0.001);
  const a = new FaceAnchor();
  a.update([face], 100);
  a.update([face.map((p) => ({ x: p.x + 0.05, y: p.y }))], 200);
  assert.ok(a.pose!.x > 0.5 && a.pose!.x < 0.55);
  const before = a.pose!.x;
  a.update([face.map((p) => ({ x: p.x + 0.4, y: p.y }))], 250);
  assert.equal(a.pose!.x, before);
  assert.equal(a.opacity(2000), 0);
  assert.deepEqual(cover(1920, 1080, 1280, 720), { scale: 2 / 3, x: 0, y: 0 });
});
test("an uncloneable capture argument never prevents the original bridge call", async () => {
  let called = false;
  const capture = new G2Recorder({ apiUrl: "https://example.test" });
  const bridge = capture.wrapBridge({
    textContainerUpgrade: async (_value: unknown) => {
      called = true;
      return true;
    },
  });
  assert.equal(
    await bridge.textContainerUpgrade({ content: "hello", helper() {} }),
    true,
  );
  assert.equal(called, true);
  capture.close();
});
