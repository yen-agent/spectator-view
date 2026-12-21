export { defaultFps as frameRate } from "../sdk/cadence";

const profiles = {
  "720": { width: 1280, height: 720, balanced: 5, high: 9, level: "1F" },
  "1080": { width: 1920, height: 1080, balanced: 12, high: 20, level: "29" },
  "2160": { width: 3840, height: 2160, balanced: 32, high: 48, level: "33" },
};

export function exportSize(
  choice: string,
  portrait: boolean,
  camera?: { width: number; height: number },
) {
  const full =
    !camera ||
    (camera.width >= (portrait ? 1080 : 1920) &&
      camera.height >= (portrait ? 1920 : 1080));
  const preset =
    choice === "720" || choice === "1080" || choice === "2160"
      ? choice
      : full
        ? "1080"
        : "720";
  const { width, height } = profiles[preset];
  return portrait ? { width: height, height: width } : { width, height };
}

export function encoding(width: number, height: number, high: boolean) {
  const short = Math.min(width, height);
  const p =
    short >= 2160
      ? profiles["2160"]
      : short >= 1080
        ? profiles["1080"]
        : profiles["720"];
  return {
    videoBitsPerSecond: (high ? p.high : p.balanced) * 1e6,
    audioBitsPerSecond: high ? 256000 : 192000,
    level: p.level,
  };
}

export function takeEstimate(
  width: number,
  height: number,
  high: boolean,
  layers: boolean,
  audio: boolean,
) {
  const { videoBitsPerSecond, audioBitsPerSecond } = encoding(
    width,
    height,
    high,
  );
  const total =
    videoBitsPerSecond * (layers ? 3 : 1) + (audio ? audioBitsPerSecond : 0);
  const mbPerMinute = Math.round((total * 60) / 8e6);
  return (
    videoBitsPerSecond / 1e6 +
    " Mbps" +
    (layers ? " per file" : "") +
    " · About " +
    mbPerMinute +
    " MB/min" +
    (layers ? " total" : "")
  );
}
