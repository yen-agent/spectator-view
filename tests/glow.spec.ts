import { test, expect } from "@playwright/test";
for (const fallback of [false, true]) {
  test(
    "glow preserves the complete panel and lights one-pixel lines " +
      (fallback ? "without filters" : "with filters"),
    async ({ page }) => {
      test.skip(
        !!process.env.BASE_URL,
        "Tests the source module in the local dev server",
      );
      await page.goto("/");
      const result = await page.evaluate(async (useFallback) => {
        const { PanelGlow } = await import("/src/glow.ts" as string);
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const c = canvas.getContext("2d")!;
        if (useFallback)
          Object.defineProperty(c, "filter", { value: undefined });
        c.fillStyle = "black";
        c.fillRect(0, 0, 640, 360);
        c.fillStyle = "#00dd00";
        // Vary the line phase to catch losses caused by sparse downsampling.
        for (let i = 0; i < 20; i++) c.fillRect(12 + i * 31, 30, 1, 290);
        const green = (x: number, y: number) =>
          c.getImageData(x, y, 1, 1).data[1];
        const glow = new PanelGlow();
        glow.apply(c, 0);
        const off = green(14, 150);
        glow.apply(c, 1);
        const halos = Array.from({ length: 20 }, (_, i) =>
          green(14 + i * 31, 150),
        );
        return {
          off,
          weakest: Math.min(...halos),
          core: green(12, 150),
          black: green(5, 350),
        };
      }, fallback);
      console.log({ fallback, result });
      expect(result.off).toBe(0);
      expect(result.weakest).toBeGreaterThan(10);
      expect(result.core).toBeGreaterThanOrEqual(221);
      expect(result.black).toBe(0);
    },
  );
}
