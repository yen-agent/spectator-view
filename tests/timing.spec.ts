import { openTakeOptions, shareTake } from "./fixtures";
import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
// A white camera patch and a full green G2 tile change on the same local clock.
// Deliver the tile late, then inspect the encoded video instead of an internal timestamp.
test("encoded camera marker stays synchronized with delayed app output", async ({
  page,
}, info) => {
  test.skip(
    process.env.TIMING_TEST !== "1",
    "Requires local Worker and ffmpeg",
  );
  await page.addInitScript(() => {
    const w = window as any;
    const camera = document.createElement("canvas");
    camera.width = 1280;
    camera.height = 720;
    const c = camera.getContext("2d")!;
    w.white = false;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        setInterval(() => {
          c.fillStyle = "#000";
          c.fillRect(0, 0, 1280, 720);
          c.fillStyle = w.white ? "white" : "black";
          c.fillRect(0, 0, 120, 120);
        }, 1000 / 30);
        return camera.captureStream(30);
      },
    });
  });
  await page.route("**/models/face_landmarker.task", (r) => r.abort());
  await page.goto("/");
  await page.locator("#start").click();
  await expect(page.locator("#connect")).toBeEnabled({ timeout: 30000 });

  await expect(page.locator("#tracking")).toHaveText("Fixed overlay");
  const pin = await page.evaluate(async () => {
    const w = window as any;
    const api = "http://localhost:8790";
    const s = await (
      await fetch(api + "/api/sessions", { method: "POST" })
    ).json();
    const ws = (w.sender = new WebSocket(
      "ws://localhost:8790/api/sessions/" + s.pin + "/socket?id=" + s.id,
      ["spectator.v1", "source." + s.token],
    ));
    ws.onmessage = (event: MessageEvent) => {
      const m = JSON.parse(event.data);
      if (m.type === "probe") {
        const t = performance.timeOrigin + performance.now() + 4000;
        ws.send(JSON.stringify({ type: "clock", t0: m.t0, t1: t, t2: t }));
      }
      if (m.type === "ready") {
        w.ready = true;
        ws.send(
          JSON.stringify({
            type: "frame",
            seq: 0,
            scene: {
              version: 1,
              width: 576,
              height: 288,
              revision: 0,
              ended: false,
              capturedAt: performance.timeOrigin + performance.now() + 4000,
              layers: [],
            },
          }),
        );
      }
    };
    await new Promise<void>((r) => (ws.onopen = () => r()));
    return s.pin;
  });
  await page.locator("#pin").fill(pin);
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await page.locator("#record").click({ timeout: 12000 });
  await page.waitForFunction(() => !!(window as any).ready);
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const w = window as any;
    w.white = true;
    const scene = {
      version: 1,
      width: 576,
      height: 288,
      revision: 1,
      ended: false,
      capturedAt: performance.timeOrigin + performance.now() + 4000,
      layers: [
        {
          id: 1,
          name: "tile",
          x: 144,
          y: 72,
          width: 288,
          height: 144,
          z: 0,
          padding: 0,
          border: 0,
          borderColor: 0,
          radius: 0,
          kind: "image",
          format: "gray4",
          data: btoa("\xff".repeat(20736)),
        },
      ],
    };
    w.scene = scene;
    setTimeout(
      () => w.sender.send(JSON.stringify({ type: "frame", seq: 1, scene })),
      100,
    );
  });
  await page.waitForTimeout(600);
  // Change delivery from 100 to 270 ms, including one outlier. Give the
  // automatic controller time to adapt, then measure the second transition.
  await page.evaluate(async () => {
    const w = window as any;
    for (let seq = 2; seq <= 18; seq++) {
      const scene = {
        ...w.scene,
        revision: seq,
        capturedAt: performance.timeOrigin + performance.now() + 4000,
      };
      setTimeout(
        () => w.sender.send(JSON.stringify({ type: "frame", seq, scene })),
        seq === 9 ? 340 : 270,
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  });
  await expect
    .poll(async () =>
      Number(
        ((await page.locator("#timing").textContent()) ?? "").match(
          /(\d+) ms camera delay/,
        )?.[1],
      ),
    )
    .toBeGreaterThanOrEqual(265);
  await page.evaluate(() => {
    const w = window as any;
    w.white = false;
    const scene = {
      ...w.scene,
      revision: 19,
      capturedAt: performance.timeOrigin + performance.now() + 4000,
    };
    scene.layers[0].data = btoa("\x00".repeat(20736));
    setTimeout(
      () => w.sender.send(JSON.stringify({ type: "frame", seq: 19, scene })),
      270,
    );
  });
  await page.waitForTimeout(900);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  const done = page.waitForEvent("download");
  await shareTake(page);
  const file = await done;
  await fs.mkdir("artifacts", { recursive: true });
  const out = "artifacts/timing." + file.suggestedFilename().split(".").pop();
  await file.saveAs(out);
  await openTakeOptions(page);
  const rendered = page.getByRole("button", { name: "High quality", exact: true });
  await expect(rendered).toBeVisible({ timeout: 20000 });
  const high = page.waitForEvent("download");
  await rendered.click();
  const full = await high;
  const finished =
    "artifacts/timing-high." + full.suggestedFilename().split(".").pop();
  await full.saveAs(finished);
  for (const path of [out, finished]) {
    const rgb = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        path,
        "-vf",
        "fps=30,scale=128:72",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ],
      { maxBuffer: 10_000_000 },
    );
    const sample = (x: number, y: number, ch: number) => {
      for (let f = 0; f < rgb.length / (128 * 72 * 3); f++)
        if (rgb[((f * 72 + y) * 128 + x) * 3 + ch] > 160) return f;
      return -1;
    };
    const cam = sample(122, 5, 0),
      ui = sample(64, 29, 1);
    console.log("Encoded marker frames at 30 Hz", path, {
      cam,
      ui,
      deltaMs: Math.round(((ui - cam) * 1000) / 30),
    });
    expect(cam).toBeGreaterThan(0);
    expect(ui).toBeGreaterThan(0);
    expect(Math.abs(cam - ui)).toBeLessThanOrEqual(2);
    const dark = (x: number, y: number, ch: number) => {
      for (
        let f = Math.max(cam, ui) + 20;
        f < rgb.length / (128 * 72 * 3);
        f++
      ) {
        if (rgb[((f * 72 + y) * 128 + x) * 3 + ch] < 60) return f;
      }
      return -1;
    };
    const camEnd = dark(122, 5, 0),
      uiEnd = dark(64, 29, 1);
    console.log("After delivery time changed to 270 ms", {
      camEnd,
      uiEnd,
      deltaMs: Math.round(((uiEnd - camEnd) * 1000) / 30),
    });
    expect(camEnd).toBeGreaterThan(cam + 60);
    expect(uiEnd).toBeGreaterThan(ui + 60);
    expect(Math.abs(camEnd - uiEnd)).toBeLessThanOrEqual(2);
  }
});
