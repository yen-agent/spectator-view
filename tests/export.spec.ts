import { test, expect } from "@playwright/test";
const menu = (page: import("@playwright/test").Page, id: string) =>
  page
    .locator("#" + id)
    .evaluate((d) => ((d as HTMLDetailsElement).open = true));

test("Opting out preserves immediate 4K High export and labels upscaled camera input", async ({
  page,
  browser,
}) => {
  // Use a lower-resolution synthetic camera to verify the warning. No physical device access.
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 1280;
        canvas.height = 720;
        const c = canvas.getContext("2d")!;
        setInterval(() => {
          c.fillStyle = "#101515";
          c.fillRect(0, 0, 1280, 720);
          c.fillStyle = "#fdb400";
          c.fillRect(Math.floor(performance.now() / 8) % 1100, 550, 80, 40);
        }, 33);
        return canvas.captureStream(30);
      },
    });
  });
  await page.route("**/models/face_landmarker.task", (route) => route.abort());
  const src = await browser.newPage();
  try {
    await src.goto("/demo.html?record=1&platform=mrbd");
    const code = src.locator("output");
    await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
    await page.goto("/");
    await page.locator("#start").click();
    await page.locator("#pin").fill(await code.innerText());
    await page.locator("#connect").click();
    await page.locator("#options > summary").waitFor({ timeout: 15000 });
    await menu(page, "options");
    await expect(page.locator("#resolution")).toHaveText("1280 × 720");
    await page.locator("#finish-local").uncheck();
    await page.locator("#quality").selectOption("2160");
    await page.locator("#compression").selectOption("high");
    await expect(page.locator("#source-size")).toContainText("Upscaled");
    await expect(page.locator("#take-estimate")).toContainText("48 Mbps");
    await page.locator("#record").click();
    await expect(page.locator("#take-state")).toContainText("RECORDING");
    await page.waitForTimeout(1400);
    await page.locator("#stop").click();
    await page.locator("#library").click();
    await expect
      .poll(() =>
        page
          .locator("#takes video")
          .evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight]),
      )
      .toEqual([3840, 2160]);
  } finally {
    await src.close();
  }
});
