import { test, expect, type Locator } from "@playwright/test";
import { existsSync } from "node:fs";

const ids = [
  "gestures",
  "sea-battle",
  "02-gestures",
  "03-victory",
  "04-night",
  "05-ski",
  "09-pinch",
  "10-loss",
  "12-fleet",
  "13-angle",
  "14-orbit",
].filter(
  (id) =>
    process.env.BASE_URL ||
    ["mp4", "jpg"].every((ext) => existsSync(`media/${id}-demo.${ext}`)),
);
const position = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => v.currentTime);
const paused = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => v.paused);

test("square video gallery plays every clip once before looping and pauses in setup", async ({
  page,
}) => {
  test.setTimeout(90000);
  const requested = new Set<string>();
  page.on("request", (r) => {
    const url = new URL(r.url());
    // Vite development also requests tiny JS modules that export asset URLs.
    if (r.resourceType() === "media" && url.pathname.endsWith(".mp4"))
      requested.add(url.pathname);
  });
  await page.goto("/");
  const hero = page.locator("#showcase"),
    video = hero.locator("video");
  await expect(hero.locator("img, .hero-photo, .route")).toHaveCount(0);
  await expect(page.locator('link[imagesrcset*="portrait"]')).toHaveCount(0);
  if (!ids.length) {
    await expect(hero).toBeHidden();
    await expect(page.locator("#start")).toBeVisible();
    return;
  }
  await expect(hero.locator(".marker")).toHaveCount(ids.length);
  await expect(video).toHaveCount(1);
  await expect
    .poll(() => position(video), { timeout: 12000 })
    .toBeGreaterThan(0.1);
  expect(requested.size).toBe(1);
  await hero.getByRole("button", { name: "Pause carousel" }).click();
  const stopped = await position(video);
  await page.waitForTimeout(300);
  expect(await position(video)).toBeCloseTo(stopped, 1);
  await hero.getByRole("button", { name: "Play carousel" }).click();
  await expect.poll(() => position(video)).toBeGreaterThan(stopped + 0.1);
  const first = await video.getAttribute("poster");
  const order: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    await expect
      .poll(() => position(video), { timeout: 12000 })
      .toBeGreaterThan(0.05);
    const item = await video.evaluate((v: HTMLVideoElement) => ({
      file: new URL(v.src).pathname.split("/").pop()!.split("-demo")[0],
      poster: new URL(v.poster).pathname.split("/").pop()!.split("-demo")[0],
      inline: v.muted && v.playsInline,
      square: v.videoWidth === v.videoHeight,
    }));
    expect(item.file).toEqual(item.poster);
    expect(item.inline).toBe(true);
    expect(item.square).toBe(!["gestures", "sea-battle"].includes(item.file));
    order.push(item.file);
    if (ids.length > 1) {
      const prev = await video.getAttribute("poster");
      await video.evaluate((v: HTMLVideoElement) => {
        v.currentTime = v.duration - 0.2;
      });
      await expect(video).not.toHaveAttribute("poster", prev!);
    }
  }
  console.log("Carousel order", order.join(", "));
  expect(order.sort()).toEqual([...ids].sort());
  await expect(video).toHaveAttribute("poster", first!);
  await page.locator("#start").click();
  await expect.poll(() => paused(video)).toBe(true);
});

test("shuffle changes between loads and remains stable for swipes, keys and reduced motion", async ({
  page,
}) => {
  test.skip(ids.length < 2, "Requires multiple clips");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const hero = page.locator("#showcase"),
    video = hero.locator("video"),
    markers = hero.locator(".marker");
  const order = () =>
    markers.evaluateAll((items) =>
      items.map((x) => x.getAttribute("aria-label")),
    );
  await expect(markers).toHaveCount(ids.length);
  const original = await order();
  await page.reload();
  await expect(markers).toHaveCount(ids.length);
  const next = await order();
  if (ids.length >= 10) expect(next).not.toEqual(original);
  await expect(
    hero.getByRole("button", { name: "Play carousel" }),
  ).toBeVisible();
  const first = await video.getAttribute("poster");
  await expect(video).not.toHaveAttribute("src", /.+/);
  const swipe = (x: number, y: number) =>
    hero.evaluate(
      (element, { x, y }) => {
        const point = (clientX: number, clientY: number) =>
          new Touch({ identifier: 1, target: element, clientX, clientY });
        element.dispatchEvent(
          new TouchEvent("touchstart", { touches: [point(165, 120)] }),
        );
        element.dispatchEvent(
          new TouchEvent("touchend", { changedTouches: [point(x, y)] }),
        );
      },
      { x, y },
    );
  await swipe(165, 10);
  await expect(video).toHaveAttribute("poster", first!);
  await swipe(65, 120);
  await expect(video).not.toHaveAttribute("poster", first!);
  await expect(hero.locator(".showcase-index")).toContainText("02 /");
  expect(await paused(video)).toBe(true);
  await swipe(265, 120);
  await expect(video).toHaveAttribute("poster", first!);
  await hero.getByRole("button", { name: "Previous example" }).click();
  await expect(markers.last()).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowRight");
  await expect(video).toHaveAttribute("poster", first!);
  await page.keyboard.press("ArrowLeft");
  await expect(markers.last()).toHaveAttribute("aria-current", "true");
  for (const [width, height] of [
    [320, 690],
    [390, 844],
    [844, 390],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const box = await hero.boundingBox();
    expect(box!.width).toBeCloseTo(box!.height, 0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(hero.locator(".directions button").last()).toBeVisible();
  }
  await markers.first().click();
  await expect(video).toHaveAttribute("poster", first!);
  expect(await order()).toEqual(next);
  await expect(video).not.toHaveAttribute("src", /.+/);
  await hero.getByRole("button", { name: "Play carousel" }).click();
  await expect
    .poll(() => position(video), { timeout: 12000 })
    .toBeGreaterThan(0.1);
});

test("broken clips are skipped, including when every video fails", async ({
  page,
}) => {
  test.skip(ids.length < 3, "Requires at least three clips");
  const bad = new Set<string>();
  let blockAll = false;
  await page.route(/\.mp4(\?|$)/, (route) => {
    if (route.request().resourceType() !== "media") return route.continue();
    const url = route.request().url();
    if (!bad.size) bad.add(url);
    return blockAll || bad.has(url) ? route.abort() : route.continue();
  });
  await page.goto("/");
  const hero = page.locator("#showcase");
  await expect(hero.locator(".marker").nth(1)).toHaveAttribute(
    "aria-current",
    "true",
    { timeout: 12000 },
  );
  await hero.getByRole("button", { name: "Previous example" }).click();
  await expect(hero.locator(".marker").last()).toHaveAttribute(
    "aria-current",
    "true",
  );
  blockAll = true;
  await page.reload();
  await expect(hero.locator(".marker[hidden]")).toHaveCount(ids.length, {
    timeout: 15000,
  });
  await expect(hero).toBeHidden();
  await expect(page.locator("#start")).toBeVisible();
});
