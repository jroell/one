import { RegistryProvider } from "@effect/atom-react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent, type Locator } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { DESKTOP_DOWNLOAD_URL } from "../../branding";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import * as atomCommands from "../../state/use-atom-command";

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
  useEnvironmentsWithScope: ((environments: ReadonlyArray<{ environmentId: string }>) =>
    new Set(environments.map(({ environmentId }) => environmentId))) as never,
  readEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: vi.fn(() => vi.fn()) as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => {
    const environment = {
      environmentId: "env",
      label: "Build workstation",
      serverConfig: {
        keybindings: compileResolvedKeybindingsConfig([
          { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
        ]),
        keybindingsConfigPath: null,
        availableEditors: [],
      },
    };
    return {
      scope: { kind: "environment" },
      environment,
      environments: [environment],
      connectedEnvironments: [environment],
      targets: [],
      target: null,
    };
  }) as never,
}));

import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { KeybindingsSettingsPanel } from "./KeybindingsSettings";

// The modal dialog's inert layer swallows pointer events in this harness, so drive the DOM.
async function activate(locator: Locator, action: "click" | "focus") {
  await expect.element(locator).toBeVisible();
  (locator.element() as HTMLElement)[action]();
}

const existingField = page.getByRole("textbox", { name: "Keybinding for Sidebar: toggle" });
const existingPill = page.getByRole("button", { name: /^Edit shortcut for Sidebar: toggle:/ });
const newField = page.getByRole("textbox", { name: "Keybinding for new keybinding" });

