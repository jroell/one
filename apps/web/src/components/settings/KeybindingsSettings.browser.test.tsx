import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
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
const settingsScope = vi.hoisted(() => ({ kind: "environment" }));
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
      scope: { kind: settingsScope.kind, members: [] },
      environment,
      environments: [environment],
      connectedEnvironments: [environment],
      targets: [],
      target: null,
    };
  }) as never,
}));
// Mounting every default row takes seconds on a loaded CI runner and timed these tests out.
const shownCommands = new Set([
  "sidebar.toggle",
  "composer.sendBackground",
  "chat.citeSelection",
  "terminal.toggle",
  "terminal.previous",
  "thread.editQueuedMessage",
  "workspace.focusNext",
  "chat.new",
]);
vi.mock(import("./KeybindingsSettings.logic"), async (original) => {
  const logic = await original();
  return {
    ...logic,
    buildKeybindingRows: (...args) =>
      logic.buildKeybindingRows(...args).filter((row) => shownCommands.has(row.command)),
  };
});
import { KeybindingsSettingsPanel } from "./KeybindingsSettings";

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

it("keeps environment-wide keybindings read-only while a project is selected", async () => {
  settingsScope.kind = "project";
  try {
    await using screen = await render(<KeybindingsSettingsPanel />);

    await expect.element(screen.getByRole("button", { name: "Add shortcut" })).toBeDisabled();
    await expect
      .element(screen.getByText("Environment-wide setting. Select All projects to change it."))
      .toBeVisible();
  } finally {
    settingsScope.kind = "environment";
  }
});

it("finds a command with no shortcut in search and assigns one", async () => {
  const mutate = vi.fn(async () => ({ _tag: "Success", value: [] }));
  await vi.mocked(atomCommands.useAtomCommand).withImplementation(
    () => mutate as never,
    async () => {
      await using screen = await render(<KeybindingsSettingsPanel />);

      await userEvent.type(screen.getByRole("searchbox", { name: "Search shortcuts" }), "cite");
      await screen
        .getByRole("button", { name: "Edit shortcut for Chat: cite selection: Unassigned" })
        .click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await screen.getByRole("button", { name: "Save" }).click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: { command: "chat.citeSelection", key: expect.any(String) },
      });
    },
  );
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

it("adds a condition row that changes nothing until a variable is picked", async () => {
  await using screen = await render(
    <RegistryProvider>
      <KeybindingsSettingsPanel />
    </RegistryProvider>,
  );
  const expression = screen.getByRole("textbox", { name: "When expression" });

  // A default condition shows only while its row has focus.
  const pill = screen.getByRole("button", { name: /^Edit shortcut for Terminal: toggle:/ });
  await expect.element(pill).toBeVisible();
  (pill.element() as HTMLElement).focus();
  await screen.getByRole("button", { name: "Edit when clause for Terminal: toggle" }).click();
  await userEvent.type(expression, "!terminalFocus");
  await screen.getByRole("button", { name: "Condition" }).first().click();

  await expect.element(expression).toHaveValue("!terminalFocus");
  await expect.element(screen.getByRole("button", { name: "Negate condition" })).toBeVisible();

  await screen.getByRole("combobox").last().click();
  await screen.getByRole("option", { name: "terminalOpen" }).click();

  await expect.element(expression).toHaveValue("!terminalFocus && terminalOpen");
});
