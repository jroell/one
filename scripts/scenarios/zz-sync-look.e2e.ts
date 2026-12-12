/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const readBrandAndScroll = (browser: { evaluate: <T>(fn: () => T) => Promise<T> }) =>
  browser.evaluate(() => ({
    oldBrand: /T3 Code/.test(document.body.innerText),
    sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
  }));

test("zz sync: showcase thread, composer and palette look right", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("sync-look");
  const thread = await t3.thread({
    project,
    title: "Sync showcase",
    messages: ["Show me everything"],
    model: "showcase",
  });
  await browser.setViewport({ width: 1280, height: 860 });
  await browser.emulateMedia({ colorScheme: "light" });
  await t3.open(thread);
  await screen.getByText("Sync showcase").first().waitFor();
  await app.screenshot("thread-light");
  expect((await readBrandAndScroll(browser)).oldBrand).toBe(false);

  await browser.emulateMedia({ colorScheme: "dark" });
  await app.screenshot("thread-dark");

  await browser.keyboard.press("Meta+k");
  await app.screenshot("palette-dark");
  await browser.keyboard.press("Escape");

  await browser.setViewport({ width: 390, height: 844 });
  await app.screenshot("thread-390-dark");
  const narrow = await readBrandAndScroll(browser);
  expect(narrow.sideways).toBe(false);
  expect(narrow.oldBrand).toBe(false);
});

test("zz sync: draft composer shows mic and send", WEB, async ({ t3, app, browser }) => {
  const project = await t3.project("sync-draft");
  await browser.setViewport({ width: 1280, height: 860 });
  await browser.emulateMedia({ colorScheme: "light" });
  await t3.open("/");
  await browser.locator('[contenteditable="true"]').first().waitFor();
  await browser.locator('[contenteditable="true"]').first().click();
  await browser.keyboard.type("Draft text for the sync look");
  await app.screenshot("draft-light");
  await browser.emulateMedia({ colorScheme: "dark" });
  await app.screenshot("draft-dark");
  void project;
});

for (const page of [
  "scheduled-tasks",
  "keybindings",
  "labs",
  "archived",
  "voice",
  "projects",
  "threads",
  "providers",
]) {
  test(`zz sync: settings ${page} page`, WEB, async ({ t3, app, browser }) => {
    await t3.project(`sync-settings-${page}`);
    await browser.setViewport({ width: 1280, height: 860 });
    await browser.emulateMedia({ colorScheme: "light" });
    await t3.open(`/settings/${page}`);
    await browser.locator("main, [role=main], body").first().waitFor();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await app.screenshot(`${page}-light`);
    expect((await readBrandAndScroll(browser)).oldBrand).toBe(false);
    await browser.emulateMedia({ colorScheme: "dark" });
    await app.screenshot(`${page}-dark`);
    await browser.setViewport({ width: 390, height: 844 });
    await app.screenshot(`${page}-390-dark`);
    expect((await readBrandAndScroll(browser)).sideways).toBe(false);
  });
}
