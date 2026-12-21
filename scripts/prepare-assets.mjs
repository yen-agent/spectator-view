import fs from "node:fs/promises";
await fs.mkdir("public/vision", { recursive: true });
for (const name of await fs.readdir(
  "node_modules/@mediapipe/tasks-vision/wasm",
))
  if (/^vision_wasm_module_internal\.(wasm|js)$/.test(name))
    await fs.copyFile(
      "node_modules/@mediapipe/tasks-vision/wasm/" + name,
      "public/vision/" + name,
    );
console.log("Copied pinned MediaPipe WASM runtime.");

for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"])
  await fs.rm("public/vision/" + name, { force: true });
