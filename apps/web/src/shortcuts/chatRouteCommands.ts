import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import { msg, mSource, type M } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { isPreviewAvailableFor } from "../browser/previewRuntime";
import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { useComposerDraftStore } from "../composerDraftStore";
import { dispatchPreviewAction, type PreviewAction } from "../components/preview/previewActionBus";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { isBrowserSurfaceFocused, isPanelFindAvailable } from "../lib/previewFocus";
import {
  resolveScopedNewThreadProjectRef,
  shouldCreateNewThreadInCurrentProject,
} from "../components/Sidebar.logic";
import {
  createNewThreadHandler,
  readLastUsedProjectKey,
  resolveDefaultProjectRef,
} from "../hooks/useHandleNewThread";
import { createScratchProjectActions } from "../hooks/useScratchProject";
import { getClientSettings } from "../hooks/useSettings";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { readNewThreadProjectRef } from "../lib/newThreadProject";
import {
  pickableProjectGroups,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { isRightPanelOpen, selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  buildSidebarProjectSnapshots,
  resolveSidebarProjectScopeKeys,
} from "../sidebarProjectGrouping";
import { readProjects, readThreadShell } from "../state/entities";
import { defaultProjectFallbackReadyAtom } from "../state/projects";
import { readPagePanelRef } from "../state/pagePanel";
import { environmentPresentations } from "../state/presentation";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { readEnvironmentScope } from "../state/session";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { registerCommandHandlers } from "./commandRegistry";
import { setRunScopeSource } from "./paletteRunScope";
import { type CommandHandler, type CommandHandlers, registerCommands } from "./dispatcher";

const CHAT_ROUTE_ID = "/_chat";

/**
 * New-thread and preview commands, live while a chat route is showing and no
 * modal page (Settings, Usage) covers it. Everything is read at event time, so
 * the scope is registered once instead of re-registering on every store change.
 */
export function installChatRouteCommands(router: AnyRouter, m: M = mSource): () => void {
  const handleNewThread = createNewThreadHandler(router);
  const scratch = createScratchProjectActions({
    environments: () =>
      [...appAtomRegistry.get(environmentPresentations.presentationsAtom)].map(
        ([environmentId, presentation]) => ({ ...presentation, environmentId }),
      ),
    primaryEnvironmentId: () => appAtomRegistry.get(primaryEnvironmentIdAtom),
    registry: appAtomRegistry,
    handleNewThread,
  });

  const readRouteTarget = () => resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const readRouteThreadRef = () => {
    const target = readRouteTarget();
    return target?.kind === "server" ? target.threadRef : null;
  };
  const readRouteThreadKey = () => {
    const target = readRouteTarget();
    if (!target) return null;
    return target.kind === "server" ? scopedThreadKey(target.threadRef) : `draft:${target.draftId}`;
  };
  // A draft can be retargeted to another machine without its URL or id changing, so a queued
  // palette command also compares the machine and thread the draft resolves to.
  const readRunScopeThreadKey = () => {
    const target = readRouteTarget();
    if (target?.kind !== "draft") return readRouteThreadKey();
    const draft = useComposerDraftStore.getState().getDraftSession(target.draftId);
    return `draft:${target.draftId}:${draft?.environmentId ?? ""}:${draft?.threadId ?? ""}`;
  };
  const readRouteEnvironmentId = () => {
    const target = readRouteTarget();
    if (!target) return null;
    return target.kind === "server"
      ? target.threadRef.environmentId
      : (useComposerDraftStore.getState().getDraftSession(target.draftId)?.environmentId ?? null);
  };
  // The thread the right panel is keyed by: a draft's panel lives under the draft's own thread id.
  const readPanelThreadRef = () => {
    const target = readRouteTarget();
    if (target?.kind !== "draft") return readRouteThreadRef();
    const draft = useComposerDraftStore.getState().getDraftSession(target.draftId);
    return draft ? scopeThreadRef(draft.environmentId, draft.threadId) : null;
  };
  const readPreviewOpen = () => {
    const threadRef = readPanelThreadRef();
    // Store-only on purpose: the URL-aware arbitration lives in ChatView's
    // preview toggle, which the action bus reaches.
    return threadRef
      ? selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, threadRef) === "preview"
      : false;
  };
  const readThreadContext = () => {
    const lastUsedProjectKey = readLastUsedProjectKey();
    const target = readRouteTarget();
    const drafts = useComposerDraftStore.getState();
    const activeThread = target?.kind === "server" ? readThreadShell(target.threadRef) : null;
    const activeDraftThread = target
      ? target.kind === "server"
        ? drafts.getDraftThread(target.threadRef)
        : drafts.getDraftSession(target.draftId)
      : null;
    return {
      activeDraftThread,
      activeThread: activeThread ?? undefined,
      defaultProjectRef: resolveDefaultProjectRef(
        readProjects(),
        useUiStateStore.getState().projectOrder,
        lastUsedProjectKey,
        appAtomRegistry.get(defaultProjectFallbackReadyAtom(lastUsedProjectKey)),
        selectProjectGroupingSettings(getClientSettings()),
      ),
      handleNewThread: (ref: ScopedProjectRef) => handleNewThread(readNewThreadProjectRef(ref)),
    };
  };
  // Grouped like the sidebar, so the shortcut and the New thread button agree.
  const readProjectGroups = (excludedEnvironmentIds: ReadonlySet<EnvironmentId>) =>
    buildSidebarProjectSnapshots(
      {
        projects: readProjects(),
        excludedEnvironmentIds,
        groupScratchProjects: true,
        settings: selectProjectGroupingSettings(getClientSettings()),
        primaryEnvironmentId: appAtomRegistry.get(primaryEnvironmentIdAtom),
        resolveEnvironmentLabel: () => null,
      },
      m,
    );
  const canOperatePreview = (environmentId: EnvironmentId) =>
    readEnvironmentScope(environmentId, AuthPreviewOperateScope);

  const claim = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  // Each command's work is one function with no key in it, so a key and a palette row run the same one.
  const startNewLocalNow = () => {
    // With no current or open project, such as when every project is archived, pick one.
    void startNewThreadFromContext(readThreadContext()).then((started) => {
      if (!started) openCommandPalette({ open: "new-thread-in" });
    });
  };
  const readScratchEnvironmentId = () => {
    const { activeThread, activeDraftThread } = readThreadContext();
    return scratch.scratchEnvironmentId(
      activeThread?.environmentId ?? activeDraftThread?.environmentId ?? null,
    );
  };
  const startNewWithoutProjectNow = () => {
    const environmentId = readScratchEnvironmentId();
    if (environmentId === null) return false;
    void scratch.startScratchThread(environmentId);
  };
  const startNewNow = () => {
    const { sidebarExcludedEnvironmentIds, sidebarProjectScopeKeys } = useUiStateStore.getState();
    const excludedEnvironmentIds = new Set(sidebarExcludedEnvironmentIds);
    const groups = readProjectGroups(excludedEnvironmentIds);
    const settings = getClientSettings();
    const scopeKeys = new Set(
      resolveSidebarProjectScopeKeys({
        groups,
        keys: sidebarProjectScopeKeys,
        settings: selectProjectGroupingSettings(settings),
      }),
    );
    const { activeThread, activeDraftThread } = readThreadContext();
    const visibleGroups = pickableProjectGroups(groups);
    const hasEnvironmentFilter = excludedEnvironmentIds.size > 0;
    const scopedProjectRef = resolveScopedNewThreadProjectRef({
      shiftKey: false,
      scopedProjectGroups:
        hasEnvironmentFilter && visibleGroups.length === 1
          ? visibleGroups
          : settings.boringSidebarEnabled
            ? []
            : visibleGroups.filter((group) => scopeKeys.has(group.projectKey)),
      viewed: activeThread ?? activeDraftThread,
    });
    if (scopedProjectRef) {
      void handleNewThread(readNewThreadProjectRef(scopedProjectRef));
      return;
    }
    if (
      !shouldCreateNewThreadInCurrentProject(
        hasEnvironmentFilter,
        visibleGroups.length,
        groups.length,
      )
    ) {
      openCommandPalette({ open: "new-thread-in" });
      return;
    }
    startNewLocalNow();
  };
  const togglePreviewNow = () => {
    const threadRef = readPanelThreadRef();
    if (!threadRef || (!canOperatePreview(threadRef.environmentId) && !readPreviewOpen())) {
      return;
    }
    if (!isPreviewAvailableFor(threadRef.environmentId)) {
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title: m(msg("Preview is desktop-only")),
          description: m(msg("Open One in the desktop app to use the in-app preview.")),
        }),
      );
      return;
    }
    dispatchPreviewAction("toggle-panel");
  };
  const canOperateRoutePreview = () => {
    const environmentId = readRouteEnvironmentId();
    return environmentId !== null && canOperatePreview(environmentId);
  };
  const previewActionNow = (action: PreviewAction) => {
    if (canOperateRoutePreview()) dispatchPreviewAction(action);
  };

  const startNewLocal: CommandHandler = (event) => {
    claim(event);
    startNewLocalNow();
  };

  const previewCommand =
    (action: PreviewAction): CommandHandler =>
    (event) => {
      claim(event);
      previewActionNow(action);
    };

  const browserCommands: CommandHandlers = {
    "preview.refresh": previewCommand("refresh"),
    "preview.focusUrl": previewCommand("focus-url"),
    "preview.zoomIn": previewCommand("zoom-in"),
    "preview.zoomOut": previewCommand("zoom-out"),
    "preview.resetZoom": previewCommand("reset-zoom"),
  };

  const onChatRoute = () =>
    router.state.matches.some((match) => match.routeId === CHAT_ROUTE_ID) &&
    !router.state.matches.some((match) => isAppModalPage(match.pathname));

  // The preview listens for these only while it is showing, so a closed preview is not offered.
  const previewRow = (action: PreviewAction) => ({
    run: () => previewActionNow(action),
    canRun: () => onChatRoute() && readPreviewOpen() && canOperateRoutePreview(),
  });
  const disposeRunScope = setRunScopeSource({
    readLocation: () => router.history.location.href,
    readThreadKey: readRunScopeThreadKey,
    subscribe: (listener) => {
      const stopHistory = router.history.subscribe(listener);
      const stopResolved = router.subscribe("onResolved", listener);
      const stopDrafts = useComposerDraftStore.subscribe(listener);
      return () => {
        stopHistory();
        stopResolved();
        stopDrafts();
      };
    },
  });
  const disposeRows = registerCommandHandlers({
    "chat.newLocal": { run: startNewLocalNow, canRun: onChatRoute },
    "chat.newWithoutProject": {
      run: startNewWithoutProjectNow,
      canRun: () => onChatRoute() && readScratchEnvironmentId() !== null,
    },
    "chat.new": { run: startNewNow, canRun: onChatRoute },
    "preview.toggle": { run: togglePreviewNow, canRun: onChatRoute },
    "preview.refresh": previewRow("refresh"),
    "preview.focusUrl": previewRow("focus-url"),
    "preview.find": previewRow("find"),
  });

  const disposeKeys = registerCommands(
    {
      ...browserCommands,
      "chat.newLocal": startNewLocal,
      "chat.newWithoutProject": (event) => {
        if (readScratchEnvironmentId() === null) return;
        claim(event);
        startNewWithoutProjectNow();
      },
      "chat.new": (event) => {
        claim(event);
        startNewNow();
      },
      "preview.toggle": (event) => {
        claim(event);
        togglePreviewNow();
      },
      "preview.find": (event) => {
        claim(event);
        dispatchPreviewAction("find");
      },
    },
    {
      when: () => onChatRoute() && !isCommandPaletteOpen(),
      available: (command) => {
        if (command in browserCommands) return isBrowserSurfaceFocused();
        if (command !== "preview.find") return true;
        if (!isPanelFindAvailable()) return false;
        const environmentId = readRouteEnvironmentId();
        return environmentId !== null && canOperatePreview(environmentId);
      },
      context: () => {
        const threadRef = readRouteThreadRef();
        return {
          terminalOpen: threadRef
            ? selectThreadTerminalUiState(
                useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
                threadRef,
              ).terminalOpen
            : false,
          rightPanelOpen: isRightPanelOpen(
            threadRef ?? readPagePanelRef(router.state.location.pathname),
          ),
          previewOpen: readPreviewOpen(),
          draftThreadRoute: readRouteTarget()?.kind === "draft",
        };
      },
      onKeyDown: (event) => {
        if (event.key !== "Escape") return false;
        const selection = useThreadSelectionStore.getState();
        if (selection.selectedThreadKeys.size === 0) return false;
        event.preventDefault();
        selection.clearSelection();
      },
    },
  );
  return () => {
    disposeKeys();
    disposeRows();
    disposeRunScope();
  };
}
