// Camera and microphone choice, Google Meet style: a list of devices, a live
// level for the selected microphone and hot switching where the browser allows.
export async function listDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return {
      cameras: phoneLenses(
        all.filter((d) => d.kind === "videoinput" && d.deviceId),
      ),
      mics: narrationInputs(all),
    };
  } catch {
    return { cameras: [], mics: [] };
  }
}
// A phone lists every lens and lens combination by name ("Back Dual Wide
// Camera"...). Offer it the way its own camera app does: Front or Back, and
// the back lenses as zoom steps, without the combined virtual cameras.
export type Lens = "front" | "0.5" | "1" | "tele";
const LENSES: [RegExp, Lens][] = [
  [/front/i, "front"],
  [/ultra\s*wide/i, "0.5"],
  [/tele/i, "tele"],
  [/^back camera$/i, "1"],
];
const ORDER: Lens[] = ["front", "0.5", "1", "tele"];
export const lenses = new Map<string, Lens>();
function phoneLenses(cameras: MediaDeviceInfo[]) {
  const found = cameras.map((d) => ({
    d,
    lens: LENSES.find(([re]) => re.test(d.label))?.[1],
  }));
  lenses.clear();
  if (!found.some((f) => f.lens === "1")) return cameras;
  for (const f of found) if (f.lens) lenses.set(f.d.deviceId, f.lens);
  return found
    .filter((f) => f.lens)
    .sort((a, b) => ORDER.indexOf(a.lens!) - ORDER.indexOf(b.lens!))
    .map((f) => f.d);
}
/** Lens chips for the back camera: 0.5×, 1×, and the telephoto. */
export const lensName = (lens: Lens) => (lens === "tele" ? "Tele" : lens + "×");
/** The camera picker on a phone: Front and one Back that stands for every back lens. */
export function pickerCameras(cameras: MediaDeviceInfo[], current: string) {
  if (!lenses.size) return cameras;
  const back =
    cameras.find(
      (d) => d.deviceId === current && lenses.get(current) !== "front",
    ) ?? cameras.find((d) => lenses.get(d.deviceId) === "1");
  const front = cameras.find((d) => lenses.get(d.deviceId) === "front");
  return [front, back]
    .filter((d): d is MediaDeviceInfo => !!d)
    .map((d) => ({
      deviceId: d.deviceId,
      groupId: d.groupId,
      kind: d.kind,
      label: d === front ? "Front" : "Back",
      toJSON: () => d.toJSON(),
    }));
}
export function fillSelect(
  select: HTMLSelectElement,
  devices: MediaDeviceInfo[],
  current: string,
  fallback: string,
) {
  const options = devices.map((d, i) => {
    const o = document.createElement("option");
    o.value = d.deviceId;
    // Drop the USB "(vendor:product)" id Chrome appends to device names.
    const label = d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "");
    o.textContent =
      label && !label.includes("/") ? label : fallback + " " + (i + 1);
    return o;
  });
  const signature = options.map((o) => o.value + o.textContent).join("|");
  if (select.dataset.signature !== signature) {
    select.dataset.signature = signature;
    select.replaceChildren(...options);
  }
  if (current && devices.some((d) => d.deviceId === current))
    select.value = current;
}
// A system default can be a Bluetooth alias for the glasses. Prefer a
// concrete built-in input, but keep explicit non-glasses choices available.
const glasses =
  /ray[\s‑–-]*ban|oakley|smart[ -]?glasses|meta glasses|even (?:realities|g[12])|\bmrbd\b/i;
const builtIn =
  /built[ -]?in|internal|integrated|iphone|ipad|macbook|imac|phone mic|microphone array/i;
const alias = (id: string) => id === "default" || id === "communications";

export function narrationInputs(all: MediaDeviceInfo[]) {
  const inputs = all.filter((d) => d.kind === "audioinput" && d.deviceId);
  const local = inputs.filter(
    (d) => !glasses.test(d.label) && !alias(d.deviceId),
  );
  if (!local.length && !inputs.some((d) => glasses.test(d.label)))
    return inputs;
  return local.sort(
    (a, b) => Number(builtIn.test(b.label)) - Number(builtIn.test(a.label)),
  );
}

