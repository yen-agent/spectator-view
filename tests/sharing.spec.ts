import { test, expect, type Page } from "@playwright/test";
import { openTakeOptions, shareTake } from "./fixtures";

test.use({ locale: "en-GB", timezoneId: "Europe/Prague" });

async function loadTakes(page: Page) {
  await page.goto("/");
  await page.locator("#start").waitFor();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("spectator-takes");
      open.onsuccess = () => resolve(open.result);
      open.onerror = reject;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext("2d")!;
    const stream = canvas.captureStream();
    const recorder = new MediaRecorder(stream);
    const video = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (e) => resolve(e.data);
    });
    recorder.start();
    context.fillStyle = "#101315";
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = "#d2fc79";
    context.font = "bold 38px sans-serif";
    context.fillText("Spectator View", 185, 195);
    await new Promise((resolve) => setTimeout(resolve, 200));
    recorder.stop();
    const data = await video;
    stream.getTracks().forEach((t) => t.stop());
    const tx = db.transaction(["takes", "chunks"], "readwrite");
    for (const id of [1, 2]) {
      const key = "test-" + id;
      const clips = (
        id === 1
          ? ["Video"]
          : ["Quick", "Camera", "3D overlay", "High quality · 1080p"]
      ).map((label, i) => {
        const slot = i === 3 ? 13 : i;
        tx.objectStore("chunks").put({ key, clip: slot, seq: 0, data });
        return { label, slot, type: data.type, name: key + "-" + i + ".mp4" };
      });
      tx.objectStore("takes").put({
        key,
        id,
        startedAt: Date.UTC(2026, 11, 20, 13, 22, id),
        seconds: 33,
        width: 1280,
        height: 720,
        clips,
        saved: clips.map(() => false),
        state: "done",
      });
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = reject;
    });
    db.close();
  });
  await page.reload();
  await expect(page.locator("#library")).toHaveText("Takes (2)");
  await expect(page.locator("#download")).toHaveCount(0);
  return openTakeOptions(page);
}

async function nativeSharing(page: Page) {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, { calls });
    Object.defineProperties(navigator, {
      canShare: { value: ({ files }: ShareData) => files?.length === 1 },
      share: {
        value: async ({ files }: ShareData) => {
          calls.push(files![0].name);
          if (calls.length === 1)
            throw new DOMException("Canceled", "AbortError");
        },
      },
    });
  });
}

test.describe("touch devices", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("Takes shows local recording times and shares just the selected file", async ({
    page,
  }) => {
    // Use real stored take metadata and a local stand-in for the OS share sheet.
    // Never send recordings to a share target in automation.
    const downloads: string[] = [];
    page.on("download", (d) => downloads.push(d.suggestedFilename()));
    await nativeSharing(page);
    const first = await loadTakes(page);
    await expect(page.locator("#takes .take-save")).toHaveCount(0);

    await expect(first.locator("time")).toHaveAttribute(
      "datetime",
      "2026-12-20T13:22:02.000Z",
    );
    await expect(first.locator("time")).toContainText(/20 Dec 2026.*14:22:02/);
    await expect(
      page.getByRole("button", { name: "Share", exact: true }),
    ).toHaveCount(0);
    for (const name of ["Small", "High quality"])
      await expect(
        first.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await expect(first.locator(".take-choices:visible button")).toHaveCount(2);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 810 });
      expect(
        await page
          .locator("#takes")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await page
        .locator("#takes")
        .screenshot({ path: "artifacts/sharing/takes-" + width + ".png" });
    }
    await shareTake(page, "Small");
    expect(downloads).toEqual([]);
    await expect(first.locator(".done")).toHaveCount(0);
    await shareTake(page, "High quality");
    await expect(first.locator(".done")).toHaveCount(1);
    const second = await openTakeOptions(page, 1);
    await expect(second.locator("time")).toContainText(/14:22:01/);
    await expect(second.locator(".take-choices:visible button")).toHaveCount(1);
    const layers = first.getByRole("button", { name: "Layers" });
    await layers.click();
    await expect(first.getByRole("button", { name: "Camera" })).toBeVisible();
    await expect(first.getByRole("button", { name: "Small" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#takes")).toBeVisible();
    await expect(layers).toHaveAttribute("aria-expanded", "false");
    await shareTake(page, "Small", 1);
    await shareTake(page, "Camera");
    await shareTake(page, "3D overlay");
    expect(await page.evaluate(() => (window as any).calls)).toEqual([
      "test-2-0.mp4",
      "test-2-3.mp4",
      "test-1-0.mp4",
      "test-2-1.mp4",
      "test-2-2.mp4",
    ]);
    expect(downloads).toEqual([]);
  });
});

test("desktop downloads the selected version or layer without opening the share sheet", async ({
  page,
}) => {
  await nativeSharing(page);
  const row = await loadTakes(page);
  for (const width of [320, 480, 1280]) {
    await page.setViewportSize({ width, height: 810 });
    await expect(
      row.getByRole("button", { name: "Download Small", exact: true }),
    ).toBeVisible();
    await expect(
      row.getByRole("button", { name: "Download High quality", exact: true }),
    ).toBeVisible();
    expect(
      await page
        .locator("#takes")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page
      .locator("#takes")
      .screenshot({ path: "artifacts/sharing/desktop-" + width + ".png" });
  }
  for (const [name, slot] of [
    ["Small", 0],
    ["High quality", 3],
    ["Camera", 1],
    ["3D overlay", 2],
  ] as const) {
    if (slot === 1)
      await row.getByRole("button", { name: "Layers" }).click();
    const download = page.waitForEvent("download");
    await row
      .getByRole("button", { name: "Download " + name, exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(
      "test-2-" + slot + ".mp4",
    );
    await expect(row.getByRole("button", { name, exact: true })).toHaveClass(
      /done/,
    );
  }
  expect(await page.evaluate(() => (window as any).calls)).toEqual([]);
  await shareTake(page, "Small");
  expect(await page.evaluate(() => (window as any).calls)).toEqual([
    "test-2-0.mp4",
  ]);
});

test("desktop without file sharing offers a single direct download for each file", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "canShare", { value: () => false }),
  );
  const row = await loadTakes(page);
  await expect(row.locator(".take-versions button")).toHaveCount(2);
  await expect(row.locator(".take-versions .take-save")).toHaveText([
    "Download",
    "Download",
  ]);
  await page
    .locator("#takes")
    .screenshot({ path: "artifacts/sharing/desktop-download.png" });
  const download = page.waitForEvent("download");
  await row.getByTitle(/^Download High quality/).click();
  expect((await download).suggestedFilename()).toBe("test-2-3.mp4");
  await expect(page.locator("#takes .hint")).toContainText("Download started");
});
