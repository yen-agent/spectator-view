import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  test.skip(
    !!process.env.BASE_URL,
    "Exercises the local SDK and Studio decoder",
  );
  await page.goto("/demo.html?platform=mrbd");
  await page.locator("canvas[data-device]").waitFor();
});

test("app pixels survive video, image fallback, lost deltas and a forced restart", async ({
  page,
}) => {
  const results = await page.evaluate(async () => {
    const { canvasAdapter } = await import("/sdk/mrbd.ts" as string);
    const { DisplayDecoder, videoCapabilities, MissingReference } =
      await import("/src/display-decoder.ts" as string);
    const { unpackVideo, packVideo } = await import(
      "/sdk/video-packet.ts" as string
    );
    const mask = await videoCapabilities();
    const out = [];
    // An arbitrary canvas unrelated to the demo renderer.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 600;
    const c = canvas.getContext("2d")!;
    for (const codec of [1, 2, 4]) {
      if (!(mask & codec)) continue;
      const adapter = canvasAdapter(canvas, { continuous: true });
      const decoder = new DisplayDecoder();
      try {
        let n = 0,
          deltas = 0,
          rejected = false;
        for (let i = 0; i < 10; i++) {
          const left = 20 + i * 40;
          c.fillStyle = "black";
          c.fillRect(0, 0, 600, 600);
          c.fillStyle = "#00ff00";
          c.fillRect(left, 120, 25, 30);
          const sample = await adapter.capture(
            i === 0 || i === 6,
            true,
            false,
            codec,
          );
          if (!sample.codec) break;
          const { scene } = unpackVideo(packVideo(i + 1, sample));
          if (scene.codec !== codec || !scene.continuous)
            throw Error("wrong protocol");
          if ((i === 0 || i === 6) && !scene.key)
            throw Error("missing restart");
          if (!scene.key) deltas++;
          if (i === 4 && codec !== 4) continue;
          let image;
          try {
            image = await decoder.draw(i + 1, scene, () => true);
          } catch (e) {
            if (i !== 5 || !(e instanceof MissingReference)) throw e;
            rejected = true;
            continue;
          }
          const pixel = image
            .getContext("2d")
            .getImageData(left + 10, 132, 1, 1).data;
          if (
            i > 0 &&
            image.getContext("2d").getImageData(left - 30, 132, 1, 1).data[1] >
              45
          )
            throw Error("old pixels leaked through");
          if (pixel[1] < 180 || pixel[0] > 45) throw Error("wrong pixels");
          n++;
        }
        if (n) out.push({ codec, n, deltas, rejected });
        const legacy = await adapter.capture(true, false, false, 0);
        if (!legacy.image.startsWith("data:image/jpeg;base64,"))
          throw Error("legacy");
      } finally {
        adapter.close();
        decoder.reset();
      }
    }
    return out;
  });
  console.log("Verified display formats", results);
  expect(results.find((r) => r.codec === 4)?.n).toBe(10);
  expect(results.some((r) => r.deltas > 0 && r.rejected && r.n === 8)).toBe(
    true,
  );
});

test("the ordinary DOM adapter refreshes changed content and skips static pages", async ({
  page,
}) => {
  const results = await page.evaluate(async () => {
    const { domAdapter } = await import("/sdk/mrbd.ts" as string);
    const { DisplayDecoder, videoCapabilities } = await import(
      "/src/display-decoder.ts" as string
    );
    const root = document.createElement("div");
    root.style.cssText =
      "position:fixed;inset:0;width:400px;height:400px;background:red";
    root.textContent = "First screen";
    document.body.append(root);
    const adapter = domAdapter(root);
    const decoder = new DisplayDecoder();
    const mask = await videoCapabilities();
    try {
      const first = await adapter.capture(true, true, false, mask);
      const a = await decoder.draw(1, first, () => true);
      const idle = await adapter.capture(false, true, false, mask);
      root.style.background = "blue";
      root.textContent = "Second screen";
      await Promise.resolve();
      const second = await adapter.capture(false, true, false, mask);
      const b = await decoder.draw(2, second, () => true);
      const color = (image: HTMLCanvasElement) =>
        Array.from(image.getContext("2d")!.getImageData(150, 150, 1, 1).data);
      return { idle, red: color(a), blue: color(b) };
    } finally {
      decoder.reset();
      adapter.close();
      root.remove();
    }
  });
  expect(results.idle).toBeNull();
  expect(results.red[0]).toBeGreaterThan(200);
  expect(results.blue[2]).toBeGreaterThan(200);
});

