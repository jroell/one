/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const read = () =>
  new Promise<{ wide: number; brand: string[]; broken: boolean; empty: boolean }>((done) => {
    let last = "";
    let calm = 0;
    let ticks = 0;
    const timer = setInterval(() => {
      const text = document.body.innerText;
      calm = text === last ? calm + 1 : 0;
      last = text;
      if ((calm < 6 || text.trim().length < 60) && ++ticks < 250) return;
      clearInterval(timer);
      done({
        wide: document.documentElement.scrollWidth - window.innerWidth,
        brand: Array.from(text.match(/.{0,40}T3 ?Code.{0,30}/gi) ?? []),
        broken: /something went wrong|unexpected error/i.test(text),
        empty: text.trim().length < 60,
      });
    }, 100);
  });
const wait = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), ms));
const setTheme = (theme: string) => {
  localStorage.setItem("t3code:theme", theme);
  localStorage.setItem("one:opening", "off");
  return null;
};
const VIEWS = [
  { name: "light", theme: "light", width: 1280, height: 860 },
  { name: "dark", theme: "dark", width: 1280, height: 860 },
  { name: "phone", theme: "light", width: 390, height: 844 },
] as const;
const PAGES = [
  "general", "appearance", "chat", "threads", "voice", "projects", "providers", "tools", "integrations",
  "source-control", "access", "connections", "devices", "scheduled-tasks", "keybindings",
  "maintenance", "labs", "about", "diagnostics", "storage", "worktrees", "archived", "browser", "secrets", "beta",
];
for (const view of VIEWS) {
  test(`Settings pages render in ${view.name}`, WEB, async ({ t3, app, browser }) => {
    await t3.project("demo", { "README.md": "# Demo" });
    await t3.open();
    await browser.evaluate(setTheme, view.theme);
    await browser.setViewport({ width: view.width, height: view.height });
    const problems: string[] = [];
    for (const page of PAGES) {
      // Moves inside the app: a full reload per page runs the development tab out of memory.
      await browser.evaluate((to: string) => {
        history.pushState({}, "", to);
        window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
        return null;
      }, `/settings/${page}`);
      const found = await browser.evaluate(read);
      if (found.wide > 0) problems.push(`${page}: ${found.wide}px sideways`);
      for (const text of found.brand) problems.push(`${page}: brand ${text}`);
      if (found.broken) problems.push(`${page}: error text`);
      if (found.empty) problems.push(`${page}: empty`);
      await app.screenshot(`settings-${view.name}-${page}`);
    }
    const heap = await browser.evaluate(() =>
      Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1e6),
    );
    console.log(`HEAP ${view.name} ${heap} MB`);
    expect(problems.join("\n")).toBe("");
  });
}
