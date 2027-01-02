import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { openCommandPalette } from "../commandPaletteBus";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { setShortcutsDialogOpen, useShortcutsDialogStore } from "./shortcuts/shortcutsDialogStore";
import { useCommandPaletteStore } from "../commandPaletteStore";
import { LAST_USED_PROJECT_STORAGE_KEY } from "../hooks/useHandleNewThread";
import { removeLocalStorageItem } from "../hooks/useLocalStorage";
import { makeThreadFixture } from "../test-fixtures";
import type { Project, Thread } from "../types";
import { registerCommandHandlers } from "../shortcuts/commandRegistry";
import type { ThreadRouteTarget } from "../threadRoutes";
import { CommandPalette } from "./CommandPaletteHost";
import { filterCommandPaletteGroups } from "./CommandPalette.logic";

const entities = vi.hoisted(() => ({
  projects: [] as ReadonlyArray<Project>,
  threads: [] as ReadonlyArray<Thread>,
  activeThread: undefined as Thread | undefined,
  routeTarget: null as ThreadRouteTarget | null,
  useRealNewThread: false,
  handleNewThread: vi.fn(async () => undefined),
  preloadThreadPullRequestsPanel: vi.fn(),
}));
vi.mock("./CommandPalette.logic", { spy: true });
vi.mock("./chat/rightPanelSurfacePreload", async (original) => ({
  ...(await original<typeof import("./chat/rightPanelSurfacePreload")>()),
  preloadThreadPullRequestsPanel: entities.preloadThreadPullRequestsPanel,
}));
vi.mock("../state/server", async (original) => {
  const actual = await original<typeof import("../state/server")>();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const { THREAD_JUMP_KEYBINDING_COMMANDS } = await import("@t3tools/contracts/keybindings");
  // The default jump bindings are desktop-only; these hold in the browser too.
  const jumpBindings = compileResolvedKeybindingsConfig([
    ...THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({
      key: `mod+${index + 1}`,
      command,
    })),
    { key: "mod+alt+9", command: "terminal.toggle" },
    { key: "mod+d", command: "diff.toggle", when: "!terminalFocus" },
    { key: "mod+d", command: "composer.mode", when: "editableFocus" },
    { key: "mod+shift+m", command: "modelPicker.toggle", when: "!terminalFocus" },
    { key: "mod+shift+p", command: "thread.pin", when: "!terminalFocus" },
    { key: "mod+shift+s", command: "thread.settle", when: "!terminalFocus" },
    { key: "mod+s", command: "composer.stash", when: "!terminalFocus" },
    { key: "mod+/", command: "shortcuts.show", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(jumpBindings) };
});
vi.mock("../hooks/useHandleNewThread", async (original) => {
  const actual = await original<typeof import("../hooks/useHandleNewThread")>();
  return {
    ...actual,
    useHandleNewThread: () => {
      const result = actual.useHandleNewThread();
      return {
        ...result,
        activeThread: entities.activeThread,
        handleNewThread: entities.useRealNewThread
          ? result.handleNewThread
          : entities.handleNewThread,
      };
    },
  };
});
vi.mock("../hooks/useThreadRouteTarget", () => ({
  useThreadRouteTarget: () => entities.routeTarget,
  useThreadRouteRef: () => null,
}));
vi.mock("../state/session", async (original) => ({
  ...(await original<typeof import("../state/session")>()),
  readEnvironmentScope: () => true,
}));
vi.mock("../state/entities", async (original) => ({
  ...(await original<typeof import("../state/entities")>()),
  readEnvironmentServerConfigLoaded: () => true,
  useProjects: () => entities.projects,
  usePaletteThreadShells: () => entities.threads,
  readVisibleThreadShells: () => entities.threads,
  useServerConfigs: () =>
    new Map([[EnvironmentId.make("local"), { environment: { capabilities: {} }, settings: {} }]]),
}));

function setup(state: Partial<typeof entities> = {}) {
  // Earlier browser test files share this origin's localStorage; a remembered project
  // that is not listed here hides the default "New thread in <project>" row.
  removeLocalStorageItem(LAST_USED_PROJECT_STORAGE_KEY);
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  entities.projects = state.projects ?? [];
  entities.threads = state.threads ?? [];
  entities.activeThread = state.activeThread;
  entities.routeTarget = state.routeTarget ?? null;
  entities.useRealNewThread = state.useRealNewThread ?? false;
  entities.handleNewThread.mockClear();
  entities.preloadThreadPullRequestsPanel.mockClear();
}

function setupThreadWithLinkedPullRequest() {
  const thread = makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    pullRequests: [
      {
        host: "github.com",
        repository: "acme/app",
        number: 1,
        url: "https://github.com/acme/app/pull/1",
        source: "manual",
        linkedAt: "2026-03-01T00:00:00.000Z",
        snapshot: null,
        stack: null,
      },
    ],
  });
  setup({ threads: [thread], activeThread: thread });
}

