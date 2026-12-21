import { test, expect, type Page } from "@playwright/test";
import { host } from "./fixtures";

async function gesture(page: Page, eventType?: number) {
  await page.evaluate(
    (eventType) =>
      (window as any)._listenEvenAppMessage(
        JSON.stringify({
          type: "listen_even_app_data",
          method: "evenHubEvent",
          data: { type: "sysEvent", jsonData: { eventType, eventSource: 1 } },
        }),
      ),
    eventType,
  );
}
test("MRBD directions, pinch and Back restart the feedback, then fade", async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 600 });
  await page.goto("/demo.html?platform=mrbd");
  const canvas = page.locator("canvas");
  await expect(canvas).toBeFocused();
  await expect(page.locator("output")).toHaveCount(0);
  for (const [key, name] of [
    ["ArrowLeft", "left"],
    ["ArrowRight", "right"],
    ["ArrowUp", "up"],
    ["ArrowDown", "down"],
    ["Escape", "back"],
    ["Enter", "select"],
  ]) {
    await page.keyboard.press(key);
    await expect(canvas).toHaveAttribute("data-input", name);
  }
  await page.waitForTimeout(820);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  await expect(canvas).toHaveAttribute("data-input", "select");
  await expect(canvas).toHaveAttribute("data-count", "7");
  await expect(page.locator("#gesture")).toBeEmpty();
  await canvas.click();
  await expect(canvas).toHaveAttribute("data-count", "8");
});
test("G2 single startup, PIN pairing, live grayscale animation, gestures and exit", async ({
  page,
  browser,
}) => {
  const source = await browser.newPage();
  await host(source);
  await source.goto("/demo.html?platform=g2&record=1");
  const code = source.locator("#gate output");
  await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#display-only").click();
  await page.locator("#pin").fill(await code.innerText());
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await page.locator("#record").click({ timeout: 12000 });
  await expect(page.locator("#take-state")).toContainText("RECORDING", {
    timeout: 15000,
  });
  await expect(page.locator("#platform")).toHaveText("Even G2");
  const canvas = source.locator("canvas");
  await expect(canvas).toHaveAttribute("data-device", "G2");
  const mirror = page.locator("#mirror-preview");
  const center = () =>
    mirror.evaluate((c: HTMLCanvasElement) => {
      const data = c.getContext("2d")!.getImageData(144, 72, 288, 144).data;
      let lit = 0;
      for (let i = 1; i < data.length; i += 4) if (data[i] > 30) lit++;
      return lit;
    });
  await expect.poll(center).toBeGreaterThan(300);
  const first = await center();
  await expect.poll(center).not.toEqual(first);
  expect(
    await mirror.evaluate(
      (c: HTMLCanvasElement) =>
        c.getContext("2d")!.getImageData(0, 100, 1, 1).data[1],
    ),
  ).toBeGreaterThan(100);
  for (const [n, name] of [
    [1, "up"],
    [2, "down"],
    [9, "hold"],
    [10, "release"],
    [undefined, "tap"],
  ] as const) {
    await gesture(source, n);
    await expect(canvas).toHaveAttribute("data-input", name);
    await source.waitForTimeout(145);
  }
  await expect(source.locator("#gesture")).toBeEmpty();
  await gesture(source, 3);
  await expect(canvas).toHaveAttribute("data-input", "double");
  const methods = () =>
    source.evaluate(
      () => (window as any).calls.map((m: any) => m.method) as string[],
    );
  await expect.poll(methods).toContain("shutDownPageContainer");
  const calls = await methods();
  expect(calls.filter((m) => m === "createStartUpPageContainer")).toHaveLength(
    1,
  );
  expect(calls.filter((m) => m === "rebuildPageContainer")).toHaveLength(1);
  expect(await source.evaluate(() => (window as any).maxBusy)).toBe(1);
  // Exiting the glasses app ends the session and automatically saves the
  // active take. Clicking Stop races the automatic transition to preview.
  await expect(page.locator("#session-state")).toHaveText("Session ended");
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await expect(page.locator("#library")).toContainText("Takes (1)");
  await expect(page.locator("#library")).toBeEnabled();
  await source.close();
});
test("both recording gates allow skipping to the demo", async ({ page }) => {
  for (const platform of ["mrbd", "g2"]) {
    if (platform === "g2") await host(page);
    await page.goto("/demo.html?platform=" + platform + "&record=1");
    await expect(page.locator("output")).toHaveText(/^\d{4}$/, {
      timeout: 15000,
    });
    if (platform === "mrbd") await page.keyboard.press("Enter");
    else await gesture(page, 0);
    if (platform === "g2") {
      await expect(page.locator("#g2-link")).toBeVisible();
      await expect(page.locator("canvas")).toBeHidden();
    } else await expect(page.locator("canvas")).toBeFocused();
    await expect(page.locator("output")).not.toBeVisible();
  }
});

