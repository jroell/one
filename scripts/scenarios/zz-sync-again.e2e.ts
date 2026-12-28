/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const pause = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), ms));

test("Back leaves an HTML preview's own pages alone", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("demo", {
    "a.html":
      '<!doctype html><html><body><h1>First page</h1><a href="#part">Jump</a><p id="part">Part</p></body></html>',
  });
  const one = await t3.thread({ project, title: "Thread one", messages: ["Start"] });
  await t3.thread({ project, title: "Thread two", messages: ["Start"] });
  await t3.open(one);
  await screen.getByText("fixture turn complete", { exact: false }).waitFor();
  await screen.getByText("Thread two", { exact: true }).first().tap();
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Thread two");
  await browser.keyboard.press("ControlOrMeta+p");
  await screen.getByPlaceholder("Search files…").fill("a.html");
  await screen.getByRole("option", "a.html", { exact: false }).tap();
  const frame = browser.frameLocator('iframe[title="a.html"]');
  await expect(frame.locator("body")).toContainText("First page");
  await frame.locator("a").click();
  await app.screenshot("html-preview");
  await screen.getByRole("button", "Close").first().tap();
  await browser.evaluate(pause, 600);
  await app.screenshot("closed");
  await browser.keyboard.press("ControlOrMeta+[");
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Thread one");
  await browser.keyboard.press("ControlOrMeta+]");
  await expect.poll(() => browser.evaluate(() => document.title)).toContain("Thread two");
  await app.screenshot("after-forward");
});

test("A model named in curly quotes becomes a chip", WEB, async ({ t3, app, browser, screen }) => {
  const project = await t3.project("demo", { "README.md": "# Demo" });
  const thread = await t3.thread({
    project,
    title: "Curly",
    messages: ["Ask “model:devReplay/showcase” about it, and plain model:devReplay/showcase too"],
  });
  await t3.open(thread);
  await screen.getByText("fixture turn complete", { exact: false }).waitFor();
  await browser.evaluate(pause, 4000);
  await app.screenshot("curly");
  const line = await browser.evaluate(() =>
    document.body.innerText
      .split("\n")
      .filter((text) => text.includes("about it") || text.includes("model:"))
      .join(" | "),
  );
  expect(line).not.toContain("model:devReplay/showcase");
});
