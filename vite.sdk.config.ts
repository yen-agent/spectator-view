import { defineConfig } from "vite";
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "sdk/dist",
    lib: {
      entry: { index: "sdk/index.ts", mrbd: "sdk/mrbd.ts" },
      formats: ["es"],
      fileName: (_, name) => name + ".js",
    },
    target: "es2022",
  },
});
