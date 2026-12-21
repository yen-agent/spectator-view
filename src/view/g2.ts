import { grayPng } from "./g2-png";
import { G2Recorder, pair, bytes64 } from "../../sdk/index";
import { getTextWidth } from "@evenrealities/pretext";
import {
  frame,
  heading,
  makeCanvas,
  motion,
  wing,
  visibility,
  type Gesture,
  type Pulse,
} from "./visual";
import type { EvenAppBridge, EvenHubEvent } from "@evenrealities/even_hub_sdk";
const timers = {
  setTimeout: window.setTimeout.bind(window),
  clearTimeout: window.clearTimeout.bind(window),
};
const delay = (ms: number) =>
  new Promise<void>((r) => timers.setTimeout(r, ms));
async function bounded<T>(promise: Promise<T>) {
  let id: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        id = timers.setTimeout(
          () => reject(Error("G2 display timed out. Reopen the demo.")),
          12000,
        );
      }),
    ]);
  } finally {
    timers.clearTimeout(id);
  }
}
const inputs: Record<number, Gesture> = {
  0: "tap",
  1: "up",
  2: "down",
  3: "double",
  9: "hold",
  10: "release",
};
export function decode(e: EvenHubEvent) {
  const codes = [e.sysEvent, e.textEvent, e.listEvent].flatMap((b) => {
    if (!b) return [];
    if (b.eventType != null) return [b.eventType];
    return (
      b === e.sysEvent
        ? [1, 2, 3].includes(e.sysEvent?.eventSource ?? 0)
        : "containerID" in b || "containerName" in b
    )
      ? [0]
      : [];
  });
  const code = [3, 9, 10, 1, 2, 0].find((k) => codes.includes(k));
  return code == null ? undefined : inputs[code];
}
function gray4(c: CanvasRenderingContext2D) {
  const bytes = c.getImageData(0, 0, c.canvas.width, c.canvas.height).data,
    packed = new Uint8Array(bytes.length / 8);
  for (let i = 0; i < packed.length; i++)
    packed[i] =
      (Math.round(bytes[i * 8 + 1] / 17) << 4) |
      Math.round(bytes[i * 8 + 5] / 17);
  return packed;
}
export async function runG2(
  canvas: HTMLCanvasElement,
  apiUrl: string,
  record: boolean,
) {
  const simulator = new URLSearchParams(location.search).has("simulator");
  const native = () => !!(window as any).flutter_inappwebview?.callHandler;
  // Let the Even app inject its WebView bridge before choosing desktop preview.
  if (!native())
    await Promise.race([
      delay(1250),
      new Promise<void>((resolve) =>
        window.addEventListener(
          "flutterInAppWebViewPlatformReady",
          () => resolve(),
          { once: true },
        ),
      ),
    ]);
  const sdk = await import("@evenrealities/even_hub_sdk");
  const real = native();
  const raw: EvenAppBridge = real
    ? await sdk.waitForEvenAppBridge()
    : ({
        createStartUpPageContainer: async () => 0,
        rebuildPageContainer: async () => true,
        updateImageRawData: async () => "success",
        shutDownPageContainer: async () => true,
        onEvenHubEvent: () => () => {},
      } as unknown as EvenAppBridge);
  const onGlasses = real && !simulator;
  const link = document.querySelector<HTMLElement>("#g2-link")!;
  const message = link.querySelector("p")!;
  const retry = link.querySelector("button")!;
  let studio = "";
  function report(text: string, canRetry = false) {
    if (!onGlasses) return;
    link.hidden = false;
    message.textContent = text;
    retry.hidden = !canRetry;
  }
  const capture = new G2Recorder({
    apiUrl,
    timers,
    onStatus(value) {
      studio = value;
      if (!link.hidden && retry.hidden) report(value);
    },
  });
  const gate = document.querySelector<HTMLElement>("#gate")!;
  const textOnly = document.querySelector<HTMLInputElement>("#g2-text")!;
  textOnly.checked =
    onGlasses && new URLSearchParams(location.search).has("text");
  document.querySelector<HTMLElement>("#g2-option")!.hidden = !onGlasses;
  const text = (id: number, y: number, content: string, captures = false) => {
    const width = captures
      ? 576
      : Math.min(560, Math.ceil(getTextWidth(content)) + 24);
    return new sdk.TextContainerProperty({
      containerID: id,
      containerName: "label" + id,
      xPosition: Math.floor((576 - width) / 2),
      yPosition: y,
      width,
      height: captures ? 288 : 32,
      content,
      isEventCapture: captures ? 1 : 0,
      borderWidth: captures ? 2 : 0,
      borderColor: 15,
      paddingLength: 0,
    });
  };
  let pinAttempted = false,
    existing = false,
    exit = false,
    active = true,
    finished = false;
  let gesture: Pulse | null = null;
  let inputCount = 0;
  const head = makeCanvas(288, 50),
    left = makeCanvas(128, 144),
    right = makeCanvas(128, 144),
    center = makeCanvas(288, 144);
  heading(head, true);
  wing(left, false, true);
  wing(right, true, true);
  // Only the standalone browser preview needs a second, full-size composite.
  const preview = onGlasses ? null : canvas.getContext("2d")!,
    hint = "Swipe, tap or hold     ·     Double tap to exit";
  const tiles = [
    { id: 2, x: 144, y: 12, c: head },
    { id: 3, x: 12, y: 72, c: left },
    { id: 4, x: 436, y: 72, c: right },
    { id: 5, x: 144, y: 72, c: center },
  ];
  // Some hosts reject the larger image even after accepting its layout.
  // Keep the 288 × 144 artwork and slice the same frame into two transfers.
  const halves = [0, 1].map((i) => ({
    id: 4 + i,
    x: 144 + i * 144,
    y: 72,
    c: makeCanvas(144, 144),
  }));
  const device = real ? "G2" : "G2 preview";
  function stop() {
    finished = true;
    capture.close();
  }
  window.addEventListener("pagehide", stop, { once: true });
  if (record) {
    const connected = await pair(
      capture,
      async (pin, skip) => {
        const pinPage = new sdk.CreateStartUpPageContainer({
          containerTotalNum: 5,
          textObject: [
            text(1, 34, "Spectator View"),
            text(6, 106, pin.split("").join("  ")),
            text(7, 158, "Enter PIN at " + location.host),
            text(8, 224, "Tap to skip"),
            text(9, 0, " ", true),
          ],
        });
        pinAttempted = true;
        if ((await bounded(raw.createStartUpPageContainer(pinPage))) !== 0)
          throw Error("Could not show PIN");
        existing = true;
        gate.hidden = false;
        gate.querySelector("output")!.textContent = pin;
        gate.querySelector("#host")!.textContent = location.host;
        const button = gate.querySelector("button")!;
        button.onclick = skip;
        button.focus();
        const unsub = raw.onEvenHubEvent((e) => {
          if (e.sysEvent?.eventType === 5) active = false;
          if (e.sysEvent?.eventType === 4) active = true;
          if ([6, 7].includes(e.sysEvent?.eventType ?? -1)) {
            finished = true;
            skip();
          } else if (decode(e) === "tap") skip();
        });
        return () => {
          gate.hidden = true;
          unsub();
        };
      },
      timers,
    );
    if (!connected) {
      capture.close();
      studio = "";
    }
  } else capture.close();
  if (finished) return;
  // A timed-out startup may still be in flight. Never issue it twice.
  if (pinAttempted && !existing)
    throw Error("Could not show the PIN. Reopen the demo on your G2.");
  const bridge = existing ? capture.wrapBridge(raw) : raw;
  type Mode = "full" | "split" | "text";
  const display: { mode: Mode } = { mode: textOnly.checked ? "text" : "full" };
  let rebuild = true,
    started = existing,
    retryRequested = false;
  const idleText = "Ready for input";
  const marker = (now: number) => {
    const step = Math.abs((Math.floor(now / 400) % 20) - 10);
    return "-".repeat(step) + " O " + "-".repeat(10 - step);
  };
  function layout(mode: Mode) {
    const labels = [text(9, 0, " ", true), text(1, 237, hint)];
    if (onGlasses || mode !== "full")
      labels.push(text(6, 22, "Spectator View"));
    if (mode === "text") labels.push(text(7, 125, idleText));
    // On the native bridge the first usable screen needs only text and
    // one animated surface. Do not send three static images at startup.
    const images =
      mode === "full"
        ? onGlasses
          ? [tiles[3]]
          : tiles
        : mode === "split"
          ? halves
          : [];
    labels.forEach((label, index) => {
      label.zOrderIndex = index + 1;
    });
    return {
      containerTotalNum: labels.length + images.length,
      textObject: labels,
      imageObject: images.map(
        ({ id, x, y, c }, index) =>
          new sdk.ImageContainerProperty({
            containerID: id,
            containerName: "view" + id,
            zOrderIndex: labels.length + 1 + index,
            xPosition: x,
            yPosition: y,
            width: c.canvas.width,
            height: c.canvas.height,
          }),
      ),
    };
  }
  retry.onclick = () => {
    retryRequested = true;
    retry.hidden = true;
  };
  const status = document.querySelector("#gesture")!;
  let last = -Infinity,
    lastKind: Gesture | undefined;
  const pending: Gesture[] = [];
  function show(kind: Gesture) {
    if (!active || finished || exit) return;
    const now = performance.now();
    if (kind === lastKind && now - last < 90) return;
    last = now;
    lastKind = kind;
    // Let quick hold/release pairs reach separate display transfers, without building a long backlog.
    if (kind === "double" && real) {
      exit = true;
      pending.length = 0;
    }
    if (pending.length >= 3) pending.shift();
    pending.push(kind);
  }
  const unsubscribe = bridge.onEvenHubEvent((e) => {
    const type = e.sysEvent?.eventType;
    if (type === 4) {
      active = true;
      return;
    }
    if (type === 5) {
      active = false;
      return;
    }
    if (type === 6 || type === 7) {
      report(
        type === 6
          ? "Even Hub ended the session unexpectedly."
          : "Even Hub closed the demo.",
      );
      stop();
      return;
    }
    const input = decode(e);
    if (input) show(input);
  });
  if (!real) {
    window.addEventListener("keydown", (e) => {
      const key = (
        {
          ArrowUp: "up",
          ArrowDown: "down",
          Enter: "tap",
          " ": "tap",
          Escape: "double",
          h: "hold",
        } as Record<string, Gesture>
      )[e.key];
      if (key && !e.repeat) {
        e.preventDefault();
        show(key);
      }
    });
    window.addEventListener("keyup", (e) => {
      if (e.key === "h") show("release");
    });
    canvas.onclick = () => show("tap");
    canvas.ondblclick = () => show("double");
  }
  canvas.hidden = onGlasses;
  if (preview) {
    canvas.width = 576;
    canvas.height = 288;
    canvas.focus();
  }
  canvas.dataset.device = device;
  report("Starting on your G2…");
  // Prefer compact PNG bytes, as in the Geology app. Base64 and packed
  // pixels are compatibility paths for hosts with different image support.
  type Format = "png" | "base64" | "raw";
  const preferred: Format = simulator ? "base64" : onGlasses ? "png" : "raw";
  let format: Format = preferred;
  let nextSend = 0;
  async function send({ id, c }: (typeof tiles)[number]) {
    // All native calls run on this one loop. A successful response may
    // arrive before the display is ready to accept the next transfer.
    const rawPixels = gray4(c);
    let png: Uint8Array | undefined;
    const formats: Format[] = [format];
    for (const other of ["png", "base64", "raw"] as const)
      if (other !== format) formats.push(other);
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = nextSend - performance.now();
      if (wait > 0) await delay(wait);
      if (
        finished ||
        !active ||
        (exit && (gesture?.kind !== "double" || attempt > 0))
      )
        return false;
      const candidate = formats[attempt];
      const compressed = () =>
        (png ??= grayPng(rawPixels, c.canvas.width, c.canvas.height));
      const imageData =
        candidate === "png"
          ? compressed()
          : candidate === "base64"
            ? bytes64(compressed())
            : rawPixels;
      const update = new sdk.ImageRawDataUpdate({
        containerID: id,
        containerName: "view" + id,
        imageData,
      });
      // Only retry settled calls. A timeout is deliberately handled outside
      // the retry loop because the underlying bridge may still be busy.
      const result = await bounded(
        bridge.updateImageRawData(update).catch(() => "sendFailed"),
      );
      if (result === "success") {
        format = candidate;
        nextSend = performance.now() + (onGlasses ? 100 : 0);
        return true;
      }
      if (result === "imageSizeInvalid") return false;
      // A transport failure on the wide surface is a reason to reduce
      // the transfer, not immediately send an even larger raw buffer.
      if (
        onGlasses &&
        result === "sendFailed" &&
        display.mode === "full" &&
        attempt > 0
      )
        return false;
      nextSend = performance.now() + (attempt === 0 ? 200 : 400);
    }
    return false;
  }
  function draw(now: number, event: Pulse | null) {
    motion(center, now, event, true);
    if (!preview) return;
    preview.fillStyle = "black";
    preview.fillRect(0, 0, 576, 288);
    frame(preview, 576, 288, 2, "#fff");
    for (const tile of tiles) preview.drawImage(tile.c.canvas, tile.x, tile.y);
    preview.fillStyle = "white";
    preview.font = "21px Arial";
    preview.textAlign = "center";
    preview.fillText(hint, 288, 260);
    preview.save();
    preview.globalCompositeOperation = "multiply";
    preview.fillStyle = "#41ff5a";
    preview.fillRect(0, 0, 576, 288);
    preview.restore();
  }
  let decorations = false,
    paused = false;
  let displayedText = idleText;
  function fallback() {
    if (finished || exit || !active) return;
    if (display.mode === "text") {
      paused = true;
      report("Check that your G2 is connected, then retry.", true);
      return;
    }
    display.mode = display.mode === "full" ? "split" : "text";
    rebuild = true;
    report("Retrying the G2 display…");
  }
  try {
    while (!finished) {
      if (!active) {
        await delay(100);
        continue;
      }
      if (exit && (gesture?.kind === "double" || paused || rebuild)) {
        // Allow one final gesture frame, but never block exit on retries.
        if (gesture?.kind === "double") await delay(350);
        if (!finished) await bounded(bridge.shutDownPageContainer(0));
        break;
      }
      if (retryRequested) {
        retryRequested = paused = false;
        textOnly.checked = false;
        display.mode = "full";
        format = preferred;
        rebuild = true;
        report("Retrying the G2 display…");
      }
      if (paused) {
        await delay(100);
        continue;
      }
      const mode = display.mode;
      if (rebuild) {
        const page = layout(mode);
        const ok = started
          ? await bounded(
              bridge.rebuildPageContainer(new sdk.RebuildPageContainer(page)),
            )
          : (await bounded(
              bridge.createStartUpPageContainer(
                new sdk.CreateStartUpPageContainer(page),
              ),
            )) === 0;
        if (!ok) {
          if (!started) throw Error("G2 rejected the display layout");
          fallback();
          continue;
        }
        started = true;
        rebuild = false;
        canvas.dataset.layout = mode;
        decorations = !onGlasses && mode === "full";
        displayedText = idleText;
        nextSend = performance.now() + (onGlasses ? 400 : 0);
        if (mode === "text") {
          retry.textContent = textOnly.checked ? "Try images" : "Retry images";
          report("Text animation active. Swipe, tap or hold on your G2.", true);
        }
        continue;
      }
      const now = performance.now(),
        kind = pending.shift();
      if (kind) {
        gesture = { kind, at: now, count: ++inputCount };
        status.textContent = kind;
        canvas.dataset.input = kind;
        capture.cue("select");
      }
      if (gesture && visibility(now - gesture.at) === 0) {
        gesture = null;
        status.textContent = "";
        delete canvas.dataset.input;
      }
      if (mode === "text") {
        const content = gesture
          ? gesture.kind.toUpperCase() + "  " + gesture.count
          : marker(now);
        if (content !== displayedText) {
          const ok = await bounded(
            bridge.textContainerUpgrade(
              new sdk.TextContainerUpgrade({
                containerID: 7,
                containerName: "label7",
                content,
                contentOffset: 0,
                contentLength: 0,
              }),
            ),
          );
          if (ok) displayedText = content;
          else fallback();
        }
        await delay(80);
        continue;
      }
      draw(now, gesture);
      if (mode === "split") {
        for (const tile of halves) {
          tile.c.drawImage(center.canvas, 144 - tile.x, 0);
          if (!(await send(tile))) {
            fallback();
            break;
          }
        }
      } else if (!(await send(tiles[3]))) fallback();
      else if (decorations && !exit) {
        // Establish a working animation first. Decorative images must not
        // close the session if the link rejects them.
        for (const tile of tiles.slice(0, 3)) {
          if (!(await send(tile))) {
            fallback();
            break;
          }
        }
        if (active) decorations = false;
      }
      if (finished || exit || !active || rebuild) continue;
      if (onGlasses) {
        const ready =
          studio === "Studio connected" ? "Connected to Studio." : studio;
        const label =
          (ready ? ready + " " : "") + "Swipe, tap or hold on your G2.";
        if (message.textContent !== label) report(label);
      }
      // Leave space between native transfers. The standalone preview
      // does not use the wearable link.
      await delay(
        Math.max(0, (onGlasses ? 250 : 1000 / 30) - (performance.now() - now)),
      );
    }
  } finally {
    retry.onclick = null;
    unsubscribe();
    stop();
  }
}
