import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test("zz sync: Usage page and the command palette open, in light, dark and at 390 px", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("demo", { "README.md": "demo\n" });
  const thread = await t3.thread({ project, title: "Usage sync", messages: ["Start"] });
  await t3.open(thread);
  await screen.getByText("Usage sync").first().waitFor();
  await screen.getByRole("textbox").first().press("ControlOrMeta+k");
  await screen.getByRole("dialog").first().waitFor();
  await app.screenshot("palette-open");
  await screen.getByRole("dialog").first().press("Escape");

  await t3.open("/usage");
  await screen.getByText("Usage", { exact: false }).first().waitFor();
  await app.screenshot("usage-light");
  await expect(screen.getByText("T3 Code", { exact: false })).toHaveCount(0);
  await browser.emulateMedia({ colorScheme: "dark" });
  await app.screenshot("usage-dark");
  await browser.setViewport({ width: 390, height: 844 });
  await app.screenshot("usage-390-dark");
  const overflow = await browser.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
