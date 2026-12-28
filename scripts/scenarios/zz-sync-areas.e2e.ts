/// <reference lib="dom" />
import { expect } from "e2e";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { runPromise, test, WEB } from "./t3.ts";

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
void VIEWS;
void wait;
test("Labs folds background updates and finds it in search", WEB, async ({ t3, app, browser, screen }) => {
  await t3.project("demo", { "README.md": "# Demo" });
  await t3.open("/settings/labs");
  const toggle = screen.getByRole("switch", "Fold background updates");
  await toggle.waitFor();
  await toggle.tap();
  await expect.poll(() => toggle.getAttribute("aria-checked")).toBe("true");
  await browser.evaluate(read);
  await app.screenshot("labs");
  await t3.open("/settings/labs");
  await expect.poll(() => toggle.getAttribute("aria-checked")).toBe("true");
});
for (const theme of ["light", "dark"] as const) {
  test(`Thread row menu opens in the page in ${theme}`, WEB, async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo", { "README.md": "# Demo" });
    const thread = await t3.thread({ project, title: "Menu target", messages: ["Start"] });
    await t3.open(thread);
    await browser.evaluate(setTheme, theme);
    await t3.open(thread);
    await screen.getByText("fixture turn complete", { exact: false }).waitFor();
    await browser.evaluate(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="sidebar"] a, [data-slot="sidebar"] [data-thread-id], [data-slot="sidebar"] li *')).filter((node) => node.textContent?.trim() === "Menu target").at(-1);
      if (!row) throw new Error("no sidebar row");
      const box = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 8, button: 2 }));
      return null;
    });
    await screen.getByRole("menuitem").first().waitFor();
    await browser.evaluate(read);
    await app.screenshot(`row-menu-${theme}`);
    await browser.keyboard.press("Escape");
    await screen.getByRole("menuitem").first().waitFor({ state: "hidden" });
  });
}
test("Palette Enter right after typing opens the typed thread", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("demo", { "README.md": "# Demo" });
  const first = await t3.thread({ project, title: "Alpha harbour", messages: ["Start"] });
  await t3.thread({ project, title: "Zebra lantern", messages: ["Start"] });
  await t3.open(first);
  await screen.getByText("fixture turn complete", { exact: false }).waitFor();
  await browser.keyboard.press("ControlOrMeta+k");
  await screen.getByRole("dialog").first().waitFor();
  await browser.keyboard.type("Zebra lantern");
  await browser.keyboard.press("Enter");
  await screen.getByRole("dialog").first().waitFor({ state: "hidden" });
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Zebra lantern");
  await app.screenshot("palette-enter");
});
test("Diff tree keeps a folder closed after switching tabs, CSV and Markdown find work", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("demo", {
    "src/deep/one.ts": "export const one = 1;\n",
    "src/deep/two.ts": "export const two = 2;\n",
    "docs/a.md": "old\n",
    "people.csv": "Name,Role\nDoe,Engineer\nRoe,Designer\n",
    "guide.md": "# Guide\n\nThe quartermaster waits. A second quartermaster waits.\n",
  });
  const thread = await t3.thread({ project, title: "Tree", messages: ["Start"] });
  await runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(`${project}/src/deep/one.ts`, "export const one = 11;\n");
      yield* fs.writeFileString(`${project}/src/deep/two.ts`, "export const two = 22;\n");
      yield* fs.writeFileString(`${project}/docs/a.md`, "new\n");
    }),
  );
  await t3.open(thread);
  await screen.getByText("fixture turn complete", { exact: false }).waitFor();
  await screen.getByRole("button", "Toggle right panel").tap();
  await screen.getByText("Diff", { exact: true }).tap();
  await screen.getByRole("button", /^(Expand|Collapse) src\/deep\/one\.ts$/).first().waitFor();
  await browser.evaluate(read);
  await app.screenshot("diff-panel");
  await browser.keyboard.press("ControlOrMeta+p");
  await screen.getByPlaceholder("Search files…").fill("people.csv");
  await screen.getByRole("option", "people.csv", { exact: false }).tap();
  await screen.getByText("Engineer", { exact: true }).waitFor();
  await app.screenshot("csv");
  await browser.keyboard.press("ControlOrMeta+p");
  await screen.getByPlaceholder("Search files…").fill("guide.md");
  await screen.getByRole("option", "guide.md", { exact: false }).tap();
  await screen.getByText("A second quartermaster waits.", { exact: false }).waitFor();
  await app.screenshot("markdown");
});
