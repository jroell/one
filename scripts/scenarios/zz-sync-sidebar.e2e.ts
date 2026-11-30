import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test("zz sync: sidebar cards keep One's one-line layout at 16 and 20 px, light and dark, and at 390 px", WEB, async ({ t3, app, screen, browser }) => {
  const alpha = await t3.project("alpha", { "README.md": "alpha\n" });
  const beta = await t3.project("beta", { "README.md": "beta\n" });
  await t3.thread({ project: alpha, title: "Plan the release", messages: ["Start"] });
  await t3.thread({ project: alpha, title: "Fix the flaky test", messages: ["Start"] });
  const third = await t3.thread({ project: beta, title: "Write the changelog", messages: ["Start"] });
  await t3.open(third);
  await screen.getByText("Write the changelog").first().waitFor();

  const measure = () =>
    browser.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("[style*='--sidebar-card-height']")).map((card) => ({
        rendered: Math.round(card.getBoundingClientRect().height),
        reserved: Math.round(
          Number.parseFloat(getComputedStyle(card).getPropertyValue("--sidebar-card-height")) *
            Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        ),
        reservedRaw: card.style.getPropertyValue("--sidebar-card-height"),
      })),
    );
  const at16 = await measure();
  console.log("cards@16", JSON.stringify(at16));
  expect(at16.length).toBeGreaterThanOrEqual(3);
  for (const card of at16) expect(Math.abs(card.rendered - card.reserved)).toBeLessThanOrEqual(1);
  await app.screenshot("cards-16-light");

  await browser.evaluate(() => {
    document.documentElement.style.fontSize = "20px";
    return null;
  });
  const at20 = await measure();
  console.log("cards@20", JSON.stringify(at20));
  for (const card of at20) expect(Math.abs(card.rendered - card.reserved)).toBeLessThanOrEqual(1);
  await app.screenshot("cards-20-light");
  await browser.evaluate(() => {
    document.documentElement.style.fontSize = "";
    return null;
  });

  await browser.emulateMedia({ colorScheme: "dark" });
  await app.screenshot("cards-dark");
  await expect(screen.getByText("T3 Code", { exact: false })).toHaveCount(0);
  await browser.setViewport({ width: 390, height: 844 });
  await app.screenshot("thread-390-dark");
  const overflow = await browser.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
