import type { KeybindingCommand, ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { isPreviewFocused } from "~/lib/previewFocus";
import { surfaceShortcutKey } from "~/lib/surfaceShortcutKey";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { render } from "../../../test/render";
import { dispatchCommandPalette, useCommandPaletteStore } from "../../commandPaletteStore";
import { selectActiveRightPanelSurface, useRightPanelStore } from "../../rightPanelStore";
import { isCommandAvailable, runRegisteredCommand } from "../../shortcuts/commandRegistry";
import { readPaletteRunContext } from "../../shortcuts/paletteRunScope";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import type { ChatComposerHandle } from "./ChatComposer";
import { closeTerminalShortcut, stepTerminalShortcut } from "./useChatTerminalActions";
import { useChatShortcuts } from "./useChatShortcuts";

const shortcutContext = {
  terminalFocus: false,
  terminalOpen: false,
  previewFocus: false,
  previewOpen: false,
  isWeb: true,
  isDesktop: false,
  modelPickerOpen: false,
};

const focusOnMount = (element: HTMLElement | null) => element?.focus();

const ctrl = (key: string, command: KeybindingCommand, shiftKey = false) => ({
  command,
  shortcut: { key, metaKey: false, ctrlKey: true, shiftKey, altKey: false, modKey: false },
});

// Stands in for the right panel's launcher, which needs the whole app around it. Like the
// real one it takes focus, advertises its letters in `data-surface-launcher-keys`, and
// claims one from its own window capture listener unless the key was already handled.
function Launcher(props: { keys: string; received: string[] }) {
  useEffect(() => {
    const claim = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const key = surfaceShortcutKey(event);
      if (key === null || !props.keys.toLowerCase().includes(key)) return;
      event.preventDefault();
      props.received.push(event.key);
    };
    window.addEventListener("keydown", claim, true);
    return () => window.removeEventListener("keydown", claim, true);
  }, [props.keys, props.received]);
  return (
    <div
      ref={focusOnMount}
      tabIndex={0}
      aria-label="Open a surface"
      data-surface-launcher-keys={props.keys}
    />
  );
}

// The chat's shortcut listener registers when the chat mounts, so a launcher that opens
// later registers after it. Tests mount the chat first and add the launcher by rerendering.
function Chat(props: {
  composerKeys: string[];
  launcher?: { keys: string; received: string[] };
  finds?: string[];
  toggles?: string[];
  stops?: string[];
  findCloses?: string[];
  scriptKeybindings?: ResolvedKeybindingsConfig;
  scriptsRan?: string[];
  queued?: string[];
  contextReads?: string[];
  copied?: string[];
}) {
  useChatShortcuts({
    enabled: true,
    keybindings: [
      ctrl("f", "chat.find"),
      ctrl("m", "modelPicker.toggle", true),
      ctrl("x", "thread.stop", true),
      ctrl("u", "usage.cost"),
      ctrl("c", "thread.copyReference", true),
      ...compileResolvedKeybindingsConfig([
        { key: "ctrl+shift+enter", command: "thread.steerQueuedMessage" },
        { key: "alt+arrowup", command: "thread.editQueuedMessage" },
      ]),
    ],
    scriptKeybindings: props.scriptKeybindings ?? [],
    getShortcutContext: () => {
      props.contextReads?.push("read");
      return shortcutContext;
    },
    threadFindActive: props.findCloses !== undefined,
    // The stand-in composer implements only the methods these shortcut tests invoke.
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          props.composerKeys.push(key);
          return true;
        },
        isModelPickerOpen: () => false,
        toggleModelPicker: () => void props.toggles?.push("main"),
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => void props.findCloses?.push("main"),
    commands: {
      "chat.find": () => void props.finds?.push("main"),
      "thread.copyReference": () => void props.copied?.push("main"),
      "thread.stop": () => void props.stops?.push("main"),
      "thread.steerQueuedMessage": () => void props.queued?.push("main steer"),
      "thread.editQueuedMessage": () => void props.queued?.push("main edit"),
    },
    fallback: (command) =>
      props.scriptsRan ? () => void props.scriptsRan?.push(command) : undefined,
  });
  return props.launcher ? <Launcher {...props.launcher} /> : null;
}

