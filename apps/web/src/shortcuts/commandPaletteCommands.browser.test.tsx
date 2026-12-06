import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import {
  dispatchCommandPalette,
  useCommandPaletteMount,
  useCommandPaletteStore,
} from "../commandPaletteStore";
import {
  toggleShortcutsDialog,
  useShortcutsDialogStore,
} from "../components/shortcuts/shortcutsDialogStore";
import { useThemeEditorStore } from "../components/settings/themeEditorStore";
import { completePaletteClose } from "./afterPaletteClose";
import { installCommandPaletteCommands } from "./commandPaletteCommands";
import { registerCommandHandlers } from "./commandRegistry";
import { setRunScopeSource } from "./paletteRunScope";
import { installChatRouteCommands } from "./chatRouteCommands";
import { runCommandFromPalette } from "./runCommand";

const keybindings = compileResolvedKeybindingsConfig([
  { key: "mod+k", command: "commandPalette.toggle" },
  { key: "mod+/", command: "shortcuts.show" },
  { key: "mod+alt+shift+t", command: "themeEditor.toggle" },
  { key: "mod+u", command: "usage.open" },
]);

function MountedPalette() {
  useCommandPaletteMount();
  return null;
}

function setup() {
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  useThemeEditorStore.setState(useThemeEditorStore.getInitialState(), true);
}

describe("command palette shortcuts", () => {
  it("open the palette while it is mounted, keep it open on repeat, and it closes when it unmounts", async () => {
    setup();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using screen = await render(<MountedPalette />, { router: "/" });
    using commands = new DisposableStack();
    commands.defer(
      installCommandPaletteCommands(screen.router!, { keybindings: () => keybindings }),
    );

    await userEvent.keyboard("{Control>}k{/Control}");
    expect(useCommandPaletteStore.getState().open).toBe(true);

    const repeatEvent = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(repeatEvent);
    expect(repeatEvent.defaultPrevented).toBe(true);
    expect(useCommandPaletteStore.getState().open).toBe(true);

    await screen.rerender(<div />);
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });

  it("show the shortcuts sheet, closing the palette first, and hide it on a second press", async () => {
    setup();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using screen = await render(<MountedPalette />, { router: "/" });
    using commands = new DisposableStack();
    commands.defer(
      installCommandPaletteCommands(screen.router!, { keybindings: () => keybindings }),
    );
    dispatchCommandPalette({ _tag: "SetOpen", open: true });

    await userEvent.keyboard("{Control>}/{/Control}");
    await vi.waitFor(() => expect(useShortcutsDialogStore.getState().open).toBe(true));
    expect(useCommandPaletteStore.getState().open).toBe(false);

    await userEvent.keyboard("{Control>}/{/Control}");
    await vi.waitFor(() => expect(useShortcutsDialogStore.getState().open).toBe(false));
  });
});

describe("a command run from a palette row while the palette is still closing", () => {
  // Stands in for the popup that is animating out: `[data-command-palette]` is on screen until it leaves.
  function startClosing(stack: DisposableStack) {
    const popup = document.body.appendChild(document.createElement("div"));
    popup.setAttribute("data-command-palette", "true");
    stack.defer(() => popup.remove());
    return popup;
  }

  async function setupQueued(queue: "command" | "sheet" = "command") {
    setup();
    useShortcutsDialogStore.setState({ open: false });
    const stack = new DisposableStack();
    const run = vi.fn();
    const where = { location: "/a", threadKey: "env:thread-a" };
    const listeners = new Set<() => void>();
    const moveTo = (next: Partial<typeof where>) => {
      Object.assign(where, next);
      for (const listener of listeners) listener();
    };
    stack.defer(registerCommandHandlers({ "terminal.toggle": { run } }));
    stack.defer(
      setRunScopeSource({
        readLocation: () => where.location,
        readThreadKey: () => where.threadKey,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      }),
    );
    stack.defer(() => useShortcutsDialogStore.setState({ open: false }));
    const screen = await render(<MountedPalette />, { router: "/" });
    const popup = startClosing(stack);
    if (queue === "sheet") toggleShortcutsDialog();
    else await runCommandFromPalette("terminal.toggle", "Toggle terminal");
    return {
      run,
      moveTo,
      popup,
      screen,
      [Symbol.asyncDispose]: async () => {
        stack.dispose();
        await screen[Symbol.asyncDispose]();
      },
    };
  }

  it("runs once the popup has left when nothing changed", async () => {
    await using queued = await setupQueued();
    expect(queued.run).not.toHaveBeenCalled();

    completePaletteClose();

    expect(queued.run).toHaveBeenCalledOnce();
  });

  it("is dropped when the thread changes before the popup has left", async () => {
    await using queued = await setupQueued();

    queued.moveTo({ threadKey: "env:thread-b" });
    completePaletteClose();

    expect(queued.run).not.toHaveBeenCalled();
  });

  it("is dropped when the route changes and returns before the popup has left", async () => {
    await using queued = await setupQueued();

    queued.moveTo({ location: "/b", threadKey: "env:thread-b" });
    queued.moveTo({ location: "/a", threadKey: "env:thread-a" });
    completePaletteClose();

    expect(queued.run).not.toHaveBeenCalled();
  });

  it("is dropped when only the hash changes before the popup has left", async () => {
    await using queued = await setupQueued();

    queued.moveTo({ location: "/a#section" });
    completePaletteClose();

    expect(queued.run).not.toHaveBeenCalled();
  });

  it("drops a shortcuts sheet open when the thread changes before the popup has left", async () => {
    await using queued = await setupQueued("sheet");

    queued.moveTo({ threadKey: "env:thread-b" });
    completePaletteClose();

    expect(useShortcutsDialogStore.getState().open).toBe(false);
  });

  it("opens a queued shortcuts sheet when nothing changed", async () => {
    await using queued = await setupQueued("sheet");
    expect(useShortcutsDialogStore.getState().open).toBe(false);

    completePaletteClose();

    expect(useShortcutsDialogStore.getState().open).toBe(true);
    expect(queued.run).not.toHaveBeenCalled();
  });

  it("is dropped when the real router leaves the route and comes back before the popup has left", async () => {
    setup();
    const run = vi.fn();
    using stack = new DisposableStack();
    stack.defer(registerCommandHandlers({ "terminal.toggle": { run } }));
    await using screen = await render(<MountedPalette />, { router: "/" });
    stack.defer(installChatRouteCommands(screen.router!));
    startClosing(stack);
    await runCommandFromPalette("terminal.toggle", "Toggle terminal");

    screen.router!.history.push("/elsewhere");
    screen.router!.history.push("/");
    completePaletteClose();

    expect(run).not.toHaveBeenCalled();
  });

  it("is dropped when the palette unmounts before the popup has left", async () => {
    await using queued = await setupQueued();

    await queued.screen.rerender(<div />);
    completePaletteClose();

    expect(queued.run).not.toHaveBeenCalled();
  });
});
