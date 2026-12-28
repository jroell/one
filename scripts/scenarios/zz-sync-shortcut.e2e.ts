import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test("Editing one default shortcut in the page keeps the other", WEB, async ({ t3, app, screen }) => {
  await t3.project("inherited-shortcuts");
  await t3.open("/settings/keybindings");
  await screen.getByLabel("Search shortcuts").fill("Chat: new");
  const unchanged = screen.getByRole(
    "button",
    /^Edit shortcut for Chat: new: (Ctrl\+N|Command\+N)$/,
  );
  await unchanged.waitFor();
  await screen
    .getByRole("button", /^Edit shortcut for Chat: new: (Ctrl\+Shift\+O|Shift\+Command\+O)$/)
    .tap();
  await screen.getByRole("textbox", "Keybinding for Chat: new", { exact: true }).press("F8");
  await screen.getByRole("button", "Save", { exact: true }).tap();
  await screen.getByRole("button", "Edit shortcut for Chat: new: F8", { exact: true }).waitFor();
  await expect(unchanged).toBeVisible();
  await app.screenshot("shortcut-after-edit");
});
