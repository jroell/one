import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Sync check: a finished turn, its command box, palette, terminal and phone layout read as One",
  WEB,
  async ({ t3, app, screen, browser }) => {
    await browser.setViewport({ width: 1280, height: 860 });
    await t3.project("demo", { "src/math.ts": "export const sum = 1 + 1;\n" });
    await t3.open();

    await screen.getByRole("textbox").fill("Give me a short tour");
    await screen.getByRole("textbox").press("Enter");
    await expect(screen.getByText("This turn is a replay.", { exact: false })).toBeVisible();
    await app.screenshot("turn-finished");

    const bodyText = await browser.evaluate(() => document.body.innerText);
    expect(bodyText.includes("T3 Code")).toBe(false);

    await screen.getByRole("button", "Worked for", { exact: false }).first().tap();
    await app.screenshot("work-group-open");
    await screen.getByRole("button", "Changed 1 file", { exact: false }).first().tap();
    await screen.getByText("ran 1 command", { exact: false }).first().scrollIntoViewIfNeeded();
    await app.screenshot("command-box");

    await browser.keyboard.press("ControlOrMeta+K");
    await expect(screen.getByRole("dialog").first()).toBeVisible();
    await app.screenshot("palette");
    await browser.keyboard.press("Escape");

    await screen.getByRole("button", "Toggle terminal drawer", { exact: false }).first().tap();
    const hide = screen.getByRole("button", "Hide Terminal", { exact: false }).first();
    await expect(hide).toBeVisible();
    await app.screenshot("terminal-open");
    await hide.tap();
    await expect(hide).toBeHidden();

    await browser.emulateMedia({ colorScheme: "dark" });
    await app.screenshot("thread-dark");

    await browser.setViewport({ width: 390, height: 844 });
    await app.screenshot("phone-thread");
    const sideways = await browser.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
  },
);
