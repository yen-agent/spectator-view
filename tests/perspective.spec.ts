import { openTakeOptions, shareTake } from "./fixtures";
import { test, expect } from "@playwright/test";
const menu = (page: import("@playwright/test").Page, id: string) =>
  page
    .locator("#" + id)
    .evaluate((d) => ((d as HTMLDetailsElement).open = true));

// Use a stable asymmetric face and a black video so that we can measure
// the actual recorded canvas. Only the tracker result and camera are synthetic.
test("MRBD projected edges, independent mirroring and camera-only delay", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => {
    const w = window as any;
    const camera = document.createElement("canvas");
    camera.width = 1280;
    camera.height = 720;
    const c = camera.getContext("2d")!;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        setInterval(() => {
          c.fillStyle = "black";
          c.fillRect(0, 0, 1280, 720);
          c.fillStyle = "red";
          c.fillRect(0, 0, 80, 80);
        }, 33);
        return camera.captureStream(30);
      },
    });
    const points = Array.from({ length: 478 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
    }));
    points[33] = { x: 0.45, y: 0.5, z: -0.0375 };
    points[263] = { x: 0.55, y: 0.5, z: 0.0375 };
    points[234] = { x: 0.42, y: 0.5, z: -0.06 };
    points[454] = { x: 0.58, y: 0.5, z: 0.06 };
    points[10].y = 0.3;
    points[152].y = 0.7;
    const BrowserWorker = w.Worker;
    w.Worker = class {
      constructor(url: URL, options: WorkerOptions) {
        if (String(url).includes("finish-worker"))
          return new BrowserWorker(url, options);
      }
      onmessage!: (e: any) => void;
      postMessage({ type, bitmap, time }: any) {
        bitmap?.close();
        this.onmessage({
          data:
            type === "init"
              ? { type: "ready" }
              : { type: "faces", faces: [points], aspect: 16 / 9, time },
        });
      }
      terminate() {}
    };
  });
  const source = await browser.newPage();
  await source.goto("/demo.html?record=1&platform=mrbd");
  const code = source.locator("output");
  await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
  await page.goto("/");
  await page.locator("#start").click();
  await expect(page.locator("#tracking")).toHaveText("Face tracked");
  await page.locator("#pin").fill(await code.innerText());
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#record")).toBeEnabled();
  await menu(page, "framing");
  await page.getByText("Precise positioning").click();
  await expect(page.locator("#stability")).toHaveValue("0.65");
  await page.locator("#stability").fill("0.85");
  await expect(page.locator("#stability-value")).toHaveText("85%");
  await page.getByText("Precise positioning").click();
  await page.locator("#distance").fill("0");
  await page.locator("#perspective").selectOption("audience");
  const ui = page.locator("#mirror-ui");
  await expect(ui).not.toBeChecked();
  await expect(page.locator("#sync-mode")).toHaveText("Auto");
  await expect(page.locator("#delay")).not.toBeVisible();
  await menu(page, "options");
  await page.getByText("Fine-tune sync").click();
  await page.locator("#delay").fill("800");
  await expect(page.locator("#sync-mode")).toHaveText("Manual");
  await expect(page.locator("#timing")).toContainText("800 ms camera delay");
  const measure = () =>
    page.locator("#output").evaluate((out: HTMLCanvasElement) => {
      const c = out.getContext("2d")!;
      const pixels = c.getImageData(0, 0, out.width, out.height).data;
      const green = (x: number, y: number) => pixels[4 * (1280 * y + x) + 1];
      function height(x: number) {
        let a = 720,
          b = 0;
        for (let y = 0; y < 720; y++)
          if (green(x, y) > 28) {
            a = Math.min(a, y);
            b = Math.max(b, y);
          }
        return b - a;
      }
      // With the face yawed and camera mirrored the right edge is closer.
      return {
        left: height(540),
        right: height(740),
        camera: pixels[(1280 * 10 + 1260) * 4],
      };
    });
  // Undarkened camera, so its brightness can be checked below.
  await page.locator("#tint").evaluate((t: HTMLInputElement) => {
    t.value = "0";
    t.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(async () => (await measure()).right).toBeGreaterThan(390);
  // The projected panel can be ready before the first untinted camera frame.
  await expect.poll(async () => (await measure()).camera).toBeGreaterThan(220);
  const a = await measure();
  expect(a.right).toBeGreaterThan(a.left + 40);
  // A right arrow's bright tip slopes away at the upper right. Its shaft
  // stays centered. Inspect where the diagonal above the shaft is drawn.
  const side = () =>
    page.locator("#output").evaluate((out: HTMLCanvasElement) => {
      const c = out.getContext("2d")!,
        pix = c.getImageData(570, 308, 140, 18).data;
      let left = 0,
        right = 0;
      for (let i = 0; i < pix.length; i += 4)
        if (pix[i + 1] > 200) {
          if ((i / 4) % 140 < 70) left++;
          else right++;
        }
      return right - left;
    });
  await source.keyboard.press("ArrowRight");
  await expect
    .poll(side, { timeout: 650, intervals: [30] })
    .toBeGreaterThan(70);
  await menu(page, "framing");
  await ui.check();
  await menu(page, "options");
  await expect.poll(side, { timeout: 600, intervals: [30] }).toBeLessThan(-70);
  // The compressed, antialiased edge can cross the brightness threshold
  // by one pixel between frames. Mirroring must preserve both edge heights
  // and leave the uncompressed camera sample unchanged.
  const mirrored = await measure();
  expect(mirrored.camera).toBe(a.camera);
  expect(Math.abs(mirrored.left - a.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(mirrored.right - a.right)).toBeLessThanOrEqual(1);
  await page.locator("#delay").fill("-240");
  await expect(page.locator("#timing")).toContainText("240 ms UI delay");
  await page.locator("#delay").fill("100");
  await expect(page.locator("#timing")).toContainText("100 ms camera delay");
  await page.locator("#buffer").click();
  await expect(page.locator("#sync-mode")).toHaveText("Auto");
  await menu(page, "options");
  await page.locator("#layers").check();
  await page.getByText("Connection details", { exact: true }).click();
  await expect(page.locator("#rates")).toContainText(
    /Camera [1-9]\d* fps · Shown [1-9]\d* fps/,
  );
  await page.getByText("Connection details", { exact: true }).click();
  await menu(page, "framing");
  await page.locator("#look summary").click();
  await page.locator("#glow").fill("0.3");
  await page.locator("#blend").selectOption("add");
  await page.screenshot({
    path: "artifacts/angle-preview.png",
    fullPage: true,
  });
  await page.locator("#record").click();
  await expect(page.locator("#take-state")).toContainText("RECORDING");
  await page.waitForTimeout(1250);
  const rates = await page.locator("#rates").textContent();
  console.log("During three-layer recording", rates);
  expect(rates).toMatch(/UI \d+ fps · Studio \d+ fps · Tracking \d+ Hz/);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  await page.locator("#library").click();
  for (const name of ["Small", "Camera", "3D overlay"]) {
    const download = page.waitForEvent("download");
    await shareTake(page, name);
    const file = await download;
    await file.saveAs(
      "artifacts/layer-" +
        name.split(" ")[0] +
        "." +
        file.suggestedFilename().split(".").pop(),
    );
  }
  await openTakeOptions(page);
  await expect(
    page.getByRole("button", { name: "High quality", exact: true }),
  ).toBeVisible({ timeout: 20000 });
  const high = page.waitForEvent("download");
  await shareTake(page, "High quality");
  await (await high).saveAs("artifacts/finished-perspective.mp4");
  await source.close();
});
