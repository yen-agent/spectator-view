import { test, expect } from "@playwright/test";

// Delay the return path only, leaving the camera and rendering clocks alone.
test("MRBD keeps sending binary frames over a 200 ms acknowledgment path", async ({
  page,
  browser,
}) => {
  test.skip(
    process.env.TIMING_TEST !== "1",
    "Run with TIMING_TEST=1 and a local relay",
  );
  const source = await browser.newPage({
    viewport: { width: 600, height: 600 },
  });
  try {
    await source.goto("/demo.html?platform=mrbd&record=1&transport=jpeg");
    const code = source.locator("output");
    await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
    await page.addInitScript(() => {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data) {
        if (typeof data === "string" && data.startsWith('{"type":"ack"')) {
          setTimeout(() => {
            if (this.readyState === 1) send.call(this, data);
          }, 200);
        } else send.call(this, data);
      };
    });
    await page.goto("/?debug");
    await page.locator("#start").click();
    await page.locator("#display-only").click();
    await page.locator("#pin").fill(await code.innerText());
    await page.locator("#connect").click();
    const frames = page.locator("#frames");
    await expect(frames).toContainText("Binary JPEG", { timeout: 15000 });
    // Isolate the transport from software compositing in headless CI.
    await page.evaluate(() => {
      for (const [id, value] of [
        ["quality", "720"],
        ["glow", "0"],
      ]) {
        const control = document.getElementById(id) as HTMLInputElement;
        control.value = value;
        control.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await page.waitForTimeout(1400);
    const read = async () => parseInt((await frames.textContent())!);
    const before = await read(),
      start = Date.now();
    await page.waitForTimeout(3500);
    const fps = (((await read()) - before) * 1000) / (Date.now() - start);
    console.log("MRBD with 200 ms delayed ACK", fps);
    expect(fps).toBeGreaterThan(17);
  } finally {
    await source.close();
  }
});

test("the live demo requests a fresh frame after silence and clears the interruption on recovery", async ({
  page,
  browser,
}) => {
  // Leave the socket open, but temporarily stop incoming messages, just
  // as a network stall can do without delivering a disconnect event.
  await page.addInitScript(() => {
    const state = { drop: false, requests: 0 };
    Object.assign(window, { stallTest: state });
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener("message", (e) => {
          if (state.drop) e.stopImmediatePropagation();
        });
      }
      send(data: Parameters<WebSocket["send"]>[0]) {
        if (typeof data === "string" && data.includes('"resync"'))
          state.requests++;
        super.send(data);
      }
    };
  });
  const source = await browser.newPage({
    viewport: { width: 600, height: 600 },
  });
  try {
    await source.goto("/demo.html?record=1&platform=mrbd");
    const pin = source.locator("output");
    await expect(pin).toHaveText(/^\d{4}$/, { timeout: 15000 });
    await page.goto("/?debug");
    await page.locator("#start").click();
    await page.locator("#display-only").click();
    await page.locator("#pin").fill(await pin.innerText());
    await page.locator("#connect").click();
    await expect(page.locator("#frames")).toContainText(/H\.264|VP8/, {
      timeout: 15000,
    });
    await expect(page.locator("#record")).toBeEnabled();
    await page.evaluate(() => {
      (window as any).stallTest.drop = true;
    });
    await expect(page.locator("#session-state")).toHaveText(
      "Waiting for display",
    );
    await expect(page.locator("#record")).toBeDisabled();
    expect(
      await page.evaluate(() => (window as any).stallTest.requests),
    ).toBeGreaterThan(0);
    await expect(page.locator("#notice")).toContainText(
      "connection interrupted",
      { timeout: 18000 },
    );
    await page.evaluate(() => {
      (window as any).stallTest.drop = false;
    });
    await expect(page.locator("#frames")).toContainText("Last gap", {
      timeout: 8000,
    });
    await expect(page.locator("#session-state")).toHaveText("Connected");
    await expect(page.locator("#record")).toBeEnabled();
    await expect(page.locator("#notice")).not.toContainText(
      "connection interrupted",
    );
  } finally {
    await source.close();
  }
});

test("failed video decoders switch to live WebP without pairing again", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => {
    // Capability detection succeeds, but decoding fails once playback starts.
    const real = VideoDecoder.prototype.decode;
    VideoDecoder.prototype.decode = function (chunk) {
      if ((window as any).failDecoder) throw Error("Simulated decoder failure");
      real.call(this, chunk);
    };
  });
  const source = await browser.newPage({
    viewport: { width: 600, height: 600 },
  });
  try {
    await source.goto("/demo.html?record=1&platform=mrbd");
    const pin = source.locator("output");
    await expect(pin).toHaveText(/^\d{4}$/, { timeout: 15000 });
    await page.goto("/?debug");
    await page.locator("#start").click();
    await page.locator("#display-only").click();
    await page.locator("#pin").fill(await pin.innerText());
    await page.locator("#connect").click();
    const frames = page.locator("#frames");
    await expect(frames).toContainText(/H\.264|VP8/, { timeout: 15000 });
    await expect(page.locator("#record")).toBeEnabled();
    await page.evaluate(() => {
      (window as any).failDecoder = true;
    });
    await expect(frames).toContainText("WebP", { timeout: 8000 });
    const count = async () => parseInt((await frames.textContent())!);
    const before = await count();
    await source.keyboard.press("ArrowRight");
    await expect.poll(count).toBeGreaterThan(before + 6);
    await expect(page.locator("#record")).toBeEnabled();
  } finally {
    await source.close();
  }
});

test("late close from a previous pairing leaves the new heartbeat active", async ({
  page,
}) => {
  test.skip(!!process.env.BASE_URL, "Imports the local Studio receiver");
  await page.goto("/");
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  await page.evaluate(async () => {
    const { Receiver } = await import("/src/connection.ts" as string);
    const w = window as any;
    const sockets: WebSocket[] = [];
    w.WebSocket = class {
      readyState = 1;
      onopen!: () => void;
      constructor() {
        sockets.push(this as any);
        Promise.resolve().then(() => this.onopen());
      }
      send() {}
      close() {}
    };
    w.fetch = async () =>
      Response.json({
        platform: "g2",
        pin: "1234",
        id: "local",
        token: "test",
      });
    const receiver = new Receiver(
      async () => {},
      () => {},
      () => {},
    );
    await receiver.join("1234");
    receiver.close();
    await receiver.join("1234");
    receiver.source = true;
    sockets[0].onclose!(new CloseEvent("close"));
    w.testReceiver = receiver;
  });
  await page.clock.fastForward(16000);
  expect(await page.evaluate(() => (window as any).testReceiver.status)).toBe(
    "Glasses paused",
  );
});
