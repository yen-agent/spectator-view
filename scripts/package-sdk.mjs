import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
await fs.mkdir("dist/downloads", { recursive: true });
await fs.cp("sdk/dist", "dist/sdk", { recursive: true });
await fs.copyFile("sdk/README.md", "dist/sdk/README.md");
execFileSync("npm", ["pack", "./sdk", "--pack-destination", "dist/downloads"], {
  stdio: "inherit",
});
await import('./source-release.mjs');
