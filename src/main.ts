import { PaintClock } from "../sdk/cadence";
import { exportSize, takeEstimate, frameRate } from "./quality";
import { listDevices, fillSelect, MicMonitor, lenses, lensName, pickerCameras } from "./devices";
import { mountShowcase } from "./showcase";
import { startTour, tourSeen } from "./tour";
import { mountFooter } from "./footer";
import { Mirror } from "./mirror";
import { Tracker } from "./tracker";
import { decodeRaster } from "./decode";
import { Receiver } from "./connection";
import { store } from "./store";
import { canFinishLocally } from "./replay-capture";
import { Recording, preflight } from "./recording";
import "./style.css";
import { template } from "./template";
import { Mix } from "./audio";
import { Composite } from "./composite";
import { gestures } from "./gestures";
import { library, describe, duration } from "./takes";
import type { events } from "./events";
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
$("app").innerHTML = template;
mountFooter();
mountShowcase($("showcase"));
const input = (id: string) => $<HTMLInputElement>(id);
const touchDevice = matchMedia("(pointer: coarse)").matches;
input("power-preview").checked = touchDevice;
const output = $<HTMLCanvasElement>("output"),
  mirror = new Mirror(),
  tracker = new Tracker(),
  video = document.createElement("video");
video.muted = true;
video.playsInline = true;
// iOS Safari stops refreshing a video that is not on the page, so drawing it
// would repeat one frozen frame. Keep it rendered, too small and faint to see.
video.setAttribute("aria-hidden", "true");
video.style.cssText =
  "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1";
document.body.append(video);
const composite = new Composite(output, video, tracker),
  mix = new Mix(),
  monitor = new MicMonitor();
let micChoice = "";
let cameras: MediaDeviceInfo[] = [],
  mics: MediaDeviceInfo[] = [],
  askTimer = 0;
const stage = output.parentElement!;
gestures(output, composite);
let stream: MediaStream | null = null,
  voice: MediaStream | null = null,
  faceMode = true,
  cameraReady = false,
  working = false,
  finishing = false,
  facing: "user" | "environment" = "user",
  frameCount = 0,
  lastUI = 0,
  autoSync = true,
  explicitMirror = false;
let noFaceSince = 0;
let clipRaw = false,
  clipShown = false,
  clipSince = 0;
let screen = "landing",
  wake: WakeLockSentinel | undefined,
  counting = false;
