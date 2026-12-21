import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { shareTake } from "./fixtures";

test("Studio arms without holding the glasses mic, records the built-in mic and releases it", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(60000);
  const src = await browser.newPage({ viewport: { width: 600, height: 600 } });
  try {
    await src.goto("/demo.html?record=1&platform=mrbd");
    await expect(src.locator("output")).toHaveText(/^\d{4}$/, {
      timeout: 15000,
    });
    await page.addInitScript(() => {
      const w = window as any;
      w.opens = [];
      w.tracks = [];
      const inputs = [
        ["default", "Default - Meta Ray-Ban Display"],
        ["glasses", "Meta Ray-Ban Display"],
        ["usb", "USB Microphone"],
        ["local", "iPhone Microphone"],
      ];
      const devices = navigator.mediaDevices;
      Object.defineProperty(devices, "enumerateDevices", {
        value: async () =>
          inputs.map(([deviceId, label]) => ({
            kind: "audioinput",
            label,
            deviceId,
          })),
      });
      Object.defineProperty(devices, "getUserMedia", {
        value: async (opts: MediaStreamConstraints) => {
          if (!opts.audio)
            throw new DOMException("Display-only fixture", "NotFoundError");
          const id = (opts.audio as any)?.deviceId?.exact;
          w.opens.push(id);
          if (id !== "local" && id !== "usb") throw new Error("Wrong input");
          const ctx = new AudioContext(),
            out = ctx.createMediaStreamDestination(),
            tone = ctx.createOscillator();
          tone.frequency.value = 880;
          tone.connect(out);
          tone.start();
          await ctx.resume();
          const t = out.stream.getAudioTracks()[0];
          Object.defineProperty(t, "label", {
            value: inputs.find(([key]) => key === id)![1],
          });
          t.getSettings = () => ({ deviceId: id });
          const stop = t.stop.bind(t);
          t.stop = () => {
            stop();
            tone.stop();
            void ctx.close();
          };
          w.tracks.push(t);
          return out.stream;
        },
      });
    });
    await page.goto("/");
    await page.locator("#start").click();
    await page.locator("#display-only").click();
    await page.locator("#pin").fill(await src.locator("output").innerText());
    await page.locator("#connect").click();
    await page.locator("#mic-toggle").click();
    await expect(page.locator("#audio")).toBeChecked();
    const active = () =>
      page.evaluate(
        () =>
          (window as any).tracks.filter(
            (t: MediaStreamTrack) => t.readyState === "live",
          ).length,
      );
    const requests = () => page.evaluate(() => (window as any).opens);
    expect(await requests()).toEqual([]);
    const menu = page.locator("#sound summary");
    await menu.click();
    await expect.poll(active).toBe(1);
    await expect(page.locator("#mic-device")).toHaveValue("local");
    await expect(page.locator("#mic-device option")).toHaveCount(2);
    await menu.click();
    await expect.poll(active).toBe(0);
    await page.locator("#record").click();
    await expect(page.locator("#take-state")).toContainText("RECORDING");
    expect(await active()).toBe(1);
    expect(await requests()).toEqual(["local", "local"]);
    await page.waitForTimeout(1400);
    await page.locator("#stop").click();
    await expect.poll(active).toBe(0);
    const download = page.waitForEvent("download");
    await shareTake(page);
    const f = await download;
    const path = info.outputPath(f.suggestedFilename());
    await f.saveAs(path);
    const pcm = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      path,
      "-vn",
      "-ac",
      "1",
      "-f",
      "s16le",
      "-",
    ]);
    const samples = new Int16Array(
      pcm.buffer,
      pcm.byteOffset,
      pcm.byteLength / 2,
    );
    expect(samples.filter((s) => Math.abs(s) > 1000).length).toBeGreaterThan(
      3000,
    );
    await page.locator("#takes .bar button").click();
    await menu.click();
    await expect.poll(active).toBe(1);
    await page.locator("#mic-device").selectOption("usb");
    await expect.poll(requests).toEqual(["local", "local", "local", "usb"]);
    await expect.poll(active).toBe(1);
    await page.locator("#audio").uncheck();
    await expect.poll(active).toBe(0);
  } finally {
    await src.close();
  }
});

test("hidden labels are checked on grant and a glasses-only route never reaches the mix", async ({
  page,
}) => {
  test.skip(!!process.env.BASE_URL, "Local module test");
  await page.goto("/");
  const results = await page.evaluate(async () => {
    const { MicMonitor } = await import("/src/devices.ts" as string);
    const monitor = new MicMonitor();
    const devices = navigator.mediaDevices;
    let list: any[] = [];
    const glasses = {
      deviceId: "g",
      kind: "audioinput",
      label: "Ray-Ban Meta",
    };
    const local = {
      deviceId: "i",
      kind: "audioinput",
      label: "Built-in Microphone",
    };
    const calls: string[] = [];
    let forced = false;
    let active = 0;
    Object.defineProperty(devices, "enumerateDevices", {
      value: async () => list,
    });
    Object.defineProperty(devices, "getUserMedia", {
      value: async (opts: any) => {
        const device =
          opts.audio.deviceId?.exact === "i" && !forced ? local : glasses;
        calls.push(device.deviceId);
        list = [glasses, local];
        active++;
        const t = {
          label: device.label,
          getSettings: () => device,
          stop: () => active--,
        };
        return {
          getTracks: () => [t],
          getAudioTracks: () => [t],
          active: true,
        };
      },
    });
    const first = await Promise.all([monitor.open(), monitor.open()]);
    const selected = monitor.deviceId;
    monitor.close();
    list = [glasses];
    let rejected = 0;
    try {
      await monitor.open("g");
    } catch {
      rejected++;
    }
    list = [glasses, local];
    forced = true;
    try {
      await monitor.open("i");
    } catch {
      rejected++;
    }
    return { selected, shared: first[0] === first[1], calls, rejected, active };
  });
  expect(results).toEqual({
    selected: "i",
    shared: true,
    calls: ["g", "i", "g"],
    rejected: 2,
    active: 0,
  });
});
