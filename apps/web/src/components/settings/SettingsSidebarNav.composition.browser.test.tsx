import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { AppRouteModal } from "../AppRouteModal";
import { SidebarProvider } from "../ui/sidebar";
import {
  SettingsSearchEmptyState,
  SettingsSearchProvider,
  useClearNoMatchSearchOnEscape,
  useSettingsSearchHasNoResults,
} from "./SettingsSearchContext";
import { SettingsBreadcrumb } from "./SettingsBreadcrumb";
import { SettingsSidebarNav } from "./SettingsSidebarNav";
import {
  settingsNavGroups,
  SETTINGS_SECTION_LABELS,
  type SettingsSearchItem,
} from "./settingsSearch";

const THEME_ITEM: SettingsSearchItem = { id: "theme", title: "Theme", to: "/settings/appearance" };
const settingsSearch = vi.hoisted((): { items: ReadonlyArray<SettingsSearchItem> } => ({
  items: [],
}));

function setup(items: ReadonlyArray<SettingsSearchItem> = [THEME_ITEM]) {
  settingsSearch.items = items;
}

vi.mock("./useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => settingsSearch.items,
  useHasSecretProvidersEnvironment: () => false,
  useHasMcpGatewayEnvironment: () => false,
}));
vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));

it("ignores composing keys in the search", async () => {
  setup();
  await using screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
  const search = page.getByRole("combobox", { name: "Search settings" });
  await search.fill("theme");
  await expect.element(page.getByRole("option", { name: /Theme/ })).toBeVisible();

  for (const composition of [
    { key: "Enter", isComposing: true, keyCode: 13 },
    { key: "Enter", isComposing: false, keyCode: 229 },
    { key: "Escape", isComposing: true, keyCode: 27 },
    { key: "Escape", isComposing: false, keyCode: 229 },
    { key: "ArrowDown", isComposing: true, keyCode: 40 },
    { key: "ArrowUp", isComposing: true, keyCode: 38 },
  ]) {
    const event = new KeyboardEvent("keydown", { ...composition, bubbles: true, cancelable: true });
    await act(() => search.element().dispatchEvent(event));
    expect(event.defaultPrevented, JSON.stringify(composition)).toBe(false);
    expect(screen.router?.state.location.pathname).toBe("/settings/general");
    await expect.element(search).toHaveValue("theme");
  }

  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/settings/appearance"),
  );
});

function renderNav() {
  return render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
}

function SettingsPaneStandIn() {
  const hasNoResults = useSettingsSearchHasNoResults();
  return hasNoResults ? <SettingsSearchEmptyState /> : <p>Settings page</p>;
}

it("replaces the page with an empty state naming the query until the search is cleared", async () => {
  await using _screen = await render(
    <SettingsSearchProvider>
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>
      <SettingsPaneStandIn />
    </SettingsSearchProvider>,
    { router: "/settings/general" },
  );
  const search = page.getByRole("combobox", { name: "Search settings" });
  await expect.element(page.getByText("Settings page")).toBeVisible();

  await search.fill("zzzxx");
  await expect.element(page.getByText("No settings match “zzzxx”")).toBeVisible();
  expect(page.getByText("Settings page").query()).toBeNull();

  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect.element(page.getByText("Settings page")).toBeVisible();
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
});

it("drops a search with no matches when another settings page opens, so that page is usable", async () => {
  await using screen = await render(
    <SettingsSearchProvider>
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>
      <SettingsPaneStandIn />
    </SettingsSearchProvider>,
    { router: "/settings/general" },
  );
  const search = page.getByRole("combobox", { name: "Search settings" });

  await search.fill("zzzxx");
  await expect.element(page.getByText("No settings match “zzzxx”")).toBeVisible();

  await act(() => screen.router?.navigate({ to: "/settings/appearance" }));
  await expect.element(page.getByText("Settings page")).toBeVisible();
  await expect.element(search).toHaveValue("");
});

it("drops a search with no matches when only the URL search parameters change, without a render warning", async () => {
  await using screen = await render(
    <SettingsSearchProvider>
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>
      <SettingsPaneStandIn />
    </SettingsSearchProvider>,
    { router: "/settings/general?project=a" },
  );
  using errors = vi.spyOn(console, "error");
  const search = page.getByRole("combobox", { name: "Search settings" });

  await search.fill("zzzxx");
  await expect.element(page.getByText("No settings match “zzzxx”")).toBeVisible();

  await act(() =>
    screen.router?.navigate({ to: "/settings/general", search: { project: "b" } as never }),
  );
  await expect.element(page.getByText("Settings page")).toBeVisible();
  await expect.element(search).toHaveValue("");
  expect(errors.mock.calls.map((call) => String(call[0])).join("\n")).not.toContain(
    "Cannot update a component",
  );
});

