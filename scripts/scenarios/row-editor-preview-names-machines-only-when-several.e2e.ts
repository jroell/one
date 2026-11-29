import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "The sidebar row editor preview names the machine on sample rows only in its Multiple environments view, as the sidebar does with one machine",
  WEB,
  async ({ t3, screen }) => {
    await t3.project("demo");
    await t3.open("/settings/appearance");
    await screen.getByRole("button", "Customize").tap();
    const dialog = screen.getByRole("dialog", "Sidebar thread rows");
    await expect(
      dialog.getByRole("button", { name: "One environment", pressed: true }),
    ).toBeVisible();
    await expect(dialog.getByText("Add dynamic", { exact: false })).toBeVisible();
    await expect(dialog.getByText("Scenario", { exact: true })).toHaveCount(0);

    await dialog.getByRole("button", "Multiple environments").tap();
    await expect(dialog.getByText("Studio Mac", { exact: true }).first()).toBeVisible();
    await expect(dialog.getByText("Scenario", { exact: true }).first()).toBeVisible();
  },
);
