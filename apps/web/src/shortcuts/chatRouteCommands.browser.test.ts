import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import type { AnyRouter } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import { subscribePreviewAction, type PreviewAction } from "../components/preview/previewActionBus";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import * as chatThreadActions from "../lib/chatThreadActions";
import { isMacPlatform } from "../lib/utils";
import { useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryServerKeybindingsAtom } from "../state/server";
import * as session from "../state/session";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { installChatRouteCommands } from "./chatRouteCommands";
import { isCommandAvailable } from "./commandRegistry";
import { captureRunScope } from "./paletteRunScope";
import { hasCommandForKeyDown } from "./dispatcher";

vi.mock(import("../state/session"), { spy: true });
vi.mock(import("../lib/chatThreadActions"), { spy: true });

type Match = {
  readonly routeId: string;
  readonly pathname: string;
  readonly params?:
    | { readonly environmentId: string; readonly threadId: string }
    | { readonly draftId: string };
};

function routerAt(matches: Match[]) {
  const state = {
    matches,
    get location() {
      return { pathname: this.matches.at(-1)?.pathname ?? "/" };
    },
  };
  return {
    router: { state } as unknown as AnyRouter,
    navigate: (next: Match[]) => {
      state.matches = next;
    },
  };
}

const CHAT: Match[] = [
  { routeId: "__root__", pathname: "/" },
  { routeId: "/_chat", pathname: "/" },
];

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
  window.dispatchEvent(event);
  return event;
}

function pressMod(key: string): KeyboardEvent {
  const mac = isMacPlatform(navigator.platform);
  const event = new KeyboardEvent("keydown", {
    key,
    metaKey: mac,
    ctrlKey: !mac,
    cancelable: true,
    bubbles: true,
  });
  document.activeElement?.dispatchEvent(event);
  return event;
}

function selectThread(threadKey: string) {
  useThreadSelectionStore.getState().clearSelection();
  useThreadSelectionStore.getState().toggleThread(threadKey);
}

