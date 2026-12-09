import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "One's look, Code/Chat switch, palette and settings hold after the upstream merge",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await browser.setViewport({ width: 1440, height: 900 });
    const project = await t3.project("demo");
    const thread = await t3.thread({
      project,
      title: "Showcase",
      messages: ["Show me everything"],
      model: "showcase",
    });
    await t3.open(thread);
    await expect(screen.getByRole("radiogroup", "Workspace mode")).toBeVisible();
    await app.screenshot("thread-light");

    const palette = screen.getByRole("dialog", "Command palette");
    await browser.keyboard.press("ControlOrMeta+k");
    await palette.getByRole("combobox").fill("subagents");
    await expect(palette.getByText("Show subagents")).toBeVisible();
    await app.screenshot("palette-subagents");
    await browser.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });

    await browser.emulateMedia({ colorScheme: "dark" });
    await expect(screen.getByText("Showcase").first()).toBeVisible();
    await app.screenshot("thread-dark");
    await expect(screen.getByText("T3 Code")).toHaveCount(0);

    await browser.emulateMedia({ colorScheme: "light" });
    await t3.open("/settings/labs");
    await expect(screen.getByRole("switch", "Thread groups")).toBeVisible();
    await app.screenshot("labs");
    await t3.open("/settings/diagnostics");
    await app.screenshot("diagnostics");
    await expect(screen.getByText("T3 Code")).toHaveCount(0);

    await t3.open(thread);
    await browser.setViewport({ width: 390, height: 844 });
    await expect(screen.getByText("Showcase").first()).toBeVisible();
    await app.screenshot("thread-phone");
    const overflow = await browser.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  },
);
