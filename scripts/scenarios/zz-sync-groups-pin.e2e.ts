import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "A thread group made from One's palette can be pinned from its group menu",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await browser.setViewport({ width: 1440, height: 900 });
    const project = await t3.project("demo");
    const alpha = await t3.thread({ project, title: "Alpha plan", messages: ["Start alpha"] });
    const beta = await t3.thread({ project, title: "Beta notes", messages: ["Start beta"] });
    await t3.open("/settings/labs");
    await screen.getByRole("switch", "Thread groups").check();
    await app.screenshot("labs-page");

    const palette = screen.getByRole("dialog", "Command palette");
    await t3.open(alpha);
    await expect(screen.getByText("first fixture turn complete")).toBeVisible();
    await browser.keyboard.press("ControlOrMeta+k");
    await palette.getByRole("combobox").fill("> Add to group");
    await palette
      .getByText(/^Add to group/)
      .first()
      .tap();
    const dialog = screen.getByRole("dialog", "Add to group");
    await dialog.getByRole("textbox", "Group name").fill("Launch");
    await dialog.getByRole("button", "Create group").tap();
    await expect(screen.getByText("Launch").first()).toBeVisible();

    await t3.open(beta);
    await expect(screen.getByText("first fixture turn complete")).toBeVisible();
    await browser.keyboard.press("ControlOrMeta+k");
    await palette.getByRole("combobox").fill("> Add to group");
    await palette
      .getByText(/^Add to group/)
      .first()
      .tap();
    await palette.getByText("Launch", { exact: true }).tap();
    await palette.waitFor({ state: "hidden" });

    await screen.getByRole("button", "Group actions for Launch").tap();
    await screen.getByRole("menuitem", "Pin group").tap();
    await app.screenshot("group-pinned-light");
    await screen.getByRole("button", "Group actions for Launch").tap();
    await expect(screen.getByRole("menuitem", "Unpin group")).toBeVisible();
    await browser.keyboard.press("Escape");

    await browser.emulateMedia({ colorScheme: "dark" });
    await expect(screen.getByText("Beta notes").first()).toBeVisible();
    await app.screenshot("group-pinned-dark");
    await expect(screen.getByText("T3 Code")).toHaveCount(0);

    await browser.emulateMedia({ colorScheme: "light" });
    await browser.setViewport({ width: 390, height: 844 });
    await app.screenshot("group-pinned-phone");
  },
);