async function microphoneList() {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === "audioinput",
    );
  } catch {
    return [];
  }
}

const unavailable =
  "Choose a microphone on this device or turn Mic off. The glasses mic is reserved for the app.";

// Labels may only become readable after permission. Check both the device
// list and the returned track before attaching anything to a meter or mix.
async function narrationStream(preferred: string, current: () => boolean) {
  const inputs = await microphoneList();
  if (!current()) return null;
  const choices = narrationInputs(inputs);
  const target = choices.find((d) => d.deviceId === preferred) ?? choices[0];
  if (!target && inputs.some((d) => glasses.test(d.label)))
    throw Error(unavailable);
  const open = (id?: string) =>
    navigator.mediaDevices.getUserMedia({
      audio: id && !alias(id) ? { deviceId: { exact: id } } : true,
      video: false,
    });
  let stream = await open(target?.deviceId);
  let accepted = false;
  try {
    if (!current()) return null;
    const known = await microphoneList();
    if (!current()) return null;
    const devices = known.length ? known : inputs;
    const resolved = narrationInputs(devices);
    const chosen =
      resolved.find((d) => d.deviceId === preferred) ?? resolved[0];
    const track = stream.getAudioTracks()[0];
    const id = track?.getSettings().deviceId;
    if (
      chosen &&
      !alias(chosen.deviceId) &&
      chosen.deviceId !== target?.deviceId &&
      (id !== chosen.deviceId || glasses.test(track?.label ?? ""))
    ) {
      stream.getTracks().forEach((t) => t.stop());
      stream = await open(chosen.deviceId);
    }
    if (!current()) return null;
    const actual = stream.getAudioTracks()[0];
    const actualId = actual?.getSettings().deviceId;
    if (
      !actual ||
      actual.readyState === "ended" ||
      glasses.test(actual.label) ||
      devices.some((d) => d.deviceId === actualId && glasses.test(d.label)) ||
      (!chosen && devices.some((d) => glasses.test(d.label)))
    )
      throw Error(unavailable);
    accepted = true;
    return stream;
  } finally {
    if (!accepted) stream.getTracks().forEach((t) => t.stop());
  }
}

/** One stream shared by the open sound panel and the current take. */
export class MicMonitor {
  stream: MediaStream | null = null;
  private context?: AudioContext;
  private analyser?: AnalyserNode;
  private data = new Float32Array(512);
  private token = 0;
  private pending?: Promise<MediaStream | null>;
  private selection = "";
  open(deviceId = "") {
    if (this.selection === deviceId) {
      if (this.pending) return this.pending;
      if (this.stream?.active) return Promise.resolve(this.stream);
    }
    this.selection = deviceId;
    const token = ++this.token;
    return (this.pending = this.acquire(deviceId, token).finally(() => {
      if (token === this.token) this.pending = undefined;
    }));
  }
  private async acquire(deviceId: string, token: number) {
    const current = () => token === this.token && !document.hidden;
    let stream;
    try {
      stream = await narrationStream(deviceId, current);
    } catch (error) {
      if (!current()) return null;
      if (error instanceof DOMException) {
        throw Error(
          error.name === "NotAllowedError"
            ? "Allow microphone access to record narration."
            : "Studio couldn’t open the mic. Choose another microphone or turn Mic off.",
        );
      }
      throw error;
    }
    if (!stream || !current()) {
      stream?.getTracks().forEach((t) => t.stop());
      return null;
    }
    this.close(false);
    this.stream = stream;
    try {
      this.context = new AudioContext();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 512;
      this.context.createMediaStreamSource(stream).connect(this.analyser);
      void this.context.resume().catch(() => {});
    } catch {
      /* A level is optional. */
    }
    return stream;
  }
  get deviceId() {
    return this.stream?.getAudioTracks()[0]?.getSettings().deviceId ?? "";
  }
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const v of this.data) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.data.length) * 5);
  }
  close(cancel = true) {
    if (cancel) {
      this.token++;
      this.pending = undefined;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.context) void this.context.close().catch(() => {});
    this.context = undefined;
    this.analyser = undefined;
  }
}
