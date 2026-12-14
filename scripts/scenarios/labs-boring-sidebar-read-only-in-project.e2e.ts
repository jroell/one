import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Labs' Boring sidebar switches are read-only while a project is selected",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await t3.project("demo");
    // The scope bar hides itself when there is only one project to choose from.
    await t3.project("other");
    await t3.open("/settings/labs");
    // Labs asks once per device before it shows its switches.
    await screen.getByRole("button", "I understand").tap();

    await screen.getByRole("switch", "Group threads by project").check();
    await expect(screen.getByRole("switch", "Two-line folder rows")).toBeVisible();

    await screen.getByRole("button", "Project scope: All projects").tap();
    await screen.getByRole("menuitemradio").filter({ hasText: "demo" }).tap();
    await expect(screen.getByRole("button", "Project scope: demo")).toBeVisible();
    await app.screenshot("project-selected");

    // A project cannot override a device preference, so neither switch may offer an edit.
    await expect(browser.locator('[inert] [aria-label="Group threads by project"]')).toBeVisible();
    await expect(browser.locator('[inert] [aria-label="Two-line folder rows"]')).toBeVisible();
  },
);