describe("Esc in a shortcut recorder", () => {
  it.each<{
    name: string;
    field: Locator;
    open: () => Promise<void>;
    expectReset: () => Promise<void>;
  }>([
    {
      name: "existing binding",
      field: existingField,
      open: () => activate(existingPill, "click"),
      expectReset: async () => {
        await expect.element(existingField).not.toBeInTheDocument();
        await expect.element(existingPill).toHaveFocus();
        await expect.element(page.getByRole("button", { name: "Save" })).not.toBeInTheDocument();
      },
    },
    {
      name: "new binding",
      field: newField,
      open: async () => {
        await activate(page.getByRole("button", { name: "Add shortcut" }), "click");
        await activate(newField, "focus");
      },
      expectReset: async () => {
        await expect.element(newField).toHaveValue("");
        await expect.element(newField).toHaveAttribute("placeholder", "Unassigned");
      },
    },
  ])("leaves the $name field without closing Settings", async ({ field, open, expectReset }) => {
    const onOpenChange = vi.fn();
    await using _screen = await render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogPopup>
          <DialogTitle>Settings</DialogTitle>
          <KeybindingsSettingsPanel />
        </DialogPopup>
      </Dialog>,
    );

    await open();
    await userEvent.keyboard("{Control>}k{/Control}");
    await expect.element(field).not.toHaveValue("");
    await userEvent.tab();
    await activate(field, "focus");
    await expect.element(field).toHaveAttribute("placeholder", "Press shortcut");

    await userEvent.keyboard("{Escape}");

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(document.activeElement?.matches("[data-keybinding-capture]")).toBe(false);
    await expectReset();

    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it.each([
    { name: "existing binding", field: existingField, open: () => activate(existingPill, "click") },
    {
      name: "new binding",
      field: newField,
      open: async () => {
        await activate(page.getByRole("button", { name: "Add shortcut" }), "click");
        await activate(newField, "focus");
      },
    },
  ])("records Shift+Esc in the $name field", async ({ field, open }) => {
    const onOpenChange = vi.fn();
    await using _screen = await render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogPopup>
          <DialogTitle>Settings</DialogTitle>
          <KeybindingsSettingsPanel />
        </DialogPopup>
      </Dialog>,
    );

    await open();
    await userEvent.keyboard("{Shift>}{Escape}{/Shift}");

    await expect.element(field).toHaveValue("shift+esc");
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

it("unassigns a default shortcut and restores its condition when one is assigned again", async () => {
  const mutate = vi.fn(async () => ({ _tag: "Success", value: [] }));
  await vi.mocked(atomCommands.useAtomCommand).withImplementation(
    () => mutate as never,
    async () => {
      await using screen = await render(<KeybindingsSettingsPanel />);

      await screen.getByRole("button", { name: "Actions for Sidebar: toggle" }).click();
      await screen.getByRole("menuitem", { name: "Unassign" }).click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: {
          command: "sidebar.toggle",
          key: "mod+b",
          when: "false",
          replace: { command: "sidebar.toggle", key: "mod+b" },
        },
      });

      const unassigned = screen.getByRole("button", {
        name: "Edit shortcut for Composer: start in background: Unassigned",
      });
      const save = screen.getByRole("button", { name: "Save" });
      await unassigned.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await expect.element(save).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(save).not.toBeInTheDocument();

      await unassigned.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await save.click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: expect.objectContaining({
          command: "composer.sendBackground",
          when: "composerFocus && draftThreadRoute",
          replace: { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
        }),
      });
    },
  );
});

it("Esc in the keybindings search clears the query without closing Settings", async () => {
  const onOpenChange = vi.fn();
  await using _screen = await render(
    <Dialog open onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogTitle>Settings</DialogTitle>
        <KeybindingsSettingsPanel />
      </DialogPopup>
    </Dialog>,
  );
  const search = page.getByRole("searchbox", { name: "Search shortcuts" });
  await search.fill("sidebar");
  for (const composition of [
    { key: "Escape", isComposing: true, keyCode: 27 },
    { key: "Escape", isComposing: false, keyCode: 229 },
  ]) {
    const keydown = new KeyboardEvent("keydown", {
      ...composition,
      bubbles: true,
      cancelable: true,
    });
    await act(() => {
      // Safari ends the composition just before the Escape keydown.
      if (!composition.isComposing)
        search.element().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      search.element().dispatchEvent(keydown);
    });
    expect(keydown.defaultPrevented).toBe(false);
    await expect.element(search).toHaveValue("sidebar");
    await expect.element(search).toHaveFocus();
  }
  expect(search.element().getAttribute("type")).toBe("text");

  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();

  await act(() =>
    search.element().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        repeat: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
  expect(onOpenChange).not.toHaveBeenCalled();

  await search.fill("sidebar");
  await userEvent.keyboard("{Shift>}{Escape}{/Shift}");
  await expect.element(search).toHaveValue("sidebar");
  await expect.element(search).toHaveFocus();
  expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
});

it("re-enables Save when a When editor closes on an expression it could not parse", async () => {
  await using screen = await render(
    <RegistryProvider>
      <KeybindingsSettingsPanel />
    </RegistryProvider>,
  );
  // A row shows its "When" line while it has focus (its default condition is hidden otherwise).
  const pill = screen.getByRole("button", { name: /^Edit shortcut for Terminal: toggle:/ });
  await expect.element(pill).toBeVisible();
  (pill.element() as HTMLElement).focus();
  const whenTrigger = screen.getByRole("button", { name: "Edit when clause for Terminal: toggle" });
  const expression = screen.getByRole("textbox", { name: "When expression" });

  await whenTrigger.click();
  await userEvent.type(expression, "terminalFocus");
  await userEvent.type(expression, " &&");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();

  await userEvent.keyboard("{Escape}");
  await whenTrigger.click();

  await expect.element(expression).toHaveValue("terminalFocus");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

it("blocks visual When builder edits while the expression cannot be parsed", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  const pill = screen.getByRole("button", { name: /^Edit shortcut for Terminal: close:/ });
  await expect.element(pill).toBeVisible();
  (pill.element() as HTMLElement).focus();
  await screen.getByRole("button", { name: "Edit when clause for Terminal: close" }).click();
  const expression = screen.getByRole("textbox", { name: "When expression" });
  const addCondition = screen.getByRole("button", { name: "Condition", exact: true });
  const addGroup = screen.getByRole("button", { name: "Group", exact: true });
  const negate = screen.getByRole("button", { name: "Negate terminalFocus" });
  await expect.element(expression).toHaveValue("terminalFocus");

  await expression.fill("terminalFocus &&");
  const overlay = screen.getByText("Fix the expression above to continue editing visually.");
  await expect.element(overlay).toBeVisible();
  await expect.element(addCondition).toBeDisabled();
  await expect.element(addGroup).toBeDisabled();

  await negate.click({ force: true });
  await expect.element(expression).toHaveValue("terminalFocus &&");

  await expression.fill("terminalFocus");
  await expect.element(overlay).not.toBeInTheDocument();
  await expect.element(addCondition).toBeEnabled();
  await expect.element(addGroup).toBeEnabled();
  await negate.click();
  await expect.element(expression).toHaveValue("!terminalFocus");
});

it("filters actions and allows additional shortcuts for assigned commands", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  await screen.getByRole("button", { name: "Add shortcut" }).click();
  const dialog = page.getByRole("dialog", { name: "Command", exact: true });
  const search = dialog.getByRole("combobox", { name: "Search", exact: true });
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("sidebar.toggle");
  const assigned = page.getByRole("option", { name: /Sidebar: toggle/ });
  await expect.element(assigned).not.toHaveAttribute("aria-disabled", "true");
  await expect.element(assigned.element().querySelector("kbd")!).toBeVisible();
  await vi.waitFor(() => expect(page.getByRole("option").elements()).toHaveLength(1));
  await assigned.click();
  const command = screen.getByRole("combobox", { name: "Command", exact: true });
  await expect.element(command).toHaveTextContent("Sidebar: toggle");
  await command.click();
  await search.fill("composer.sendAlternate");
  await expect.element(page.getByRole("option", { name: /^Composer: / })).toBeVisible();
  await vi.waitFor(() => expect(page.getByRole("option").elements()).toHaveLength(1));
  await search.fill("no-such-action");
  await expect.element(page.getByText("No results found.")).toBeVisible();
  await search.fill("composer.cycleHost");
  const available = page.getByRole("option", { name: "Composer: cycle host" });
  await expect.element(available).not.toHaveAttribute("aria-disabled", "true");
  await available.click();
  await expect
    .element(screen.getByRole("combobox", { name: "Command", exact: true }))
    .toHaveTextContent("Composer: cycle host");
});

it("shows a command's alternate keys on one row, as glyphs, with its condition in words", async () => {
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  await using screen = await render(<KeybindingsSettingsPanel />);

  const chatNewKeys = page.getByRole("button", { name: /^Edit shortcut for Chat: new: / });
  await vi.waitFor(() => expect(chatNewKeys.elements()).toHaveLength(2));
  expect(page.getByText("Chat: new", { exact: true }).elements()).toHaveLength(1);
  await expect
    .element(
      screen
        .getByRole("button", { name: /^Edit shortcut for Focus next workspace area: / })
        .first(),
    )
    .toHaveTextContent("F6");
  await expect
    .element(
      screen.getByRole("button", { name: /^Edit shortcut for Queue: edit last queued message: / }),
    )
    .toHaveTextContent("Alt↑");
  // The keycap draws a glyph; the button's accessible name speaks it.
  await expect
    .element(
      screen.getByRole("button", {
        name: "Edit shortcut for Queue: edit last queued message: Alt+Up arrow",
      }),
    )
    .toBeVisible();
  // The condition is the default one, so it shows only once the row has focus.
  const condition = screen.getByRole("button", { name: "Edit when clause for Chat: new" });
  const reveal = condition.element().closest("[data-settings-reveal]")!;
  expect(reveal.hasAttribute("data-open")).toBe(false);
  expect(condition.element().closest("[inert]")).not.toBeNull();
  (chatNewKeys.first().element() as HTMLElement).focus();
  await vi.waitFor(() => expect(reveal.hasAttribute("data-open")).toBe(true));
  await expect.element(condition).toHaveTextContent("outside the terminal");
});

it("says in words, not behind an icon, that a browser may claim some shortcuts", async () => {
  await using _screen = await render(<KeybindingsSettingsPanel />);

  await expect
    .element(
      page.getByText(
        "The browser may claim some shortcuts first. The desktop app receives them all.",
      ),
    )
    .toBeVisible();
  // The sentence comes with the control that fixes it.
  await expect
    .element(page.getByRole("link", { name: "Get the desktop app" }))
    .toHaveAttribute("href", DESKTOP_DOWNLOAD_URL);
});

it.each([
  {
    name: "macOS",
    platform: "MacIntel",
    pills: [
      { ariaLabel: "Edit shortcut for Terminal: previous: Shift+Command+[", keys: ["⇧", "⌘", "["] },
      {
        ariaLabel: "Edit shortcut for Queue: edit last queued message: Option+Up arrow",
        keys: ["⌥", "↑"],
      },
      { ariaLabel: "Edit shortcut for Focus next workspace area: F6", keys: ["F6"] },
    ],
    otherPlatform: "Edit shortcut for Terminal: previous: Control+Option+[",
  },
  {
    name: "Linux",
    platform: "Linux x86_64",
    pills: [
      { ariaLabel: "Edit shortcut for Terminal: previous: Ctrl+Alt+[", keys: ["Ctrl", "Alt", "["] },
      {
        ariaLabel: "Edit shortcut for Queue: edit last queued message: Alt+Up arrow",
        keys: ["Alt", "↑"],
      },
      { ariaLabel: "Edit shortcut for Focus next workspace area: F6", keys: ["F6"] },
    ],
    otherPlatform: "Edit shortcut for Terminal: previous: Shift+Meta+[",
  },
])(
  "shows this platform's keys as glyph keycaps with spoken names, and leaves out another platform's default, on $name",
  async ({ platform, pills, otherPlatform }) => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    await using screen = await render(<KeybindingsSettingsPanel />);

    for (const expected of pills) {
      const button = screen.getByRole("button", { name: expected.ariaLabel, exact: true });
      await expect.element(button).toBeVisible();
      const kbdTexts = Array.from(
        button.element().querySelectorAll('[data-slot="kbd"]'),
        (el) => el.textContent,
      );
      expect(kbdTexts).toEqual(expected.keys);
    }
    // A default bound only on the other platform can never fire here, so it has no row.
    expect(
      screen.getByRole("button", { name: otherPlatform, exact: true }).elements(),
    ).toHaveLength(0);
  },
);

it("keeps an unsaved new keybinding open when another row's shortcut is saved", async () => {
  const mutate = vi.fn(async () => ({ _tag: "Success", value: [] }));
  await vi.mocked(atomCommands.useAtomCommand).withImplementation(
    () => mutate as never,
    async () => {
      await using screen = await render(<KeybindingsSettingsPanel />);

      await screen.getByRole("button", { name: "Add shortcut" }).click();
      await userEvent.keyboard("composer.cycleHost");
      await page.getByRole("option", { name: "Composer: cycle host" }).click();
      await expect
        .element(screen.getByRole("combobox", { name: "Command", exact: true }))
        .toHaveTextContent("Composer: cycle host");

      await existingPill.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      const saves = screen.getByRole("button", { name: "Save" });
      await vi.waitFor(() => expect(saves.elements()).toHaveLength(2));
      const rowSave = saves.elements().find((button) => !(button as HTMLButtonElement).disabled);
      (rowSave as HTMLButtonElement).click();
      await vi.waitFor(() =>
        expect(mutate).toHaveBeenLastCalledWith({
          environmentId: "env",
          input: expect.objectContaining({ command: "sidebar.toggle" }),
        }),
      );
      await act(async () => {
        await mutate.mock.results.at(-1)?.value;
      });
      await expect.element(screen.getByText("Saving")).not.toBeInTheDocument();

      expect(
        screen.getByRole("combobox", { name: "Command", exact: true }).elements(),
      ).toHaveLength(1);
    },
  );
});
