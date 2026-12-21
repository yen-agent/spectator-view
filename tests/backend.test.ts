import { after, before, test } from "node:test";
import { unstable_dev } from "wrangler";
import assert from "node:assert/strict";
import { wrapRecovery, recoveryId } from "../sdk/recovery-wire";
import { emptyScene, packJpeg } from "../sdk/protocol";
// Do not consume PIN attempts from a running Studio or the browser suite.
let base = process.env.TEST_API ?? "";
let relay: Awaited<ReturnType<typeof unstable_dev>> | undefined;
before(async () => {
  if (base) return;
  relay = await unstable_dev("worker/index.ts", {
    config: "worker/wrangler.jsonc",
    ip: "127.0.0.1",
    port: 0,
    local: true,
    persist: false,
    logLevel: "error",
    experimental: { disableExperimentalWarning: true, watch: false },
  });
  base = "http://127.0.0.1:" + relay.port;
});
after(async () => {
  await relay?.stop();
});
async function post(path: string) {
  const r = await fetch(base + "/api" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  return { status: r.status, data: (await r.json()) as any };
}
async function socket(s: any, role: string) {
  const ws = new WebSocket(
    `${base.replace("http", "ws")}/api/sessions/${s.pin}/socket?id=${s.id}`,
    ["er-record.v1", role + "." + s.token],
  );
  const messages: any[] = [];
  ws.binaryType = "arraybuffer";
  ws.addEventListener("message", (e) =>
    messages.push(typeof e.data === "string" ? JSON.parse(e.data) : e.data),
  );
  await new Promise<void>((r, j) => {
    ws.onopen = () => r();
    ws.onerror = () => j(Error("WebSocket failed"));
  });
  return { ws, messages };
}
async function until(fn: () => boolean) {
  for (let i = 0; i < 100 && !fn(); i++)
    await new Promise((r) => setTimeout(r, 20));
  assert.ok(fn());
}
test("real backend pairs once, gates start, relays valid frames/acks and rejects viewer injection", async () => {
  const s = await post("/sessions");
  assert.equal(s.status, 201);
  assert.match(s.data.pin, /^\d{4}$/);
  const source = await socket(s.data, "source");
  const v = await post(`/sessions/${s.data.pin}/join`);
  assert.equal(v.status, 200);
  assert.equal((await post(`/sessions/${s.data.pin}/join`)).status, 409);
  const viewer = await socket(v.data, "viewer");
  assert.ok(!source.messages.some((m) => m.type === "ready"));
  viewer.ws.send(JSON.stringify({ type: "ready" }));
  await until(() => source.messages.some((m) => m.type === "ready"));
  const scene = emptyScene();
  source.ws.send(JSON.stringify({ type: "frame", seq: 1, scene }));
  await until(() => viewer.messages.some((m) => m.type === "frame"));
  viewer.ws.send(JSON.stringify({ type: "ack", seq: 1 }));
  await until(() => source.messages.some((m) => m.type === "ack"));
  const close = new Promise<number>(
    (r) => (viewer.ws.onclose = (e) => r(e.code)),
  );
  viewer.ws.send(JSON.stringify({ type: "frame", seq: 2, scene }));
  assert.equal(await close, 1008);
  source.ws.close();
});
test("malformed scene and wrong role token cannot create a display stream", async () => {
  const s = (await post("/sessions")).data,
    source = await socket(s, "source");
  const v = (await post(`/sessions/${s.pin}/join`)).data,
    viewer = await socket(v, "viewer");
  viewer.ws.send(JSON.stringify({ type: "ready" }));
  await until(() => source.messages.some((m) => m.type === "ready"));
  const close = new Promise<number>(
    (r) => (source.ws.onclose = (e) => r(e.code)),
  );
  source.ws.send(
    JSON.stringify({
      type: "frame",
      seq: 1,
      scene: { ...emptyScene(), width: 9999 },
    }),
  );
  assert.equal(await close, 1008);
  viewer.ws.close();
  await assert.rejects(() => socket(s, "viewer"));
});
test("short, single-use PIN, isolated platform, source timing and opt-in sound", async () => {
  const s = await post("/sessions?platform=mrbd");
  assert.ok(s.data.expiresAt - Date.now() <= 180000);
  const source = await socket(s.data, "source");
  const attempts = await Promise.all([
    post("/sessions/" + s.data.pin + "/join"),
    post("/sessions/" + s.data.pin + "/join"),
  ]);
  assert.deepEqual(attempts.map((v) => v.status).sort(), [200, 409]);
  const credential = attempts.find((a) => a.status === 200)!.data;
  assert.equal(credential.platform, "mrbd");
  const viewer = await socket(credential, "viewer");
  try {
    viewer.ws.send(JSON.stringify({ type: "ready" }));
    await until(() => source.messages.some((v) => v.type === "ready"));
    source.ws.send(JSON.stringify({ type: "cue", sound: "select", at: 10 }));
    source.ws.send(JSON.stringify({ type: "clock", t0: 1, t1: 2, t2: 3 }));
    await until(() => viewer.messages.some((v) => v.type === "clock"));
    assert.ok(!viewer.messages.some((v) => v.type === "cue"));
    viewer.ws.send(JSON.stringify({ type: "audioEnabled", audio: true }));
    await until(() => source.messages.some((v) => v.type === "audioEnabled"));
    source.ws.send(JSON.stringify({ type: "cue", sound: "select", at: 20 }));
    await until(() =>
      viewer.messages.some((v) => v.type === "cue" && v.at === 20),
    );
    // Existing viewers and adapters may continue to use JSON.
    const jpeg = {
      capturedAt: 100,
      width: 600,
      height: 600,
      image: "data:image/jpeg;base64,/9j/ANk=",
    };
    source.ws.send(JSON.stringify({ type: "frame", seq: 1, scene: jpeg }));
    await until(() =>
      viewer.messages.some(
        (m) => m.type === "frame" && m.scene.image === jpeg.image,
      ),
    );
    viewer.ws.send(
      JSON.stringify({ type: "ready", binaryJpeg: true, lightPreview: true }),
    );
    await until(() =>
      source.messages.some(
        (v) => v.type === "ready" && v.binaryJpeg && v.lightPreview,
      ),
    );
    const packet = packJpeg(2, {
      ...jpeg,
      image: new Uint8Array([255, 216, 255, 0, 255, 217]),
    });
    source.ws.send(packet);
    await until(() => viewer.messages.some((m) => m instanceof ArrayBuffer));
    assert.deepEqual(
      viewer.messages.find((m) => m instanceof ArrayBuffer),
      packet,
    );
    viewer.ws.send(JSON.stringify({ type: "ack", seq: 2 }));
    await until(() =>
      source.messages.some((m) => m.type === "ack" && m.seq === 2),
    );
    viewer.ws.send(
      JSON.stringify({
        type: "resync",
        recovery: { id: 123, action: "start" },
      }),
    );
    await until(() => source.messages.some((v) => v.recovery?.id === 123));
    source.ws.send(wrapRecovery(999, packet));
    source.ws.send(wrapRecovery(123, packet));
    source.ws.send(
      JSON.stringify({
        type: "recovery",
        state: "done",
        id: 123,
        limited: true,
      }),
    );
    await until(() =>
      viewer.messages.some(
        (v) =>
          v.type === "recovery" && v.state === "done" && v.limited === true,
      ),
    );
    const late = viewer.messages.filter(
      (v) => v instanceof ArrayBuffer && recoveryId(v),
    );
    assert.deepEqual(late, [wrapRecovery(123, packet)]);
    viewer.ws.send(
      JSON.stringify({ type: "ready", binaryJpeg: true, viewV1: true }),
    );
    await until(() =>
      source.messages.some((v) => v.type === "ready" && v.viewV1),
    );
    const sample = { view: 1, time: 33, capturedAt: 700, pulse: null };
    source.ws.send(JSON.stringify({ type: "frame", seq: 3, scene: sample }));
    await until(() =>
      viewer.messages.some((v) => v.seq === 3 && v.scene?.view === 1),
    );
    const closed = new Promise<number>(
      (r) => (source.ws.onclose = (e) => r(e.code)),
    );
    source.ws.send(
      JSON.stringify({ type: "frame", seq: 1, scene: emptyScene() }),
    );
    assert.equal(await closed, 1008);
  } finally {
    viewer.ws.close();
    source.ws.close();
  }
});
