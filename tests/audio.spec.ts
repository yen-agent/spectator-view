import { shareTake } from "./fixtures";
import { test, expect } from "@playwright/test";
test("app-owned Web Audio bus reaches Studio and produces audible output", async ({
  browser,
  page,
}) => {
  test.skip(
    process.env.TIMING_TEST !== "1",
    "Requires local dev server, Worker and ffmpeg",
  );
  const src = await browser.newPage();
  await src.goto("/");
  const pin = await src.evaluate(async () => {
    const { DisplayRecorder } = await import("/sdk/mrbd.ts" as string);
    const w = window as any;
    const recorder = (w.recorder = new DisplayRecorder({
      apiUrl: "http://localhost:8790",
    }));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 600;
    recorder.attach({
      async capture() {
        return {
          width: 600,
          height: 600,
          image: canvas.toDataURL("image/jpeg"),
          capturedAt: performance.timeOrigin + performance.now(),
        };
      },
      close() {},
    });
    const session = await recorder.create();
    return session.pin;
  });
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#display-only").click();

  await page.locator("#pin").fill(pin);
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await page.locator("#sound summary").click();
  await page.locator("#app-audio").check();
  await page.locator("#record").click({ timeout: 12000 });
  await expect(page.locator("#take-state")).toContainText("RECORDING");
  await src.evaluate(async () => {
    const ctx = new AudioContext();
    await ctx.resume();
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    gain.gain.value = 0.5;
    osc.connect(gain);
    const r = (window as any).recorder;
    await r.waitUntilReady();
    r.attachAudio(gain);
    osc.start();
    osc.stop(ctx.currentTime + 0.7);
  });
  await page.waitForTimeout(1200);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  const done = page.waitForEvent("download");
  await shareTake(page);
  const take = await done;
  const { execFileSync } = await import("node:child_process");
  const path = await take.path();
  const audio = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    path,
    "-vn",
    "-ac",
    "1",
    "-f",
    "s16le",
    "-",
  ]);
  const samples = new Int16Array(
    audio.buffer,
    audio.byteOffset,
    audio.byteLength / 2,
  );
  expect(samples.filter((s) => Math.abs(s) > 1000).length).toBeGreaterThan(
    3000,
  );
  await src.close();
});
