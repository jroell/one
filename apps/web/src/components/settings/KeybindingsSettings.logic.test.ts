import { mSource } from "gt-react";
import { assert, describe, expect, it } from "vite-plus/test";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
  mergeWithDefaultKeybindings,
  parseKeybindingShortcut,
} from "@t3tools/shared/keybindings";

import { mSource as m } from "gt-react";
import type { MessageResolver } from "../../i18n/messages";
import { resolveShortcutCommand } from "../../keybindings";

import {
  buildKeybindingRows,
  collapseAlternateRows,
  commandActionLabel,
  commandLabel,
  describeWhen,
  groupKeybindingRows,
  buildWhenVariableOptions,
  filterKeybindingRows,
  keybindingConflictLabels,
  keybindingFromKeyboardEvent,
  parseWhenExpressionDraft,
  spokenShortcutLabel,
  shortcutToKeybindingInput,
  unknownWhenVariables,
  whenAstToExpression,
} from "./KeybindingsSettings.logic";
import { parseKeybindingWhenExpression } from "@t3tools/shared/keybindings";

describe("KeybindingsSettings.logic", () => {
  it("finds a shortcut by the label its row shows", () => {
    const rows = buildKeybindingRows(
      compileResolvedKeybindingsConfig([
        { command: "commandPalette.toggle", key: "mod+k" },
        { command: "chat.new", key: "mod+shift+o" },
      ]),
      "Linux x86_64",
    );
    expect(
      filterKeybindingRows(rows, "Ctrl+K", undefined, "Linux x86_64").map((row) => row.command),
    ).toEqual(["commandPalette.toggle"]);
    expect(
      filterKeybindingRows(rows, "ctrl+shift+o", undefined, "Linux x86_64").map(
        (row) => row.command,
      ),
    ).toEqual(["chat.new"]);
  });

  it("finds disabled and never-bound shortcuts by their Unassigned label, not their hidden default", () => {
    const rows = buildKeybindingRows(
      compileResolvedKeybindingsConfig([
        { command: "commandPalette.toggle", key: "mod+k", when: "false" },
        { command: "preview.zoomIn", key: "mod++", when: "false" },
        // Not the default key, so this row still shows its shortcut and condition.
        { command: "chat.newLocal", key: "mod+alt+y", when: "false" },
        { command: "chat.new", key: "mod+shift+o" },
      ]),
      "Linux x86_64",
    );
    const commandsFor = (query: string) =>
      filterKeybindingRows(rows, query, undefined, "Linux x86_64").map((row) => row.command);

    const unassigned = filterKeybindingRows(rows, "unassigned", undefined, "Linux x86_64");
    expect(unassigned.map((row) => row.command)).toContain("commandPalette.toggle");
    expect(unassigned.some((row) => row.binding === null)).toBe(true);
    expect(unassigned.map((row) => row.command)).not.toContain("chat.new");

    expect(commandsFor("Ctrl+K")).toEqual([]);
    expect(commandsFor("+")).toEqual([]);
    expect(commandsFor("false")).toEqual(["chat.newLocal"]);
    expect(commandsFor("Command Palette: Toggle")).toEqual(["commandPalette.toggle"]);
  });

  it("finds shortcuts with no condition by their Always label", () => {
    const rows = buildKeybindingRows(
      compileResolvedKeybindingsConfig([
        { command: "commandPalette.toggle", key: "mod+k" },
        { command: "chat.new", key: "mod+shift+o", when: "terminalFocus" },
      ]),
      "Linux x86_64",
    );
    const always = filterKeybindingRows(rows, "always", undefined, "Linux x86_64");
    expect(always.map((row) => row.command)).toContain("commandPalette.toggle");
    expect(always.map((row) => row.command)).not.toContain("chat.new");
    expect(always.some((row) => row.isUnassigned)).toBe(false);
  });

  it("finds an accented label from an unaccented or decomposed query", () => {
    const rows = buildKeybindingRows(
      compileResolvedKeybindingsConfig([{ command: "chat.new", key: "mod+shift+o" }]),
      "Linux x86_64",
    );
    const french = ((message) =>
      mSource(message) === "Chat: new"
        ? "Créer une discussion"
        : mSource(message)) as MessageResolver;
    for (const query of ["creer", "Cre\u0301er"]) {
      expect(
        filterKeybindingRows(rows, query, french, "Linux x86_64").map((row) => row.command),
      ).toEqual(["chat.new"]);
    }
  });

  it("captures platform-specific mod shortcuts", () => {
    expect(
      keybindingFromKeyboardEvent(
        { key: "K", code: "KeyK", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        "MacIntel",
      ),
    ).toBe("mod+shift+k");
    expect(
      keybindingFromKeyboardEvent(
        { key: "K", code: "KeyK", metaKey: false, ctrlKey: true, altKey: false, shiftKey: true },
        "Win32",
      ),
    ).toBe("mod+shift+k");
  });

  it("captures Insert like the other named keys", () => {
    expect(
      keybindingFromKeyboardEvent(
        {
          key: "Insert",
          code: "Insert",
          metaKey: false,
          ctrlKey: true,
          altKey: false,
          shiftKey: false,
        },
        "Linux x86_64",
        { layoutCharacter: true },
      ),
    ).toBe("mod+insert");
  });

  it("keeps recording after a modifier, a bare dead key or AltGr text input", () => {
    const released = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
    const altGraph = { ...released, getModifierState: (key: string) => key === "AltGraph" };
    for (const { platform, ...pressed } of [
      { ...released, key: "Meta", code: "MetaLeft", metaKey: true, platform: "MacIntel" },
      { ...released, key: "Dead", code: "KeyE", platform: "MacIntel" },
      { ...altGraph, key: "Dead", code: "KeyE", ctrlKey: true, altKey: true, platform: "Win32" },
      { ...altGraph, key: "@", code: "KeyQ", ctrlKey: true, altKey: true, platform: "Win32" },
      { ...altGraph, key: "l", code: "KeyL", platform: "Linux" },
    ]) {
      expect(keybindingFromKeyboardEvent(pressed, platform)).toBeNull();
      expect(keybindingFromKeyboardEvent(pressed, platform, { layoutCharacter: true })).toBeNull();
    }
  });

  it.each([["@", "Digit2", "mod+shift+2"]])(
    "captures %s at %s by physical key",
    (key, code, expected) => {
      expect(
        keybindingFromKeyboardEvent(
          {
            key,
            code,
            metaKey: true,
            ctrlKey: false,
            altKey: false,
            shiftKey: true,
          },
          "MacIntel",
        ),
      ).toBe(expected);
    },
  );

  it("records layout punctuation while preserving physical Alt shortcuts; saved bindings still trigger", () => {
    for (const { key, code, metaKey = false, altKey = false, shiftKey, expected, defaultInput } of [
      { key: "#", code: "Backslash", shiftKey: false, expected: "#", defaultInput: "\\" },
      {
        key: "'",
        code: "Backslash",
        shiftKey: true,
        expected: "shift+'",
        defaultInput: "shift+\\",
      },
      {
        key: "¡",
        code: "Digit1",
        altKey: true,
        shiftKey: false,
        expected: "alt+1",
        defaultInput: "alt+1",
      },
      {
        key: "π",
        code: "KeyP",
        altKey: true,
        shiftKey: false,
        expected: "alt+p",
        defaultInput: "alt+p",
      },
      // Dvorak Option+L and AZERTY Option+A: not the US glyph at its US key.
      {
        key: "¬",
        code: "KeyP",
        altKey: true,
        shiftKey: false,
        expected: "alt+¬",
        defaultInput: "alt+¬",
      },
      {
        key: "æ",
        code: "KeyQ",
        altKey: true,
        shiftKey: false,
        expected: "alt+æ",
        defaultInput: "alt+æ",
      },
      // US Mac Option+E is a dead key; without a layout map only event.code names the letter.
      {
        key: "Dead",
        code: "KeyE",
        metaKey: true,
        altKey: true,
        shiftKey: false,
        expected: "mod+alt+e",
        defaultInput: "mod+alt+e",
      },
      // With Cmd held, Safari reports the dead key's spacing accent instead of "Dead".
      {
        key: "´",
        code: "KeyE",
        metaKey: true,
        altKey: true,
        shiftKey: false,
        expected: "mod+alt+e",
        defaultInput: "mod+alt+e",
      },
    ]) {
      const pressed = {
        key,
        code,
        metaKey,
        ctrlKey: false,
        altKey,
        shiftKey,
        // A macOS browser may report Option as AltGraph.
        getModifierState: (modifier: string) => altKey && modifier === "AltGraph",
      };
      expect(keybindingFromKeyboardEvent(pressed, "MacIntel")).toBe(defaultInput);
      const input = keybindingFromKeyboardEvent(pressed, "MacIntel", { layoutCharacter: true });
      expect(input).toBe(expected);
      assert(input);
      const shortcut = parseKeybindingShortcut(input);
      assert(shortcut);
      expect(
        resolveShortcutCommand(pressed, [{ command: "chat.new", shortcut }], {
          platform: "MacIntel",
        }),
      ).toBe("chat.new");
    }
  });

  describe("macOS Option+Space, which types a non-breaking space", () => {
    const pressed = {
      key: "\u00a0",
      code: "Space",
      metaKey: false,
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
    };

    it("is captured as alt+space", () => {
      expect(keybindingFromKeyboardEvent(pressed, "MacIntel", { layoutCharacter: true })).toBe(
        "alt+space",
      );
    });

    it("runs an alt+space shortcut", () => {
      const shortcut = parseKeybindingShortcut("alt+space");
      assert(shortcut);
      expect(
        resolveShortcutCommand(pressed, [{ command: "chat.new", shortcut }], {
          platform: "MacIntel",
        }),
      ).toBe("chat.new");
    });
  });

  it("serializes shortcuts and when expressions for upserts", () => {
    expect(
      shortcutToKeybindingInput({
        key: " ",
        modKey: true,
        metaKey: false,
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
      }),
    ).toBe("mod+alt+space");

    expect(
      whenAstToExpression({
        type: "and",
        left: { type: "identifier", name: "editorFocus" },
        right: {
          type: "not",
          node: { type: "identifier", name: "terminalFocus" },
        },
      }),
    ).toBe("editorFocus && !terminalFocus");

    expect(parseWhenExpressionDraft("editorFocus && (!terminalFocus || modelPickerOpen)")).toEqual({
      ok: true,
      value: {
        type: "and",
        left: { type: "identifier", name: "editorFocus" },
        right: {
          type: "or",
          left: {
            type: "not",
            node: { type: "identifier", name: "terminalFocus" },
          },
          right: { type: "identifier", name: "modelPickerOpen" },
        },
      },
    });
    for (const [expression, condition] of [
      ["previewOpen && !previewFocus", "previewOpen"],
      ["composerFocus && turnRunning && composerEmpty", "composerEmpty"],
    ] as const) {
      const draft = parseWhenExpressionDraft(expression);
      assert(draft.ok);
      expect(unknownWhenVariables(draft.value)).toEqual([]);
      expect(buildWhenVariableOptions()).toContain(condition);
    }
    expect(parseWhenExpressionDraft("editorFocus &&")).toEqual({
      ok: false,
      message: "Use variables with !, &&, ||, and parentheses.",
    });

    expect(parseWhenExpressionDraft("!(terminalFocus || modelPickerOpen)")).toEqual({
      ok: true,
      value: {
        type: "not",
        node: {
          type: "or",
          left: { type: "identifier", name: "terminalFocus" },
          right: { type: "identifier", name: "modelPickerOpen" },
        },
      },
    });
  });

  it("reports conflicting shortcuts that share an active when context", () => {
    const config = [
      {
        command: "chat.new",
        shortcut: {
          key: "n",
          modKey: true,
          metaKey: false,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
        },
        whenAst: {
          type: "not",
          node: { type: "identifier", name: "terminalFocus" },
        },
      },
      {
        command: "chat.newLocal",
        shortcut: {
          key: "n",
          modKey: true,
          metaKey: false,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
        },
        whenAst: {
          type: "not",
          node: { type: "identifier", name: "terminalFocus" },
        },
      },
    ] as const satisfies ResolvedKeybindingsConfig;
    const rows = buildKeybindingRows(config);
    const chatNew = rows.find((row) => row.command === "chat.new");

    expect(chatNew?.conflicts).toEqual(["Chat: new local"]);
    const disabledRows = buildKeybindingRows([
      config[0],
      { ...config[1], whenAst: { type: "identifier", name: "false" } },
    ]);
    expect(disabledRows.find((row) => row.when === "false")?.previewLabels).toEqual([]);
    expect(disabledRows.flatMap((row) => row.conflicts)).toEqual([]);

    expect(
      keybindingConflictLabels(rows, {
        rowId: chatNew?.id ?? "",
        key: "mod+n",
        when: "",
      }),
    ).toEqual(["Chat: new local"]);
  });
});

describe("collapseAlternateRows", () => {
  const rowsFor = (platform: string) =>
    collapseAlternateRows(
      buildKeybindingRows(
        mergeWithDefaultKeybindings(
          compileResolvedKeybindingsConfig([
            { command: "chat.new", key: "mod+n", when: "!terminalFocus" },
            { command: "chat.new", key: "mod+shift+o", when: "!terminalFocus" },
            { command: "terminal.next", key: "ctrl+alt+]", when: "terminalFocus && !isMac" },
            { command: "terminal.next", key: "cmd+shift+]", when: "terminalFocus && isMac" },
            { command: "workspace.focusNext", key: "f6" },
            { command: "workspace.focusNext", key: "mod+f6" },
          ]),
        ),
        platform,
      ),
      platform,
    );

  it("puts alternate keys for one command and condition on a single row", () => {
    const sets = rowsFor("MacIntel");

    expect(
      sets
        .filter((set) => ["chat.new", "workspace.focusNext"].includes(set.row.command))
        .map((set) => [set.row.command, [set.row.key, ...set.alternates.map((row) => row.key)]]),
    ).toEqual([
      ["chat.new", ["mod+n", "mod+shift+o"]],
      ["workspace.focusNext", ["f6", "mod+f6"]],
    ]);
  });

  it("leaves out a default that is bound for the other platform", () => {
    const keys = (platform: string) =>
      rowsFor(platform)
        .filter((set) => set.row.command === "terminal.next")
        .map((set) => [set.row.key, set.alternates.length]);

    expect(keys("MacIntel")).toEqual([["meta+shift+]", 0]]);
    expect(keys("Win32")).toEqual([["ctrl+alt+]", 0]]);
  });

  it("keeps bindings with different conditions on separate rows, each with its own condition", () => {
    const sets = collapseAlternateRows(
      buildKeybindingRows(
        mergeWithDefaultKeybindings(
          compileResolvedKeybindingsConfig([
            { command: "workspace.focusNext", key: "f6" },
            { command: "workspace.focusNext", key: "f7", when: "isMac" },
            { command: "workspace.focusNext", key: "f8", when: "isMac" },
          ]),
        ),
        "MacIntel",
      ),
      "MacIntel",
    );

    expect(
      sets
        .filter((set) => set.row.command === "workspace.focusNext")
        .map((set) => [set.row.when, [set.row.key, ...set.alternates.map((row) => row.key)]]),
    ).toEqual([
      ["", ["f6"]],
      ["isMac", ["f7", "f8"]],
    ]);
  });

  it("shows a rule the user wrote for the other platform", () => {
    const sets = collapseAlternateRows(
      buildKeybindingRows(
        mergeWithDefaultKeybindings(
          compileResolvedKeybindingsConfig([
            { command: "terminal.next", key: "alt+j", when: "terminalFocus && !isMac" },
          ]),
        ),
        "MacIntel",
      ),
      "MacIntel",
    );

    expect(
      sets
        .filter((set) => set.row.command === "terminal.next")
        .map((set) => [set.row.key, set.row.source]),
    ).toEqual([["alt+j", "Custom"]]);
  });
});

describe("describeWhen", () => {
  it("reads a clause in words and keeps unknown names as written", () => {
    const words = (expression: string) =>
      describeWhen(parseKeybindingWhenExpression(expression) ?? undefined);

    expect(words("!terminalFocus")).toBe("outside the terminal");
    expect(words("terminalFocus && !isMac")).toBe("in the terminal and not on a Mac");
    expect(words("composerFocus && (turnRunning || customFlag)")).toBe(
      "in the composer and (while the agent is working or customFlag)",
    );
  });
});

describe("commandLabel", () => {
  it("writes command names in sentence case, with the section first and proper nouns kept", () => {
    expect(commandLabel("pullRequest.copyNumber")).toBe("Pull request: copy number");
    expect(commandLabel("workspaceMode.toggle")).toBe("Workspace: switch between Code and Chat");
    expect(commandLabel("thread.jump.3" as never)).toBe("Thread: jump to 3");
    // Commands without a written label fall back to their id, split into words.
    expect(commandLabel("someNewPanel.openFirstTab" as never)).toBe(
      "Some new panel: open first tab",
    );
    expect(commandLabel("script.dev-server.run" as never)).toBe("Run script: Dev server");
  });
});

describe("spokenShortcutLabel", () => {
  const shortcut = (key: string, modifiers: object = {}) => ({
    key,
    modKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  });

  it("says arrows, Enter and Mac modifiers by name, where the visual label draws glyphs", () => {
    expect(spokenShortcutLabel(shortcut("arrowup", { altKey: true }), "MacIntel")).toBe(
      "Option+Up arrow",
    );
    expect(
      spokenShortcutLabel(shortcut("enter", { modKey: true, shiftKey: true }), "MacIntel"),
    ).toBe("Shift+Command+Enter");
    expect(spokenShortcutLabel(shortcut("arrowleft", { ctrlKey: true }), "Linux x86_64")).toBe(
      "Ctrl+Left arrow",
    );
    expect(spokenShortcutLabel(shortcut("escape"), "Linux x86_64")).toBe("Esc");
  });

  it("lists the default approval shortcuts under an Approval heading as Approve and Decline", () => {
    const rows = buildKeybindingRows(DEFAULT_RESOLVED_KEYBINDINGS, "Linux x86_64");
    const group = groupKeybindingRows(rows).find((candidate) => candidate.title === "Approval");
    assert(group, "an Approval group");
    expect(
      group.rows.map((row) => [commandActionLabel(row.command, undefined, "approval"), row.key]),
    ).toEqual([
      ["Approve", "mod+shift+y"],
      ["Decline", "mod+shift+u"],
    ]);
    // Outside the group the full name stays; a user rule for the command shows as its own row.
    expect(commandLabel("approval.approve" as never)).toBe("Approval: approve");
  });

  it("names a command without the heading's area, and keeps context the heading lacks", () => {
    const label = (command: string, heading?: string) =>
      commandActionLabel(command as never, undefined, heading);
    expect(label("thread.next", "thread")).toBe("Next");
    expect(label("thread.regenerateTitle", "thread")).toBe("Regenerate title");
    expect(label("thread.jump.3", "thread")).toBe("Jump to 3");
    expect(label("terminal.split", "terminal")).toBe("Split");
    expect(label("composer.sendBackground", "composer")).toBe("Start in background");
    // The heading names another area, or none: the full name stays.
    expect(label("modelPicker.toggle", "composer")).toBe("Model picker: toggle");
    expect(label("thread.copyReference", "thread")).toBe("Copy link: right panel or thread");
    expect(label("chat.new", "thread")).toBe("Chat: new");
    expect(label("thread.next")).toBe("Thread: next");
    expect(commandLabel("thread.next" as never)).toBe("Thread: next");
  });

  it("builds the short name from its own message, so a language that words the full name differently still gets it", () => {
    // A resolver standing for another language: every message comes back marked.
    const marked = ((message, variables) => `xx ${m(message, variables)}`) as MessageResolver;
    expect(commandActionLabel("thread.next" as never, marked, "thread")).toBe("xx Next");
    expect(commandActionLabel("thread.jump.3" as never, marked, "thread")).toBe("xx Jump to 3");
    expect(commandActionLabel("thread.next" as never, marked)).toBe("xx Thread: next");
  });

  it("lists a pair of commands together, next then previous, rather than by name", () => {
    const rows = buildKeybindingRows(
      compileResolvedKeybindingsConfig([
        { command: "thread.pin", key: "mod+p" },
        { command: "thread.previous", key: "mod+[" },
        { command: "thread.next", key: "mod+]" },
        { command: "thread.stop", key: "mod+." },
      ]),
    );
    const threads = groupKeybindingRows(rows).find((group) => group.id === "threads")!;
    const bound = threads.rows.filter((row) => row.binding !== null);
    expect(bound.map((row) => String(row.command))).toEqual([
      "thread.next",
      "thread.previous",
      "thread.pin",
      "thread.stop",
    ]);
  });
});