const mic = () => input("audio").checked;
const sounds = () => input("app-audio").checked;
const highQuality = () => input("compression").value === "high";
let localAvailable = canFinishLocally();
const finishLocal = () => faceMode && localAvailable && input("finish-local").checked;
const powerPreview = () => faceMode && input("power-preview").checked && !input("layers").checked;
function targetSize() {
  return exportSize(input("quality").value, input("shape").value === "tall",
    faceMode ? { width: cameraReady ? video.videoWidth : 0, height: cameraReady ? video.videoHeight : 0 } : undefined);
}
function cameraConstraints(exact = false): MediaTrackConstraints {
  const uhd = input("quality").value === "2160";
  const device = input("camera-device").value;
  return {
    ...(device
      ? { deviceId: exact ? { exact: device } : { ideal: device } }
      : { facingMode: { ideal: facing } }),
    width: { ideal: uhd ? 3840 : 1920 },
    height: { ideal: uhd ? 2160 : 1080 },
    frameRate: { ideal: frameRate },
  };
}
function qualityInfo() {
  const source = $("source-size");
  const target = targetSize();
  const after = finishLocal();
  const layers = faceMode && input("layers").checked;
  const level = Math.min(target.width, target.height);
  const qualityTitle = after ? "Small video" : "Quality";
  if ($("quality-title").textContent !== qualityTitle) $("quality-title").textContent = qualityTitle;
  input("finish-local").closest("label")!.hidden = !faceMode || !localAvailable;
  $("finish-hint").hidden = !after && !powerPreview();
  const targetLabel = level === 2160 ? "4K" : level + "p";
  input("power-preview").closest("label")!.hidden = !faceMode || layers;
  const hintText = powerPreview()
    ? after
      ? "Preview and Small target 15 fps. High targets " + targetLabel + " at 30 fps. Temporary camera footage is removed after rendering."
      : "Preview targets 15 fps until recording starts. Recording targets 30 fps."
    : "Share the 720p preview" + (layers ? " and layers" : "") +
    " right away. Studio saves a " + targetLabel + " copy in Takes and removes the temporary camera footage.";
  if ((after || powerPreview()) && $("finish-hint").textContent !== hintText)
    $("finish-hint").textContent = hintText;
  const upscaled =
    faceMode &&
    cameraReady &&
    (video.videoWidth < target.width || video.videoHeight < target.height);
  const detail =
    upscaled
      ? "Upscaled from a " + video.videoWidth + " × " + video.videoHeight + " camera"
      : "";
  const hint =
    input("quality").value === "2160" ? "4K may reduce frame rate." : "";
  const description = [detail, hint].filter(Boolean).join(" · ");
  if (source.textContent !== description) source.textContent = description;
  source.hidden = !description;
  const estimate = takeEstimate(
    output.width,
    output.height,
    highQuality(),
    faceMode && input("layers").checked,
    mic() || sounds(),
  );
  const summary = after ? "Small video · " + estimate : estimate;
  if ($("take-estimate").textContent !== summary)
    $("take-estimate").textContent = summary;
}
function message(text: string, warning = false) {
  $("notice").textContent = text;
  $("notice").classList.toggle("warn", warning);
  $("setup-note").textContent = text;
  $("setup-note").classList.toggle("warn", warning);
}
const metricsUrl = import.meta.env.VITE_COUNTS_URL;
function metric(event: (typeof events)[number]) {
  if (
    !input("metrics").checked ||
    !metricsUrl ||
    location.hostname !== "spectatorview.com"
  )
    return;
  void fetch(metricsUrl + "/" + event, {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  }).catch(() => {});
}
function screenTo(next: string) {
  screen = next;
  for (const id of ["landing", "studio", "setup"]) $(id).hidden = next !== id;
  $("app").classList.toggle("paired", next === "studio");
  if (next === "setup" || next === "studio")
    $(next === "setup" ? "setup-monitor" : "monitor").append(stage);
  // In the studio the takes button sits beside Record; elsewhere in the header.
  if (next === "studio") $("options").before($("library"));
  else $("disconnect").before($("library"));
  $("library").classList.toggle("gallery", next === "studio");
  scrollTo(0, 0);
  update();
  if (next === "studio") {
    if (audioWanted.app && !input("app-audio").checked) {
      input("app-audio").checked = true;
      input("app-audio").dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (audioWanted.mic && !mic()) {
      input("audio").checked = true;
      input("audio").dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  if (next === "studio" && (!tourSeen() || new URLSearchParams(location.search).has("tour")))
    setTimeout(() => screen === "studio" && startTour(tourSteps()), 700);
}
function tourSteps() {
  return [
    { target: "#record", title: "Record", text: "Starts a take. Space works too." },
    { target: "#framing > summary", title: "Display", text: "Move and size the glasses display so it sits over your eyes." },
    { target: "#devices > summary", title: "Camera", text: "Pick a camera and darken it so the display stands out." },
    { target: "#mic-toggle", title: "Microphone", text: "Turn it on to record your voice." },
    { target: "#options > summary", title: "More", text: "Video quality and sync between the camera and the display." },
  ];
}
function levels() {
  mix.volume(
    mic() ? Number(input("mic-volume").value) : 0,
    sounds() ? Number(input("app-volume").value) : 0,
  );
}
function endAudio() {
  receiver.configureStream(false, powerPreview());
  mix.close();
  monitor.close();
  voice = null;
  void wake?.release().catch(() => {});
  wake = undefined;
}
const recording = new Recording(update, (notice, failed) => {
  endAudio();
  composite.separate = false;
  finishing = false;
  metric(failed ? "record-failed" : "take");
  const take = recording.takes[0];
  message(
    !failed && take?.fresh ? notice + " " + describe(take) + "." : notice,
    failed,
  );
});
const updateLibrary = library(recording, metric);
const interruption = "Glasses connection interrupted. Check the app or reconnect.";
const receiver = new Receiver(
  async (scene, at, present) => {
    const session = receiver.session;
    let c: HTMLCanvasElement;
    if ("canvas" in scene) {
      c = scene.canvas;
    } else if ("image" in scene) {
      const decoded = await decodeRaster(scene, present);
      if (!decoded) return;
      c = decoded;
    } else {
      await mirror.update(scene);
      if (!present()) return;
      c = document.createElement("canvas");
      c.width = scene.width;
      c.height = scene.height;
      c.getContext("2d")!.drawImage(mirror.canvas, 0, 0);
    }
    if (!session || session !== receiver.session) return;
    composite.add(at, c, !!receiver.sync.best);
    frameCount++;
    if ($("notice").textContent === interruption) message("");
    if (frameCount === 1) update();
    if (touchDevice && (!diagnostics.open || !optionsPanel.open)) return;
    paintMirror(c);
  },
  update,
  () => {
    counting = false;
    if (recording.active) recording.stop();
    message(interruption, true);
  },
);
const diagnostics = document.querySelector<HTMLDetailsElement>(".diagnostics")!;
const optionsPanel = $<HTMLDetailsElement>("options");
for (const details of [diagnostics, optionsPanel]) {
  details.addEventListener("toggle", () => {
    if (optionsPanel.open && diagnostics.open && composite.display)
      paintMirror(composite.display);
  });
}
function paintMirror(c: HTMLCanvasElement) {
  const preview = $<HTMLCanvasElement>("mirror-preview");
  if (preview.width !== c.width || preview.height !== c.height) {
    preview.width = c.width;
    preview.height = c.height;
  }
  const ctx = preview.getContext("2d")!;
  // G2 text and empty image containers are transparent after a page rebuild.
  if (receiver.platform === "g2") ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(c, 0, 0);
}
receiver.sound = (m, at) => {
  if (recording.active && sounds()) mix.play(m, at);
};
if (receiver.legacy)
  $("relay").textContent = "PIN from the original Meta Ray-Ban Display recorder";
function update() {
  const paired = screen === "studio",
    fixed = input("fixed").checked;
  const locked = working || recording.busy || finishing;
  $("platform").textContent = receiver.platform === "mrbd" ? "Meta Ray-Ban Display" : "Even G2";
  $("session-state").textContent = receiver.status;
  $("disconnect").hidden = !paired;
  input("disconnect").disabled = locked;
  const best = receiver.sync.best,
    lag = composite.lag.slice().sort((a, b) => a - b);
  $("frames").textContent = frameCount + " display updates · " + receiver.transport + receiver.deliveryInfo + receiver.gapInfo;
  $("rates").textContent = composite.rates(
    performance.now(),
    faceMode && !fixed,
  ) + (faceMode ? " · " + tracker.status : "");
  $("timing").textContent =
    (best ? Math.round(best.rtt) + " ms round trip" : "Arrival timing") +
    " · " +
    Math.round(composite.delay.current) +
    " ms camera delay" +
    (composite.uiDelay ? " · " + composite.uiDelay + " ms UI delay" : "") +
    (lag.length
      ? " · " +
        Math.round(lag[Math.floor(lag.length * 0.9)]) +
        " ms delivery p90"
      : "");
  $("levels").hidden = !mic() && !sounds();
  for (const id of [
    "timer",
    "layers",
    "finish-local",
    "power-preview",
    "shape",
    "quality",
    "compression",
    "app-audio",
    "audio",
    "flip",
    "camera",
    "mode",
    "back",
  ])
    input(id).disabled = locked;
  input("mode").disabled = locked || !!receiver.session;
  input("mic-volume").disabled = !mic();
  input("app-volume").disabled = !sounds();
  for (const id of ["sync-panel", "view-label", "layer-hint", "flip", "look"])
    $(id).hidden = !faceMode;
  for (const id of ["layers", "mirror", "fixed", "distance"])
    input(id).closest("label")!.hidden = !faceMode;
  input("fixed").disabled = !tracker.ready;
  for (const id of ["retry-setup", "retry-tracking"]) {
    $(id).hidden = !faceMode || !cameraReady || tracker.ready;
    input(id).disabled = working || recording.busy;
  }
  input("distance").disabled = !faceMode || fixed;
  $("fixed-hint").hidden = !faceMode || !fixed;
  input("perspective").disabled = !faceMode || fixed;
  input("stability").closest("label")!.hidden = !faceMode || fixed;
  $("buffer").hidden = autoSync;
  $("sync-mode").textContent = autoSync ? "Auto" : "Manual";
  if (autoSync) input("delay").value = String(composite.delay.target);
  const d = Number(input("delay").value);
  $("delay-value").textContent =
    (d < 0 ? "Display " : d > 0 ? "Camera " : "") + Math.abs(d) + " ms";
  input("connect").disabled =
    locked || (faceMode && !cameraReady) || !!receiver.session;
  input("record").disabled =
    locked ||
    !receiver.source ||
    receiver.status !== "Connected" ||
    (faceMode && !cameraReady) ||
    !frameCount;
  input("record").hidden = recording.active || counting;
  $("stop").hidden = !recording.active && !counting;
  input("stop").disabled = finishing || (!recording.active && !counting);
  $("adjust").hidden = !recording.active;
  if (!recording.active) $("app").classList.remove("adjusting");
  $("adjust").textContent = $("app").classList.contains("adjusting")
    ? "Hide controls"
    : "Adjust";
  $("stop").lastChild!.textContent = counting ? " Cancel" : " Stop";
  $("camera").hidden = cameraReady;
  $("connect").classList.toggle("primary", !input("connect").disabled);
  input("display-only").disabled = locked || !!receiver.session;
  const alt = faceMode ? "No camera? Record the display only" : "Use my camera instead";
  if ($("display-only").textContent !== alt) $("display-only").textContent = alt;
  const micOn = mic();
  input("mic-toggle").setAttribute("aria-pressed", String(micOn));
  input("mic-toggle").classList.toggle("on", micOn);
  input("mic-toggle").disabled = input("audio").disabled;
  const micText = micOn ? "Mic on" : "Mic off";
  const micSpan = $("mic-toggle").querySelector("span")!;
  if (micSpan.textContent !== micText) micSpan.textContent = micText;
  const state = receiver.status;
  $("link").dataset.state =
    state === "Connected" ? "ok" : /paused|ended|lost|interrupt/i.test(state) ? "warn" : "idle";
  $("setup-monitor").hidden = !faceMode;
  stage.hidden = !paired && !cameraReady;
  const saving = !recording.active && (finishing || recording.busy) && !counting;
  $("app").classList.toggle("filming", recording.active || counting || saving);
  $("app").classList.toggle("counting", counting);
  $("take-state").textContent = recording.active ? "● RECORDING" : "PREVIEW";
  $("tracking").textContent = !faceMode
    ? "Display only"
    : !cameraReady
      ? "Camera off"
      : fixed
        ? "Fixed overlay"
        : tracker.anchor.opacity(performance.now()) > 0.2
          ? "Face tracked"
          : "Looking for face";
  // Latch the warning: a display brushing the edge must not make it flicker.
  const raw = composite.clipped && paired,
    t = performance.now();
  if (raw !== clipRaw) {
    clipRaw = raw;
    clipSince = t;
  }
  if (clipShown !== raw && t - clipSince > 1000) clipShown = raw;
  const clipped = clipShown && paired;
  if (clipped) $("tracking").textContent = "Display outside frame";
  $("tracking").classList.toggle("warn", clipped);
  $("recenter").classList.toggle("warn", clipped);
  $("mirror-hint").hidden = !faceMode || !input("mirror-ui").checked;
  // No face for a moment: the display is hidden on purpose (it lives on the
  // face), so say why and offer the fixed overlay instead of a blank stage.
  const lost =
    faceMode && cameraReady && !fixed && paired &&
    tracker.anchor.opacity(performance.now()) <= 0.2;
  if (!lost) noFaceSince = 0;
  else if (!noFaceSince) noFaceSince = performance.now();
  const noFace = lost && performance.now() - noFaceSince > 2000;
  const guide = !paired || recording.active || counting || saving || working
    ? ""
    : faceMode && !cameraReady
      ? "Turn the camera on to record."
      : receiver.status === "Waiting for display"
        ? "Waiting for the next update from the glasses…"
      : receiver.status !== "Connected"
        ? receiver.status + ". Open the app on your glasses to record."
        : !frameCount
          ? "Waiting for the glasses display…"
          : clipped
            ? "Part of the display is outside the video. Drag it back or reset its position."
            : noFace
              ? "No face in view, so the glasses display is hidden."
            : !mic() && !sounds()
              ? "Mic is off. This take will have no sound."
              : "";
  if ($("guide-line").firstChild?.textContent !== guide) {
    $("guide-line").replaceChildren(guide);
    if (guide.startsWith("No face")) {
      const show = document.createElement("button");
      show.type = "button";
      show.className = "link";
      show.textContent = "Show it anyway";
      show.onclick = () => {
        input("fixed").checked = true;
        input("fixed").dispatchEvent(new Event("change", { bubbles: true }));
      };
      $("guide-line").append(" ", show);
    }
  }
  $("guide-line").dataset.tone = guide.startsWith("Mic is off") ? "info" : "warn";
  $("keys").hidden = !paired || input("record").disabled;
  $("meter").hidden = !recording.active || !mic();
  $("saving").hidden = !saving;
  $("app").classList.toggle("saving", saving);
  if (!recording.active) hideAsk();
  const writer = recording.active ? recording.writer : undefined;
  const used = writer?.progress ?? 0;
  const remaining =
    ((receiver.session?.expiresAt ?? Infinity) - Date.now()) / 1000;
  const expiring = !!writer && remaining < 300;
  const label = expiring
    ? "Session ends in " + duration(remaining)
    : writer?.warning || (used > 0.8 ? "Low storage" : "");
  $("limit-label").textContent = label ? " · " + label : "";
  $("app").classList.toggle("near-limit", !!label);
  const progress = expiring ? 1 - Math.max(0, remaining) / 3600 : used;
  $("limit").style.setProperty("--used", progress.toFixed(4));
  for (const id of ["devices", "setup-device"]) $(id).hidden = !faceMode;
  // A phone with named lenses gets camera-app controls on the frame instead.
  $("setup-device").hidden =
    !faceMode || !cameraReady || cameras.length < 2 || lenses.size > 0;
  $("setup-cam").hidden = !faceMode || !cameraReady || !lenses.size || locked;
  input("camera-device").disabled = working || recording.finishingLocally;
  for (const button of $("camera-lens").querySelectorAll("button"))
    button.disabled = working || recording.finishingLocally;
  // Flip only helps with a second camera (phones: front and back).
  $("flip").hidden = cameras.length < 2;
  input("setup-camera").disabled = locked;
  $("camera-thumb").hidden = !cameraReady;
  const cam = cameras.find(
    (d) => d.deviceId === stream?.getVideoTracks()[0]?.getSettings().deviceId,
  );
  $("camera-meta").textContent = !cameraReady
    ? "Off"
    : (cam?.label && !cam.label.includes("/") ? cam.label : "On").replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "");
  $("mic-row").hidden = !mic();
  $("audio-meta").textContent =
    mic() && sounds() ? "Mic and app" : mic() ? "Mic on" : sounds() ? "App sounds" : "Off";
  const target = targetSize();
  $("options-meta").textContent =
    Math.min(target.width, target.height) +
    "p · " +
    (finishLocal() ? "High quality" : highQuality() ? "High" : "Balanced") +
    (faceMode && input("layers").checked ? " · Layers" : "");
  qualityInfo();
  updateLibrary();
}
function cameraOff() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  $<HTMLVideoElement>("camera-thumb").srcObject = null;
  cameraReady = false;
  tracker.close();
  composite.resetCamera();
}
function defaultMirror() {
  // Readable display text by default; flipping it is a deliberate choice.
  if (!explicitMirror) input("mirror-ui").checked = false;
}
// Zoom steps for the back camera, one row like a phone's camera app.
function renderLenses(current: string) {
  const backs = cameras.filter((d) => {
    const lens = lenses.get(d.deviceId);
    return lens && lens !== "front";
  });
  const show = backs.length > 1 && lenses.get(current) !== undefined && lenses.get(current) !== "front";
  for (const id of ["setup-lens", "camera-lens"]) {
    const row = $(id);
    row.hidden = !show;
    const signature = backs.map((d) => d.deviceId).join("|") + "@" + current;
    if (row.dataset.signature === signature) continue;
    row.dataset.signature = signature;
    row.replaceChildren(
      ...backs.map((d) => {
        const b = document.createElement("button");
        b.type = "button";
        const name = lensName(lenses.get(d.deviceId)!);
        // Like a phone camera: only the lens in use carries its "×".
        b.textContent = d.deviceId === current ? name : name.replace("×", "");
        b.setAttribute("aria-pressed", String(d.deviceId === current));
        b.onclick = () => {
          if (d.deviceId === current || working) return;
          for (const sel of ["camera-device", "setup-camera"]) {
            const back = [...$<HTMLSelectElement>(sel).options].find((o) => o.value === current);
            if (back) back.value = d.deviceId;
            $<HTMLSelectElement>(sel).value = d.deviceId;
          }
          if (cameraReady) void enableCamera();
        };
        return b;
      }),
    );
  }
}
async function refreshDevices() {
  ({ cameras, mics } = await listDevices());
  const current = stream?.getVideoTracks()[0]?.getSettings().deviceId ?? "";
  const picker = pickerCameras(cameras, current);
  fillSelect($<HTMLSelectElement>("camera-device"), picker, current, "Camera");
  fillSelect($<HTMLSelectElement>("setup-camera"), picker, current, "Camera");
  renderLenses(current);
  fillSelect($<HTMLSelectElement>("mic-device"), mics, monitor.deviceId || micChoice, "Microphone");
  update();
}
navigator.mediaDevices?.addEventListener?.("devicechange", () => {
  void refreshDevices();
});
const trackingMessage = () =>
  tracker.ready ? "" : tracker.failure + " Using a fixed overlay.";
async function startTracking() {
  const recover = !!tracker.failure;
  try {
    await tracker.init();
    if (recover && tracker.ready) input("fixed").checked = false;
  } catch {
    tracker.close();
    input("fixed").checked = true;
  }
}
$("retry-setup").onclick = $("retry-tracking").onclick = async () => {
  if (working || recording.busy || !cameraReady || tracker.ready) return;
  working = true;
  message("Starting face tracking…");
  update();
  try {
    await startTracking();
    if (cameraReady && faceMode) message(trackingMessage(), !tracker.ready);
  } finally {
    working = false;
    update();
  }
};
async function enableCamera() {
  if (recording.finishingLocally) return;
  working = true;
  update();
  const live = recording.active;
  message(live ? "Switching camera…" : "Opening camera…");
  try {
    // Open the new camera before releasing the old one, so a running take
    // keeps drawing frames during the switch.
    const open = (exact: boolean) =>
      navigator.mediaDevices.getUserMedia({ video: cameraConstraints(exact), audio: false });
    // A chosen camera is asked for exactly: with "ideal" the browser quietly
    // hands back the camera already open when the new one is busy, and the
    // picker snaps back. Some cameras won't open while another is held, so
    // outside a take release the old one and try again; a saved camera that
    // is gone falls back to any camera.
    let next: MediaStream;
    try {
      next = await open(!!input("camera-device").value);
    } catch (error) {
      if (!input("camera-device").value) throw error;
      if (!live && stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
        cameraReady = false;
      }
      try {
        next = await open(true);
      } catch {
        next = await open(false);
      }
    }
    // Display only was chosen while the camera was opening.
    if (!faceMode) {
      next.getTracks().forEach((t) => t.stop());
      return;
    }
    const old = stream;
    stream = next;
    video.srcObject = stream;
    await video.play();
    old?.getTracks().forEach((t) => t.stop());
    $<HTMLVideoElement>("camera-thumb").srcObject = stream;
    void $<HTMLVideoElement>("camera-thumb").play().catch(() => {});
    composite.resetCamera();
    composite.trackCameraTime();
    if (!tracker.ready) await startTracking();
    if (!faceMode || stream !== next) return;
    cameraReady = true;
    // A phone held upright gives a vertical camera: fill the frame with it
    // unless the person already chose an orientation.
    fitShape();
    // A rear camera films the world: mirroring it would flip everything.
    const facingMode = next.getVideoTracks()[0]?.getSettings().facingMode;
    if (facingMode === "environment") input("mirror").checked = false;
    else if (facingMode === "user" && !mirrorChosen) input("mirror").checked = true;
    shape();
    defaultMirror();
    stream.getVideoTracks()[0].addEventListener("ended", () => {
      if (stream !== next) return;
      cameraReady = false;
      counting = false;
      recording.stop();
      message("Camera stopped. Switch cameras to reconnect.", true);
      update();
    });
    message(trackingMessage(), !tracker.ready);
    void refreshDevices();
  } catch {
    if (live && cameraReady) {
      message("That camera is unavailable. The take continues on the previous one.", true);
    } else {
      cameraOff();
      message(
        "No camera access. Allow it in the browser, or record the display only.",
        true,
      );
    }
  } finally {
    working = false;
    update();
  }
}
for (const id of ["camera-device", "setup-camera"])
  $(id).addEventListener("change", (e) => {
    const value = (e.target as HTMLSelectElement).value;
    input("camera-device").value = value;
    input("setup-camera").value = value;
    if (cameraReady) void enableCamera();
  });
const soundPanel = $<HTMLDetailsElement>("sound");
async function openMic() {
  try {
    const next = await monitor.open(micChoice);
    if (!next) return;
    if (recording.active && voice) {
      mix.useMic(next);
      voice = next;
    }
    await refreshDevices();
  } catch (error) {
    // When switching fails mid-take the original track is still recording.
    if (!recording.active) {
      monitor.close();
      input("audio").checked = false;
    }
    micChoice = monitor.deviceId;
    input("mic-device").value = micChoice;
    message(error instanceof Error ? error.message : "Studio microphone unavailable.", true);
    update();
  }
}
// Arming narration should not occupy the audio route while the wearer
// launches a mic-controlled game. Only monitor while the meter is visible.
function syncMicPreview() {
  if (recording.busy || working) return;
  if (mic() && soundPanel.open && !document.hidden) void openMic();
  else monitor.close();
}
$("audio").addEventListener("change", syncMicPreview);
soundPanel.addEventListener("toggle",syncMicPreview);
$("mic-device").addEventListener("change", () => {
  micChoice = input("mic-device").value;
  if (mic()) void openMic();
});
let audioWanted = { mic: false, app: false };
function leave() {
  if (recording.busy || working) return;
  receiver.close();
  cameraOff();
  composite.clear();
  autoSync = true;
  frameCount = 0;
  input("pin").value = "";
  // The mic closes on leaving; the choice comes back with the next session.
  audioWanted = { mic: mic(), app: input("app-audio").checked };
  input("audio").checked = false;
  input("app-audio").checked = false;
  monitor.close();
  const preview = $<HTMLCanvasElement>("mirror-preview");
  preview.width = 576;
  preview.height = 288;
  message("");
  screenTo("landing");
}
$("back").onclick = $("disconnect").onclick = leave;
$("home").onclick = () => {
  if (screen === "studio") window.scrollTo({ top: 0, behavior: "smooth" });
  else leave();
};
// Settings menus: one open at a time (details name), closed by a click
// elsewhere, Escape, or a take starting.
function closeMenus(except?: Element | null) {
  for (const d of document.querySelectorAll<HTMLDetailsElement>("details.pop[open]"))
    if (d !== except) d.open = false;
}
document.addEventListener("pointerdown", (e) => {
  const t = e.target as Element;
  // The live view stays interactive: drag the display with a menu open.
  if (t.closest("dialog, #output")) return;
  closeMenus(t.closest("details.pop"));
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const open = document.querySelector<HTMLDetailsElement>("details.pop[open]");
  if (!open) return;
  open.open = false;
  open.querySelector("summary")?.focus();
});
$("record").addEventListener("click", () => closeMenus());
$("mic-toggle").onclick = () => {
  input("audio").checked = !input("audio").checked;
  input("audio").dispatchEvent(new Event("change", { bubbles: true }));
};
$("start").onclick = () => {
  message("");
  screenTo("setup");
  // Like a call's waiting room: ask for the camera at once, so the person
  // sees themselves and only has to type the PIN.
  if (faceMode && !cameraReady) void enableCamera();
  if (!matchMedia("(pointer: coarse)").matches)
    input("pin").focus({ preventScroll: true });
};
$("display-only").onclick = () => {
  input("mode").value = faceMode ? "display" : "face";
  input("mode").dispatchEvent(new Event("change"));
  if (faceMode && !cameraReady) void enableCamera();
};
$("camera").onclick = () => {
  if (cameraReady) {
    cameraOff();
    message("");
    update();
  } else void enableCamera();
};
function flipCamera() {
  facing = facing === "user" ? "environment" : "user";
  input("camera-device").value = "";
  // A phone with named lenses: go to its Front or plain Back lens.
  const other = [...$<HTMLSelectElement>("camera-device").options].find(
    (o) => o.value && o.value !== stream?.getVideoTracks()[0]?.getSettings().deviceId,
  );
  if (lenses.size && other) {
    input("camera-device").value = other.value;
    input("setup-camera").value = other.value;
  }
  void enableCamera();
}
$("flip").onclick = flipCamera;
$("setup-flip").onclick = flipCamera;
$("mode").onchange = () => {
  faceMode = input("mode").value === "face";
  if (!faceMode) cameraOff();
  shape();
  defaultMirror();
  message("");
  update();
};
function configureDelay(immediate = false) {
  const auto = faceMode && autoSync;
  const offset = faceMode ? Number(input("delay").value) : 0;
  composite.uiDelay = auto ? 0 : Math.max(0, -offset);
  composite.delay.set(
    auto ? receiver.sync.buffer(receiver.platform) : Math.max(0, offset),
    auto,
    immediate,
  );
  mix.syncApp(composite.uiDelay);
}
async function pair() {
  if (working || receiver.session || (!cameraReady && faceMode)) return;
  if (!/^\d{4}$/.test(input("pin").value)) {
    message("Enter the four-digit PIN shown on the glasses.", true);
    return;
  }
  working = true;
  update();
  let fallback = false;
  try {
    try {
      preflight(output, highQuality());
    } catch (error) {
      if (Math.min(output.width, output.height) === 720) throw error;
      input("quality").value = "720";
      shape();
      preflight(output, highQuality());
      remember();
      fallback = true;
    }
    message("Connecting…");
    await receiver.join(input("pin").value);
    await receiver.waitForSource();
    await receiver.calibrate();
    if (!receiver.source || document.hidden)
      throw Error("Keep both apps open and try again.");
    configureDelay(true);
    receiver.configureStream(false, powerPreview());
    receiver.ready();
    screenTo("studio");
    message(
      fallback
        ? "Switched to 720p because the browser could not start the selected encoder."
        : "",
      fallback,
    );
    metric(receiver.platform === "g2" ? "paired-g2" : "paired-mrbd");
  } catch (e) {
    if (receiver.session) {
      receiver.close();
      composite.clear();
      frameCount = 0;
    }
    metric("pair-failed");
    message(e instanceof Error ? e.message : "Unable to connect.", true);
  } finally {
    working = false;
    update();
  }
}
$("pairing").onsubmit = (e) => {
  e.preventDefault();
  void pair();
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function start() {
  if (input("record").disabled) return;
  working = true;
  update();
  message("Preparing video…");
  try {
    if (mic() || sounds()) await mix.prepare();
    if (mic()) {
      voice = await monitor.open(micChoice);
      if (!voice) throw Error("Microphone start canceled.");
      void refreshDevices();
    }
    levels();
    const audio = mix.start(voice, composite.delay.current);
    mix.syncApp(composite.uiDelay);
    if (input("timer").checked) {
      counting = true;
      update();
      $("count").hidden = false;
      for (let i = 3; i && counting; i--) {
        $("count").textContent = String(i);
        await sleep(1000);
      }
      if (!counting) {
        endAudio();
        message("Countdown canceled.");
        return;
      }
    } else if (mic()) await sleep(composite.delay.current);
    counting = false;
    if (!receiver.source || document.hidden || (faceMode && !cameraReady))
      throw Error("Keep Studio and your glasses app open.");
    composite.separate = faceMode && input("layers").checked;
    draw(performance.now());
    const camera = stream?.getVideoTracks()[0];
    await recording.start(
      output,
      audio,
      composite.separate ? [composite.cameraLayer, composite.overlay] : [],
      highQuality(),
      finishLocal() && camera ? {...targetSize(), camera, composite, receiver} : undefined,
    );
    receiver.configureStream(sounds(), false);
    metric("record");
    void navigator.wakeLock
      ?.request("screen")
      .then((w) => {
        if (recording.active) wake = w;
        else void w.release();
      })
      .catch(() => {});
    message("");
    scrollTo(0, 0);
  } catch (e) {
    counting = false;
    recording.stop();
    endAudio();
    composite.separate = false;
    message(e instanceof Error ? e.message : "Recording unavailable.", true);
    metric("record-failed");
  } finally {
    working = false;
    $("count").hidden = true;
    update();
  }
}
$("record").onclick = () => void start();
$("adjust").onclick = () => {
  $("app").classList.toggle("adjusting");
  update();
  scrollTo(0, 0);
};
// A long take asks before it stops, so a stray tap never ends it. Short takes
// stop at once. Either way every take is already saved as it records.
const confirmAfter = 10;
let askedAt = 0;
let shapeChosen = false;
$("shape").addEventListener("change", (e) => {
  if (e.isTrusted) shapeChosen = true;
});
let mirrorChosen = false;
$("mirror").addEventListener("change", (e) => {
  if (e.isTrusted) mirrorChosen = true;
});
// The frame follows the camera's orientation (a phone held upright gives a
// vertical camera) unless the person picked one; it also follows a turn.
function fitShape() {
  if (shapeChosen || recording.busy || !video.videoWidth) return false;
  const want = video.videoHeight > video.videoWidth ? "tall" : "wide";
  if (input("shape").value === want) return false;
  input("shape").value = want;
  return true;
}
video.addEventListener("resize", () => {
  if (cameraReady && fitShape()) {
    shape();
    update();
  }
});
function hideAsk() {
  clearTimeout(askTimer);
  if ($("stop-ask").hidden) return;
  $("stop-ask").hidden = true;
  $("app").classList.remove("asking");
}
async function finish() {
  hideAsk();
  if (finishing || !recording.active) return;
  finishing = true;
  message("Saving take…");
  update();
  await sleep(Math.max(composite.delay.current, composite.uiDelay));
  recording.stop();
}
$("stop").onclick = () => {
  if (counting) {
    counting = false;
    $("count").hidden = true;
    update();
    return;
  }
  if (finishing || !recording.active) return;
  if ((Date.now() - recording.startedAt) / 1000 < confirmAfter)
    return void finish();
  $("stop-ask").hidden = false;
  askedAt = performance.now();
  $("app").classList.add("asking");
  input("stop-keep").focus();
};
$("stop-keep").onclick = () => {
  hideAsk();
  input("stop").focus();
};
$("stop-confirm").onclick = () => {
  // A double tap on Stop must not also confirm.
  if (performance.now() - askedAt > 400) void finish();
};
function shape() {
  if (recording.busy) return;
  const tall = input("shape").value === "tall";
  const target = targetSize();
  const { width, height } = finishLocal() ? exportSize("720", tall) : target;
  if (output.width !== width || output.height !== height) {
    composite.resetCamera();
    // Set the short side first when switching orientation, avoiding a temporary 4K square.
    if (tall) {
      output.width = width;
      output.height = height;
    } else {
      output.height = height;
      output.width = width;
    }
  }
  $("resolution").textContent = target.width + " × " + target.height;
  stage.classList.toggle("portrait", tall);
  qualityInfo();
}
video.onresize = () => {
  if (cameraReady && !recording.busy) shape();
};
$("shape").onchange = shape;
for (const id of ["finish-local", "layers", "power-preview"]) {
  $(id).onchange = () => {
    shape();
    receiver.configureStream(false, powerPreview());
    update();
  };
}
$("compression").onchange = qualityInfo;
$("quality").onchange = async () => {
  if (recording.busy || working) return;
  const track = stream?.getVideoTracks()[0];
  if (faceMode && track?.applyConstraints) {
    working = true;
    update();
    try {
      await track.applyConstraints(cameraConstraints());
    } catch {
      /* Keep the actual source and display its dimensions. */
    } finally {
      working = false;
    }
  }
  shape();
  update();
};
$("mirror-ui").onchange = () => {
  explicitMirror = true;
};
$("fixed").onchange = $("perspective").onchange = () => {
  defaultMirror();
  update();
};
$("buffer").onclick = () => {
  autoSync = true;
  configureDelay();
  update();
};
$("delay").oninput = () => {
  autoSync = false;
  configureDelay();
  update();
};
// Native range inputs with a filled track (WebKit has no progress pseudo-element).
function fill(id: string) {
  const f = input(id);
  const min = Number(f.min || 0),
    max = Number(f.max || 100);
  f.style.setProperty("--p", ((Number(f.value) - min) / (max - min)) * 100 + "%");
}
function readout(id: string) {
  const v = Number(input(id).value);
  if (id === "stability") tracker.anchor.smoothing = v;
  fill(id);
  $(id + "-value").textContent =
    id === "tilt"
      ? Math.round(v) + "°"
      : id === "scale"
      ? v.toFixed(2) + "×"
      : id === "distance"
        ? v.toFixed(2)
        : id.startsWith("offset")
          ? v.toFixed(2)
          : Math.round(v * 100) + "%";
}
for (const id of [
  "offset-x",
  "offset-y",
  "scale",
  "distance",
  "tilt",
  "tint",
  "glow",
  "stability",
  "mic-volume",
  "app-volume",
]) {
  input(id).oninput = () => {
    readout(id);
    levels();
  };
  readout(id);
}
$("recenter").onclick = () => {
  tracker.reset();
  for (const id of [
    "distance",
    "scale",
    "tilt",
    "offset-x",
    "offset-y",
    "stability",
  ]) {
    input(id).value = input(id).defaultValue;
    readout(id);
  }
  remember();
};
$("pin").oninput = () => {
  input("pin").value = input("pin").value.replace(/\D/g, "").slice(0, 4);
};
const prefs = [
  "scale",
  "tilt",
  "tint",
  "camera-device",
  "offset-x",
  "offset-y",
  "distance",
  "mirror",
  "glow",
  "stability",
  "blend",
  "shape",
  "quality",
  "compression",
  "finish-local",
  "power-preview",
  "perspective",
  "timer",
  "mic-volume",
  "app-volume",
  "metrics",
];
// Bump when the default look changes, so everyone starts from it once.
const LOOK_VERSION = 2;
const LOOK = ["scale", "tilt", "tint", "offset-y", "distance", "glow"];
function remember() {
  try {
    localStorage.setItem(
      "spectator:preferences",
      JSON.stringify(
        Object.fromEntries(
          [
            ...prefs.map((id) => [
              id,
              input(id).type === "checkbox"
                ? input(id).checked
                : input(id).value,
            ]),
            ["narration-device", micChoice],
            ["look", LOOK_VERSION],
            ["shape-chosen", shapeChosen],
            [
              "tint-color",
              document.querySelector<HTMLInputElement>(
                "input[name=tint-color]:checked",
              )?.value,
            ],
          ],
        ),
      ),
    );
  } catch {}
}
try {
  const saved = JSON.parse(
    localStorage.getItem("spectator:preferences") || "{}",
  );
  if (typeof saved["narration-device"] === "string") micChoice = saved["narration-device"];
  for (const id of prefs) {
    if (!(id in saved)) continue;
    // New default look: older saved values for it are dropped once.
    if (saved.look !== LOOK_VERSION && LOOK.includes(id)) continue;
    // Orientation follows the camera unless the person picked one.
    if (id === "shape" && saved["shape-chosen"] !== true) continue;
    if (id === "shape") shapeChosen = true;
    const f = input(id);
    if (f.type === "checkbox") f.checked = saved[id] === true;
    else if (f instanceof HTMLSelectElement) {
      if (!f.options.length || f.id.endsWith("-device")) {
        // Devices are listed after permission; keep the choice until then.
        const o = document.createElement("option");
        o.value = saved[id];
        o.textContent = saved[id] ? "Last used" : f.options[0]?.textContent || "";
        if (saved[id]) f.append(o);
      }
      if (Array.from(f.options).some((o) => o.value === saved[id]))
        f.value = saved[id];
    } else {
      f.value = saved[id];
      readout(id);
    }
  }
  const color = document.querySelector<HTMLInputElement>(
    `input[name=tint-color][value="${saved["tint-color"]}"]`,
  );
  if (color) color.checked = true;
} catch {}
document.addEventListener("change", remember);
document.addEventListener("input", (e) => {
  if ((e.target as HTMLElement).id === "tint") remember();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("stop-ask").hidden) hideAsk();
  const t = e.target as HTMLElement;
  if (
    e.code !== "Space" ||
    e.repeat ||
    screen !== "studio" ||
    t.closest("input, select, textarea, dialog, [contenteditable], details.pop[open]")
  )
    return;
  e.preventDefault();
  if (!$("stop-ask").hidden) input("stop-confirm").click();
  else if (!$("stop").hidden) input("stop").click();
  else if (!input("record").disabled) input("record").click();
});
document.addEventListener("keyup", (e) => {
  const t = e.target as HTMLElement;
  if (e.code === "Space" && screen === "studio" && t.matches("button, summary") && !t.closest("dialog, details.pop[open]"))
    e.preventDefault();
});
output.addEventListener("pointerup", remember);
$("privacy").onclick = () => $<HTMLDialogElement>("privacy-dialog").showModal();
$("privacy-dialog").querySelector("button")!.onclick = () =>
  $<HTMLDialogElement>("privacy-dialog").close();
function draw(now: number) {
  const before = composite.delay.current;
  const delay = composite.delay.tick(now);
  if (before !== delay) mix.syncMic(delay);
  composite.draw(faceMode, cameraReady);
}
let heldSeconds = 0;
const previewClock = new PaintClock();
const lightClock = new PaintClock(15);
function loop(now: number) {
  // Only slow Small when the independent full-quality recorder started.
  // Resume normal sampling immediately if that recorder fails mid-take.
  const light = powerPreview() && (!recording.active || !!composite.replay);
  composite.lightPreview = light;
  const clock = light ? lightClock : previewClock;
  if ((screen === "studio" || cameraReady) && clock.ready(now)) {
    draw(now);
    // While a take is being saved the timer holds its final time.
    if (recording.active) heldSeconds = Math.floor((Date.now() - recording.startedAt) / 1000);
    else if (!recording.busy && !finishing) heldSeconds = 0;
    const seconds = heldSeconds;
    $("elapsed").textContent =
      String(Math.floor(seconds / 60)).padStart(2, "0") +
      ":" +
      String(seconds % 60).padStart(2, "0");
    if (recording.active && mic())
      $<HTMLMeterElement>("meter").value = mix.level();
    if (mic() && monitor.stream) {
      const level = Math.round(monitor.level() * 100);
      const meter = $("mic-level");
      meter.style.setProperty("--level", level + "%");
      meter.setAttribute("aria-valuenow", String(level));
    }
    if (now - lastUI >= 150) {
      lastUI = now;
      update();
    }
  }
  requestAnimationFrame(loop);
}
window.addEventListener("pagehide", () => {
  recording.stop();
  monitor.close();
  receiver.close();
  cameraOff();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    counting = false;
    if (!recording.active) monitor.close();
    if (recording.active) {
      recording.stop();
      message("Recording stopped when this tab was hidden.", true);
    }
  }
});
window.addEventListener("beforeunload", (e) => {
  if (recording.busy || recording.unsaved) {
    e.preventDefault();
    e.returnValue = "";
  }
});
shape();
defaultMirror();
if (localAvailable) void store.available().then(ok => {
  if (!ok) {
    localAvailable = false;
    shape();
    update();
  }
});
void recording.restore();
screenTo(receiver.legacy ? "setup" : "landing");
requestAnimationFrame(loop);
// The demo page's "Enter PIN" lands straight on the PIN screen.
if (location.hash === "#connect") {
  history.replaceState(null, "", location.pathname + location.search);
  $("start").click();
}
