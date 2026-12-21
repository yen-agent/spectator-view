import { SceneModel } from "./scene.js";
import { SpectatorSource, type RecorderOptions } from "./source.js";
export * from "./protocol.js";
export { type RecorderOptions, type Timers } from "./source.js";
const displayMethods = new Set([
  "createStartUpPageContainer",
  "rebuildPageContainer",
  "textContainerUpgrade",
  "updateImageRawData",
  "shutDownPageContainer",
]);

export class G2Recorder extends SpectatorSource {
  readonly model = new SceneModel();
  private existingPage = false;
  constructor(options: RecorderOptions = {}) {
    super("g2", options);
    this.attach({
      capture: async (force) =>
        force && this.model.scene.revision ? this.model.scene : null,
      close: () => {},
    });
  }
  useExistingPage() {
    this.existingPage = true;
  }
  wrapBridge<T extends object>(bridge: T): T {
    return new Proxy(bridge, {
      get: (target, key) => {
        const fn = Reflect.get(target, key);
        if (typeof fn !== "function") return fn;
        if (key === "onEvenHubEvent")
          return (callback: (event: any) => void) =>
            fn.call(target, (event: any) => {
              const l = event?.listEvent;
              if (
                l &&
                Number.isInteger(l.containerID) &&
                Number.isInteger(l.currentSelectItemIndex)
              ) {
                this.model.select(l.containerID, l.currentSelectItemIndex);
                this.invalidate();
              }
              callback(event);
            });
        if (!displayMethods.has(String(key))) return fn.bind(target);
        return async (...args: any[]) => {
          let data: any = null;
          try {
            data = this.closed
              ? null
              : String(key) === "shutDownPageContainer"
                ? { exitMode: args[0] }
                : structuredClone(args[0]);
          } catch {
            /* Capture must never prevent the native operation. */
          }
          const result =
            String(key) === "createStartUpPageContainer" && this.existingPage
              ? (await (target as any).rebuildPageContainer(args[0]))
                ? 0
                : 1
              : await fn.apply(target, args);
          const ok =
            String(key) === "createStartUpPageContainer"
              ? result === 0
              : String(key) === "updateImageRawData"
                ? result === "success"
                : result === true;
          if (ok && data) {
            try {
              this.model.apply(String(key), data);
              this.invalidate();
            } catch {
              this.options.onStatus?.(
                "An unsupported display update was skipped",
              );
            }
          }
          return result;
        };
      },
    });
  }
}
export { pair } from "./gate.js";
