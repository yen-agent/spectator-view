import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { host, shareTake } from "./fixtures";

test("debug PIN waits for recorder, then mirrors text/images and exports a real video", async ({
  page,
  browser,
}) => {
  const sourceContext = await browser.newContext(),
    source = await sourceContext.newPage();
  test.skip(
    !existsSync("public/debug/index.html"),
    "Requires the separate G2 debug example",
  );
  await host(source);
  const failures: string[] = [];
  source.on("pageerror", (e) => failures.push(e.message));
  page.on("pageerror", (e) => failures.push(e.message));
  await source.goto("/debug/?record=1&recordApi=http://localhost:8790");
  await expect(source.locator("#notice")).toContainText("PIN");
  const match = (await source.locator("#notice").textContent())!.match(
    /PIN (\d{4})/,
  )!;
  expect(match).not.toBeNull();
  expect(
    await source.evaluate(
      () =>
        (window as any).calls.filter(
          (m: any) => m.method === "createStartUpPageContainer",
        ).length,
    ),
  ).toBe(1);
  await expect(source.locator("#bridge-state")).not.toHaveText("Ready");
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#display-only").click();
  await page.locator("#pin").fill(match[1]);
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await page.locator("#record").click({ timeout: 12000 });
  await expect(source.locator("#bridge-state")).toHaveText("Ready");
  await expect(page.locator("#take-state")).toContainText("RECORDING");
  await expect(page.locator("#frames")).not.toHaveText("0 display updates");
  await source.locator("[data-page=Image]").click();
  await source.locator("#image-choice").selectOption("Raw levels");
  await page.waitForTimeout(700);
  expect(
    await page.locator("#mirror-preview").evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext("2d")!.getImageData(0, 0, 576, 288).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 1] > 30 && d[i + 3]) lit++;
      return lit;
    }),
  ).toBeGreaterThan(1000);
  await page.screenshot({
    path: "artifacts/connected-display.png",
    fullPage: true,
  });
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  const download = page.waitForEvent("download");
  await shareTake(page);
  const file = await download;
  await file.saveAs(`artifacts/${file.suggestedFilename()}`);
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  expect(await source.evaluate(() => (window as any).maxBusy)).toBe(1);
  expect(
    await source.evaluate(
      () =>
        (window as any).calls.filter(
          (m: any) => m.method === "createStartUpPageContainer",
        ).length,
    ),
  ).toBe(1);
  expect(failures).toEqual([]);
  await sourceContext.close();
});
test("skipping the pairing page starts the unchanged debug app without a second startup call", async ({
  page,
}) => {
  test.skip(
    !existsSync("public/debug/index.html"),
    "Requires the separate G2 debug example",
  );
  await host(page);
  await page.goto("/debug/?record=1&recordApi=http://localhost:8790");
  await expect(page.locator("#notice")).toContainText("PIN");
  await page.evaluate(() =>
    (window as any)._listenEvenAppMessage(
      JSON.stringify({
        type: "listen_even_app_data",
        method: "evenHubEvent",
        data: { type: "sysEvent", jsonData: { eventType: 0, eventSource: 1 } },
      }),
    ),
  );
  await expect(page.locator("#bridge-state")).toHaveText("Ready");
  expect(
    await page.evaluate(
      () =>
        (window as any).calls.filter(
          (m: any) => m.method === "createStartUpPageContainer",
        ).length,
    ),
  ).toBe(1);
});
