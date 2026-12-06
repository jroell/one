/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

// Throwaway checks for the 2026-12-06 upstream sync. Deleted before push.
const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const brandLeaks = (text: string) =>
  text
    .split("\n")
    .filter((line) => /T3 Code(?! SnapShots)/.test(line))
    .slice(0, 10);

test("zz-sync chat thread in light, dark and 390 px", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("sync-chat");
  const thread = await t3.thread({
    project,
    title: "Sync look",
    messages: ["Find the word apple here", "And apple again"],
  });
  await browser.setViewport({ width: 1280, height: 800 });
  await t3.open(thread);
  await screen.getByText("Find the word apple here").first().waitFor();
  await app.screenshot("chat-light");
  console.log("chat leaks", JSON.stringify(brandLeaks(await browser.evaluate(() => document.body.innerText))));

  await browser.keyboard.press("ControlOrMeta+f");
  await browser.keyboard.type("apple");
  await screen.getByText(/^1 of 2$/).waitFor();
  await app.screenshot("chat-find-bar");
  await browser.keyboard.press("Escape");

  await browser.emulateMedia({ colorScheme: "dark" });
  await app.screenshot("chat-dark");

  await browser.keyboard.press("ControlOrMeta+k");
  await screen.getByText(/Switch to (Chat|Code) mode/).first().waitFor();
  await app.screenshot("palette-dark");
  await browser.keyboard.press("Escape");

  await browser.setViewport({ width: 390, height: 844 });
  await t3.open(thread);
  await screen.getByText("Find the word apple here").first().waitFor();
  await app.screenshot("chat-390-dark");
  const overflow = await browser.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("zz-sync settings pages say One", WEB, async ({ t3, app, browser }) => {
  await t3.project("sync-settings");
  await browser.setViewport({ width: 1280, height: 800 });
  const pages = ["general", "appearance", "providers", "tools", "source-control", "usage"];
  for (const page of pages) {
    await t3.open(`/settings/${page}`);
    await settle(1500);
    await app.screenshot(`settings-${page}-light`);
    console.log(
      `settings ${page} leaks`,
      JSON.stringify(brandLeaks(await browser.evaluate(() => document.body.innerText))),
    );
  }
  await browser.emulateMedia({ colorScheme: "dark" });
  await t3.open("/settings/general");
  await settle(1000);
  await app.screenshot("settings-general-dark");
  await browser.setViewport({ width: 390, height: 844 });
  await t3.open("/settings/general");
  await settle(1000);
  await app.screenshot("settings-general-390-dark");

  await browser.setViewport({ width: 1280, height: 800 });
  await t3.open("/usage");
  await settle(1500);
  await app.screenshot("usage-dark");
  console.log("usage leaks", JSON.stringify(brandLeaks(await browser.evaluate(() => document.body.innerText))));
});

test("zz-sync French keeps One's translated copy", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("sync-french");
  const thread = await t3.thread({ project, title: "Fil", messages: ["Bonjour"] });
  await browser.setViewport({ width: 1280, height: 800 });
  await t3.open("/settings/general");
  await screen.getByLabel("Language", { exact: true }).tap();
  await screen.getByText("Français", { exact: true }).tap();
  await screen.getByLabel("Langue", { exact: true }).waitFor();
  await app.screenshot("french-settings-general");
  await t3.open(thread);
  await screen.getByText("Bonjour").first().waitFor();
  await app.screenshot("french-thread");
  await browser.keyboard.press("ControlOrMeta+k");
  await settle(1000);
  await app.screenshot("french-palette");
  await browser.keyboard.press("Escape");
  await t3.open("/");
  await settle(1500);
  await app.screenshot("french-home");
});