describe("chat route commands", () => {
  it("stays out of the way off the chat route and under modal pages", () => {
    const { router, navigate } = routerAt([{ routeId: "__root__", pathname: "/pair" }]);
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    stack.defer(() => useThreadSelectionStore.getState().clearSelection());
    selectThread("env:thread-1");

    expect(pressEscape().defaultPrevented).toBe(false);

    navigate([...CHAT, { routeId: "/_chat/settings", pathname: "/settings" }]);
    expect(pressEscape().defaultPrevented).toBe(false);
    expect(useThreadSelectionStore.getState().selectedThreadKeys.size).toBe(1);

    navigate(CHAT);
    expect(pressEscape().defaultPrevented).toBe(true);
  });

  it("leaves browser shortcuts to the app unless the focused right panel shows a browser", () => {
    const { router } = routerAt(CHAT);
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    const panel = document.createElement("div");
    panel.setAttribute("data-preview-panel-mode", "inline");
    const pullRequestTab = document.createElement("button");
    panel.append(pullRequestTab);
    document.body.append(panel);
    stack.defer(() => panel.remove());
    pullRequestTab.focus();

    for (const key of ["r", "l", "=", "+", "-", "0"]) {
      const event = pressMod(key);
      expect(event.defaultPrevented).toBe(false);
      // A widget that asks first, such as the terminal, must not give up a key nothing will run.
      expect(hasCommandForKeyDown(event)).toBe(false);
    }

    const browser = document.createElement("div");
    browser.setAttribute("data-preview-view", "");
    panel.append(browser);
    for (const key of ["r", "l", "=", "+", "-", "0"])
      expect(pressMod(key).defaultPrevented).toBe(true);
  });

  it("offers the preview commands from a palette row only while the preview is showing", () => {
    // Every environment grants the preview, so what decides is whether the preview is open.
    using _scope = vi.spyOn(session, "readEnvironmentScope").mockReturnValue(true);
    const threadRef = scopeThreadRef(EnvironmentId.make("env"), ThreadId.make("thread"));
    const router = {
      state: {
        matches: [
          { routeId: "__root__", pathname: "/", params: {} },
          {
            routeId: "/_chat",
            pathname: "/",
            params: { environmentId: threadRef.environmentId, threadId: threadRef.threadId },
          },
        ],
      },
    } as unknown as AnyRouter;
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    stack.defer(() => useRightPanelStore.setState({ byThreadKey: {} }));
    const offered = () =>
      (["preview.refresh", "preview.focusUrl", "preview.find"] as const).map((command) =>
        isCommandAvailable(command),
      );

    expect(offered()).toEqual([false, false, false]);

    useRightPanelStore.getState().open(threadRef, "preview");
    expect(offered()).toEqual([true, true, true]);

    useRightPanelStore.getState().open(threadRef, "diff");
    expect(offered()).toEqual([false, false, false]);
  });

  it("offers the preview commands for an unsent draft whose preview is showing", () => {
    // Every environment grants the preview, so what decides is whether the preview is open.
    using _scope = vi.spyOn(session, "readEnvironmentScope").mockReturnValue(true);
    const environmentId = EnvironmentId.make("local");
    const draftId = DraftId.make("draft-preview");
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId({ environmentId, projectId: ProjectId.make("active") }, draftId);
    const draftThreadId = useComposerDraftStore.getState().getDraftSession(draftId)!.threadId;
    const router = {
      state: {
        matches: [
          { routeId: "__root__", pathname: "/", params: {} },
          { routeId: "/_chat", pathname: "/", params: {} },
          { routeId: "/_chat/draft/$draftId", pathname: `/draft/${draftId}`, params: { draftId } },
        ],
      },
    } as unknown as AnyRouter;
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    stack.defer(() => useComposerDraftStore.getState().clearDraftThread(draftId));
    stack.defer(() => useRightPanelStore.setState({ byThreadKey: {} }));
    const offered = () =>
      (["preview.refresh", "preview.focusUrl", "preview.find"] as const).map((command) =>
        isCommandAvailable(command),
      );

    expect(offered()).toEqual([false, false, false]);

    useRightPanelStore.getState().open(scopeThreadRef(environmentId, draftThreadId), "preview");
    expect(offered()).toEqual([true, true, true]);
  });

  it("ends a queued palette command's scope when its draft moves to another machine at the same address", () => {
    // Every environment grants the preview, so what decides is whether the preview is open.
    using _scope = vi.spyOn(session, "readEnvironmentScope").mockReturnValue(true);
    const projectId = ProjectId.make("active");
    const draftId = DraftId.make("draft-retarget");
    const drafts = useComposerDraftStore.getState();
    drafts.setProjectDraftThreadId(
      { environmentId: EnvironmentId.make("mac"), projectId },
      draftId,
    );
    const router = {
      state: {
        matches: [
          { routeId: "__root__", pathname: "/", params: {} },
          { routeId: "/_chat", pathname: "/", params: {} },
          { routeId: "/_chat/draft/$draftId", pathname: `/draft/${draftId}`, params: { draftId } },
        ],
      },
      history: { location: { href: `/draft/${draftId}` }, subscribe: () => () => {} },
      subscribe: () => () => {},
    } as unknown as AnyRouter;
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    stack.defer(() => useComposerDraftStore.getState().clearDraftThread(draftId));

    const untouched = captureRunScope();
    stack.defer(untouched.dispose);
    expect(untouched.isValid()).toBe(true);

    const queued = captureRunScope();
    stack.defer(queued.dispose);
    // Auto balance picks the other machine: the address and the draft id stay as they were.
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId({ environmentId: EnvironmentId.make("linux"), projectId }, draftId);

    expect(useComposerDraftStore.getState().getDraftSession(draftId)?.environmentId).toBe("linux");
    expect(queued.isValid()).toBe(false);
  });

  it("leaves Find unclaimed on Diff but routes it to Files and Browser on a thread", () => {
    const { router } = routerAt([
      ...CHAT,
      {
        routeId: "/_chat/$environmentId/$threadId",
        pathname: "/local/thread-1",
        params: { environmentId: "local", threadId: "thread-1" },
      },
    ]);
    using _scope = vi.spyOn(session, "readEnvironmentScope").mockReturnValue(true);
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    const actions: PreviewAction[] = [];
    stack.defer(subscribePreviewAction((action) => actions.push(action)));
    const panel = document.createElement("div");
    panel.setAttribute("data-preview-panel-mode", "inline");
    const tab = document.createElement("button");
    tab.textContent = "Diff";
    const files = document.createElement("div");
    files.setAttribute("data-panel-find-responder", "");
    files.hidden = true;
    panel.append(tab, files);
    document.body.append(panel);
    stack.defer(() => panel.remove());
    tab.focus();

    expect(pressMod("f").defaultPrevented).toBe(false);
    expect(actions).toEqual([]);

    tab.textContent = "Files";
    files.hidden = false;
    expect(pressMod("f").defaultPrevented).toBe(true);
    expect(actions.splice(0)).toEqual(["find"]);

    files.hidden = true;
    const browser = document.createElement("div");
    browser.setAttribute("data-preview-view", "");
    browser.tabIndex = 0;
    panel.append(browser);
    browser.focus();

    expect(pressMod("f").defaultPrevented).toBe(true);
    expect(actions).toEqual(["find"]);
  });

  it("runs New Local bindings conditioned on draftThreadRoute only on a draft", () => {
    const { router, navigate } = routerAt([
      ...CHAT,
      { routeId: "/_chat/draft/$draftId", pathname: "/draft/d1", params: { draftId: "d1" } },
    ]);
    const keybindings = compileResolvedKeybindingsConfig([
      { key: "mod+j", command: "chat.newLocal", when: "draftThreadRoute" },
    ]);
    const get = appAtomRegistry.get.bind(appAtomRegistry);
    using _keybindings = vi
      .spyOn(appAtomRegistry, "get")
      .mockImplementation(((atom: Parameters<typeof get>[0]) =>
        atom === primaryServerKeybindingsAtom ? keybindings : get(atom)) as typeof get);
    using startNewThread = vi
      .spyOn(chatThreadActions, "startNewThreadFromContext")
      .mockResolvedValue(true);
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    (document.activeElement as HTMLElement | null)?.blur();

    expect(pressMod("j").defaultPrevented).toBe(true);
    expect(startNewThread).toHaveBeenCalledOnce();

    navigate([
      ...CHAT,
      {
        routeId: "/_chat/$environmentId/$threadId",
        pathname: "/local/thread-1",
        params: { environmentId: "local", threadId: "thread-1" },
      },
    ]);
    expect(pressMod("j").defaultPrevented).toBe(false);
    expect(startNewThread).toHaveBeenCalledOnce();
  });
});
