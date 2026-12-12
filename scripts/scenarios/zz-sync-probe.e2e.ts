/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const waitForOpeningToFinish = async (browser: {
  evaluate: <T>(fn: () => T) => Promise<T>;
}) => {
  for (let i = 0; i < 60; i++) {
    const playing = await browser.evaluate(
      () => document.documentElement.dataset.oneOpeningCover !== undefined,
    );
    if (!playing) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("One opening never finished");
};

test("zz sync probe: palette closes on Escape over a thread", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("sync-probe");
  const thread = await t3.thread({ project, title: "Probe thread", messages: ["Hello"] });
  await browser.setViewport({ width: 1280, height: 860 });
  await t3.open(thread);
  await waitForOpeningToFinish(browser);
  await screen.getByText("Probe thread").first().waitFor();
  await browser.keyboard.press("Meta+k");
  const input = browser.locator('input[placeholder^="Search commands"]');
  await input.waitFor();
  await app.screenshot("palette-open");
  await browser.keyboard.press("Escape");
  await new Promise((resolve) => setTimeout(resolve, 800));
  await app.screenshot("palette-after-escape");
  expect(await input.count()).toBe(0);
});

for (const page of ["scheduled-tasks", "keybindings", "labs", "archived", "voice", "projects"]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`zz sync probe: settings ${page} ${scheme}`, WEB, async ({ t3, app, browser }) => {
      await t3.project(`sync-probe-${page}-${scheme}`);
      await browser.setViewport({ width: 1280, height: 900 });
      await browser.emulateMedia({ colorScheme: scheme });
      await t3.open(`/settings/${page}`);
      const started = Date.now();
      let length = 0;
      while (Date.now() - started < 30_000) {
        length = await browser.evaluate(() => document.body.innerText.length);
        if (length > 50) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      console.log(`settings ${page} ${scheme}: text ${length} after ${Date.now() - started} ms`);
      await waitForOpeningToFinish(browser);
      await new Promise((resolve) => setTimeout(resolve, 800));
      await app.screenshot(`${page}-${scheme}`);
      const state = await browser.evaluate(() => ({
        oldBrand: /T3 Code/.test(document.body.innerText),
        text: document.body.innerText.length,
      }));
      expect(state.oldBrand).toBe(false);
      expect(state.text).toBeGreaterThan(50);
      if (scheme === "dark") {
        await browser.setViewport({ width: 390, height: 844 });
        await new Promise((resolve) => setTimeout(resolve, 600));
        await app.screenshot(`${page}-390-dark`);
        expect(
          await browser.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          ),
        ).toBe(false);
      }
    });
  }
}
