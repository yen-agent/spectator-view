import { FaceLandmarker } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";

// Loaded only when a browser cannot initialize MediaPipe in a module worker.
// An explicit HTML canvas avoids requiring OffscreenCanvas in that worker.
export async function openBrowserTracker() {
  const model = await FaceLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      canvas: document.createElement("canvas"),
      baseOptions: {
        modelAssetPath: "/models/face_landmarker.task",
        delegate: "CPU",
      },
      numFaces: 2,
      runningMode: "VIDEO",
    },
  );
  const frame = document.createElement("canvas");
  const ctx = frame.getContext("2d")!;
  return {
    close: () => model.close(),
    detect(video: HTMLVideoElement, time: number) {
      const scale = Math.min(
        1,
        960 / Math.max(video.videoWidth, video.videoHeight),
      );
      const w = Math.round(video.videoWidth * scale),
        h = Math.round(video.videoHeight * scale);
      if (frame.width !== w || frame.height !== h) {
        frame.width = w;
        frame.height = h;
      }
      ctx.drawImage(video, 0, 0, w, h);
      return model.detectForVideo(frame, time).faceLandmarks;
    },
  };
}
