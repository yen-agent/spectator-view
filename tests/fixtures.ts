import type { Page } from "@playwright/test";
export async function host(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    w.calls = [];
    w.busy = 0;
    w.maxBusy = 0;
    const delay = setTimeout.bind(window);
    w.flutter_inappwebview = {
      callHandler: async (_handler: string, raw: string) => {
        const m = JSON.parse(raw);
        w.calls.push(m);
        w.busy++;
        w.maxBusy = Math.max(w.maxBusy, w.busy);
        await new Promise((r) => delay(r, 8));
        w.busy--;
        if (m.method === "createStartUpPageContainer") return 0;
        if (m.method === "updateImageRawData")
          return w.imageResponse?.(m.data) ?? "success";
        if (m.method === "getGlassesInfo")
          return {
            model: "g2",
            sn: "CAPTURE-TEST",
            status: { connectType: "connected", batteryLevel: 71 },
          };
        if (m.method === "getLocalStorage") return "";
        return true;
      },
    };
  });
}

export async function openTakeOptions(page: Page, index = 0) {
  const dialog = page.locator("#takes");
  if (!(await dialog.isVisible())) await page.locator("#library").click();
  return dialog.locator("article").nth(index);
}

export async function shareTake(page: Page, name = "Small", index = 0) {
  const row = await openTakeOptions(page, index);
  if (name === "Camera" || name === "3D overlay") {
    const trigger = row.getByRole("button", { name: "Layers", exact: true });
    if ((await trigger.getAttribute("aria-expanded")) !== "true")
      await trigger.click();
  }
  await row.getByRole("button", { name, exact: true }).click();
}
