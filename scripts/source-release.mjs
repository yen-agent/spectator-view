import { zipSync } from "fflate";
import { resolve } from "node:path";
import {
  readFile,
  readdir,
  realpath,
  lstat,
  writeFile,
  mkdir,
} from "node:fs/promises";

// This build runs in local checkouts as well as CI. Only ship source files
// from the specified flat directories. Never follow links outside the tree.
const files = {};
const root = await realpath(".");
async function include(name) {
  if (
    (await realpath(name)) !== resolve(root, name) ||
    !(await lstat(name)).isFile()
  )
    throw Error("Expected a regular release file at " + name);
  files["spectator/" + name] = new Uint8Array(await readFile(name));
}
for (const dir of ["src", "src/view", "sdk", "tests"]) {
  if (!(await lstat(dir)).isDirectory())
    throw Error("Expected directory " + dir);
  for (const file of await readdir(dir)) {
    if (/^[a-zA-Z0-9_-]+(?:\.(?:spec|test))?\.(?:ts|css)$/.test(file))
      await include(dir + "/" + file);
  }
}
for (const name of [
  ".node-version",
  ".gitattributes",
  "docs/RECORDING.md",
  "docs/SELF_HOSTING.md",
  "docs/images/even-g2.jpg",
  "docs/images/framing.jpg",
  "docs/images/ray-ban.jpg",
  "docs/images/studio.jpg",
  "docs/images/takes.jpg",
  "docs/images/trailer.jpg",
  "docs/images/trailer.webp",
  "sdk/LICENSE",
  "sdk/LICENSE-modern-screenshot",
  "sdk/README.md",
  "sdk/package.json",
  "sdk/tsconfig.json",
  "docs/ski-demo.jpg",
  "mail/tsconfig.json",
  "scripts/check-release.mjs",
  "docs/VERIFICATION.md",
  "worker/index.ts",
  "worker/wrangler.jsonc",
  "worker/tsconfig.json",
  "worker/env.d.ts",
  "integration.html",
  "public/spectator-view.svg",
  "public/spectator-view.png",
  "public/meta.html",
  "public/launch-meta.png",
  "public/preview-g2.png",
  "public/preview-mrbd.png",
  "mail/feedback.ts",
  "mail/index.ts",
  "mail/wrangler.jsonc",
  "mail/feedback.test.ts",
  "mail/forward.test.ts",
  "metrics/index.ts",
  "metrics/tsconfig.json",
  "metrics/wrangler.jsonc",
  "scripts/metrics.mjs",
  "public/launch-view.png",
  "public/_headers",
  "public/models/face_landmarker.task",
  "public/licenses/LICENSE-even-hub-sdk",
  "public/licenses/fflate.txt",
  "public/licenses/mediabunny.txt",
  "public/licenses/mediapipe-NOTICE.txt",
  "public/licenses/mediapipe.txt",
  "public/licenses/modern-screenshot.txt",
  "public/vision/vision_wasm_module_internal.js",
  "public/vision/vision_wasm_module_internal.wasm",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "index.html",
  "demo.html",
  "vite.config.ts",
  "vite.sdk.config.ts",
  "playwright.config.ts",
  "scripts/package-sdk.mjs",
  "scripts/benchmark-codecs.mjs",
  "scripts/source-release.mjs",
  "scripts/prepare-assets.mjs",
  "README.md",
  "LICENSE",
  "docs/THIRD_PARTY.md",
  ".gitignore",
])
  await include(name);
await mkdir("dist/downloads", { recursive: true });
await writeFile(
  "dist/downloads/spectator-source.zip",
  zipSync(files, { level: 5 }),
);
