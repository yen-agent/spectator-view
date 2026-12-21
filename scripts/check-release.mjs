import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";

const { version, name } = JSON.parse(
  await readFile("sdk/package.json", "utf8"),
);
const filename = name + "-" + version + ".tgz";
for (const path of [
  "README.md",
  "dist/sdk/README.md",
  "dist/integration.html",
]) {
  const page = await readFile(path, "utf8");
  assert(page.includes(filename), path + " does not reference " + filename);
  for (const [link] of page.matchAll(/spectator-plugin-[\d.]+\.tgz/g))
    assert.equal(link, filename, "Stale package link in " + path);
}

const zip = unzipSync(await readFile("dist/downloads/spectator-source.zip"));
for (const path of Object.keys(zip)) {
  assert(path.startsWith("spectator/") && !path.includes(".."), path);
  assert(
    !/\/(?:\.env|\.dev\.vars|\.git\/|media\/|debug\/|dist\/|node_modules\/|artifacts\/)|\.(?:mp4|mov|y4m|pem|key|log)$/i.test(
      path,
    ),
    path,
  );
}
for (const path of [
  "package-lock.json",
  "scripts/check-release.mjs",
  "sdk/index.ts",
  "sdk/mrbd.ts",
  "src/main.ts",
  "worker/index.ts",
  "LICENSE",
]) {
  assert(zip["spectator/" + path]?.length, "Missing " + path);
}

// Test the actual tarball outside this workspace so local paths, type
// declarations and dependencies cannot mask missing package contents.
const cwd = await mkdtemp(join(tmpdir(), "spectator-consumer-"));
const run = (binary, args) =>
  execFileSync(binary, args, { cwd, stdio: "inherit" });
try {
  await writeFile(
    join(cwd, "package.json"),
    '{"private":true,"type":"module"}',
  );
  run("npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    resolve("dist/downloads", filename),
  ]);
  await writeFile(
    join(cwd, "app.ts"),
    `
    import { G2Recorder, pair, type Scene } from "spectator-plugin/g2";
    import { DisplayRecorder, startMRBD, canvasAdapter } from "spectator-plugin/mrbd";
    const scene: Scene = new G2Recorder().model.snapshot();
    const recorder = new DisplayRecorder();
    recorder.attach(canvasAdapter(document.createElement("canvas")));
    function launch(root: HTMLElement) { return startMRBD(root, () => {}); }
  `,
  );
  for (const mode of ["NodeNext", "Bundler"])
    run(process.execPath, [
      resolve("node_modules/typescript/bin/tsc"),
      "--target",
      "es2022",
      "--strict",
      "--noEmit",
      "--module",
      mode === "Bundler" ? "preserve" : mode,
      "--moduleResolution",
      mode,
      "app.ts",
    ]);
  run(process.execPath, [
    "--input-type=module",
    "-e",
    `
    import { G2Recorder } from "spectator-plugin";
    import { pair } from "spectator-plugin/g2";
    import { startMRBD } from "spectator-plugin/mrbd";
  `,
  ]);
  console.log("Verified", filename, "and source release.");
} finally {
  await rm(cwd, { recursive: true, force: true });
}
