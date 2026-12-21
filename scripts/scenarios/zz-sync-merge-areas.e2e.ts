/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const noOldName = async (browser: { evaluate: <T>(fn: () => T) => Promise<T> }) => {
  const text = await browser.evaluate(() => document.body.innerText);
  expect(text).not.toMatch(/T3 Code/);
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 1500));
const waitText = async (
  browser: { evaluate: <T, A>(fn: (arg: A) => T, arg: A) => Promise<T> },
  text: string,
) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await browser.evaluate((value) => document.body.innerText.includes(value), text)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Text not found: ${text}`);
};

test("zz sync: merged areas render with One branding", WEB, async ({ t3, app, browser, screen }) => {
  await browser.emulateMedia({ reducedMotion: "reduce" });
  const project = await t3.project("demo");
  const thread = await t3.thread({
    project,
    title: "Showcase work",
    messages: ["Show me everything"],
    model: "showcase",
  });
  await browser.setViewport({ width: 1440, height: 900 });
  await t3.open(thread);
  await screen.getByText("Show me everything", { exact: true }).waitFor({ timeout: 60_000 });
  await screen.getByRole("link", "One home").waitFor();
  await app.screenshot("thread-light");
  await noOldName(browser);

  // Command palette: thread rows with their relative time and project context.
  await browser.keyboard.press("ControlOrMeta+k");
  await screen.getByRole("dialog").waitFor();
  await settle();
  await app.screenshot("palette-light");
  await browser.keyboard.press("Escape");

  await browser.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await app.screenshot("thread-dark");

  // Agent feedback moved from Labs to Maintenance.
  await t3.open("/settings/maintenance");
  await waitText(browser, "Agent feedback");
  await app.screenshot("settings-maintenance-dark");
  await noOldName(browser);

  await t3.open("/settings/labs");
  await waitText(browser, "MCP gateway");
  expect(await browser.evaluate(() => document.body.innerText.includes("Agent feedback"))).toBe(false);
  await noOldName(browser);

  await t3.open("/settings/source-control");
  await waitText(browser, "Version control");
  await app.screenshot("settings-source-control-dark");
  await noOldName(browser);

  await t3.open("/settings/tools");
  await settle();
  await app.screenshot("settings-tools-dark");
  await noOldName(browser);

  await t3.open("/settings/diagnostics");
  await settle();
  await app.screenshot("settings-diagnostics-dark");
  await noOldName(browser);

  await browser.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await t3.open("/usage");
  await settle();
  await app.screenshot("usage-light");
  await noOldName(browser);

  await browser.setViewport({ width: 390, height: 844 });
  await t3.open(thread);
  await screen.getByText("Show me everything", { exact: true }).waitFor({ timeout: 60_000 });
  const sideways = await browser.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBeLessThanOrEqual(0);
  await app.screenshot("thread-390-light");
  await browser.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await app.screenshot("thread-390-dark");
});
