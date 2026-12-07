import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { useEffect, useRef, type RefObject } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { useCommandPaletteStore } from "../commandPaletteStore";
import { useClientSettings } from "../hooks/useSettings";
import { resolveShortcutCommand, shortcutLabelForCommand } from "../keybindings";
import { getTerminalFocusOwner } from "../lib/terminalFocus";
import { registerCommandHandlers, type CommandRunContext } from "../shortcuts/commandRegistry";
import { isOpeningPlaying } from "../shortcuts/dispatcher";

const HOLD_THRESHOLD_MS = 300;

function shouldFinishDictationOnRelease(mode: "auto" | "hold" | "toggle", elapsedMs: number) {
  return mode === "hold" || (mode === "auto" && elapsedMs >= HOLD_THRESHOLD_MS);
}

type SpeechActions = {
  available: boolean;
  state: VoiceInputState;
  start(): Promise<void>;
  stop(): Promise<void>;
  cancel(): void;
};

export type DictationKeyHandlers = {
  keydown(event: KeyboardEvent): void;
  keyup(event: KeyboardEvent): void;
  blur(): void;
};

type ShortcutInput = {
  keybindings: ResolvedKeybindingsConfig;
  speech: SpeechActions;
  disabled: boolean;
  terminalOpen: boolean;
  modelPickerOpen: boolean;
  /** Resolve the chord as if the preview had focus; the keys arrive relayed from its guest. */
  previewFocus?: boolean;
  /** When set, the chord targets this editor only while it has focus. */
  targetRef?: RefObject<HTMLElement | null>;
  /** An editor outside this document reports whether it holds the keyboard. */
  ownsFocus?: () => boolean;
  /** Receives handlers that replay keys an outside editor relayed, as if typed here. */
  subscribeKeys?: (handlers: DictationKeyHandlers) => () => void;
};

// Several editors can bind the chord; the busy one, then the focused one, then the untargeted one wins.
const shortcutTargets = new Map<symbol, () => ShortcutInput>();

function ownsShortcut(id: symbol) {
  const entries = [...shortcutTargets];
  const busy = entries.find(([, read]) => {
    const phase = read().speech.state.phase;
    return phase !== "idle" && phase !== "error";
  });
  if (busy) return busy[0] === id;
  const focused =
    entries.find(([, read]) => read().ownsFocus?.()) ??
    entries.find(([, read]) => read().targetRef?.current?.contains(document.activeElement));
  if (focused) return focused[0] === id;
  return entries.find(([, read]) => !read().targetRef && !read().ownsFocus)?.[0] === id;
}

const isShown = (element: HTMLElement | null | undefined): element is HTMLElement =>
  !!element?.isConnected && element.getClientRects().length > 0;

// The editor with its own focus signal (the preview's annotation field) that held the keyboard
// when the palette opened. The palette then takes focus, and the signal drops with it.
let focusOwnerAtPaletteOpen: symbol | null = null;
useCommandPaletteStore.subscribe((state, previous) => {
  if (!state.open || previous.open) return;
  focusOwnerAtPaletteOpen =
    [...shortcutTargets].find(([, read]) => read().ownsFocus?.() === true)?.[0] ?? null;
});

/**
 * The editor a palette row starts dictation in while none is recording: the one holding focus
 * when the palette opened, else the page's own composer. An editor with its own focus signal
 * counts only if that signal said so at open; one not on screen never qualifies.
 */
function idleStartTarget(context: CommandRunContext | undefined): symbol | null {
  const opener = context ? context.opener : document.activeElement;
  const shown = [...shortcutTargets]
    .map(([id, read]) => [id, read()] as const)
    .filter(([, input]) => !input.targetRef || isShown(input.targetRef.current));
  const focusOwner = context
    ? focusOwnerAtPaletteOpen
    : (shown.find(([, input]) => input.ownsFocus?.() === true)?.[0] ?? null);
  const holder =
    (opener ? shown.find(([, input]) => input.targetRef?.current?.contains(opener)) : undefined) ??
    shown.find(([id, input]) => id === focusOwner && input.ownsFocus !== undefined);
  if (holder) return holder[0];
  return shown.find(([, input]) => !input.targetRef && !input.ownsFocus)?.[0] ?? null;
}

const targetScope = (field: HTMLElement | null | undefined) =>
  field?.closest('[role="dialog"]') ?? field;

// Keys an outside editor (the preview guest) relays arrive on window, so remember their editor.
const relayedFrom = new WeakMap<Event, symbol>();

// Escape inside another shown dictation editor, or the dialog hosting it, belongs to that editor;
// Escape inside any other dialog belongs to that dialog, so it closes before dictation cancels.
// The editor itself is checked before dialogs, since one dialog can host several editors.
function inOtherShortcutTarget(id: symbol, event: Event) {
  const source = relayedFrom.get(event);
  if (source) return source !== id;
  const target = event.target;
  if (!(target instanceof Node)) return false;
  const own = shortcutTargets.get(id)?.().targetRef?.current;
  const others = [...shortcutTargets]
    .filter(([other]) => other !== id)
    .map(([, read]) => read().targetRef?.current)
    .filter((field): field is HTMLElement => !!field?.getClientRects().length);
  for (const scope of [(field?: HTMLElement | null) => field, targetScope]) {
    if (scope(own)?.contains(target)) return false;
    if (others.some((field) => scope(field)?.contains(target))) return true;
  }
  const dialog = (target instanceof Element ? target : target.parentElement)?.closest(
    '[role="dialog"]',
  );
  return !!dialog && !dialog.contains(own ?? null);
}

