import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

// oxlint-disable effecttsgo/global-timers -- throwaway sync scenario waits for animations before screenshots

const SETTINGS = ["chat", "voice", "keybindings", "archived", "projects", "providers"] as const;

async function pageFacts(browser: {
  evaluate: <R>(fn: () => R) => Promise<R>;
}): Promise<{ t3Code: boolean; sideways: boolean }> {
  return browser.evaluate(() => ({
    t3Code: /t3 ?code/i.test(document.body.innerText),
    sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  }));
}

for (const scheme of ["light", "dark"] as const) {
  for (const width of [1280, 390] as const) {
    test(`sync look: showcase turn and settings, ${scheme} ${width}px`, WEB, async ({
      t3,
      app,
      browser,
      screen,
    }) => {
      await browser.emulateMedia({ colorScheme: scheme });
      await browser.setViewport({ width, height: 860 });
      const project = await t3.project("demo", { "src/foo.ts": "export {};\n" });
      const thread = await t3.thread({
        project,
        title: "Showcase turn",
        messages: ["Show me around"],
        model: "showcase",
      });
      await t3.open(thread);
      await screen.getByText("A clamp helper, added and tested").waitFor({ timeout: 60_000 });
      await new Promise((resolve) => setTimeout(resolve, 6000));
      await app.screenshot(`thread-${scheme}-${width}`);
      const during = await pageFacts(browser);
      expect(during.t3Code).toBe(false);
      expect(during.sideways).toBe(false);

      for (const page of SETTINGS) {
        await t3.open(`/settings/${page}`);
        await browser.locator("main").first().waitFor();
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await app.screenshot(`settings-${page}-${scheme}-${width}`);
        const facts = await pageFacts(browser);
        expect(facts.t3Code, `${page} shows T3 Code`).toBe(false);
        expect(facts.sideways, `${page} scrolls sideways`).toBe(false);
      }
    });
  }
}

test("sync look: usage dialog opens and closes by shortcut", WEB, async ({
  t3,
  app,
  browser,
  screen,
}) => {
  await browser.setViewport({ width: 1280, height: 860 });
  const project = await t3.project("demo");
  const thread = await t3.thread({ project, title: "Usage check", messages: ["Hi"] });
  await t3.open(thread);
  await screen.getByText("Usage check", { exact: false }).first().waitFor();
  await browser.keyboard.press("ControlOrMeta+u");
  const usage = screen.getByRole("dialog", "Usage");
  await usage.waitFor();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await app.screenshot("usage-dialog");
  const facts = await pageFacts(browser);
  expect(facts.t3Code).toBe(false);
  await browser.keyboard.press("ControlOrMeta+u");
  await usage.waitFor({ state: "hidden" });
});