test("an opted-in table updates beside its HUD, including after a scoreboard change", async ({
  page,
}) => {
  const values = await page.evaluate(async () => {
    const { domAdapter } = await import("/sdk/mrbd.ts" as string);
    const { DisplayDecoder, videoCapabilities } = await import(
      "/src/display-decoder.ts" as string
    );
    const root = document.createElement("div");
    root.style.cssText =
      "position:fixed;inset:0;width:400px;height:400px;background:red";
    const table = document.createElement("canvas");
    table.style.cssText = "width:200px;height:400px;display:block";
    table.width = 200;
    table.height = 400;
    root.append(table);
    document.body.append(root);
    const adapter = domAdapter(root, "canvas");
    const decoder = new DisplayDecoder();
    const mask = await videoCapabilities();
    try {
      const out = [];
      for (let seq = 1; seq <= 3; seq++) {
        const c = table.getContext("2d")!;
        c.fillStyle = seq === 1 ? "white" : "lime";
        c.fillRect(0, 0, 200, 400);
        if (seq === 3) root.style.background = "blue";
        await Promise.resolve();
        const sample = await adapter.capture(
          seq === 1,
          true,
          false,
          mask,
          -Infinity,
          true,
        );
        const image = (await decoder.draw(seq, sample, () => true)).getContext(
          "2d",
        );
        const pixel = (x: number) =>
          Array.from(image.getImageData(x, 150, 1, 1).data)
            .slice(0, 3)
            .map((v: any) => Number(v > 128));
        out.push([pixel(100), pixel(300)]);
      }
      return out;
    } finally {
      decoder.reset();
      adapter.close();
      root.remove();
    }
  });
  expect(values).toEqual([
    [
      [1, 1, 1],
      [1, 0, 0],
    ],
    [
      [0, 1, 0],
      [1, 0, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
    ],
  ]);
});

test("the app can retain more than 8 MiB on disk and removes it after delivery", async ({
  page,
}) => {
  const count = await page.evaluate(async () => {
    const { RecoveryBuffer } = await import("/sdk/recovery.ts" as string);
    const buffer = new RecoveryBuffer();
    buffer.start(153);
    const packet = new ArrayBuffer(24576);
    for (let i = 0; i < 400; i++) {
      new DataView(packet).setUint32(0, i);
      await buffer.retain(packet);
    }
    const before = buffer.count;
    buffer.flush();
    let seen = 0;
    while (buffer.flushing)
      await buffer.pump(
        (data: ArrayBuffer) => {
          if (new DataView(data).getUint32(8) !== seen++)
            throw Error("Out of order");
          return true;
        },
        () => true,
      );
    const after = await new Promise<number>((resolve, reject) => {
      const req = indexedDB.open("spectator-pending");
      req.onerror = reject;
      req.onsuccess = () => {
        const rows = req.result
          .transaction("frames")
          .objectStore("frames")
          .count();
        rows.onsuccess = () => {
          req.result.close();
          resolve(rows.result);
        };
        rows.onerror = reject;
      };
    });
    return { before, seen, after };
  });
  expect(count).toEqual({ before: 400, seen: 400, after: 0 });
});

test("timestamped surfaces sleep when still and keep centered letterboxing and HUD on a fresh paint", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { domAdapter } = await import("/sdk/mrbd.ts" as string);
    const root = document.createElement("main");
    root.style.cssText =
      "position:fixed;inset:0;width:400px;height:400px;display:block;background:black";
    const layer = document.createElement("canvas");
    layer.width = 100;
    layer.height = 50;
    layer.style.cssText =
      "display:block;width:200px;height:200px;object-fit:contain";
    const hud = document.createElement("div");
    hud.style.cssText = "width:200px;height:200px;background:blue";
    root.append(layer, hud);
    document.body.append(root);
    let t = performance.timeOrigin + performance.now();
    const adapter = domAdapter(root, "canvas", () => t);
    try {
      const capture = (force = false) => adapter.capture(force, true, false, 0);
      await capture();
      const idle = await capture();
      const ctx = layer.getContext("2d")!;
      ctx.fillStyle = "lime";
      ctx.fillRect(0, 0, 100, 50);
      t += 33;
      const packet = await capture();
      const bmp = await createImageBitmap(
        new Blob([packet.image], { type: "image/jpeg" }),
      );
      const dst = document.createElement("canvas");
      dst.width = dst.height = 400;
      const c = dst.getContext("2d")!;
      c.drawImage(bmp, 0, 0);
      bmp.close();
      const sample = (y: number) =>
        Array.from(c.getImageData(100, y, 1, 1).data)
          .slice(0, 3)
          .map((v) => +(v > 128));
      hud.style.background = "red";
      await Promise.resolve();
      return [
        idle === null,
        packet.capturedAt === t,
        sample(10),
        sample(100),
        sample(270),
        !!(await capture()),
        !!(await capture(true)),
      ];
    } finally {
      adapter.close();
      root.remove();
    }
  });
  expect(result).toEqual([
    true,
    true,
    [0, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    true,
    true,
  ]);
});
