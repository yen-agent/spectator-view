import { openTakeOptions, shareTake } from "./fixtures";
import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

async function openStudio(page: Page, source: Page) {
  // Avoid the real camera and any biometric inference in the export test.
  await page.route("**/models/face_landmarker.task", (r) => r.abort());
  await source.goto("/demo.html?record=1&platform=mrbd");
  const code = source.locator("output");
  await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#pin").fill(await code.innerText());
  await page.locator("#connect").click();
  await page.locator("#record").waitFor();
}
const menu = (page: Page, id: string) =>
  page
    .locator("#" + id)
    .evaluate((el) => ((el as HTMLDetailsElement).open = true));
async function take(page: Page) {
  await page.locator("#record").click();
  await expect(page.locator("#take-state")).toContainText("RECORDING");
  await page.waitForTimeout(1400);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled({ timeout: 10000 });
}
const slots = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("spectator-takes");
      req.onsuccess = () => resolve(req.result);
      req.onerror = reject;
    });
    const result = await new Promise<number[]>((resolve, reject) => {
      const req = db.transaction("chunks").objectStore("chunks").getAllKeys();
      req.onsuccess = () =>
        resolve(
          [...new Set(req.result.map((key) => (key as number[])[1]))].sort(
            (a, b) => a - b,
          ),
        );
      req.onerror = reject;
    });
    db.close();
    return result;
  });
test("Auto keeps the quick download while a later take pauses the renderer, restores both versions and removes private inputs", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const source = await browser.newPage();
  let unblock!: () => void;
  const gate = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  await page.route(/finish-worker.*(js|ts)/, async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await openStudio(page, source);
    await menu(page, "options");
    await expect(page.locator("#finish-local")).toBeChecked();
    await expect(page.locator("#quality")).toHaveValue("auto");
    await expect(page.locator("#output")).toHaveAttribute("width", "1280");
    await menu(page, "sound");
    await page.locator("#audio").check();
    await take(page);
    const first = await openTakeOptions(page);
    await expect(
      first.getByRole("button", { name: "High quality", exact: true }),
    ).toHaveCount(0);
    const quick = page.waitForEvent("download");
    await shareTake(page);
    const quickFile = await quick;
    await page.locator("#takes .bar button").click();
    expect(quickFile.suggestedFilename()).toContain("-video.");
    await expect.poll(() => slots(page)).toEqual([0, 10, 11, 12]);
    await page.locator("#record").click();
    await expect(page.locator("#take-state")).toContainText("RECORDING");
    unblock();
    await page.waitForTimeout(1400);
    expect(await slots(page)).not.toContain(13);
    await page.locator("#stop").click();
    await page.locator("#library").click();
    await expect(page.locator("#takes article")).toHaveCount(2);
    const high = page.locator('#takes button[aria-label="High quality"]');
    await expect(high).toHaveCount(2, { timeout: 35000 });
    await expect.poll(() => slots(page)).toEqual([0, 13]);
    await page.reload();
    await page.locator("#library").click();
    await expect(high).toHaveCount(2);
    await expect(page.locator('#takes button[aria-label="Small"]')).toHaveCount(
      2,
    );
    const dl = page.waitForEvent("download");
    await shareTake(page, "High quality", 1);
    const hq = await dl;
    expect(hq.suggestedFilename()).toContain("-high.");
    const file = info.outputPath(hq.suggestedFilename());
    await hq.saveAs(file);
    const streams = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_streams", "-of", "json", file],
        { encoding: "utf8" },
      ),
    ).streams;
    expect(streams.some((t: any) => t.codec_type === "audio")).toBe(true);
    const video = streams.find((t: any) => t.codec_type === "video");
    expect(video.width).toBe(1920);
    expect(video.height).toBe(1080);
    expect(Number(video.duration)).toBeGreaterThan(1);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-xerror",
      "-i",
      file,
      "-f",
      "null",
      "-",
    ]);
  } finally {
    unblock();
    await source.close();
  }
});

test("export failure keeps the quick clip and resumes after reload", async ({
  page,
  browser,
}) => {
  test.setTimeout(65000);
  const source = await browser.newPage();
  try {
    await openStudio(page, source);
    const worker = /finish-worker.*(js|ts)/;
    await page.route(worker, (r) => r.abort());
    await take(page);
    await page.locator("#library").click();
    await expect(
      page.getByRole("button", { name: "Retry", exact: true }),
    ).toBeVisible({ timeout: 10000 });
    await openTakeOptions(page);
    await expect(
      page.getByRole("button", { name: "Small", exact: true }),
    ).toBeVisible();
    await page.unroute(worker);
    await page.reload();
    await page.locator("#library").click();
    await openTakeOptions(page);
    await expect(
      page.getByRole("button", { name: "High quality", exact: true }),
    ).toBeVisible({ timeout: 25000 });
    await expect.poll(() => slots(page)).toEqual([0, 13]);
  } finally {
    await source.close();
  }
});

test("cancel removes original footage and keeps the quick download; deleting removes both", async ({
  page,
  browser,
}) => {
  test.setTimeout(65000);
  const source = await browser.newPage();
  let unblock!: () => void;
  const gate = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  await page.route(/finish-worker.*(js|ts)/, async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await openStudio(page, source);
    await take(page);
    await page.locator("#library").click();
    await page
      .getByRole("button", { name: /Cancel high-quality export/ })
      .click();
    unblock();
    await expect.poll(() => slots(page)).toEqual([0]);
    await page.reload();
    await page.locator("#library").click();
    await openTakeOptions(page);
    await expect(
      page.getByRole("button", { name: "Small", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".export-job")).toHaveCount(0);
    await page.getByRole("button", { name: "Delete take 1" }).click();
    await page.locator("#delete-take button[value=delete]").click();
    await expect.poll(() => slots(page)).toEqual([]);
  } finally {
    unblock();
    await source.close();
  }
});
