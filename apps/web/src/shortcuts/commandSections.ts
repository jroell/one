import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import { msg } from "gt-react";

/** Headings shared by the command palette and the keyboard shortcuts sheet, in display order. */
export const COMMAND_SECTIONS = [
  { id: "thread", title: msg({ context: "command group heading" })`Thread` },
  { id: "chat", title: msg({ context: "command group heading" })`Chat` },
  { id: "composer", title: msg({ context: "command group heading" })`Composer` },
  { id: "approval", title: msg({ context: "command group heading" })`Approval` },
  { id: "view", title: msg({ context: "command group heading" })`View` },
  { id: "git", title: msg({ context: "command group heading" })`Git` },
  { id: "project", title: msg({ context: "command group heading" })`Project` },
  { id: "navigate", title: msg({ context: "command group heading" })`Navigate` },
  { id: "appearance", title: msg({ context: "command group heading" })`Appearance` },
  { id: "help", title: msg({ context: "command group heading" })`Help` },
] as const;

export type CommandSectionId = (typeof COMMAND_SECTIONS)[number]["id"];

const SECTION_BY_PREFIX: Readonly<Record<string, CommandSectionId>> = {
  thread: "thread",
  chat: "chat",
  composer: "composer",
  modelPicker: "composer",
  voiceChat: "composer",
  approval: "approval",
  terminal: "view",
  rightPanel: "view",
  threadPanel: "view",
  diff: "view",
  preview: "view",
  sidebar: "view",
  view: "view",
  workspaceMode: "view",
  pullRequest: "git",
  script: "project",
  navigation: "navigate",
  workspace: "navigate",
  commandPalette: "navigate",
  filePicker: "navigate",
  projectSearch: "navigate",
  usage: "navigate",
  editor: "navigate",
  theme: "appearance",
  appearance: "appearance",
  themeEditor: "appearance",
  shortcuts: "help",
};

const SECTION_BY_COMMAND: Partial<Record<KeybindingCommand, CommandSectionId>> = {
  "thread.steerQueuedMessage": "composer",
  "thread.editQueuedMessage": "composer",
  "thread.copyReference": "git",
  "composer.branch": "git",
  "composer.workspace": "git",
  "composer.previousWorktree": "git",
};

/** The heading a command sits under, so a shortcut and its palette row never disagree. */
export function commandSectionFor(command: KeybindingCommand): CommandSectionId {
  return (
    SECTION_BY_COMMAND[command] ??
    SECTION_BY_PREFIX[String(command).split(".")[0] ?? ""] ??
    "navigate"
  );
}
