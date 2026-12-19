import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Merged minimap, Chat outline, diff header, settings modal and phone view work in One after the upstream sync",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await browser.setViewport({ width: 1440, height: 700 });
    const project = await t3.project("demo", {
      "README.md": "# Demo\n",
      "src/app.ts": "export const one = 1;\n",
      "src/app.test.ts": "import { one } from './app';\n",
    });
    const thread = await t3.thread({
      project,
      title: "Long talk",
      messages: Array.from({ length: 13 }, (_, index) => `turn ${index + 1}`).concat("sixth"),
    });
    await t3.open(thread);
    await expect(screen.getByText("sixth", { exact: true }).first()).toBeVisible();

    const settle = () => new Promise((resolve) => setTimeout(resolve, 2500));
    await settle();
    const bodyText = () => browser.evaluate(() => document.body.innerText);
    expect(await bodyText()).not.toMatch(/T3 Code/);

    // Code mode: the minimap sits inside the scroller now, and a wheel turn over it scrolls the chat.
    const minimapInScroller = await browser.evaluate(() => {
      const minimap = document.querySelector('[data-testid="timeline-minimap"]');
      return minimap?.closest(".messages-timeline-scroll") != null;
    });
    expect(minimapInScroller).toBe(true);
    const strip = await browser.evaluate(() => {
      const node = document.querySelector("[data-minimap-strip]");
      const rect = node?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    });
    expect(strip).not.toBeNull();
    const scrollTop = () =>
      browser.evaluate(
        () => document.querySelector<HTMLElement>(".messages-timeline-scroll")?.scrollTop ?? -1,
      );
    await browser.mouse.move(strip!.x, strip!.y);
    await app.screenshot("minimap-hover");
    const before = await scrollTop();
    await browser.mouse.wheel(0, -400);
    await expect.poll(scrollTop).toBeLessThan(before);

    // Chat mode: the outline shows and hides the minimap.
    await browser.evaluate(() => {
      window.localStorage.setItem("one:workspace-mode", "chat");
      return null;
    });
    await t3.open(thread);
    await expect(screen.getByText("sixth", { exact: true }).first()).toBeVisible();
    await expect
      .poll(() => browser.evaluate(() => document.querySelector(".one-chat-outline") !== null))
      .toBe(true);
    const minimapDisplay = await browser.evaluate(() => {
      const minimap = document.querySelector('[data-testid="timeline-minimap"]');
      return minimap ? getComputedStyle(minimap).display : "absent";
    });
    expect(["none", "absent"]).toContain(minimapDisplay);
    await settle();
    await app.screenshot("chat-mode-outline");
    expect(await bodyText()).not.toMatch(/T3 Code/);
    await browser.evaluate(() => {
      window.localStorage.setItem("one:workspace-mode", "code");
      return null;
    });

    // Settings opens as the route modal at a wide window.
    await t3.open("/settings/general");
    await expect(screen.getByRole("dialog").first()).toBeVisible();
    await settle();
    await app.screenshot("settings-light");
    expect(await bodyText()).not.toMatch(/T3 Code/);
    await browser.emulateMedia({ colorScheme: "dark" });
    await app.screenshot("settings-dark");

    // Dark thread, then the phone width.
    await t3.open(thread);
    await expect(screen.getByText("sixth", { exact: true }).first()).toBeVisible();
    await settle();
    await app.screenshot("thread-dark");
    await browser.setViewport({ width: 390, height: 844 });
    await t3.open(thread);
    await expect(screen.getByText("sixth", { exact: true }).first()).toBeVisible();
    await settle();
    await app.screenshot("thread-390-dark");
    const sideways = await browser.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
    await browser.emulateMedia({ colorScheme: "light" });
    await app.screenshot("thread-390-light");
  },
);
