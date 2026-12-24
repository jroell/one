import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import type { ComposerHandleRef } from "../../composerHandleContext";
import type { BranchToolbarHandle } from "../BranchToolbar";
import { closeOpenPopups } from "../ui/open-popups";
import type { ChatComposerHandle } from "./ChatComposer";
import type { ChatShortcutCommands, ChatShortcutDefinition } from "./useChatShortcuts";

const COMPOSER_SHORTCUT_KEYS = [
  "modelPicker.toggle",
  "composer.increaseEffort",
  "composer.decreaseEffort",
  "composer.host",
  "composer.effort",
  "composer.mode",
  "composer.workspace",
  "composer.branch",
  "composer.previousWorktree",
] as const satisfies readonly KeybindingCommand[];

export const COMPOSER_SHORTCUT_COMMANDS: ReadonlySet<KeybindingCommand> = new Set(
  COMPOSER_SHORTCUT_KEYS,
);

/** Chords that open or step the composer's controls and its branch toolbar. Held keys do not repeat them. */
export function composerShortcutCommands(
  composerRef: ComposerHandleRef,
  branchToolbarRef: { readonly current: BranchToolbarHandle | null },
): ChatShortcutCommands {
  // Without a mounted composer or branch toolbar the chord does nothing, so a row for it is unavailable.
  const composerMounted = () => composerRef.current !== null;
  const branchToolbarMounted = () => branchToolbarRef.current !== null;
  const openControl = (control: Parameters<ChatComposerHandle["openControl"]>[0]) => ({
    run: ({ event }: { readonly event: { readonly repeat: boolean } }) => {
      if (!event.repeat) composerRef.current?.openControl(control);
    },
    canRun: composerMounted,
  });
  return {
    "modelPicker.toggle": {
      run: ({ event }) => {
        if (event.repeat || !composerRef.current) return;
        if (!composerRef.current.isModelPickerOpen()) closeOpenPopups();
        composerRef.current.toggleModelPicker();
      },
      canRun: composerMounted,
    },
    "composer.increaseEffort": {
      run: ({ event }) => {
        if (!event.repeat) composerRef.current?.stepReasoningEffort(1);
      },
      canRun: composerMounted,
    },
    "composer.decreaseEffort": {
      run: ({ event }) => {
        if (!event.repeat) composerRef.current?.stepReasoningEffort(-1);
      },
      canRun: composerMounted,
    },
    "composer.host": openControl("composer.host"),
    "composer.effort": openControl("composer.effort"),
    "composer.mode": openControl("composer.mode"),
    "composer.workspace": openControl("composer.workspace"),
    "composer.branch": {
      run: ({ event }) => {
        if (!event.repeat) branchToolbarRef.current?.openBranchPicker();
      },
      canRun: branchToolbarMounted,
    },
    "composer.previousWorktree": {
      run: ({ event }) => {
        if (!event.repeat) branchToolbarRef.current?.usePreviousWorktree();
      },
      canRun: branchToolbarMounted,
    },
  } satisfies Record<(typeof COMPOSER_SHORTCUT_KEYS)[number], ChatShortcutDefinition>;
}
