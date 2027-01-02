/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const pause = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), ms));
const look = (theme: string) => {
  localStorage.setItem("t3code:theme", theme);
  localStorage.setItem("one:opening", "off");
  return null;
};
const brand = () => (document.body.innerText.match(/.{0,30}T3 (Code|Captain).{0,30}/g) ?? []).join("|");
const VIEWS = [
  { name: "light", theme: "light", width: 1280, height: 860 },
  { name: "dark", theme: "dark", width: 1280, height: 860 },
  { name: "phone", theme: "light", width: 390, height: 844 },
] as const;

test("Labs shows the fold switch at once and Captains only after its search phrase", WEB, async ({ t3, app, browser, screen }) => {
  await t3.project("demo", { "README.md": "# Demo" });
  await t3.open("/settings/labs");
  await browser.evaluate(look, "dark");
  await t3.open("/settings/labs");
  await screen.getByRole("switch", "Fold background updates").waitFor();
  expect(await browser.evaluate(() => document.querySelectorAll('[role="switch"][aria-label="Captains"]').length)).toBe(0);
  await app.screenshot("labs-before");
  await screen.getByRole("combobox", "Search settings").fill("i love slop");
  await screen.getByRole("switch", "Captains").waitFor();
  await browser.evaluate(pause, 1500);
  const seen = await browser.evaluate(() => {
    const box = document.querySelector('[role="switch"][aria-label="Captains"]')!.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });
  await app.screenshot("labs-search");
  expect(seen).toBe(true);
  await app.screenshot("labs-after");
  expect(await browser.evaluate(brand)).toBe("");
});

for (const view of VIEWS) {
  test(`A captain is made from the palette and shown in ${view.name}`, WEB, async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo", { "README.md": "# Demo" });
    const lead = await t3.thread({ project, title: "Lead harbour", messages: ["Start"] });
    const worker = await t3.thread({ project, title: "Worker lantern", messages: ["Start"] });
    await t3.open("/settings/labs", { hiddenSettingsUnlocked: true });
    await browser.evaluate(look, view.theme);
    await t3.open("/settings/labs", { hiddenSettingsUnlocked: true });
    const toggle = screen.getByRole("switch", "Captains");
    await toggle.waitFor();
    if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.tap();
    await expect.poll(() => toggle.getAttribute("aria-checked")).toBe("true");
    await browser.setViewport({ width: view.width, height: view.height });
    await t3.open(lead);
    await screen.getByText("fixture turn complete", { exact: false }).first().waitFor();
    const command = async (words: string, row: string) => {
      await browser.keyboard.press("ControlOrMeta+k");
      await screen.getByRole("dialog", "Command palette").waitFor();
      await browser.evaluate(pause, 300);
      await browser.keyboard.type(words);
      await screen.getByRole("option", row, { exact: false }).first().waitFor();
      await browser.evaluate(pause, 400);
      await app.screenshot(`palette-${row.replaceAll(" ", "-").toLowerCase()}-${view.name}`);
      await screen.getByRole("option", row, { exact: false }).first().tap();
      await browser.evaluate(pause, 1500);
      await app.screenshot(`after-${row.replaceAll(" ", "-").toLowerCase()}-${view.name}`);
    };
    await command(">make captain", "Make captain");
    await t3.open(worker);
    await screen.getByText("fixture turn complete", { exact: false }).first().waitFor();
    await command(">captain", "Lead harbour");
    await t3.open(lead);
    await browser.evaluate(pause, 1500);
    await app.screenshot(`captain-${view.name}`);
    expect(await browser.evaluate(brand)).toBe("");
    expect(await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await command(">captain", "Stop being captain");
  });
}
