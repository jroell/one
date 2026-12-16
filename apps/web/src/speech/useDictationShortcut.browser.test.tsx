import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
} from "@t3tools/shared/keybindings";
import { createRef, useRef, useState, type RefObject } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../test/render";
import { dispatchCommandPalette, useCommandPaletteStore } from "../commandPaletteStore";
import { ComposerStashMenu } from "../components/chat/ComposerStashMenu";
import { OwnerWindowContext } from "../lib/ownerWindow";
import { isCommandAvailable, runRegisteredCommand } from "../shortcuts/commandRegistry";
import { readPaletteRunContext } from "../shortcuts/paletteRunScope";
import { useDictationSubmissionShortcut } from "./useDictationSubmissionShortcut";
import { useDictationShortcut } from "./useDictationShortcut";

const settings = vi.hoisted(() => ({ mode: "hold" as "hold" | "auto" | "toggle" }));
vi.mock("../hooks/useSettings", () => ({ useClientSettings: () => settings.mode }));

type ShortcutInput = Parameters<typeof useDictationShortcut>[0];

function Probe({
  speech,
  targetRef,
  subscribeKeys,
  ownsFocus,
  keybindings = DEFAULT_RESOLVED_KEYBINDINGS,
  onSubmitKey,
}: {
  keybindings?: ShortcutInput["keybindings"];
  speech: ShortcutInput["speech"];
  targetRef?: RefObject<HTMLElement | null>;
  subscribeKeys?: ShortcutInput["subscribeKeys"];
  ownsFocus?: () => boolean;
  onSubmitKey?: (event: KeyboardEvent) => void;
}) {
  useDictationSubmissionShortcut({
    enabled: !!onSubmitKey,
    onKeyDown: (event) => onSubmitKey?.(event),
  });
  useDictationShortcut({
    keybindings,
    speech,
    disabled: false,
    terminalOpen: false,
    modelPickerOpen: false,
    ...(targetRef ? { targetRef } : {}),
    ...(subscribeKeys ? { subscribeKeys, ownsFocus: ownsFocus ?? (() => true) } : {}),
  });
  return null;
}

const press = (repeat = false) =>
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "D",
      code: "KeyD",
      ctrlKey: !/Mac/i.test(navigator.platform),
      metaKey: /Mac/i.test(navigator.platform),
      shiftKey: true,
      cancelable: true,
      repeat,
    }),
  );

function actions(available: boolean, mode: typeof settings.mode = "hold") {
  settings.mode = mode;
  const stop = vi.fn(async () => {});
  return {
    available,
    state: { phase: "idle" as const, error: null, errorAction: null },
    start: vi.fn(async () => {}),
    stop,
    bindRecording: () => ({ stop, cancel: () => {} }),
    cancel: vi.fn(),
  };
}

it("stops on a new press when the OS omitted keyup, but ignores autorepeat", async () => {
  const speech = actions(true);
  await using screen = await render(<Probe speech={speech} />);
  expect(press()).toBe(false);
  expect(speech.start).toHaveBeenCalledOnce();
  await screen.rerender(
    <Probe speech={{ ...speech, state: { ...speech.state, phase: "recording" } }} />,
  );
  press(true);
  expect(speech.stop).not.toHaveBeenCalled();
  press();
  expect(speech.stop).toHaveBeenCalledOnce();
});

it("stops the draft that started a hold when the chord is released after its editor unmounts", async () => {
  const speech = actions(true);
  const bound = { stop: vi.fn(async () => {}), cancel: vi.fn() };
  speech.bindRecording = () => bound;
  await using screen = await render(<Probe speech={speech} />);
  press();
  await screen.unmount();
  window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" }));
  await speech.start.mock.results[0]?.value;
  expect(bound.stop).toHaveBeenCalledOnce();
  expect(speech.stop).not.toHaveBeenCalled();
});

it("cancels the draft that started a hold on Escape after another editor replaced it", async () => {
  const speech = actions(true);
  const bound = { stop: vi.fn(async () => {}), cancel: vi.fn() };
  speech.bindRecording = () => bound;
  await using screen = await render(<Probe key="first" speech={speech} />);
  press();
  await screen.rerender(<Probe key="second" speech={actions(true)} />);
  window.dispatchEvent(escape());
  expect(bound.cancel).toHaveBeenCalledOnce();
});

