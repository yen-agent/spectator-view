import { test, expect } from "@playwright/test";
test("camera and actual face model initialize; no-face state stays honest", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      m.text() !== "INFO: Created TensorFlow Lite XNNPACK delegate for CPU."
    )
      errors.push(m.text());
  });
  await page.goto("/");
  await page.locator("#start").click();
  await expect(page.locator("#connect")).toBeEnabled({ timeout: 40000 });
  await expect(page.locator("#tracking")).toHaveText("Looking for face");
  await page.screenshot({
    path: "artifacts/camera-preview.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test("display-only mode, invalid PIN and responsive controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#display-only").click();
  await expect(page.locator("#connect")).toBeEnabled();
  await page.locator("#pin").fill("12");
  await page.locator("#connect").click();
  await expect(page.locator("#setup-note")).toContainText("four-digit");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/mobile-preview.png",
    fullPage: true,
  });
});

test("unsupported capture is detected before spending a PIN", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "MediaRecorder", { value: undefined }),
  );
  let joined = false;
  page.on("request", (r) => {
    if (r.url().includes("/join")) joined = true;
  });
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#display-only").click();
  await page.locator("#pin").fill("1234");
  await page.locator("#connect").click();
  await expect(page.locator("#setup-note")).toContainText(
    "recording is unavailable",
  );
  expect(joined).toBe(false);
  await expect(page.locator("#studio")).toBeHidden();
});
test("camera remains usable in fixed placement when face tracking cannot initialize", async ({
  page,
}) => {
  await page.route("**/models/face_landmarker.task", (route) => route.abort());
  await page.goto("/");
  await page.locator("#start").click();
  await expect(page.locator("#connect")).toBeEnabled({ timeout: 40000 });

  await expect(page.locator("#fixed")).toBeChecked();
  await expect(page.locator("#distance")).toBeDisabled();
  await expect(page.locator("#tracking")).toHaveText("Fixed overlay");
  await expect(page.locator("#setup-note")).toHaveText(
    "Face model download failed. Check your connection. Using a fixed overlay.",
  );
  await page.unroute("**/models/face_landmarker.task");
  await page.locator("#retry-setup").click();
  await expect(page.locator("#fixed")).not.toBeChecked({ timeout: 20000 });
  await expect(page.locator("#retry-setup")).toBeHidden();
});
