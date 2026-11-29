import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const saved = vi.hoisted(() => ({ order: [] as unknown }));
vi.mock(import("../../hooks/useSettings"), async (importOriginal) => ({
  ...(await importOriginal()),
  updateClientSettings: (async (patch: { threadDetailsOrder: unknown }) => {
    saved.order = patch.threadDetailsOrder;
  }) as never,
}));

import { render } from "../../../test/render";
import { ThreadDetailsBlocks } from "./ThreadDetailsBlocks";

const row = (name: string) => <div style={{ height: 40 }}>{name}</div>;
const blocks = { environment: row("Environment"), scripts: row("Scripts") };
const card = (open: boolean, order = ["environment", "openIn", "scripts"]) => (
  <ThreadDetailsBlocks
    order={order as never}
    density="full"
    blocks={{ ...blocks, openIn: open && row("Open") } as never}
  />
);
const lineOn = () =>
  document.querySelector<HTMLElement>("[data-thread-details-drop-line]")?.parentElement?.dataset
    .threadDetailsBlockId;

it("marks the drop past a block that empties mid-drag, and keeps the section mounted", async () => {
  await using screen = await render(card(true));
  const scripts = page.getByText("Scripts").element();
  page.getByRole("button", { name: "Move Environment and worktree" }).element().focus();
  await userEvent.keyboard(" ");
  await screen.rerender(card(false));
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(lineOn).toBe("scripts");
  await userEvent.keyboard("{ArrowLeft}");
  expect(lineOn()).toBe("scripts");
  await userEvent.keyboard(" ");
  expect(saved.order).toEqual(["openIn", "scripts", "environment"]);
  await screen.rerender(card(false, ["scripts", "environment", "openIn"]));
  expect(scripts.isConnected).toBe(true);
});

const shownUnits = () =>
  [...document.querySelectorAll<HTMLElement>("[data-thread-details-unit]")].filter(
    (unit) => getComputedStyle(unit).display !== "none",
  );
const shownIds = () =>
  shownUnits().map(
    (unit) =>
      unit.querySelector<HTMLElement>("[data-thread-details-block-id]")?.dataset
        .threadDetailsBlockId,
  );
/** Line widths above the first shown section, between each pair, and under the last. */
const dividers = () => {
  const edges = shownUnits().map((unit) => {
    const style = getComputedStyle(unit);
    return [parseFloat(style.borderTopWidth), parseFloat(style.borderBottomWidth)] as const;
  });
  return [
    edges[0]![0],
    ...edges.slice(1).map((edge, index) => edges[index]![1] + edge[0]),
    edges.at(-1)![1],
  ];
};

it("draws one divider between two shown sections and none above or below them when the first section is empty", async () => {
  await using _screen = await render(
    <ThreadDetailsBlocks
      order={["tasks", "usage", "context"] as never}
      density="full"
      blocks={{ tasks: null, usage: row("Usage"), context: row("Context") } as never}
    />,
  );
  await expect.element(page.getByText("Context")).toBeVisible();
  expect(shownIds()).toEqual(["usage", "context"]);
  expect(dividers()).toEqual([0, 1, 0]);
});

it("draws no divider above version control in a compact card, and keeps the one under it", async () => {
  const compact = (branch: boolean) => (
    <ThreadDetailsBlocks
      order={["environment", "branch", "tasks"] as never}
      density="compact"
      blocks={
        {
          environment: row("Environment"),
          branch: branch && row("Branch"),
          tasks: row("Tasks"),
        } as never
      }
    />
  );
  await using screen = await render(compact(true));
  await expect.element(page.getByText("Tasks")).toBeVisible();
  expect(shownIds()).toEqual(["environment", "branch", "tasks"]);
  expect(dividers()).toEqual([0, 0, 1, 0]);
  // With version control empty, the sections on either side of it are still divided.
  await screen.rerender(compact(false));
  await expect.poll(shownIds).toEqual(["environment", "tasks"]);
  expect(dividers()).toEqual([0, 1, 0]);
});
