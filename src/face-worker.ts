import { FilesetResolver, FaceLandmarker } from "@mediapipe/tasks-vision";
let model: FaceLandmarker | null = null;
// A small face can be missed when the detector downsamples the whole frame.
// Search overlapping close-ups after a miss, then keep the successful region.
let misses = 0,
  search = 0,
  region = -1;
const centers = [
  [0.5, 0.5],
  [0.22, 0.33],
  [0.78, 0.33],
  [0.22, 0.7],
  [0.78, 0.7],
  [0.5, 0.26],
  [0.5, 0.74],
];
self.onmessage = async (e: MessageEvent) => {
  if (e.data.type === "init") {
    try {
      if (
        typeof OffscreenCanvas === "undefined" ||
        typeof createImageBitmap === "undefined"
      )
        throw Error("Background canvas unavailable");
      const vision = await FilesetResolver.forVisionTasks(
        e.data.base + "/vision",
        true,
      );
      const bytes = await fetch(e.data.base + "/models/face_landmarker.task")
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      if (!bytes) {
        self.postMessage({
          type: "error",
          message: "Face model download failed",
        });
        return;
      }
      model = await FaceLandmarker.createFromOptions(vision, {
        canvas: new OffscreenCanvas(1, 1),
        baseOptions: {
          modelAssetBuffer: new Uint8Array(bytes),
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        numFaces: 2,
      });
      self.postMessage({ type: "ready" });
    } catch (error) {
      self.postMessage({ type: "error", message: String(error) });
    }
  }
  if (e.data.type === "frame") {
    const bitmap = e.data.bitmap as ImageBitmap;
    try {
      if (model) {
        const { width: w, height: h } = bitmap;
        const index =
          region >= 0
            ? region
            : misses >= 3 && misses % 3 !== 0
              ? search++ % centers.length
              : -1;
        const width = index < 0 ? w : Math.round(w * 0.46),
          height = index < 0 ? h : Math.round(h * 0.58);
        const [cx, cy] = centers[index] ?? [0.5, 0.5];
        const x = Math.max(
          0,
          Math.min(w - width, Math.round(cx * w - width / 2)),
        );
        const y = Math.max(
          0,
          Math.min(h - height, Math.round(cy * h - height / 2)),
        );
        let input = bitmap;
        if (index >= 0)
          try {
            input = await createImageBitmap(bitmap, x, y, width, height);
          } catch {
            region = -1;
          }
        let result;
        try {
          result = model.detectForVideo(input, e.data.time);
        } finally {
          if (input !== bitmap) input.close();
        }
        const crop = input !== bitmap;
        const faces = crop
          ? result.faceLandmarks.map((face) =>
              face.map((pt) => ({
                x: (x + pt.x * width) / w,
                y: (y + pt.y * height) / h,
                z: (pt.z * width) / w,
              })),
            )
          : result.faceLandmarks;
        if (faces.length) {
          misses = 0;
          const eye = faces[0][33];
          const nearEdge =
            Math.abs(eye.x * w - x - width / 2) > 0.4 * width ||
            Math.abs(eye.y * h - y - height / 2) > 0.4 * height;
          region = crop && !nearEdge ? index : -1;
        } else {
          misses++;
          region = -1;
        }
        self.postMessage({
          type: "faces",
          faces,
          aspect: bitmap.width / bitmap.height,
          time: e.data.time,
        });
      }
    } catch (error) {
      self.postMessage({ type: "error", message: String(error) });
    } finally {
      bitmap.close();
    }
  }
};