it("finishes a released hold after startup even if the chord was pressed again while preparing", async () => {
  const speech = actions(true);
  let finishStart!: () => void;
  const startup = new Promise<void>((resolve) => {
    finishStart = resolve;
  });
  speech.start.mockReturnValue(startup);
  await using screen = await render(<Probe speech={speech} />);
  press();
  await screen.rerender(
    <Probe speech={{ ...speech, state: { ...speech.state, phase: "preparing" } }} />,
  );
  window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" }));
  press();
  window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" }));
  finishStart();
  await startup;
  expect(speech.start).toHaveBeenCalledOnce();
  expect(speech.stop).toHaveBeenCalledOnce();
});

it.each([
  { mode: "hold", heldMs: 0, stops: 1 },
  { mode: "auto", heldMs: 300, stops: 1 },
  { mode: "auto", heldMs: 299, stops: 0 },
] as const)(
  "ends a $mode press held $heldMs ms when a chord modifier is released without the letter keyup",
  async ({ mode, heldMs, stops }) => {
    const speech = actions(true, mode);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    await using _screen = await render(<Probe speech={speech} />);
    using clock = vi.spyOn(performance, "now").mockReturnValue(0);
    press();
    clock.mockReturnValue(heldMs);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", code: "AltLeft" }));
    await speech.start.mock.results[0]?.value;
    expect(speech.stop).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", code: "MetaLeft" }));
    await speech.start.mock.results[0]?.value;
    expect(speech.stop).toHaveBeenCalledTimes(stops);
  },
);

const escape = () =>
  new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });

const recording = () => ({
  ...actions(true),
  state: { phase: "recording" as const, error: null, errorAction: null },
});

it("cancels the recording on Escape outside other shown dictation editors", async () => {
  const speech = recording();
  const reviewRef = createRef<HTMLTextAreaElement>();
  const commentRef = createRef<HTMLTextAreaElement>();
  await using screen = await render(
    <>
      <Probe speech={speech} targetRef={reviewRef} />
      <Probe speech={actions(true)} targetRef={commentRef} />
      <input aria-label="Search" />
      <div role="dialog" aria-label="Pull request">
        <textarea aria-label="Review" ref={reviewRef} />
        <div hidden>
          <textarea aria-label="Comment" ref={commentRef} />
        </div>
        <button type="button">Submit</button>
      </div>
    </>,
  );
  for (const control of [
    screen.getByRole("textbox", { name: "Search" }).element(),
    screen.getByRole("button", { name: "Submit" }).element(),
  ]) {
    if (!(control instanceof HTMLElement)) throw new Error("expected a focusable control");
    control.focus();
    control.dispatchEvent(escape());
  }
  expect(speech.cancel).toHaveBeenCalledTimes(2);
});

it("starts and finishes dictation from the palette command in hold mode, with no key event", async () => {
  const speech = actions(true, "hold");
  const keyEvents = vi.fn();
  await using screen = await render(<Probe speech={speech} />);
  window.addEventListener("keydown", keyEvents, true);
  window.addEventListener("keyup", keyEvents, true);
  using _keys = {
    [Symbol.dispose]: () => {
      window.removeEventListener("keydown", keyEvents, true);
      window.removeEventListener("keyup", keyEvents, true);
    },
  };

  expect(isCommandAvailable("composer.dictation")).toBe(true);
  expect(runRegisteredCommand("composer.dictation")).toBe(true);
  expect(speech.start).toHaveBeenCalledOnce();
  expect(speech.stop).not.toHaveBeenCalled();

  await screen.rerender(
    <Probe speech={{ ...speech, state: { ...speech.state, phase: "recording" } }} />,
  );
  expect(runRegisteredCommand("composer.dictation")).toBe(true);

  expect(speech.stop).toHaveBeenCalledOnce();
  expect(speech.start).toHaveBeenCalledOnce();
  expect(keyEvents).not.toHaveBeenCalled();
});

