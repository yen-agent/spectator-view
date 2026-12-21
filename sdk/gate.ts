import type { SpectatorSource } from "./source.js";
/** A single-use gate. Mounted only on launches explicitly requesting recording. */
export async function pair(
  source: SpectatorSource,
  show: (pin: string, skip: () => void) => Promise<() => void> | (() => void),
  timers: Pick<typeof globalThis, "setTimeout" | "clearTimeout"> = globalThis,
) {
  let remove: (() => void) | undefined,
    timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const session = await source.create();
    const controller = new AbortController();
    timer = timers.setTimeout(
      () => controller.abort(),
      Math.min(180000, Math.max(1000, session.expiresAt - Date.now())),
    );
    remove = await show(session.pin, () => controller.abort());
    if (controller.signal.aborted) throw Error("Cancelled");
    await source.waitUntilReady(controller.signal);
    return true;
  } catch {
    source.close();
    return false;
  } finally {
    timers.clearTimeout(timer);
    remove?.();
  }
}