export function useDictationShortcut(input: ShortcutInput) {
  const id = useRef(Symbol("dictation-target"));
  const subscribeKeys = input.subscribeKeys;
  const mode = useClientSettings((settings) => settings.voiceShortcutMode);
  const current = useRef(input);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes committed actions to the window keyboard listener and shortcut registry
  useEffect(() => {
    current.current = input;
  });
  const generation = useRef(0);
  const pressed = useRef<{
    generation: number;
    code: string;
    modifiers: string[];
    startedAt: number;
    mode: typeof mode;
    starting: Promise<void>;
  } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the window keyboard listeners and dictation target registry entry
  useEffect(() => {
    if (typeof window === "undefined") return;
    let disposed = false;
    shortcutTargets.set(id.current, () => current.current);
    const finish = (event: KeyboardEvent | null) => {
      const press = pressed.current;
      if (!press) return;
      // macOS can omit the letter keyup while Command is held; releasing a chord modifier ends it too.
      if (event && (event.code || event.key) !== press.code && !press.modifiers.includes(event.key))
        return;
      pressed.current = null;
      if (shouldFinishDictationOnRelease(press.mode, performance.now() - press.startedAt)) {
        void press.starting.then(() => {
          if (!disposed && generation.current === press.generation)
            return current.current.speech.stop();
        });
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      // The first key press on a fresh launch lifts the opening and does nothing else.
      if (isOpeningPlaying()) return;
      if (!ownsShortcut(id.current)) return;
      if (event.isComposing || event.keyCode === 229) return;
      const { speech } = current.current;
      if (
        event.defaultPrevented ||
        isCommandPaletteOpen() ||
        (event.target instanceof Element && event.target.closest("[data-keybinding-capture]"))
      )
        return;
      if (
        event.key === "Escape" &&
        (pressed.current !== null ||
          (speech.state.phase !== "idle" && speech.state.phase !== "error")) &&
        !inOtherShortcutTarget(id.current, event)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        pressed.current = null;
        generation.current += 1;
        speech.cancel();
        return;
      }
      const { keybindings, terminalOpen, modelPickerOpen, disabled } = current.current;
      const previewFocus = current.current.previewFocus ?? false;
      const command = resolveShortcutCommand(event, keybindings, {
        matchCommand: (candidate) => candidate === "composer.dictation",
        readContext: () => ({
          terminalFocus: getTerminalFocusOwner() !== null,
          terminalOpen,
          modelPickerOpen,
          previewFocus,
          previewOpen: previewFocus,
          ...(previewFocus ? { editableFocus: true } : {}),
        }),
      });
      if (command !== "composer.dictation") return;
      const canStart = speech.state.phase === "idle" || speech.state.phase === "error";
      if (canStart && (!speech.available || disabled)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || (!canStart && speech.state.phase !== "recording")) return;
      // macOS may omit the previous non-modifier keyup while Command is held.
      pressed.current = null;
      generation.current += 1;
      if (speech.state.phase === "recording") {
        void speech.stop();
        return;
      }
      pressed.current = {
        generation: generation.current,
        code: event.code || event.key,
        modifiers: ["Alt", "Control", "Meta", "Shift"].filter((key) => event.getModifierState(key)),
        startedAt: performance.now(),
        mode,
        starting: speech.start(),
      };
    };
    // The palette's row calls this: start when idle, finish when recording, with no key to hold.
    // The key path above cannot do that in hold mode, where only a release ends a recording.
    // A recording is finished by its own editor. Starting is left to the editor the user was in.
    const canToggle = (context?: CommandRunContext) => {
      const { speech, disabled } = current.current;
      const busy = [...shortcutTargets].find(([, read]) => {
        const phase = read().speech.state.phase;
        return phase !== "idle" && phase !== "error";
      });
      if (busy) return busy[0] === id.current && speech.state.phase === "recording";
      if (!speech.available || disabled) return false;
      return idleStartTarget(context) === id.current;
    };
    const toggle = (context?: CommandRunContext) => {
      if (!canToggle(context)) return false;
      const { speech } = current.current;
      pressed.current = null;
      generation.current += 1;
      if (speech.state.phase === "recording") void speech.stop();
      else void speech.start();
    };
    const disposeRow = registerCommandHandlers({
      "composer.dictation": { run: toggle, canRun: canToggle },
    });
    const onKeyUp = (event: KeyboardEvent) => {
      if (isOpeningPlaying()) return;
      finish(event);
    };
    const onBlur = () => finish(null);
    const relay = (event: KeyboardEvent) => {
      relayedFrom.set(event, id.current);
      window.dispatchEvent(event);
    };
    const unsubscribe = subscribeKeys?.({
      keydown: relay,
      keyup: relay,
      blur: onBlur,
    });
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      disposed = true;
      pressed.current = null;
      shortcutTargets.delete(id.current);
      disposeRow();
      unsubscribe?.();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [mode, subscribeKeys]);

  return shortcutLabelForCommand(input.keybindings, "composer.dictation", {
    context: { terminalFocus: false, terminalOpen: input.terminalOpen },
  });
}