function makeProject(title: string): Project {
  return {
    id: ProjectId.make(title),
    environmentId: EnvironmentId.make("local"),
    title,
    workspaceRoot: `/work/${title}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    scripts: [],
  };
}

/** Newest first, so `alpha N` is the Nth search result. */
function makeSearchableThreads(count: number) {
  return Array.from({ length: count }, (_, index) =>
    makeThreadFixture({
      id: ThreadId.make(`alpha-${index}`),
      environmentId: EnvironmentId.make("local"),
      title: `alpha ${index}`,
      updatedAt: new Date(Date.UTC(2026, 2, 1, 0, count - index)).toISOString(),
    }),
  );
}

describe("CommandPalette open intents", () => {
  it("opens a new draft in the current project from an empty command palette search", async () => {
    const project = makeProject("Acme no matches");
    setup({
      useRealNewThread: true,
      projects: [project],
      activeThread: makeThreadFixture({
        projectId: project.id,
        environmentId: project.environmentId,
      }),
    });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "zzz999nomatchzzz" });
    await page.getByRole("option", { name: "New thread in Acme no matches" }).click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toMatch(/^\/draft\/[^/]+$/),
    );
    const draftId = DraftId.make(screen.router!.state.location.pathname.slice("/draft/".length));
    const drafts = useComposerDraftStore.getState();
    using _draft = { [Symbol.dispose]: () => drafts.clearDraftThread(draftId) };
    expect(drafts.getDraftSession(draftId)).toMatchObject({
      environmentId: project.environmentId,
      projectId: project.id,
    });
  });

  it("opens a searched project's latest listed thread, not a newer subagent, delegated task, or parked thread", async () => {
    const environmentId = EnvironmentId.make("local");
    const projectId = ProjectId.make("acme");
    const parentId = ThreadId.make("parent");
    const delegatedId = ThreadId.make("delegated");
    setup({
      projects: [
        {
          id: projectId,
          environmentId,
          title: "Acme",
          workspaceRoot: "/work/acme",
          repositoryIdentity: null,
          defaultModelSelection: null,
          createdAt: "2026-03-01T00:00:00.000Z",
          updatedAt: "2026-03-01T00:00:00.000Z",
          scripts: [],
        },
      ],
      threads: [
        makeThreadFixture({
          id: parentId,
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-02T00:00:00.000Z",
        }),
        makeThreadFixture({
          id: ThreadId.make("subagent"),
          environmentId,
          projectId,
          updatedAt: "2026-03-03T00:00:00.000Z",
          lineage: {
            rootThreadId: parentId,
            parentThreadId: parentId,
            relationshipToParent: "subagent",
          },
        }),
        makeThreadFixture({
          id: delegatedId,
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-04T00:00:00.000Z",
          delegatedFrom: {
            environmentId,
            threadId: parentId,
            title: "Parent",
          },
        }),
        makeThreadFixture({
          id: ThreadId.make("settled"),
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-05T00:00:00.000Z",
          settledOverride: "settled",
        }),
        makeThreadFixture({
          id: ThreadId.make("snoozed"),
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-06T00:00:00.000Z",
          snoozedUntil: "2999-01-01T00:00:00.000Z",
        }),
      ],
    });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Acme" });
    await page.getByRole("option", { name: /Acme/ }).first().click();

    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/local/parent"));
  });

  it("numbers filtered New thread in... rows from 1 and jumps to them", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup({ projects: [makeProject("server"), makeProject("lima")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ open: "new-thread-in" });
    await userEvent.fill(page.getByPlaceholder("Search..."), "li");
    await expect.element(page.getByRole("option", { name: /server/ })).not.toBeInTheDocument();
    await expect.element(page.getByRole("option", { name: /lima/ })).toMatchTextContent("Ctrl1");
    await userEvent.keyboard("{Control>}1{/Control}");

    await vi.waitFor(() =>
      expect(entities.handleNewThread).toHaveBeenCalledWith({
        environmentId: EnvironmentId.make("local"),
        projectId: ProjectId.make("lima"),
      }),
    );
  });

  it("lets Shift+Home and Shift+End select text in the search input", async () => {
    setup({ projects: [makeProject("server"), makeProject("lima")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "lima" });
    const input = page.getByRole("combobox");
    await expect.element(input).toHaveValue("lima");
    await expect.element(page.getByRole("option", { name: /lima/ }).first()).toBeVisible();
    const element = input.element() as HTMLInputElement;
    element.setSelectionRange(4, 4);

    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    expect([element.selectionStart, element.selectionEnd]).toEqual([0, 4]);

    element.setSelectionRange(0, 0);
    await userEvent.keyboard("{Shift>}{End}{/Shift}");
    expect([element.selectionStart, element.selectionEnd]).toEqual([0, 4]);
  });

  it("shows the environment label on scratch threads without a project", async () => {
    const environmentId = EnvironmentId.make("remote");
    setup({
      projects: [],
      threads: [
        makeThreadFixture({
          id: ThreadId.make("scratch-thread"),
          environmentId,
          projectId: ProjectId.make("missing-scratch-project"),
          title: "Scratchpad investigation",
          branch: null,
        }),
      ],
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Scratchpad" });

    const option = page.getByRole("option", { name: /Scratchpad investigation/ });
    await expect.element(option).toBeVisible();
    await expect.element(option.getByText("Remote")).toBeVisible();
  });

  it("preloads the linked items panel when hover after typing highlights its row", async () => {
    setupThreadWithLinkedPullRequest();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({});
    await userEvent.fill(page.getByRole("combobox"), "linked");
    const option = page.getByRole("option", { name: /Show linked items/ });
    await option.hover();

    await expect.element(option).toHaveAttribute("data-highlighted");
    expect(entities.preloadThreadPullRequestsPanel).toHaveBeenCalled();
  });

  it("highlights the first row after typing, and one ArrowDown reaches and preloads the second", async () => {
    setupThreadWithLinkedPullRequest();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({});
    await userEvent.fill(page.getByRole("combobox"), "stack");
    const rows = page.getByRole("option");
    await expect.element(rows.nth(1)).toMatchTextContent("Show linked items");
    await expect.element(rows.first()).toHaveAttribute("data-active");
    expect(entities.preloadThreadPullRequestsPanel).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowDown}");

    await expect.element(rows.nth(1)).toHaveAttribute("data-active");
    await expect.element(rows.first()).not.toHaveAttribute("data-active");
    expect(entities.preloadThreadPullRequestsPanel).toHaveBeenCalled();
  });

  it("moves the highlight without filtering again, and Enter opens the row it reached", async () => {
    setup({ threads: makeSearchableThreads(20) });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);

    // Typing would leave a debounced message search to land among the moves.
    openCommandPalette({ query: "alpha" });
    const rows = page.getByRole("option", { name: /alpha/ });
    // The first move also records that the user reached the results.
    await rows.nth(1).hover();
    await expect.element(rows.nth(1)).toHaveAttribute("data-active");

    const filterPasses = vi.mocked(filterCommandPaletteGroups);
    filterPasses.mockClear();
    await rows.nth(2).hover();
    await expect.element(rows.nth(2)).toHaveAttribute("data-active");
    await userEvent.keyboard("{ArrowDown>15/}");

    const active = page.getByRole("option", { name: /alpha 17/ });
    await expect.element(active).toHaveAttribute("data-active");
    await expect.element(active).toBeInViewport();
    expect(document.querySelectorAll('[role="option"][data-active]')).toHaveLength(1);
    expect(filterPasses.mock.calls.length, "redundant palette filter passes").toBe(0);

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/local/alpha-17"));
  });

  it.each([
    { name: "opens the typed thread", text: "alpha 7", opens: "/local/alpha-7" },
    {
      name: "keeps a mouse choice that still matches",
      settled: "alpha",
      text: "alpha 1",
      hover: /alpha 12/,
      opens: "/local/alpha-12",
    },
  ])("Enter before the rows follow the text $name", async (row) => {
    const { settled = "", text, hover, opens } = row;
    setup({ projects: [makeProject("server")], threads: makeSearchableThreads(20) });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ query: settled });
    const oldRow = page.getByRole("option", { name: hover ?? /New thread in server/ });
    await expect.element(oldRow).toBeVisible();
    const oldRowElement = oldRow.element();

    // One task: the browser gets no chance to render the deferred rows between the events.
    const input = page.getByRole("combobox").element() as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setValue.call(input, text);
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    if (hover) oldRowElement.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );

    await expect.element(oldRow).not.toBeInTheDocument();
    expect(entities.handleNewThread).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe(opens));
  });

  it.each([
    ["MacIntel", "Meta"],
    ["Linux x86_64", "Control"],
  ])(
    "%s copy prefers selected search text over the highlighted thread",
    async (platform, modifier) => {
      using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
      // Its linked PR must not replace the thread the user picked.
      setupThreadWithLinkedPullRequest();
      const others = makeSearchableThreads(2);
      const picked = { ...entities.threads[0]!, title: "alpha linked" };
      entities.threads = [...others, picked];
      entities.activeThread = others[0];
      using write = vi.spyOn(navigator.clipboard, "write").mockResolvedValue();
      await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

      openCommandPalette({ query: "alpha" });
      const linked = page.getByRole("option", { name: /alpha linked/ });
      await linked.hover();
      await expect.element(linked).toHaveAttribute("data-active");
      await expect.element(page.getByText("Copy thread", { exact: true })).toBeVisible();
      const input = page.getByRole("combobox").element() as HTMLInputElement;

      input.setSelectionRange(1, 1);
      await userEvent.keyboard("{Shift>}{ArrowRight>3/}{/Shift}");
      await expect.element(page.getByText("Copy thread", { exact: true })).not.toBeInTheDocument();
      const copy = new KeyboardEvent("keydown", {
        key: "c",
        metaKey: modifier === "Meta",
        ctrlKey: modifier === "Control",
        bubbles: true,
        cancelable: true,
      });
      expect(input.dispatchEvent(copy)).toBe(true);
      expect(window.getSelection()?.toString()).toBe("lph");
      expect(write).not.toHaveBeenCalled();
      expect(useCommandPaletteStore.getState().open).toBe(true);

      await userEvent.keyboard("{ArrowRight}");
      await expect.element(page.getByText("Copy thread", { exact: true })).toBeVisible();
      await userEvent.keyboard(`{${modifier}>}c{/${modifier}}`);
      await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
      const copied = await write.mock.calls[0]![0][0]!.getType("text/plain");
      expect(await copied.text()).toContain(`/local/${picked.id}`);
      expect(useCommandPaletteStore.getState().open).toBe(false);
    },
  );
});

describe("CommandPalette commands", () => {
  function openThread() {
    const thread = makeThreadFixture({
      environmentId: EnvironmentId.make("local"),
      id: ThreadId.make("open-thread"),
    });
    return {
      activeThread: thread,
      routeTarget: {
        kind: "server",
        threadRef: { environmentId: thread.environmentId, threadId: thread.id },
      } satisfies ThreadRouteTarget,
    };
  }
  const searchInput = () => page.getByPlaceholder("Search commands, projects, and threads...");

  it("finds the panel, thread and branch commands by name, with their live keys", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup(openThread());
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    using _handlers = new DisposableStack();
    _handlers.defer(
      registerCommandHandlers({
        "terminal.toggle": { run: vi.fn() },
        "diff.toggle": { run: vi.fn() },
        "modelPicker.toggle": { run: vi.fn() },
      }),
    );
    openCommandPalette({});

    for (const [query, title, keys] of [
      // Each key sits in its own keycap so the text has no "+".
      ["diff", "Toggle diff panel", "CtrlD"],
      ["term", "Toggle terminal", "CtrlAlt9"],
      ["model", "Open model picker", "CtrlShiftM"],
      ["pin", "Pin thread", "CtrlShiftP"],
      ["settle", "Settle thread", "CtrlShiftS"],
      ["snooze", "Snooze$", null],
    ] as const) {
      await userEvent.fill(searchInput(), query);
      const row = page.getByRole("option", { name: new RegExp(`^${title}`) });
      await expect.element(row).toBeVisible();
      if (keys !== null) await expect.element(row).toMatchTextContent(keys);
    }
  });

  it("hides thread commands where no thread is open", async () => {
    setup();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({});

    await userEvent.fill(searchInput(), "diff");
    await expect
      .element(page.getByRole("option", { name: /Toggle diff panel/ }))
      .not.toBeInTheDocument();
    await userEvent.fill(searchInput(), "pin thread");
    await expect.element(page.getByRole("option", { name: /^Pin thread/ })).not.toBeInTheDocument();
  });

  it("runs a keybinding result's command on Enter", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup(openThread());
    const stash = vi.fn();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    using _handlers = new DisposableStack();
    _handlers.defer(registerCommandHandlers({ "composer.stash": { run: stash } }));
    openCommandPalette({ query: "Composer: stash" });

    const row = page.getByRole("option", { name: /^Composer: stash/ });
    await expect.element(row).toMatchTextContent("Runs this command");
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(stash).toHaveBeenCalledOnce());
  });

  it("runs Toggle diff panel by id when its key means another command with the composer focused", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup(openThread());
    const stateWhenRun: string[] = [];
    const toggleDiff = vi.fn(() => {
      stateWhenRun.push(
        `${document.querySelector("[data-command-palette]") ? "palette on screen" : "palette gone"}, focus in ${document.activeElement?.getAttribute("aria-label")}`,
      );
    });
    const composerMode = vi.fn();
    await using _screen = await render(
      <CommandPalette>
        <textarea aria-label="Message" />
      </CommandPalette>,
    );
    using _handlers = new DisposableStack();
    _handlers.defer(
      registerCommandHandlers({
        "diff.toggle": { run: toggleDiff },
        "composer.mode": { run: composerMode },
      }),
    );
    await page.getByRole("textbox", { name: "Message" }).click();
    openCommandPalette({});
    await userEvent.fill(searchInput(), "diff");
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(toggleDiff).toHaveBeenCalledOnce());
    expect(composerMode).not.toHaveBeenCalled();
    await expect.element(page.getByRole("textbox", { name: "Message" })).toHaveFocus();
    expect(stateWhenRun).toEqual(["palette gone, focus in Message"]);
  });

  it("runs a command that has no key bound from its row", async () => {
    setup(openThread());
    const toggleRightPanel = vi.fn();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    using _handlers = new DisposableStack();
    _handlers.defer(registerCommandHandlers({ "rightPanel.toggle": { run: toggleRightPanel } }));
    openCommandPalette({});
    await userEvent.fill(searchInput(), "right panel");

    const row = page.getByRole("option", { name: /^Toggle right panel/ });
    await expect.element(row).not.toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(toggleRightPanel).toHaveBeenCalledOnce());
  });

  it("disables a row whose command cannot run, and leaves it out when only a chat has it", async () => {
    setup(openThread());
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    using _handlers = new DisposableStack();
    _handlers.defer(
      registerCommandHandlers({
        "diff.toggle": { run: vi.fn(), canRun: () => false },
        "view.reopenClosed": { run: vi.fn(), canRun: () => false },
      }),
    );
    openCommandPalette({});

    await userEvent.fill(searchInput(), "diff");
    await expect
      .element(page.getByRole("option", { name: /Toggle diff panel/ }))
      .not.toBeInTheDocument();
    await userEvent.fill(searchInput(), "reopen");
    await expect.element(page.getByText("Reopen closed tab")).toBeVisible();
    await expect.element(page.getByText("Not available")).toBeVisible();
    await expect
      .element(page.getByRole("option", { name: /^Reopen closed tab/ }))
      .not.toBeInTheDocument();
  });

  it("runs a row once when Enter arrives twice before the palette has closed", async () => {
    setup({ projects: [makeProject("acme")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ open: "new-thread-in" });
    await expect.element(page.getByRole("option", { name: /acme/ })).toBeVisible();

    const input = page.getByPlaceholder("Search...").element();
    for (let press = 0; press < 2; press += 1) {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    }

    await vi.waitFor(() => expect(entities.handleNewThread).toHaveBeenCalled());
    await expect.element(page.getByTestId("command-palette")).not.toBeInTheDocument();
    expect(entities.handleNewThread).toHaveBeenCalledOnce();
  });

  it("sends a keybinding result to its setting when no chat can run it", async () => {
    setup();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ query: "Composer: stash" });

    await expect
      .element(page.getByRole("option", { name: /^Composer: stash/ }))
      .toMatchTextContent("Settings · Keyboard shortcuts");
  });

  it("tells the shortcuts sheet and the shortcuts settings apart, and each opens its own destination", async () => {
    setup(openThread());
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ query: "keyboard shortcuts" });

    const sheet = page.getByRole("option", { name: /^Show keyboard shortcuts/ });
    const settings = page.getByRole("option", { name: /^Edit keyboard shortcuts/ });
    await expect.element(sheet).toBeVisible();
    await expect.element(settings).toMatchTextContent("Edit shortcuts in Settings");

    await userEvent.click(settings);
    await vi.waitFor(() =>
      expect(screen.router?.state.location.pathname).toBe("/settings/keybindings"),
    );
    expect(useShortcutsDialogStore.getState().open).toBe(false);

    openCommandPalette({ query: "keyboard shortcuts" });
    await userEvent.click(page.getByRole("option", { name: /^Show keyboard shortcuts/ }));
    await vi.waitFor(() => expect(useShortcutsDialogStore.getState().open).toBe(true));
    setShortcutsDialogOpen(false);
  });

  it("opens the shortcuts sheet from its row with the filter focused, and Escape closes it", async () => {
    setup(openThread());
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ query: "keyboard shortcuts" });
    await expect
      .element(page.getByRole("option", { name: /^Show keyboard shortcuts/ }))
      .toBeVisible();
    await userEvent.keyboard("{Enter}");

    const filter = page.getByRole("searchbox", { name: "Filter shortcuts" });
    await expect.element(filter).toHaveFocus();
    // A custom key for a command that ships with another one.
    await expect.element(page.getByText("Terminal: toggle")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(filter).not.toBeInTheDocument();
  });
});