it("keeps a search that still has matches when another settings page opens", async () => {
  setup();
  await using screen = await render(
    <SettingsSearchProvider>
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>
      <SettingsPaneStandIn />
    </SettingsSearchProvider>,
    { router: "/settings/general" },
  );
  const search = page.getByRole("combobox", { name: "Search settings" });

  await search.fill("theme");
  await act(() => screen.router?.navigate({ to: "/settings/appearance" }));
  await expect.element(page.getByText("Settings page")).toBeVisible();
  await expect.element(search).toHaveValue("theme");
});

function SettingsModalStandIn() {
  const onEscape = useClearNoMatchSearchOnEscape();
  return (
    <AppRouteModal label="Settings" onEscape={onEscape}>
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>
      <SettingsPaneStandIn />
    </AppRouteModal>
  );
}

it("Esc on Clear settings search clears the search and keeps Settings open until the next Esc", async () => {
  await using _screen = await render(
    <SettingsSearchProvider>
      <SettingsModalStandIn />
    </SettingsSearchProvider>,
    { router: "/settings/general" },
  );
  const settings = page.getByRole("dialog", { name: "Settings" });
  const search = page.getByRole("combobox", { name: "Search settings" });
  const clear = page.getByRole("button", { name: "Clear settings search" });

  await search.fill("zzzxx");
  await act(() => clear.element().focus());
  await expect.element(clear).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(settings).toHaveAttribute("data-open");

  await userEvent.keyboard("{Escape}");
  await expect.element(settings).not.toBeInTheDocument();
});

it("highlights the section a detail page lives under and names it in the breadcrumb", async () => {
  await using _screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsBreadcrumb pathname="/settings/diagnostics" />
      <SettingsSidebarNav pathname="/settings/diagnostics" />
    </SidebarProvider>,
    { router: "/settings/diagnostics" },
  );

  await expect
    .element(page.getByRole("button", { name: "Maintenance" }))
    .toHaveAttribute("aria-current", "page");
  const crumbs = page
    .getByRole("navigation", { name: "Settings breadcrumb" })
    .getByRole("listitem")
    .elements()
    .filter((item) => item.getAttribute("aria-hidden") !== "true")
    .map((item) => item.textContent);
  expect(crumbs).toEqual(["Settings", "Maintenance", "Diagnostics"]);
});

it("spells the snapshots section in one case in the rail", async () => {
  await using _screen = await renderNav();
  await expect.element(page.getByRole("button", { name: "Snapshots", exact: true })).toBeVisible();
});

it("scrolls the open section into view after the first paint, not while the sheet is mounting", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  try {
    await using screen = await render(
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/maintenance" />
      </SidebarProvider>,
      { router: "/settings/maintenance" },
    );
    const scrolledHere = () =>
      scroll.mock.contexts.some((element) => screen.container.contains(element as Node));
    // Scrolling forces a layout; done in the mounting commit it would lengthen the sheet's opening.
    expect(scrolledHere()).toBe(false);
    // The scroll waits for an animation frame, which a loaded machine can delay past the default 1 s.
    await vi.waitFor(() => expect(scrolledHere()).toBe(true), { timeout: 10_000 });
  } finally {
    scroll.mockRestore();
  }
});

it("navigates from a section label in the compact search overlay and closes on blank space", async () => {
  setup();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  await page.viewport(640, 800);
  await using screen = await renderNav();
  await page.getByRole("button", { name: "Search settings" }).click();
  await expect.element(page.getByRole("combobox", { name: "Search settings" })).toHaveFocus();

  await page.getByText("Appearance").click();
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/settings/appearance"),
  );
  await expect.element(page.getByRole("button", { name: "Search settings" })).toBeVisible();

  await page.getByRole("button", { name: "Search settings" }).click();
  await page.getByRole("heading", { name: "Agents" }).click();
  await expect.element(page.getByRole("button", { name: "Search settings" })).toBeVisible();
});

it("loads a page's route as the pointer reaches its rail item, and every page once the sheet is idle", async () => {
  await using screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
  const preload = vi.spyOn(screen.router!, "preloadRoute").mockResolvedValue(undefined);
  await userEvent.hover(
    page.getByRole("button", { name: SETTINGS_SECTION_LABELS["/settings/appearance"] }),
  );
  expect(preload).toHaveBeenCalledWith({ to: "/settings/appearance" });
  // About leads to the licenses, so its rail item also warms that page.
  await userEvent.hover(
    page.getByRole("button", { name: SETTINGS_SECTION_LABELS["/settings/about"] }),
  );
  expect(preload).toHaveBeenCalledWith({ to: "/settings/open-source-licenses" });

  // Idle: each page's route is asked for, one per idle slice, with no hover at all.
  const pages = settingsNavGroups(false, false).flatMap((group) => group.paths);
  await vi.waitFor(() => {
    const asked = new Set(preload.mock.calls.map(([options]) => options.to));
    expect(pages.every((path) => asked.has(path))).toBe(true);
  });
});