// router: false because the chat shortcuts and the launcher stand-in never navigate.
const options = { router: false } as const;

it("leaves the launcher's letters to the launcher, in either case", async () => {
  const composerKeys: string[] = [];
  const received: string[] = [];
  await using screen = await render(<Chat composerKeys={composerKeys} />, options);
  await screen.rerender(<Chat composerKeys={composerKeys} launcher={{ keys: "BT", received }} />);

  await userEvent.keyboard("tT");

  expect(received).toEqual(["t", "T"]);
  expect(composerKeys).toEqual([]);
});

it("still types other letters into the composer while the launcher is open", async () => {
  const composerKeys: string[] = [];
  const received: string[] = [];
  await using screen = await render(<Chat composerKeys={composerKeys} />, options);
  await screen.rerender(<Chat composerKeys={composerKeys} launcher={{ keys: "BT", received }} />);

  await userEvent.keyboard("a");

  expect(composerKeys).toEqual(["a"]);
  expect(received).toEqual([]);
});

it("offers Terminal: Close only while there is a terminal to close, and reports not-run if it vanishes", async () => {
  const closed: string[] = [];
  const target = { drawerOpen: false };
  const close = closeTerminalShortcut({
    hasWriteAccess: () => true,
    activeRightPanelSurface: null,
    get drawerOpen() {
      return target.drawerOpen;
    },
    drawerActiveTerminalId: "default",
    requestClosePanelTerminal: (id) => void closed.push(`panel:${id}`),
    requestCloseTerminal: (id) => void closed.push(`drawer:${id}`),
  });
  function Chat() {
    useChatShortcuts({
      enabled: true,
      keybindings: [],
      scriptKeybindings: [],
      getShortcutContext: () => shortcutContext,
      threadFindActive: false,
      composerRef: { current: null },
      branchToolbarRef: { current: null },
      closeThreadFind: () => {},
      commands: { "terminal.close": close },
      fallback: () => undefined,
    });
    return null;
  }
  await using _screen = await render(<Chat />, options);

  expect(isCommandAvailable("terminal.close")).toBe(false);
  expect(runRegisteredCommand("terminal.close")).toBe(false);

  target.drawerOpen = true;
  expect(isCommandAvailable("terminal.close")).toBe(true);
  expect(runRegisteredCommand("terminal.close")).toBe(true);
  expect(closed).toEqual(["drawer:default"]);

  target.drawerOpen = false;
  expect(close.run({ event: { repeat: false, target: null }, terminalFocusOwner: null })).toBe(
    false,
  );
  // A real key press is still claimed, so a chord such as Backspace never reaches the editor.
  expect(
    close.run({
      event: new KeyboardEvent("keydown", { key: "Backspace" }),
      terminalFocusOwner: null,
    }),
  ).toBeUndefined();
  expect(closed).toEqual(["drawer:default"]);
});

it("reads no context for a key bound only to commands it does not run", async () => {
  const contextReads: string[] = [];
  // Like the environment's real config, which is never empty and may bind project scripts.
  const scriptKeybindings = compileResolvedKeybindingsConfig([
    { key: "ctrl+u", command: "usage.cost" },
    { key: "ctrl+r", command: "script.dev.run" },
  ]);
  await using _screen = await render(
    <Chat composerKeys={[]} contextReads={contextReads} scriptKeybindings={scriptKeybindings} />,
    options,
  );

  await userEvent.keyboard("{Control>}u{/Control}");

  expect(contextReads).toEqual([]);
});

