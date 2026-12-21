import { test, expect } from "@playwright/test";

// These tests exercise Studio's storage module directly, with no camera or relay.
test.beforeEach(async ({ page }) => {
  test.skip(!!process.env.BASE_URL, "Requires the local Vite source modules");
  await page.route("**/storage-test", (route) =>
    route.fulfill({ contentType: "text/html", body: "<canvas></canvas>" }),
  );
  await page.goto("/storage-test");
});

test("three layers survive paged reads, reload and deletion", async ({
  page,
}) => {
  await page.evaluate(async () => {
    const { TakeWriter } = await import("/src/take-writer.ts" as string);
    const writer = new TakeWriter("layered", () => {
      throw Error("unexpected stop");
    });
    const meta = {
      key: "layered",
      id: 1,
      startedAt: Date.now(),
      seconds: 340,
      width: 1280,
      height: 720,
      saved: [false, false, false],
      state: "done",
      clips: ["Video", "Camera", "3D overlay"].map((label) => ({
        name: label + ".webm",
        label,
        type: "video/webm",
      })),
    };
    for (let seq = 0; seq < 65; seq++)
      for (let i = 0; i < 3; i++)
        writer.append(
          i,
          new Blob([new Uint8Array([i, seq])]),
          i === 0 ? { ...meta, state: "recording" } : undefined,
        );
    await writer.finish(meta);
  });
  await page.reload();
  const result = await page.evaluate(async () => {
    const { Recording } = await import("/src/recording.ts" as string);
    const { store } = await import("/src/store.ts" as string);
    const rec = new Recording(
      () => {},
      () => {},
    );
    await rec.restore();
    const [take] = rec.takes;
    const layers = [];
    for (const clip of take.clips)
      layers.push(Array.from(new Uint8Array(await clip.file.arrayBuffer())));
    rec.discard(take);
    return {
      layers,
      count: (await store.takes()).length,
      remaining: (await store.clip("layered", 0, "video/webm")).size,
    };
  });
  expect(result.count).toBe(0);
  expect(result.remaining).toBe(0);
  expect(result.layers).toEqual(
    [0, 1, 2].map((i) => Array.from({ length: 65 }, (_, n) => [i, n]).flat()),
  );
});

test("write failure preserves the committed prefix, failed chunk and final flush", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { TakeWriter } = await import("/src/take-writer.ts" as string);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (this.name === "chunks" && value.seq === 1) this.transaction.abort();
      return request;
    };
    let stopped = 0;
    const writer = new TakeWriter("full", () => {
      stopped++;
    });
    for (const part of ["first", "second", "last"])
      writer.append(0, new Blob([part]));
    await writer.finish({ key: "full" });
    const file = await writer.file(0, {
      name: "video.webm",
      type: "video/webm",
    });
    return { stored: writer.stored, stopped, text: await file.text() };
  });
  expect(result).toEqual({
    stored: false,
    stopped: 1,
    text: "firstsecondlast",
  });
});

test("a browser without local storage still offers a temporary download", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    Object.defineProperty(window, "indexedDB", { value: undefined });
    const { TakeWriter } = await import("/src/take-writer.ts" as string);
    const writer = new TakeWriter("temporary", () => {
      throw Error("unexpected stop");
    });
    writer.append(0, new Blob(["temporary"]));
    await writer.finish({ key: "temporary" });
    const file = await writer.file(0, {
      name: "video.webm",
      type: "video/webm",
    });
    return {
      stored: writer.stored,
      text: await file.text(),
      warning: writer.warning,
    };
  });
  expect(result.stored).toBe(false);
  expect(result.text).toBe("temporary");
  expect(result.warning).toContain("128 MiB");
});

test("available storage keeps recording beyond five minutes and 128 MiB", async ({
  page,
}) => {
  await page.clock.install();
  await page.evaluate(async () => {
    const { Recording } = await import("/src/recording.ts" as string);
    // Feed a large synthetic fragment to the real Studio callbacks. Encoding
    // and playback of real files are checked separately in export.spec.ts.
    class Source {
      static isTypeSupported() {
        return true;
      }
      state = "inactive";
      mimeType = "video/webm";
      ondataavailable?: (event: BlobEvent) => void;
      onstop?: () => void;
      constructor(public stream: MediaStream) {}
      start() {
        this.state = "recording";
        const mb = new Blob([new Uint8Array(1024 * 1024)]);
        const data = new Blob(Array(129).fill(mb), { type: this.mimeType });
        queueMicrotask(() =>
          this.ondataavailable?.(new BlobEvent("dataavailable", { data })),
        );
      }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => this.onstop?.());
      }
    }
    Object.defineProperty(window, "MediaRecorder", { value: Source });
    const rec = new Recording(
      () => {},
      () => {},
    );
    Object.assign(window, { rec });
    await rec.start(document.querySelector("canvas"));
  });
  await page.clock.fastForward(310000);
  expect(await page.evaluate(() => (window as any).rec.active)).toBe(true);
  await page.evaluate(() => (window as any).rec.stop());
  await page.waitForFunction(() => !(window as any).rec.busy);
  const take = await page.evaluate(() => {
    const [t] = (window as any).rec.takes;
    return { seconds: t.seconds, stored: t.stored, size: t.clips[0].file.size };
  });
  expect(take.seconds).toBeGreaterThan(300);
  expect(take.stored).toBe(true);
  expect(take.size).toBe(129 * 1024 * 1024);
});

test("low space stops cleanly while the last fragment still fits", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    Object.defineProperty(navigator.storage, "estimate", {
      value: async () => ({ quota: 100e6, usage: 95e6 }),
    });
    const { TakeWriter } = await import("/src/take-writer.ts" as string);
    let resolve!: () => void;
    const stopped = new Promise<void>((done) => {
      resolve = done;
    });
    const writer = new TakeWriter("low", resolve);
    writer.append(0, new Blob(["first"]));
    await stopped;
    writer.append(0, new Blob(["last"]));
    await writer.finish({ key: "low" });
    const file = await writer.file(0, {
      name: "video.webm",
      type: "video/webm",
    });
    return {
      stored: writer.stored,
      text: await file.text(),
      notice: writer.notice,
    };
  });
  expect(result.stored).toBe(true);
  expect(result.text).toBe("firstlast");
  expect(result.notice).toContain("Low storage");
});