test("the glasses demo and Meta AI handoff publish the same square PNG icon", async ({
  page,
}) => {
  for (const url of ["/demo.html?platform=mrbd", "/meta.html"]) {
    await page.goto(url);
    const icon = page.locator('head link[rel~="icon"]');
    await expect(icon).toHaveCount(1);
    await expect(icon).toHaveAttribute("type", "image/png");
    await expect(icon).toHaveAttribute("href", "/spectator-view.png");
    const dimensions = await icon.evaluate(async (link: HTMLLinkElement) => {
      const image = new Image();
      image.src = link.href;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    expect(dimensions).toEqual([512, 512]);
  }
});

test("G2 keeps the original PIN session through transfer errors, text controls and retry", async ({
  page,
  browser,
}) => {
  const source = await browser.newPage({
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    await host(source);
    await source.goto("/demo.html?platform=g2&record=1");
    const pin = source.locator("#gate output");
    await expect(pin).toHaveText(/^\d{4}$/, { timeout: 15000 });
    await source.evaluate(() => {
      const w = window as any;
      w.attempts = 0;
      w.imageResponse = () => (++w.attempts === 1 ? "sendFailed" : "success");
    });
    await page.goto("/");
    await page.locator("#start").click();
    await page.locator("#display-only").click();
    await page.locator("#pin").fill(await pin.innerText());
    await page.locator("#connect").click();
    const mirror = page.locator("#mirror-preview");
    const lit = () =>
      mirror.evaluate((c: HTMLCanvasElement) => {
        const pixels = c.getContext("2d")!.getImageData(144, 72, 288, 144).data;
        let n = 0;
        for (let i = 1; i < pixels.length; i += 4) if (pixels[i] > 30) n++;
        return n;
      });
    await expect(source.locator("#g2-link")).toContainText(
      "Connected to Studio",
    );
    await expect(source.locator("canvas")).toBeHidden();
    await expect.poll(lit).toBeGreaterThan(300);
    expect(
      await source.evaluate(() =>
        (window as any).calls
          .filter((m: any) => m.method === "updateImageRawData")
          .slice(0, 2)
          .map((m: any) => m.data.containerID),
      ),
    ).toEqual([5, 5]);
    await source.evaluate(() => {
      (window as any).imageResponse = () => "sendFailed";
    });
    const retry = source.getByRole("button", { name: "Retry images" });
    await expect(retry).toBeVisible({ timeout: 8000 });
    await expect(source.locator("canvas")).toHaveAttribute(
      "data-layout",
      "text",
    );
    await gesture(source, 1);
    await expect
      .poll(() =>
        source.evaluate(() =>
          (window as any).calls.some(
            (m: any) =>
              m.method === "textContainerUpgrade" &&
              m.data.content.startsWith("UP"),
          ),
        ),
      )
      .toBe(true);
    // The animation must clear from the Studio preview on a text rebuild.
    await expect.poll(lit).toBeLessThan(1800);
    await source.evaluate(() => {
      (window as any).imageResponse = () => "success";
    });
    await retry.click();
    await expect.poll(lit).toBeGreaterThan(2500);
    await expect(source.locator("canvas")).toHaveAttribute(
      "data-layout",
      "full",
    );
    await expect(pin).toBeHidden();
    expect(
      await source.evaluate(
        () =>
          (window as any).calls.filter(
            (m: any) => m.method === "createStartUpPageContainer",
          ).length,
      ),
    ).toBe(1);
    expect(await source.evaluate(() => (window as any).maxBusy)).toBe(1);
    await gesture(source, 3);
    await expect
      .poll(() =>
        source.evaluate(() =>
          (window as any).calls.some(
            (m: any) => m.method === "shutDownPageContainer",
          ),
        ),
      )
      .toBe(true);
  } finally {
    await source.close();
  }
});

test("G2 falls back to two 144px transfers when wide images are rejected", async ({
  page,
}) => {
  await host(page);
  await page.addInitScript(() => {
    (window as any).imageResponse = (data: any) =>
      data.imageData[18] === 1 ? "imageSizeInvalid" : "success";
  });
  await page.goto("/demo.html?platform=g2");
  await expect(page.locator("canvas")).toHaveAttribute("data-layout", "split");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).calls.filter(
            (m: any) =>
              m.method === "updateImageRawData" &&
              m.data.imageData[18] === 0 &&
              m.data.imageData[19] === 144,
          ).length,
      ),
    )
    .toBeGreaterThanOrEqual(4);
  const state = await page.evaluate(() => {
    const w = window as any;
    return {
      max: w.maxBusy,
      layout: w.calls
        .find((m: any) => m.method === "rebuildPageContainer")
        .data.imageObject.map((c: any) => [c.xPosition, c.width, c.height]),
      tiles: w.calls
        .filter((m: any) => m.method === "updateImageRawData")
        .slice(1, 5)
        .map((m: any) => m.data.containerID),
    };
  });
  expect(state).toEqual({
    max: 1,
    layout: [
      [144, 144, 144],
      [288, 144, 144],
    ],
    tiles: [4, 5, 4, 5],
  });
  await gesture(page, 2);
  await expect(page.locator("canvas")).toHaveAttribute("data-input", "down");
});

