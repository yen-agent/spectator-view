import { shareTake } from "./fixtures";
import { template } from "../src/template";
import { test, expect } from "@playwright/test";
const menu = (page: import("@playwright/test").Page, id: string) =>
  page
    .locator("#" + id)
    .evaluate((d) => ((d as HTMLDetailsElement).open = true));
test("MRBD pin gate, clock sync, animated inputs, app sound and export", async ({
  page,
  browser,
}) => {
  const source = await browser.newPage({
    viewport: { width: 600, height: 600 },
  });
  await source.goto("/demo.html?record=1");
  const code = source.locator("output");
  await expect(code).toHaveText(/^\d{4}$/, { timeout: 15000 });
  const pin = await code.innerText();
  await page.goto("/");
  await page.locator("#start").click();
  await page.locator("#display-only").click();

  await page.locator("#pin").fill(pin);
  await page.locator("#connect").click();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("#take-state")).toHaveText("PREVIEW");
  await page.getByTitle("More settings", { exact: true }).click();
  const details = page.locator("#options .diagnostics");
  await expect(details).toBeVisible();
  await details.getByText("Connection details", { exact: true }).click();
  await expect(details.locator("#rates")).toContainText(/UI \d+ fps · Studio \d+ fps/);
  await expect(details.locator("#timing")).toContainText("round trip");
  await expect(details.locator("#mirror-preview")).toBeVisible();
  await details.getByText("Connection details", { exact: true }).click();
  await expect(page.locator("#quality")).toHaveValue("auto");
  await expect(page.locator("#resolution")).toHaveText("1920 × 1080");
  await page.locator("#quality").selectOption("1080");
  await page.locator("#compression").selectOption("high");
  await expect(page.locator("#take-estimate")).toContainText("20 Mbps");
  await menu(page, "sound");
  await page.locator("#app-audio").check();
  await page.locator("#record").click({ timeout: 12000 });
  await expect(page.locator("#take-state")).toContainText("RECORDING", {
    timeout: 15000,
  });
  await expect(page.locator("#quality")).toBeDisabled();
  await expect(page.locator("#compression")).toBeDisabled();
  await expect(page.locator("#platform")).toHaveText("Meta Ray-Ban Display");
  await expect(page.locator("#timing")).toContainText("round trip");
  await expect(page.locator("#frames")).toContainText(/H\.264|VP8/);
  await expect(source.locator("canvas")).toBeFocused();
  await expect(page.locator("#mirror-preview")).toHaveAttribute("width", "600");
  const pixels = () =>
    page
      .locator("#mirror-preview")
      .evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await pixels();
  await expect.poll(pixels).not.toBe(first);
  await source.keyboard.press("Enter");
  await expect(source.locator("canvas")).toHaveAttribute(
    "data-input",
    "select",
  );
  await source.keyboard.press("ArrowDown");
  await expect(source.locator("canvas")).toHaveAttribute("data-input", "down");
  await expect(source.locator("#gesture")).toBeEmpty();
  console.log("MRBD", await page.locator("#timing").textContent());
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toBeEnabled();
  await expect(page.locator("#record")).toBeEnabled();
  await expect(page.locator("#takes")).not.toBeVisible();
  const stopped = Number.parseInt(
    (await page.locator("#frames").textContent()) || "0",
  );
  await expect
    .poll(async () =>
      parseInt((await page.locator("#frames").textContent()) || "0"),
    )
    .toBeGreaterThan(stopped + 2);
  await menu(page, "options");
  await page.locator("#shape").selectOption("tall");
  await page.locator("#quality").selectOption("720");
  await expect(page.locator("#resolution")).toHaveText("720 × 1280");
  await page.locator("#record").click();
  await page.waitForTimeout(1000);
  await page.locator("#stop").click();
  await expect(page.locator("#library")).toHaveText("Takes (2)");
  const done = page.waitForEvent("download");
  await shareTake(page);
  const take = await done;
  await take.saveAs(
    "artifacts/mrbd." + take.suggestedFilename().split(".").pop(),
  );
  await expect(page.locator("#takes .take-name").first()).toContainText(
    "720 × 1280",
  );
  await expect(page.locator("#takes .take-name").last()).toContainText(
    "1920 × 1080",
  );
  await page.locator("#takes .bar button").click();
  await page.locator("#disconnect").click();
  await source.close();
});
test("landscape shutter stays round and stop choices fit their labels", async ({
  browser,
}) => {
  // Exercise the studio itself without needing a PIN or a ten-second recording.
  const page = await browser.newPage({ isMobile: true, hasTouch: true });
  await page.setContent(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app" class="paired">${template}</div>`,
  );
  await page.addStyleTag({ path: "src/style.css" });
  await page.evaluate(() => {
    document.getElementById("landing")!.hidden = true;
    document.getElementById("studio")!.hidden = false;
    const takes = document.getElementById("library")!;
    document.getElementById("options")!.before(takes);
    takes.className = "gallery";
    takes.innerHTML = '<img class="poster" alt=""><span>Takes (1)</span>';
    takes.hidden = false;
  });
  const state = (mode: "preview" | "recording" | "confirm") =>
    page.evaluate((mode) => {
      const app = document.getElementById("app")!;
      app.classList.toggle("filming", mode !== "preview");
      app.classList.toggle("asking", mode === "confirm");
      document.getElementById("record")!.hidden = mode !== "preview";
      document.getElementById("stop")!.hidden = mode === "preview";
      document.getElementById("adjust")!.hidden = mode === "preview";
      document.getElementById("stop-ask")!.hidden = mode !== "confirm";
    }, mode);
  const round = async (id: string, size: number) => {
    const button = page.locator(id);
    await expect(button).toBeInViewport({ ratio: 1 });
    await expect(button).toHaveCSS("width", size + "px");
    await expect(button).toHaveCSS("height", size + "px");
    await expect(button).toHaveCSS("border-radius", "50%");
  };
  for (const [width, height] of [[844, 390], [667, 375], [568, 272], [932, 430]]) {
    await page.setViewportSize({ width, height });
    await state("preview");
    await round("#record", 52);
    await round("#library", 44);
    await state("recording");
    await round("#stop", 52);
    await state("confirm");
    for (const id of ["#stop-keep", "#stop-confirm"]) {
      const button = page.locator(id);
      await expect(button).toBeInViewport({ ratio: 1 });
      expect(await button.evaluate((el) =>
        el.offsetHeight >= 44 && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
      )).toBe(true);
    }
  }
  await page.close();
});