const sideChatKeybindings: ResolvedKeybindingsConfig = [
  ctrl("m", "modelPicker.toggle", true),
  ctrl("x", "thread.stop", true),
  ctrl("c", "thread.copyReference", true),
  // The default find and queue rules, with ctrl for mod so they match on every platform.
  ...compileResolvedKeybindingsConfig([
    { key: "ctrl+f", command: "chat.find", when: "!terminalFocus && !previewFocus" },
    { key: "ctrl+shift+enter", command: "thread.steerQueuedMessage", when: "!terminalFocus" },
    { key: "alt+arrowup", command: "thread.editQueuedMessage", when: "composerFocus" },
  ]),
];

// A side chat in the main chat's right panel: only its pane's find and queue, and its composer's
// own chords. Passing `findCloses` opens its find.
function SideChat(props: {
  toggles: string[];
  stops: string[];
  finds?: string[];
  findCloses?: string[];
  queued?: string[];
  copied?: string[];
}) {
  const [composerElement, setComposerElement] = useState<HTMLDivElement | null>(null);
  useChatShortcuts({
    enabled: false,
    embedded: true,
    composerElement,
    keybindings: sideChatKeybindings,
    scriptKeybindings: [],
    getShortcutContext: () => ({
      ...shortcutContext,
      previewFocus: isPreviewFocused(),
      composerFocus: document.activeElement?.getAttribute("aria-label") === "Side chat composer",
    }),
    threadFindActive: props.findCloses !== undefined,
    composerRef: {
      current: {
        isModelPickerOpen: () => false,
        toggleModelPicker: () => props.toggles.push("model"),
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => void props.findCloses?.push("side"),
    commands: {
      "thread.stop": () => void props.stops.push("stop"),
      "thread.copyReference": () => void props.copied?.push("side"),
      "chat.find": () => void props.finds?.push("side"),
      "thread.steerQueuedMessage": () => void props.queued?.push("side steer"),
      "thread.editQueuedMessage": () => void props.queued?.push("side edit"),
    },
    fallback: () => undefined,
  });
  return (
    <>
      <div data-preview-panel-mode="inline">
        <div data-side-chat-pane>
          <input aria-label="Side chat find" />
          <div tabIndex={0} aria-label="Side chat timeline">
            Conversation
          </div>
          <Menu>
            <MenuTrigger>Side chat actions</MenuTrigger>
            <MenuPopup>
              <MenuItem>Copy</MenuItem>
            </MenuPopup>
          </Menu>
          <div ref={setComposerElement}>
            <textarea aria-label="Side chat composer" />
          </div>
        </div>
      </div>
      <textarea aria-label="Main composer" />
    </>
  );
}

it("runs a side chat's composer chords only from its composer, and never thread.stop", async () => {
  const toggles: string[] = [];
  const stops: string[] = [];
  await using screen = await render(<SideChat toggles={toggles} stops={stops} />, options);

  await userEvent.click(screen.getByLabelText("Side chat composer"));
  await userEvent.keyboard("{Control>}{Shift>}MX{/Shift}{/Control}");
  await userEvent.click(screen.getByLabelText("Main composer"));
  await userEvent.keyboard("{Control>}{Shift>}M{/Shift}{/Control}");

  expect(toggles).toEqual(["model"]);
  expect(stops).toEqual([]);
});

it("stops its own thread from a thread pop-out window", async () => {
  const stops: string[] = [];
  function PopOut() {
    const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
    const body = frame?.contentDocument?.body;
    return (
      <>
        <iframe title="Pop-out" sandbox="allow-same-origin" ref={setFrame} />
        {body && createPortal(<SideChat toggles={[]} stops={stops} />, body)}
      </>
    );
  }
  await using screen = await render(<PopOut />, options);

  const frame = screen.getByTitle("Pop-out").element() as HTMLIFrameElement;
  frame.contentDocument?.querySelector<HTMLElement>("[aria-label='Side chat composer']")?.focus();
  await userEvent.keyboard("{Control>}{Shift>}X{/Shift}{/Control}");

  expect(stops).toEqual(["stop"]);
});

it("steers and edits the side chat's own queue from its pane, not the main chat's", async () => {
  const queued: string[] = [];
  await using screen = await render(
    <>
      <Chat composerKeys={[]} queued={queued} />
      <SideChat toggles={[]} stops={[]} queued={queued} />
    </>,
    options,
  );

  await userEvent.click(screen.getByLabelText("Side chat composer"));
  await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");
  await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
  await userEvent.click(screen.getByLabelText("Side chat timeline"));
  await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");

  expect(queued).toEqual(["side steer", "side edit", "side steer"]);
});

const ctrlAlt = (key: string, command: KeybindingCommand) => ({
  command,
  shortcut: { key, metaKey: false, ctrlKey: true, shiftKey: false, altKey: true, modKey: false },
});

// The main chat's window listener while focus sits in a side chat pane in its right panel.
function ChatWithSideChatPane(props: { ran: string[] }) {
  useChatShortcuts({
    enabled: true,
    keybindings: [
      ctrlAlt("b", "rightPanel.toggle"),
      ctrlAlt("k", "rightPanel.close"),
      ctrlAlt("e", "rightPanel.toggleMaximized"),
      ctrl("j", "terminal.toggle"),
      ctrl("x", "thread.stop", true),
    ],
    scriptKeybindings: [],
    getShortcutContext: () => shortcutContext,
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          props.ran.push(`typed ${key}`);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {
      "rightPanel.toggle": () => void props.ran.push("toggle"),
      "rightPanel.close": () => void props.ran.push("close"),
      "rightPanel.toggleMaximized": () => void props.ran.push("maximize"),
      "terminal.toggle": () => void props.ran.push("terminal"),
      "thread.stop": () => void props.ran.push("stop"),
    },
    fallback: () => undefined,
  });
  return (
    <div data-side-chat-pane>
      <div role="region" aria-label="Conversation" tabIndex={0}>
        A side chat message
      </div>
      <textarea aria-label="Message Side chat" />
    </div>
  );
}

it("runs right panel commands from inside a side chat pane, but not thread commands", async () => {
  const ran: string[] = [];
  await using screen = await render(<ChatWithSideChatPane ran={ran} />, options);

  await userEvent.click(screen.getByLabelText("Message Side chat"));
  await userEvent.keyboard("{Control>}{Alt>}BK{/Alt}{/Control}");
  await userEvent.keyboard("{Control>}{Shift>}X{/Shift}{/Control}");
  await userEvent.click(screen.getByRole("region", { name: "Conversation" }));
  await userEvent.keyboard("{Control>}{Alt>}B{/Alt}{/Control}");
  await userEvent.keyboard("q");

  expect(ran).toEqual(["toggle", "close", "toggle"]);
});

it("runs a chat command by id through the handler its key calls, only while it can run", async () => {
  const ran: string[] = [];
  let diffAvailable = true;
  function RegisteredChat() {
    useChatShortcuts({
      enabled: true,
      keybindings: [ctrl("d", "diff.toggle"), ctrl("b", "composer.branch")],
      scriptKeybindings: [],
      getShortcutContext: () => shortcutContext,
      threadFindActive: false,
      composerRef: { current: null },
      branchToolbarRef: { current: null },
      closeThreadFind: () => {},
      commands: {
        "diff.toggle": {
          run: ({ event, terminalFocusOwner }) =>
            void ran.push(`diff repeat=${event.repeat} terminal=${terminalFocusOwner}`),
          canRun: () => diffAvailable,
        },
      },
      fallback: () => undefined,
    });
    return null;
  }
  await using _screen = await render(<RegisteredChat />, { router: false });

  await userEvent.keyboard("{Control>}d{/Control}");
  expect(runRegisteredCommand("diff.toggle")).toBe(true);
  diffAvailable = false;
  expect(isCommandAvailable("diff.toggle")).toBe(false);
  expect(runRegisteredCommand("diff.toggle")).toBe(false);

  expect(ran).toEqual(["diff repeat=false terminal=null", "diff repeat=false terminal=null"]);
  // The branch toolbar is not mounted, so the composer's branch command is not offered.
  expect(isCommandAvailable("composer.branch")).toBe(false);
});

it("runs a chat shortcut except while the keyboard shortcuts sheet is on screen", async () => {
  const finds: string[] = [];
  await using screen = await render(<Chat composerKeys={[]} finds={finds} />, options);

  await userEvent.keyboard("{Control>}f{/Control}");
  expect(finds).toEqual(["main"]);

  await screen.rerender(
    <>
      <Chat composerKeys={[]} finds={finds} />
      <div role="dialog" aria-label="Keyboard shortcuts" data-shortcuts-sheet="" />
    </>,
  );
  await userEvent.keyboard("{Control>}f{/Control}");

  expect(finds).toEqual(["main"]);
});

it("steps terminals from a palette row only for the terminal that had focus when the palette opened", async () => {
  const threadRef = scopeThreadRef(EnvironmentId.make("env"), ThreadId.make("thread"));
  using _stores = new DisposableStack();
  _stores.defer(() => useRightPanelStore.setState({ byThreadKey: {} }));
  _stores.defer(() =>
    useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true),
  );
  useRightPanelStore.getState().openTerminal(threadRef, "first");
  useRightPanelStore.getState().openTerminal(threadRef, "second");
  const activeTerminal = () => {
    const surface = selectActiveRightPanelSurface(
      useRightPanelStore.getState().byThreadKey,
      threadRef,
    );
    return surface?.kind === "terminal" ? surface.activeTerminalId : null;
  };
  function Chat() {
    useChatShortcuts({
      enabled: true,
      keybindings: [],
      scriptKeybindings: [],
      getShortcutContext: () => shortcutContext,
      threadFindActive: false,
      composerRef: { current: null },
      branchToolbarRef: { current: null },
      closeThreadFind: () => {},
      commands: { "terminal.next": stepTerminalShortcut(threadRef, "next") },
      fallback: () => undefined,
    });
    return (
      <>
        <div data-terminal-owner="right-panel">
          <input aria-label="Terminal" />
        </div>
        <input aria-label="Composer" />
      </>
    );
  }
  await using screen = await render(<Chat />, options);
  const focus = (name: string) => {
    const field = screen.getByRole("textbox", { name }).element();
    if (!(field instanceof HTMLElement)) throw new Error("expected a text field");
    field.focus();
  };
  const openPalette = () => {
    useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
    dispatchCommandPalette({ _tag: "SetOpen", open: true });
    return readPaletteRunContext();
  };

  focus("Composer");
  const fromComposer = openPalette();
  expect(isCommandAvailable("terminal.next", fromComposer)).toBe(false);
  expect(runRegisteredCommand("terminal.next", fromComposer)).toBe(false);
  expect(activeTerminal()).toBe("second");

  focus("Terminal");
  const fromTerminal = openPalette();
  expect(isCommandAvailable("terminal.next", fromTerminal)).toBe(true);
  expect(runRegisteredCommand("terminal.next", fromTerminal)).toBe(true);
  expect(activeTerminal()).toBe("first");
});

it("runs thread.copyReference for the side chat when focus is inside the side chat pane", async () => {
  const copied: string[] = [];
  await using screen = await render(
    <>
      <Chat composerKeys={[]} copied={copied} />
      <SideChat toggles={[]} stops={[]} copied={copied} />
    </>,
    options,
  );

  await userEvent.click(screen.getByLabelText("Side chat timeline"));
  await userEvent.keyboard("{Control>}{Shift>}C{/Shift}{/Control}");
  await userEvent.click(screen.getByLabelText("Main composer"));
  await userEvent.keyboard("{Control>}{Shift>}C{/Shift}{/Control}");

  expect(copied).toEqual(["side", "main"]);
});
