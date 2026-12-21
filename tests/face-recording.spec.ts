import { test, expect } from "@playwright/test";
import { host, shareTake } from "./fixtures";
test.use({
  ...(process.env.POWER_PREVIEW
    ? { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } }
    : {}),
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      ...(process.env.FACE_TEST_VIDEO
        ? ["--use-file-for-fake-video-capture=" + process.env.FACE_TEST_VIDEO]
        : []),
    ],
  },
});
test("tracked face receives the Spectator View display and a playable composited take", async ({
  page,
  browser,
}) => {
  test.skip(
    !process.env.FACE_TEST_VIDEO,
    "Supply an explicit test-video fixture; never access a real camera in automation.",
  );
  const context = await browser.newContext(),
    source = await context.newPage();
  await host(source);
  await source.goto("/demo.html?platform=g2&record=1");
  const code = source.locator("#gate output");
  await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
  const pin = await code.innerText();
  await page.goto("/");
  await page.locator("#start").click();

  await expect(page.locator("#connect")).toBeEnabled({ timeout: 40000 });
  await expect(page.locator("#tracking")).toHaveText("Face tracked");
  await page.locator("#pin").fill(pin);
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  if (process.env.POWER_PREVIEW) {
    await page.locator("#mic-toggle").click();
    await expect(page.locator("#audio")).toBeChecked();
  } else {
    await page.locator("#sound summary").click();
    await page.locator("#audio").check();
  }
  await page.locator("#record").click({ timeout: 12000 });
  await expect(source.locator("canvas")).toHaveAttribute("data-device", "G2");
  await expect(page.locator("#take-state")).toContainText("RECORDING");
  await expect
    .poll(async () =>
      parseInt((await page.locator("#frames").textContent()) || "0"),
    )
    .toBeGreaterThan(4);
  await source.evaluate(() =>
    (window as any)._listenEvenAppMessage(
      JSON.stringify({
        type: "listen_even_app_data",
        method: "evenHubEvent",
        data: { type: "sysEvent", jsonData: { eventType: 1, eventSource: 1 } },
      }),
    ),
  );
  await expect(source.locator("canvas")).toHaveAttribute("data-input", "up");
  await page.waitForTimeout(500);
  await page.screenshot({
    path: "artifacts/face-overlay-connected.png",
    fullPage: true,
  });
  const green = await page
    .locator("#output")
    .evaluate((c: HTMLCanvasElement) => {
      const a = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < a.length; i += 4)
        if (a[i + 1] > a[i] * 1.3 && a[i + 1] > a[i + 2] * 1.3 && a[i + 1] > 80)
          n++;
      return n;
    });
  expect(green).toBeGreaterThan(200);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  const download = page.waitForEvent("download");
  await shareTake(page);
  const file = await download;
  await file.saveAs(
    `artifacts/face-take.${file.suggestedFilename().split(".").at(-1)}`,
  );
  await context.close();
});