it("offers no dictation command while dictation is off", async () => {
  const speech = actions(false);
  await using _screen = await render(<Probe speech={speech} />);

  expect(isCommandAvailable("composer.dictation")).toBe(false);
  expect(runRegisteredCommand("composer.dictation")).toBe(false);
  expect(speech.start).not.toHaveBeenCalled();
});

it("starts dictation from the palette in the editor that had focus, never in the newest or a hidden one", async () => {
  const main = actions(true);
  const side = actions(true);
  const hidden = actions(true);
  const sideRef = createRef<HTMLDivElement>();
  const hiddenRef = createRef<HTMLDivElement>();
  await using screen = await render(
    <>
      <Probe speech={main} />
      <div ref={sideRef}>
        <textarea aria-label="Side chat" />
      </div>
      <Probe speech={side} targetRef={sideRef} />
      <div ref={hiddenRef} hidden>
        <textarea aria-label="Hidden thread" />
      </div>
      <Probe speech={hidden} targetRef={hiddenRef} />
      <input aria-label="Main composer" />
    </>,
  );
  const opener = (name: string) => {
    const element = screen.getByRole("textbox", { name }).element();
    if (!(element instanceof HTMLElement)) throw new Error("expected a text field");
    return element;
  };

  expect(runRegisteredCommand("composer.dictation", { opener: opener("Side chat") })).toBe(true);
  expect(side.start).toHaveBeenCalledOnce();

  expect(runRegisteredCommand("composer.dictation", { opener: opener("Main composer") })).toBe(
    true,
  );
  expect(runRegisteredCommand("composer.dictation", { opener: null })).toBe(true);
  expect(main.start).toHaveBeenCalledTimes(2);

  expect(side.start).toHaveBeenCalledOnce();
  expect(hidden.start).not.toHaveBeenCalled();
});

it("starts dictation from the palette in the annotation editor only if it owned focus when the palette opened", async () => {
  const main = actions(true);
  const annotation = actions(true);
  const guest = { focused: false };
  const subscribeKeys = () => () => {};
  using _palette = {
    [Symbol.dispose]: () =>
      useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true),
  };
  await using screen = await render(
    <>
      <Probe speech={main} />
      <Probe speech={annotation} subscribeKeys={subscribeKeys} ownsFocus={() => guest.focused} />
      <div data-preview-panel-mode="inline">
        <input aria-label="Preview address" />
      </div>
    </>,
  );
  const openPalette = () => {
    useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
    dispatchCommandPalette({ _tag: "SetOpen", open: true });
    return readPaletteRunContext();
  };
  const address = screen.getByRole("textbox", { name: "Preview address" }).element();
  if (!(address instanceof HTMLElement)) throw new Error("expected a text field");

  // Focus is in the panel's address bar, so the annotation field had lost it.
  address.focus();
  expect(runRegisteredCommand("composer.dictation", openPalette())).toBe(true);
  expect(main.start).toHaveBeenCalledOnce();
  expect(annotation.start).not.toHaveBeenCalled();

  // The guest field held focus when the palette opened; the palette then took it.
  address.blur();
  guest.focused = true;
  const context = openPalette();
  guest.focused = false;
  expect(runRegisteredCommand("composer.dictation", context)).toBe(true);
  expect(annotation.start).toHaveBeenCalledOnce();
  expect(main.start).toHaveBeenCalledOnce();
});

it("does not start dictation from a bare key pressed while the opening plays, and starts once it has lifted", async () => {
  const speech = actions(true);
  const bareKey = () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "d", code: "KeyD", cancelable: true }),
    );
  await using _screen = await render(
    <Probe
      speech={speech}
      keybindings={compileResolvedKeybindingsConfig([{ key: "d", command: "composer.dictation" }])}
    />,
  );
  // index.html sets this before app code runs; the opening removes it as it lifts.
  document.documentElement.dataset.oneOpening = "";
  try {
    expect(bareKey()).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "d", code: "KeyD" }));
    expect(speech.start).not.toHaveBeenCalled();
  } finally {
    delete document.documentElement.dataset.oneOpening;
  }

  expect(bareKey()).toBe(false);
  expect(speech.start).toHaveBeenCalledOnce();
});

