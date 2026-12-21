import { test, expect } from "@playwright/test";
test("Spectator View credits and feedback work across the site", async ({
  page,
}) => {
  for (const path of ["/", "/integration.html", "/integration.html#try-view"]) {
    await page.goto(path);
    await expect(page).toHaveTitle(/^Spectator View/);
    if (path === "/")
      await expect(page.locator("#home")).toHaveText("Spectator View");
    const footer = page.locator("#site-footer");
    await expect(footer.getByRole("link", { name: /GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/coob113/spectator-view",
    );
    await expect(
      footer.getByRole("link", { name: /Source ZIP/ }),
    ).toHaveAttribute("href", "/downloads/spectator-source.zip");
    for (const [name, href] of [
      ["Volodymyr", "https://x.com/V_Kurbatov"],
      ["Pavlo", "https://x.com/pt_pavlo"],
    ]) {
      const a = footer.getByRole("link", { name });
      await expect(a).toHaveAttribute("href", href);
      await expect(a).toHaveAttribute("target", "_blank");
    }
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await footer.getByRole("button", { name: "Send feedback" }).click();
      const dialog = page.getByRole("dialog", { name: "Send feedback" });
      await expect(dialog).toBeVisible();
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await expect(dialog.getByLabel("Email")).toHaveAttribute("required", "");
      await expect(dialog.getByLabel("Name")).not.toHaveAttribute(
        "required",
        "",
      );
      await expect(dialog.getByLabel("Message")).toHaveAttribute(
        "required",
        "",
      );
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  }
});

test("feedback validates inputs, keeps failed drafts and submits only the three fields", async ({
  page,
}) => {
  const messages: unknown[] = [];
  await page.route("**/feedback", async (route) => {
    const req = route.request();
    if (req.method() === "POST") messages.push(req.postDataJSON());
    await route.fulfill({
      status: req.method() === "POST" && messages.length === 1 ? 502 : 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
    });
  });
  await page.goto("/");
  await page.locator("#feedback").click();
  const form = page.locator("#feedback-form");
  const submit = form.getByRole("button", { name: "Send feedback" });
  await submit.click();
  await form.getByLabel("Email").fill("bad");
  await form.getByLabel("Message").fill("Hello");
  await submit.click();
  await form.getByLabel("Email").fill("person@example.org");
  await form.getByLabel("Message").fill("    ");
  await submit.click();
  expect(messages).toHaveLength(0);
  await form.getByLabel("Message").fill("Great app");
  await submit.click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form.getByLabel("Message")).toHaveValue("Great app");
  await submit.click();
  await expect(
    page.getByRole("heading", { name: "Feedback sent" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await page.locator("#feedback").click();
  await expect(form.getByLabel("Email")).toHaveValue("");
  await expect(form.getByLabel("Message")).toHaveValue("");
  await form.getByLabel("Email").fill("hello@example.org");
  await form.getByLabel("Name").fill("  Sam  ");
  await form.getByLabel("Message").fill("  Feedback  ");
  await submit.click();
  await expect(page.locator("#feedback-sent")).toBeVisible();
  expect(messages).toEqual([
    { name: "", email: "person@example.org", message: "Great app" },
    { name: "", email: "person@example.org", message: "Great app" },
    { name: "Sam", email: "hello@example.org", message: "Feedback" },
  ]);
});

test("demo and guide footers sit at the bottom without covering expanded content", async ({
  page,
}) => {
  const measure = () =>
    page.evaluate(() => {
      const footer = document
        .querySelector("#site-footer")!
        .getBoundingClientRect();
      const main = document
        .querySelector("main:not([hidden])")!
        .getBoundingClientRect();
      return {
        gap: document.documentElement.scrollHeight - scrollY - footer.bottom,
        clearance: footer.top - main.bottom,
        height: document.documentElement.scrollHeight,
      };
    });
  for (const [width, height] of [
    [1118, 1184],
    [1440, 1000],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/integration.html#try-view");
    for (const section of ["demo", "guide"]) {
      const main = page.locator("#" + section);
      await expect(main).toBeVisible();
      const summary = main.locator("summary").first();
      for (const expanded of [false, true]) {
        if (expanded) await summary.click();
        const layout = await measure();
        if (!expanded && width >= 1100) expect(layout.height).toBe(height);
        expect(Math.abs(layout.gap)).toBeLessThan(1);
        expect(layout.clearance).toBeGreaterThanOrEqual(0);
      }
      await summary.click();
      if (section === "demo") await page.locator("#switch").click();
    }
  }
});

test.describe("Demo QR codes", () => {
  test.use({ hasTouch: true });

  test("both codes enlarge in place and fit desktop and phone screens", async ({
    page,
  }) => {
    await page.goto("/integration#try-view");
    const dialog = page.locator("#qr-dialog");
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [844, 390],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      for (const [name, url] of [
        ["Even G2", "/launch-view.png?v=2"],
        ["Meta Ray-Ban Display", "/launch-meta.png"],
      ]) {
        const button = page.getByRole("button", {
          name: "Enlarge " + name + " QR code",
        });
        await button.tap();
        await expect(dialog).toHaveAccessibleName(name);
        const code = dialog.locator("img");
        await expect(code).toHaveAttribute(
          "src",
          new URL(url, page.url()).href,
        );
        await code.evaluate((img: HTMLImageElement) => img.decode());
        await expect(dialog).toBeInViewport({ ratio: 1 });
        const size = await code.boundingBox();
        expect(size!.width).toBeGreaterThan(240);
        expect(size!.height).toBe(size!.width);
        if (name === "Even G2")
          await dialog.getByRole("button", { name: "Close" }).tap();
        else await page.touchscreen.tap(4, 4);
        await expect(dialog).toBeHidden();
        await expect(page).toHaveURL(/#try-view$/);
      }
    }
    const first = page.getByRole("button", { name: "Enlarge Even G2 QR code" });
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(first).toBeFocused();
  });
});
