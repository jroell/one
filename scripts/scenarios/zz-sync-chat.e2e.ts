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
const MD = "Look at `README.md`.\n\n| Name | Count |\n| --- | --- |\n| Apples | 3 |\n\n**Bold line.**";
for (const view of VIEWS) {
  test(`Chat, Code, palette, usage render in ${view.name}`, WEB, async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo", { "README.md": "# Demo", "src/a.ts": "export {};" });
    const thread = await t3.thread({ project, title: "Fruit table", messages: [MD], model: "showcase" });
    await t3.open(thread);
    await browser.evaluate(setTheme, view.theme);
    await browser.setViewport({ width: view.width, height: view.height });
    const problems: string[] = [];
    const look = async (label: string) => {
      const found = await browser.evaluate(read);
      if (found.wide > 0) problems.push(`${label}: ${found.wide}px sideways`);
      for (const text of found.brand) problems.push(`${label}: brand ${text}`);
      if (found.broken) problems.push(`${label}: error text`);
      if (found.empty) problems.push(`${label}: empty`);
      await app.screenshot(`chat-${view.name}-${label}`);
    };
    for (const mode of ["code", "chat"]) {
      await browser.evaluate((value: string) => {
        localStorage.setItem("one:workspace-mode", value);
        return null;
      }, mode);
      await t3.open("/");
      await look(`${mode}-draft`);
      await t3.open(thread);
      await browser.locator(".chat-markdown").first().waitFor({ timeout: 30_000 });
      await expect.poll(() => browser.evaluate(() => document.documentElement.dataset.oneMode ?? "")).toBe(mode);
      await look(`${mode}-thread`);
    }
    if (view.name !== "phone") {
      await browser.keyboard.press("ControlOrMeta+k");
      await screen.getByRole("dialog").first().waitFor();
      await look("palette");
      await browser.keyboard.press("Escape");
    }
    for (const page of ["usage", "pull-requests", "workflows"]) {
      await app.open(`/${page}`);
      await look(page);
    }
    expect(problems.join("\n")).toBe("");
  });
}
test("The opening plays once in a new window", WEB, async ({ app, t3, browser }) => {
  await t3.project("demo", { "README.md": "# Demo" });
  await t3.open();
  await browser.evaluate(() => {
    sessionStorage.removeItem("one:opening-seen");
    return null;
  });
  await app.open("/");
  await browser.evaluate(wait, 700);
  await app.screenshot("opening");
});