test("phone controls fit both orientations, with landscape capture by default", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#start").click();
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator("#output")).toHaveAttribute("width", "1280");
    await expect(page.locator("#output")).toHaveAttribute("height", "720");
    await expect(page.locator("#studio")).toBeHidden();
    await page.screenshot({ path: "artifacts/studio-" + width + ".png" });
  }
});
test("copyable prompts distinguish G2 and MRBD integrations", async ({
  page,
}) => {
  await page.goto("/integration.html");
  await expect(page.locator("#prompt")).toHaveValue(/spectator-plugin\/g2/);
  const origin = new URL(page.url()).origin;
  const prompt = await page.locator("#prompt").inputValue();
  expect(prompt).toContain(origin + "/downloads/spectator-plugin-");
  expect(prompt).toContain(origin + "/sdk/README.md");
  if (!process.env.BASE_URL)
    expect(prompt).toContain("Set apiUrl to http://localhost:8790 ");
  await page.locator("#platform").selectOption("mrbd");
  await expect(page.locator("#prompt")).toHaveValue(/startMRBD/);
  await expect(page.locator("#prompt")).not.toHaveValue(/G2Recorder/);
});
test("landing illustrations, demo previews and guide are distinct on mobile and desktop", async ({
  page,
}) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await expect(page.locator(".steps h2")).toHaveCount(3);
    await expect(page.locator(".steps .diagram")).toHaveCount(3);
    await expect(page.locator("#landing")).not.toContainText(
      /AR app recorder|Example overlay/i,
    );
    const link = page.getByRole("link", { name: /Try the demo/ });
    await page.goto((await link.getAttribute("href"))!);
    await expect(page.locator("#demo")).toBeVisible();
    await expect(page.locator("#guide")).toBeHidden();
    await expect(page.locator(".device")).toHaveCount(2);
    await page
      .locator("#demo img")
      .evaluateAll((images) =>
        Promise.all(images.map((i) => (i as HTMLImageElement).decode())),
      );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator("#switch").click();
    await expect(page.locator("#guide")).toBeVisible();
    await expect(page.locator("#demo")).toBeHidden();
    await expect(page.locator("#copy")).toBeVisible();
  }
});
