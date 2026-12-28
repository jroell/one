/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const theme = (value: string) => {
  localStorage.setItem("t3code:theme", value);
  localStorage.setItem("one:opening", "off");
  return null;
};

test("Settings search finds rows by One's headings", WEB, async ({ t3, app, browser, screen }) => {
  await t3.project("demo", { "README.md": "# Demo" });
  await t3.open("/settings/chat");
  await browser.evaluate(theme, "dark");
  await t3.open("/settings/chat");
  await screen.getByText("Conversation", { exact: true }).first().waitFor();
  const search = screen.getByRole("combobox", "Search settings");
  const problems: string[] = [];
  for (const [query, row] of [
    ["Resources", "Background activity"],
    ["Conversation", "Chat reading font"],
    ["Writing", "Send shortcut"],
    ["Reading aloud", "Conqueror voice"],
    ["Agents and workflows", "Workflows"],
    ["Sidebar and composer", "Group threads by project"],
  ] as const) {
    await search.fill(query);
    await browser.evaluate(() => new Promise<null>((done) => setTimeout(() => done(null), 700)));
    const text = await browser.evaluate(() => document.body.innerText);
    if (!text.toLowerCase().includes(row.toLowerCase())) problems.push(`${query} misses ${row}`);
    await app.screenshot(`search-${query.replaceAll(" ", "-")}`);
  }
  expect(problems.join("\n")).toBe("");
});

test("Back leaves an HTML preview's own pages alone", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("demo", {
    "a.html": '<!doctype html><html><body><h1>First page</h1><a href="#part">Jump</a><p id="part">Part</p></body></html>',
  });
  const one = await t3.thread({ project, title: "Thread one", messages: ["Start"] });
  const two = await t3.thread({ project, title: "Thread two", messages: ["Start"] });
  await t3.open(one);
  await screen.getByText("fixture turn complete", { exact: false }).waitFor();
  await screen.getByText("Thread two", { exact: true }).first().tap();
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Thread two");
  void two;
  await browser.keyboard.press("ControlOrMeta+p");
  await screen.getByPlaceholder("Search files…").fill("a.html");
  await screen.getByRole("option", "a.html", { exact: false }).tap();
  const frame = browser.frameLocator('iframe[title="a.html"]');
  await expect(frame.locator("body")).toContainText("First page");
  await frame.locator("a").click();
  await app.screenshot("html-preview");
  await browser.keyboard.press("Escape");
  await browser.keyboard.press("ControlOrMeta+[");
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Thread one");
  await browser.keyboard.press("ControlOrMeta+]");
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Thread two");
  await app.screenshot("after-forward");
});

for (const mode of ["light", "dark"] as const) {
  test(`Phone sidebar and right panel in ${mode}`, WEB, async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo", { "README.md": "# Demo" });
    const thread = await t3.thread({ project, title: "Phone thread", messages: ["Start"] });
    await t3.open(thread);
    await browser.evaluate(theme, mode);
    await browser.setViewport({ width: 390, height: 844 });
    await t3.open(thread);
    await screen.getByText("fixture turn complete", { exact: false }).waitFor();
    await screen.getByRole("button", "Toggle right panel").first().tap();
    await browser.evaluate(() => new Promise<null>((done) => setTimeout(() => done(null), 900)));
    await app.screenshot(`phone-panel-${mode}`);
    await browser.keyboard.press("Escape");
    await browser.evaluate(() => new Promise<null>((done) => setTimeout(() => done(null), 600)));
    await screen.getByRole("button", /sidebar/i).first().tap();
    await browser.evaluate(() => new Promise<null>((done) => setTimeout(() => done(null), 900)));
    await app.screenshot(`phone-sidebar-${mode}`);
    const layers = await browser.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-slot="sheet-viewport"],[data-slot="sheet-backdrop"]'))
        .filter((node) => node.offsetParent !== null || getComputedStyle(node).position === "fixed")
        .map((node) => `${node.dataset.slot}:${getComputedStyle(node).zIndex}`),
    );
    expect(layers).toContain("sheet-viewport:49");
  });
}

test("A model named in curly quotes becomes a chip and keeps the quotes", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("demo", { "README.md": "# Demo" });
  const thread = await t3.thread({
    project,
    title: "Curly",
    messages: ["Ask “model:devReplay/showcase” about it, then “model:devReplay/multi-turn’s” notes"],
  });
  await t3.open(thread);
  await screen.getByText("fixture turn complete", { exact: false }).waitFor();
  await app.screenshot("curly");
  expect(await browser.evaluate(() => document.body.innerText)).not.toContain("model:devReplay/showcase");
});

for (const mode of ["light", "dark"] as const) {
  test(`A long @ list scrolls with the arrow keys in ${mode}`, WEB, async ({ t3, app, browser, screen }) => {
    const files: Record<string, string> = {};
    for (let index = 0; index < 90; index += 1) files[`notes/note-${String(index).padStart(2, "0")}.md`] = "x\n";
    const project = await t3.project("demo", files);
    const thread = await t3.thread({ project, title: "Mentions", messages: ["Start"] });
    await t3.open(thread);
    await browser.evaluate(theme, mode);
    await t3.open(thread);
    await screen.getByText("fixture turn complete", { exact: false }).waitFor();
    await screen.getByRole("textbox").first().tap();
    await browser.keyboard.type("@note");
    await screen.getByRole("option").first().waitFor();
    await browser.evaluate(() => new Promise<null>((done) => setTimeout(() => done(null), 800)));
    for (let press = 0; press < 30; press += 1) await browser.keyboard.press("ArrowDown");
    await browser.evaluate(() => new Promise<null>((done) => setTimeout(() => done(null), 500)));
    await app.screenshot(`mentions-${mode}`);
    const state = await browser.evaluate(() => {
      const row = document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
      const view = row?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
      if (!row || !view) return { visible: false, size: "none" };
      const a = row.getBoundingClientRect();
      const b = view.getBoundingClientRect();
      return { visible: a.top >= b.top - 2 && a.bottom <= b.bottom + 2, size: row.getAttribute("aria-setsize") ?? "none" };
    });
    expect(state.visible).toBe(true);
    expect(Number(state.size)).toBeGreaterThan(20);
  });
}
