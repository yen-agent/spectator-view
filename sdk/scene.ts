import {
  emptyScene,
  timestamp,
  bytes64,
  type Scene,
  type Layer,
  type Box,
  type ImageBox,
} from "./protocol.js";
type Data = Record<string, any>;
const n = (v: unknown, fallback = 0) =>
  Number.isFinite(Number(v)) ? Number(v) : fallback;
function box(v: Data, index: number): Box {
  return {
    id: n(v.containerID),
    name: String(v.containerName ?? ""),
    x: n(v.xPosition),
    y: n(v.yPosition),
    width: n(v.width),
    height: n(v.height),
    z: n(v.zOrderIndex, index),
    border: n(v.borderWidth),
    borderColor: n(v.borderColor, 15),
    padding: n(v.paddingLength),
    radius: n(v.borderRdaius ?? v.borderRadius),
  };
}
export class SceneModel {
  scene: Scene = emptyScene();
  apply(method: string, data: Data) {
    if (
      method === "createStartUpPageContainer" ||
      method === "rebuildPageContainer"
    ) {
      const layers: Layer[] = [];
      let i = 0;
      for (const v of data.textObject ?? [])
        layers.push({
          ...box(v, i++),
          kind: "text",
          text: String(v.content ?? ""),
          brightness: n(v.textColor, 4),
        });
      for (const v of data.listObject ?? [])
        layers.push({
          ...box(v, i++),
          kind: "list",
          items: (
            v.itemContainer?.itemName ??
            v.listItemContainer?.itemName ??
            []
          ).map(String),
          selected: 0,
          selectionKnown: false,
        });
      for (const v of data.imageObject ?? [])
        layers.push({
          ...box(v, i++),
          kind: "image",
          data: "",
          format: "gray4",
        });
      this.scene = { ...this.scene, layers, ended: false };
    } else if (method === "textContainerUpgrade") {
      const layer = this.scene.layers.find(
        (l) => l.id === data.containerID && l.kind === "text",
      );
      if (!layer || layer.kind !== "text") return;
      const offset = n(data.contentOffset),
        length = n(data.contentLength),
        text = String(data.content ?? "");
      layer.text =
        offset === 0 && length === 0
          ? text
          : layer.text.slice(0, offset) +
            text +
            layer.text.slice(offset + length);
    } else if (method === "updateImageRawData") {
      const layer = this.scene.layers.find(
        (l) => l.id === data.containerID && l.kind === "image",
      ) as ImageBox | undefined;
      if (!layer) return;
      let value = data.imageData;
      let bytes: Uint8Array;
      if (typeof value === "string") {
        value = value.replace(/^data:[^,]+,/, "");
        bytes = Uint8Array.from(atob(value), (c: string) => c.charCodeAt(0));
      } else
        bytes =
          value instanceof Uint8Array
            ? value
            : value instanceof ArrayBuffer
              ? new Uint8Array(value)
              : new Uint8Array(value ?? []);
      layer.format =
        bytes.length === Math.ceil((layer.width * layer.height) / 2)
          ? "gray4"
          : "encoded";
      layer.data = bytes64(bytes);
    } else if (method === "shutDownPageContainer") {
      if (n(data.exitMode) !== 0) return;
      this.scene.ended = true;
    } else return;
    this.changed();
  }
  select(id: number, selected: number) {
    const l = this.scene.layers.find((l) => l.id === id);
    if (l?.kind === "list") {
      l.selected = selected;
      l.selectionKnown = true;
      this.changed();
    }
  }
  private changed() {
    this.scene.revision++;
    this.scene.capturedAt = timestamp();
  }
  snapshot() {
    return structuredClone(this.scene);
  }
}