function StashComposer({ speech }: { speech: ShortcutInput["speech"] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(true);
  return (
    <>
      <Probe speech={speech} />
      <button type="button">Thread row</button>
      <form ref={formRef}>
        <textarea aria-label="Composer" />
        <button type="button">Stop voice input</button>
      </form>
      {open && (
        <ComposerStashMenu
          composerFormRef={formRef}
          entries={[]}
          stashShortcutLabel={null}
          onClose={() => setOpen(false)}
          onRestore={() => {}}
          onDelete={() => {}}
        />
      )}
    </>
  );
}

it.each([
  ["textbox", "Composer"],
  ["button", "Stop voice input"],
] as const)(
  "closes the open stash drawer on Escape from the %s %s before cancelling dictation",
  async (role, name) => {
    const speech = recording();
    await using screen = await render(<StashComposer speech={speech} />);
    const control = screen.getByRole(role, { name }).element() as HTMLElement;
    await act(async () => control.focus());
    await userEvent.keyboard("{Escape}");
    await expect
      .element(screen.getByRole("list", { name: "Stashed prompts" }))
      .not.toBeInTheDocument();
    expect(speech.cancel).not.toHaveBeenCalled();
    await act(async () => control.focus());
    await userEvent.keyboard("{Escape}");
    expect(speech.cancel).toHaveBeenCalledOnce();
  },
);

it("cancels dictation on Escape from a control the open stash drawer does not serve", async () => {
  const speech = recording();
  await using screen = await render(<StashComposer speech={speech} />);
  const row = screen.getByRole("button", { name: "Thread row" }).element() as HTMLElement;
  await act(async () => row.focus());
  await userEvent.keyboard("{Escape}");
  expect(speech.cancel).toHaveBeenCalledOnce();
  await expect.element(screen.getByRole("list", { name: "Stashed prompts" })).toBeInTheDocument();
});

it("leaves Escape to an open find bar unless the terminal has focus outside it", async () => {
  const speech = recording();
  await using screen = await render(
    <>
      <Probe speech={speech} />
      <div data-thread-find-bar>
        <input aria-label="Find in thread" />
      </div>
      <input aria-label="Thread row" />
      <div data-terminal-owner="drawer">
        <textarea aria-label="Terminal" />
        <div role="search">
          <input aria-label="Find in terminal" />
        </div>
      </div>
    </>,
  );
  for (const [name, cancels] of [
    ["Thread row", 0],
    ["Terminal", 1],
    ["Find in terminal", 1],
  ] as const) {
    const control = screen.getByLabelText(name).element() as HTMLElement;
    control.focus();
    control.dispatchEvent(escape());
    expect(speech.cancel).toHaveBeenCalledTimes(cancels);
  }
});

it("routes pop-out Escape to dictation and leaves Enter to the focused editor", async () => {
  const view = window.open("about:blank", "", "popup,width=480,height=320");
  if (!view) throw new Error("expected a pop-out window");
  using _popout = { [Symbol.dispose]: () => view.close() };
  const submit = vi.fn();
  const speech = recording();
  await using _screen = await render(
    <OwnerWindowContext value={view}>
      <Probe speech={speech} onSubmitKey={submit} />
    </OwnerWindowContext>,
  );
  const field = view.document.createElement("textarea");
  view.document.body.append(field);
  const Key = (view as typeof window).KeyboardEvent;
  view.document.body.dispatchEvent(new Key("keydown", { key: "Enter", bubbles: true }));
  expect(submit).toHaveBeenCalledTimes(1);
  field.focus();
  field.dispatchEvent(new Key("keydown", { key: "Enter", bubbles: true }));
  expect(submit).toHaveBeenCalledTimes(1);
  const cancel = new Key("keydown", { key: "Escape", bubbles: true, cancelable: true });
  expect(field.dispatchEvent(cancel)).toBe(false);
  expect(speech.cancel).toHaveBeenCalledOnce();
});
