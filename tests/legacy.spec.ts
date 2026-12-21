import { test, expect } from "@playwright/test";
test("original MRBD app pairs via its existing service and exports a take", async ({
  browser,
  page,
}) => {
  test.skip(
    !process.env.LEGACY_APP,
    "Provide a recording-enabled original MRBD app URL",
  );
  const src = await browser.newPage({ viewport: { width: 600, height: 600 } });
  await src.goto(process.env.LEGACY_APP!);
  await expect(src.locator(".recording-gate output")).toHaveText(/^\d{4}$/, {
    timeout: 15000,
  });
  const pin = await src.locator(".recording-gate output").innerText();
  await page.goto("/?legacy=mrbd");
  await page.locator("#display-only").click();
  await page.locator("#pin").fill(pin);
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await page.locator("#record").click({ timeout: 12000 });
  await expect(page.locator("#take-state")).toContainText("RECORDING", {
    timeout: 15000,
  });
  await expect
    .poll(
      async () =>
        parseInt((await page.locator("#frames").textContent()) || "0"),
      {
        timeout: 10000,
      },
    )
    .toBeGreaterThan(0);
  await expect(page.locator("#platform")).toHaveText("Meta Ray-Ban Display");
  await expect(page.locator("#timing")).toContainText("Arrival timing");
  await src.keyboard.press("ArrowDown");
  await src.keyboard.press("ArrowDown");
  await expect
    .poll(async () =>
      parseInt((await page.locator("#frames").textContent()) || "0"),
    )
    .toBeGreaterThan(1);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  await page.locator("#disconnect").click();
  await src.close();
});