test("G2 remembers a compatible image format and suspends transfers while inactive", async ({
  page,
}) => {
  await host(page);
  await page.addInitScript(() => {
    (window as any).imageResponse = (data: any) =>
      typeof data.imageData === "string" ? "success" : "sendFailed";
  });
  await page.goto("/demo.html?platform=g2");
  const calls = () =>
    page.evaluate(() =>
      (window as any).calls
        .filter((m: any) => m.method === "updateImageRawData")
        .map((m: any) =>
          typeof m.data.imageData === "string"
            ? m.data.imageData.slice(0, 4)
            : "raw",
        ),
    );
  await expect.poll(async () => (await calls()).length).toBeGreaterThan(6);
  await gesture(page, 5);
  const before = await calls();
  expect(before[0]).toBe("raw");
  expect(before.slice(1).every((v: string) => v === "iVBO")).toBe(true);
  await page.waitForTimeout(300);
  expect(await calls()).toEqual(before);
  await gesture(page, 4);
  await expect
    .poll(async () => (await calls()).length)
    .toBeGreaterThan(before.length);
});

test("native G2 uses one compact grayscale PNG surface and keeps it moving", async ({
  page,
}) => {
  await host(page);
  await page.goto("/demo.html?platform=g2&v=2");
  await page.waitForFunction(
    () =>
      (window as any).calls.filter(
        (m: any) => m.method === "updateImageRawData",
      ).length >= 5,
  );
  const frames = await page.evaluate(async () => {
    const calls = (window as any).calls;
    const layout = calls.find(
      (m: any) => m.method === "createStartUpPageContainer",
    ).data;
    const images = calls
      .filter((m: any) => m.method === "updateImageRawData")
      .map((m: any) => new Uint8Array(m.data.imageData));
    const sizes = [];
    for (const image of images.slice(0, 5)) {
      const bitmap = await createImageBitmap(
        new Blob([image], { type: "image/png" }),
      );
      sizes.push([
        bitmap.width,
        bitmap.height,
        image[24],
        image[25],
        image.length,
      ]);
      bitmap.close();
    }
    return {
      imageCount: layout.imageObject.length,
      sizes,
      changed: images[0].some((b: number, i: number) => b !== images[4][i]),
    };
  });
  expect(frames.imageCount).toBe(1);
  expect(frames.changed).toBe(true);
  for (const size of frames.sizes) {
    expect(size.slice(0, 4)).toEqual([288, 144, 4, 0]);
    expect(size[4]).toBeLessThan(10368);
  }
  console.log(
    "G2 PNG bytes per frame",
    frames.sizes.map((size) => size[4]),
  );
});

test("G2 can animate and accept input without ever requesting an image transfer", async ({
  page,
  browser,
}) => {
  const source = await browser.newPage({
    viewport: { width: 393, height: 645 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    await host(source);
    await source.goto("/demo.html?platform=g2&record=1&v=2");
    const pin = source.locator("#gate output");
    await expect(pin).toHaveText(/^\d{4}$/, { timeout: 15000 });
    await source.getByLabel("Use text animation only").check();
    await page.goto("/");
    await page.locator("#start").click();
    await page.locator("#display-only").click();
    await page.locator("#pin").fill(await pin.innerText());
    await page.locator("#connect").click();
    await expect(source.locator("canvas")).toHaveAttribute(
      "data-layout",
      "text",
      { timeout: 15000 },
    );
    const mirror = page.locator("#mirror-preview");
    const pixels = () =>
      mirror.evaluate((c: HTMLCanvasElement) => c.toDataURL());
    await expect
      .poll(async () =>
        parseInt((await page.locator("#frames").textContent()) ?? "0"),
      )
      .toBeGreaterThanOrEqual(3);
    const first = await pixels();
    await expect.poll(pixels).not.toEqual(first);
    await gesture(source, 2);
    await expect
      .poll(() =>
        source.evaluate(() =>
          (window as any).calls.some(
            (m: any) =>
              m.method === "textContainerUpgrade" &&
              m.data.content.startsWith("DOWN"),
          ),
        ),
      )
      .toBe(true);
    expect(
      await source.evaluate(
        () =>
          (window as any).calls.filter(
            (m: any) => m.method === "updateImageRawData",
          ).length,
      ),
    ).toBe(0);
    await source
      .getByRole("button", { name: "Try images", exact: true })
      .click();
    await expect
      .poll(() =>
        source.evaluate(
          () =>
            (window as any).calls.filter(
              (m: any) => m.method === "updateImageRawData",
            ).length,
        ),
      )
      .toBeGreaterThan(1);
  } finally {
    await source.close();
  }
});
