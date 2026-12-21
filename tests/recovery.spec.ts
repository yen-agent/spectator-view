import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { shareTake, openTakeOptions } from "./fixtures";

const mobile = !!process.env.POWER_PREVIEW;
test.use(
  mobile
    ? { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } }
    : {},
);

// Count changes in the final UI pixels. The camera is black and stationary.
// A nominal 30 fps file with five UI changes per second must fail this test.
test("High recovers animated UI updates skipped on a congested live link", async ({
  page,
  browser,
}, info) => {
  const extended = !!process.env.LONG_RECOVERY;
  test.setTimeout(100000);
  const source = await browser.newPage({
    viewport: { width: 600, height: 600 },
  });
  await source.goto("/?record=1");
  try {
    await source.evaluate(
      async ({ hosted, slow }) => {
        const { startMRBD, canvasAdapter } = await import(
          (hosted ? "/sdk/mrbd.js" : "/sdk/mrbd.ts") as string
        );
        const root = document.createElement("main");
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d")!;
        canvas.width = canvas.height = 600;
        root.append(canvas);
        document.body.append(root);
        const stats = { received: 0, recovered: 0, start: 0, holdUntil: 0 };
        Object.assign(window, { stats });
        const Native = WebSocket;
        window.WebSocket = class extends Native {
          get bufferedAmount() {
            // Only short send opportunities every 200ms. Stop releases the
            // congestion so the held samples can be sent in the background.
            if (stats.holdUntil > performance.now()) return 300000;
            if (
              !slow &&
              stats.start &&
              (performance.now() - stats.start) % 200 >= 32
            )
              return 300000;
            return super.bufferedAmount;
          }
          send(data: Parameters<WebSocket["send"]>[0]) {
            if (data instanceof ArrayBuffer) {
              if (new DataView(data).getUint32(0) === 0x53565231)
                stats.recovered++;
              else if (stats.start) stats.received++;
            }
            super.send(data);
          }
        };
        void startMRBD(root, () => {}, {
          ...(hosted ? {} : { apiUrl: "http://localhost:8790" }),
          ...(slow ? { maxFps: 5 } : {}),
        }).then((plugin: any) => {
          let seq = 0;
          const adapter = canvasAdapter(canvas, { continuous: true });
          plugin.attach({
            async capture(...args: any[]) {
              ctx.fillStyle = "black";
              ctx.fillRect(0, 0, 600, 600);
              ctx.fillStyle = "white";
              // Draw a unique six-bit counter across the entire display.
              for (let i = 0; i < 6; i++)
                if (seq & (1 << i)) ctx.fillRect(100 * i, 0, 100, 600);
              seq = (seq + 1) % 64;
              return adapter.capture(...args);
            },
            close: () => adapter.close(),
          });
        });
      },
      {
        hosted: !!process.env.BASE_URL,
        slow: !!process.env.SLOW_SOURCE,
      },
    );
    await page.route("**/models/face_landmarker.task", (r) => r.abort());
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => {
          const camera = document.createElement("canvas");
          camera.width = 1280;
          camera.height = 720;
          const ctx = camera.getContext("2d")!;
          setInterval(() => ctx.fillRect(0, 0, 1280, 720), 33);
          return camera.captureStream(30);
        },
      });
    });
    await expect(source.locator("body > section > output")).toHaveText(
      /^\d{4}$/,
    );
    await page.goto("/");
    await page.locator("#start").click();
    await page
      .locator("#pin")
      .fill(await source.locator("body > section > output").innerText());
    await page.locator("#connect").click();
    if (mobile) {
      await page.locator("#record").waitFor();
      const power = page.locator("#power-preview");
      await expect(power).toBeChecked();
      await expect(page.locator("#finish-hint")).toContainText("15 fps");
      const toggle = async (id: string) =>
        page.locator("#" + id).evaluate((el: HTMLInputElement) => el.click());
      await toggle("layers");
      await expect(page.locator("#finish-hint")).not.toContainText("15 fps");
      await toggle("layers");
      await toggle("power-preview");
      await expect(page.locator("#finish-hint")).not.toContainText("15 fps");
      await toggle("power-preview");
      await expect(page.locator("#frames")).toContainText(
        /Captured 1[3456] fps/,
        { timeout: 8000 },
      );
    }
    await page.locator("#record").click();
    await expect(page.locator("#take-state")).toContainText("RECORDING");
    await page.waitForTimeout(500);
    await source.evaluate(() => {
      (window as any).stats.start = performance.now();
    });
    await expect(page.locator("#frames")).toContainText(
      process.env.SLOW_SOURCE
        ? /Captured [1-6] fps/
        : /Captured [1-9]\d* fps.*[1-9]\d* buffered/,
      { timeout: 3000 },
    );
    const remaining = await source.evaluate(
      () => 4050 - (performance.now() - (window as any).stats.start),
    );
    if (remaining > 0) await page.waitForTimeout(remaining);
    if (extended)
      await source.evaluate(() => {
        // The sender remains connected but cannot send display packets for
        // longer than the old twelve-second post-recording window.
        (window as any).stats.holdUntil = performance.now() + 13500;
      });
    if (mobile) {
      console.log(
        "Mobile",
        await page.locator("#rates,#frames").allTextContents(),
      );
      await expect(page.locator("#rates")).toContainText(/Studio 1[3456] fps/);
      await expect(page.locator("#frames")).toContainText(
        /Captured (2[6-9]|3[01]) fps/,
      );
      await expect(page.locator("#power-preview")).toBeDisabled();
    }
    await page.locator("#stop").click();
    await source.evaluate(() => {
      (window as any).stats.start = 0;
    });
    await page.locator("#library").click();
    const changes: number[] = [];
    for (const quality of ["Small", "High quality"]) {
      const row = await openTakeOptions(page);
      await expect(
        row.getByRole("button", { name: quality, exact: true }),
      ).toBeVisible({ timeout: 65000 });
      const done = page.waitForEvent("download");
      await shareTake(page, quality);
      const f = await done;
      const path = info.outputPath(f.suggestedFilename());
      await f.saveAs(path);
      if (mobile) {
        const rate = execFileSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=avg_frame_rate",
            "-of",
            "csv=p=0",
            path,
          ],
          { encoding: "utf8" },
        )
          .trim()
          .split("/")
          .map(Number);
        const fps = rate[0] / rate[1];
        console.log(quality, fps);
        if (quality === "Small") expect(fps).toBeLessThan(19);
        else expect(fps).toBe(30);
      }
      const raw = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          path,
          "-ss",
          "1",
          "-t",
          "3",
          "-vf",
          "fps=60,scale=128:72",
          "-pix_fmt",
          "gray",
          "-f",
          "rawvideo",
          "-",
        ],
        { maxBuffer: 5000000 },
      );
      let last = -1,
        n = 0;
      for (let j = 0; j < raw.length; j += 128 * 72) {
        let v = 0;
        for (const x of [35, 47, 58, 70, 81, 93])
          v = 2 * v + Number(raw[j + 36 * 128 + x] > 100);
        if (v !== last) n++;
        last = v;
      }
      changes.push(n / 3);
    }
    const stats = await source.evaluate(() => (window as any).stats);
    console.log("UI changes per second", changes, stats);
    if (process.env.SLOW_SOURCE) {
      expect(stats.recovered).toBe(0);
      expect(changes[1]).toBeGreaterThan(3);
      expect(changes[1]).toBeLessThan(7);
      return;
    }
    expect(stats.recovered).toBeGreaterThan(30);
    expect(changes[0]).toBeLessThan(9);
    expect(changes[1]).toBeGreaterThan(22);
    expect(changes[1]).toBeLessThanOrEqual(31);
    expect(stats.received + stats.recovered).toBeLessThan(140);
  } finally {
    await source.close();
  }
});
