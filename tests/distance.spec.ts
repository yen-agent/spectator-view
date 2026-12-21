import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.route("**/tracker-fixture.jpg", (route) =>
    route.fulfill({
      path: "docs/ski-demo.jpg",
      contentType: "image/jpeg",
    }),
  );
});

test("tracker looks for a distant wearer after they leave and return on the other side", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.pos = 0.29;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const c = document.createElement("canvas");
        c.width = 1280;
        c.height = 720;
        const g = c.getContext("2d")!,
          photo = new Image();
        photo.src = "/tracker-fixture.jpg";
        await photo.decode();
        setInterval(() => {
          g.fillStyle = "#333";
          g.fillRect(0, 0, c.width, c.height);
          if (w.pos) g.drawImage(photo, c.width * w.pos - 100, 260, 200, 200);
        }, 40);
        return c.captureStream(25);
      },
    });
  });
  await page.goto("/");
  await page.locator("#start").click();
  await expect(page.locator("#tracking")).toHaveText("Face tracked", {
    timeout: 20000,
  });
  await page.evaluate(() => {
    (window as any).pos = null;
  });
  await expect(page.locator("#tracking")).toHaveText("Looking for face");
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    (window as any).pos = 0.72;
  });
  await expect(page.locator("#tracking")).toHaveText("Face tracked", {
    timeout: 7000,
  });
});
test("face tracking still starts when the browser blocks module workers", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.Worker = class {
      constructor() {
        throw Error("Worker unavailable");
      }
    } as any;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const c = document.createElement("canvas");
        c.width = 640;
        c.height = 480;
        const ctx = c.getContext("2d")!,
          pic = new Image();
        pic.src = "/tracker-fixture.jpg";
        await pic.decode();
        setInterval(() => ctx.drawImage(pic, 80, 0, 480, 480), 50);
        return c.captureStream(20);
      },
    });
  });
  await page.goto("/");
  await page.locator("#start").click();
  await expect(page.locator("#tracking")).toHaveText("Face tracked", {
    timeout: 30000,
  });
  await expect(page.locator("#fixed")).not.toBeChecked();
});
