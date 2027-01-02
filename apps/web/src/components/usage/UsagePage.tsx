import { ChatGptUsageButton } from "../settings/ChatGptUsageButton";
import { usesChatGptSharing } from "@t3tools/shared/usageLimits";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { useAtomValue } from "@effect/atom-react";
import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import * as Atom from "effect/reactivity/Atom";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  USAGE_CONTRACT_VERSION,
  type UsageProviderKind,
  type UsageSummaryInput,
} from "@t3tools/contracts/usage";
import { CircleAlertIcon, ChevronDownIcon, InfoIcon, SlidersHorizontalIcon } from "lucide-react";
import { T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { type CSSProperties, Fragment, useEffect, useEffectEvent, useRef, useState } from "react";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  updatingProvidersLabel,
  usageEnvironmentProgress,
  usageLoadingState,
} from "@t3tools/client-runtime/state/usage-progress";

import {
  isCompatibleUsageContractVersion,
  isModelCostUnknown,
  type DailyTotals,
  type HourlyTotals,
  type MergedUsage,
} from "@t3tools/shared/usageMerge";

import { cn } from "../../lib/utils";
import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../../hooks/useOrderWhileOpen";
import { usePrimarySettings } from "../../hooks/useSettings";
import { resolveHour12 } from "../../timestampFormat";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentPresentations } from "../../state/presentation";
import { primaryServerKeybindingsAtom, serverEnvironment } from "../../state/server";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { shortcutLabelForCommand } from "../../keybindings";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { useUsage } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  enumerateDays,
  enumerateHourStarts,
  formatCount,
  formatDateTimeShort,
  formatDayShort,
  formatPercent,
  formatTokens,
  formatUsd,
  makeWindow,
} from "@t3tools/shared/usageFormat";
import {
  formatUsageContractMismatch,
  formatCacheSavings,
  usageSourceMessages,
} from "@t3tools/shared/usageFormatCopy";
import { useNavigate } from "@tanstack/react-router";
import { Button, InlineButton } from "../ui/button";
import { ProjectPinButton } from "../ProjectPinButton";
import { isLayerOpenAboveAppModal } from "../chat/composerFocusRedirect";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { Skeleton } from "../ui/skeleton";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import type { UsageAccessPrompt } from "@t3tools/client-runtime/state/usage-access";
import { UsageAccessQuestion } from "./UsageAccessDialog";
import { UsageLimitsSection } from "./UsageLimits";
import { UsagePriceOverrides } from "./UsagePriceOverrides";
import { UsageProviderChart } from "./UsageProviderChart";
import { SpeedPremium, UsageModelDialog } from "./UsageModelDialog";
import { UsageShareBar } from "./UsageShareBar";
import { UsageOverviewHeadline } from "./UsageOverviewHeadline";
import {
  recalledProviderCount,
  recalledSnapshot,
  rememberProviderCount,
  pruneSnapshots,
  rememberSnapshot,
  selectionKey,
  type UsageContributor,
  usageViewKey,
} from "./usageSkeletonMemory";
import { UsageControlsProvider, UsageControlsSlot } from "./usageControls";
import { UsageSwitch } from "./UsageSwitch";
import { transitionView } from "./usageViewTransition";
import { anyRefreshPending, usePendingRefreshes } from "./usePendingRefreshes";
import {
  breakdownHourLabel,
  costTypeSegments,
  leadingProvider,
  modelShare,
  sortModelsByTokens,
  speedCostSegments,
  tokenTypeSegments,
  wholePercent,
} from "./usageBreakdown";
import {
  METRIC_OPTIONS,
  WINDOW_OPTIONS,
  resolveUsageShortcut,
  type UsageMetric,
} from "./usageShortcuts";
import {
  PROVIDER_ORDER,
  PROVIDER_PRESENTATION,
  providersWithUsage,
  rankProvidersByMetric,
} from "./usageProviders";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
  type UsagePagePreferences,
} from "./usagePagePreferences";

function isUsageMetric(value: string | null | undefined): value is UsageMetric {
  return METRIC_OPTIONS.some((option) => option.value === value);
}

function isUsageWindowDays(value: number): value is UsagePagePreferences["windowDays"] {
  return WINDOW_OPTIONS.some((option) => option.days === value);
}

const providerLabel = (provider: UsageProviderKind) => PROVIDER_PRESENTATION[provider].label;

function usageLoading(
  showingKept: boolean,
  selectedEnvironments: Parameters<typeof usageLoadingState>[0],
  refreshingUsage: boolean,
  hiddenProviders: ReadonlySet<UsageProviderKind>,
) {
  if (showingKept) {
    return { partial: true, everyProvider: true, providers: new Set<UsageProviderKind>() };
  }
  const state = usageLoadingState(selectedEnvironments, refreshingUsage);
  const providers = new Set([...state.providers].filter((p) => !hiddenProviders.has(p)));
  return {
    partial: state.everyProvider || providers.size > 0,
    everyProvider: state.everyProvider,
    providers,
  };
}

/** Keep dialog selection outside UsagePage so opening/closing rerenders only its host. */
const selectedUsageModelKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("usage:selected-model-key"),
);

function selectUsageModel(key: string | null): void {
  appAtomRegistry.set(selectedUsageModelKeyAtom, key);
}

function UsageModelDialogHost({
  models,
  onSetPrice,
  ...dialogProps
}: Omit<Parameters<typeof UsageModelDialog>[0], "model" | "onSetPrice" | "onClose"> & {
  readonly models: MergedUsage["models"];
  readonly onSetPrice: (model: string) => void;
}) {
  const selectedKey = useAtomValue(selectedUsageModelKeyAtom);
  const model =
    selectedKey === null
      ? undefined
      : models.find((candidate) => `${candidate.provider}:${candidate.model}` === selectedKey);
  const isOpen = model !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the shared selected-model atom on unmount or when the model leaves the results, so its return does not reopen the dialog
  useEffect(() => {
    if (!isOpen) return;
    return () => selectUsageModel(null);
  }, [isOpen]);
  if (model === undefined) return null;
  return (
    <UsageModelDialog
      {...dialogProps}
      model={model}
      onSetPrice={() => {
        selectUsageModel(null);
        onSetPrice(model.model);
      }}
      onClose={() => selectUsageModel(null)}
    />
  );
}

export function UsagePage() {
  const [preferences, setPreferences] = useState(readUsagePagePreferences);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const hour12 = usePrimarySettings((settings) => resolveHour12(settings.timestampFormat));
  const gt = useGT();
  const navigate = useNavigate();
  const locale = useLocale();
  const m = useMessages();
  const shortcutTitle = (
    option: (typeof METRIC_OPTIONS)[number] | (typeof WINDOW_OPTIONS)[number],
  ) => {
    const shortcut = shortcutLabelForCommand(keybindings, option.command, {
      context: { usagePageOpen: true },
    });
    return shortcut ? gt`${{ label: m(option.label) }} (${{ shortcut }})` : m(option.label);
  };
  const [windowSelection, setWindowSelection] = useState(() => ({
    days: preferences.windowDays,
    window: makeWindow(
      preferences.windowDays,
      undefined,
      preferences.windowDays === 1 ? "hour" : "day",
    ),
  }));
  const metric = preferences.metric;
  const showingLimits = metric === "limits";
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Shown on the page and the refresh icon only; the automatic refresh never disables the button.
  const [pendingRefreshes, trackRefresh] = usePendingRefreshes();
  const [limitsNow, setLimitsNow] = useState(() => Date.now());
  const refreshingRef = useRef(false);
  const modalActionsRef = useRef<DialogPrimitive.Root.Actions | null>(null);
  const [priceDialog, setPriceDialog] = useState<{ readonly model?: string } | null>(null);
  const [selectedEnvironmentIds, setSelectedEnvironmentIds] =
    useState<ReadonlySet<EnvironmentId> | null>(null);
  const hiddenProviders = new Set(preferences.hiddenProviders);
  const { days: windowDays, window } = windowSelection;
  const isPast24Hours = windowDays === 1;
  const {
    merged: answeredUsage,
    environments,
    selectedEnvironments,
    shown,
    isPartial,
    refresh,
  } = useUsage(window, selectedEnvironmentIds, hiddenProviders);
  // With nothing answered yet, the last settled figures for this view stand in, and the page
  // updates them in place.
  const contributors = selectedEnvironments
    .filter((environment) => environment.canReadDiagnostics)
    .map((environment) => ({
      id: environment.environmentId,
      generation: environment.generation,
      modelFilter: JSON.stringify(
        appAtomRegistry.get(serverEnvironment.usageModelFilterAtom(environment.environmentId)) ??
          null,
      ),
    }));
  const viewKey = usageViewKey({
    contributors,
    hiddenProviders,
    windowDays,
    timeZone: window.timeZone,
    resolution: window.resolution,
  });
  // Every environment, not only the selected ones: a removed one is simply absent from this list.
  const currentGenerations = environments
    .filter((environment) => environment.canReadDiagnostics)
    .map((environment) => `${environment.environmentId}@${environment.generation}`)
    .join(",");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- evicts kept figures whose environment was removed, replaced or lost its confirmed grant
  useEffect(() => {
    pruneSnapshots(
      new Map(
        currentGenerations
          .split(",")
          .filter((entry) => entry !== "")
          .map((entry) => {
            const at = entry.lastIndexOf("@");
            return [entry.slice(0, at), entry.slice(at + 1)] as const;
          }),
      ),
    );
  }, [currentGenerations]);
  const carried = shown ?? recalledSnapshot<NonNullable<typeof shown>>(viewKey);
  const merged = carried?.merged ?? answeredUsage;
  const shownWindow = carried?.window ?? window;
  const shownHourly = shownWindow.resolution === "hour";
  const refreshingUsage = isRefreshing && !showingLimits;
  const showingKept = carried !== null && carried.window !== window;
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const presentationsWithProviders = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  const accessPrompts: UsageAccessPrompt[] = selectedEnvironments.flatMap((environment) =>
    environment.accessRequests.map((request) => ({
      environmentId: environment.environmentId,
      environmentLabel: environment.label,
      instanceId: request.instanceId,
      driver: request.driver,
    })),
  );

  const canReadDiagnostics = selectedEnvironments.some(
    (environment) => environment.canReadDiagnostics,
  );

  const updatePreferences = (patch: Partial<UsagePagePreferences>) => {
    setPreferences((current) => ({ ...current, ...patch }));
    saveUsagePagePreferences(patch);
  };
  const selectWindow = (days: number) => {
    if (!isUsageWindowDays(days)) return;
    updatePreferences({ windowDays: days });
    setWindowSelection({
      days,
      window: makeWindow(days, undefined, days === 1 ? "hour" : "day"),
    });
  };
  const selectMetric = (nextMetric: UsageMetric) =>
    transitionView(() => {
      if (nextMetric === "limits") setLimitsNow(Date.now());
      updatePreferences({ metric: nextMetric });
    });
  const refreshLimits = (automatic = false) =>
    // Settled so the timestamp still advances when a refresh throws.
    settlePromise(() =>
      Promise.all(
        Array.from(presentations, ([environmentId, presentation]) => {
          if (selectedEnvironmentIds !== null && !selectedEnvironmentIds.has(environmentId)) return;
          if (presentation.connection.phase === "connected" && presentation.serverConfig !== null) {
            return trackRefresh(
              environmentId,
              refreshUsageLimits(
                environmentId,
                () =>
                  refreshProviders({
                    environmentId,
                    input: { limitsOnly: true, fresh: !automatic },
                  }),
                automatic,
              ),
            );
          }
        }),
      ),
    ).then((result) => {
      setLimitsNow(Date.now());
      if (!AsyncResult.isSuccess(result)) throw Cause.squash(result.cause);
    });
  const onUsageKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    )
      return;

    const command = resolveUsageShortcut(event, keybindings);
    if (command === null || isLayerOpenAboveAppModal()) return;
    if (command === "usage.open") {
      event.preventDefault();
      event.stopPropagation();
      modalActionsRef.current?.close();
      return;
    }
    const metricOption = METRIC_OPTIONS.find((option) => option.command === command);
    const periodOption = WINDOW_OPTIONS.find((option) => option.command === command);
    if (!metricOption && (!periodOption || showingLimits)) return;

    event.preventDefault();
    event.stopPropagation();
    if (metricOption) selectMetric(metricOption.value);
    if (periodOption) selectWindow(periodOption.days);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window capture keydown listener for usage metric, period, and close shortcuts
  useEffect(() => {
    globalThis.window.addEventListener("keydown", onUsageKeyDown, true);
    return () => globalThis.window.removeEventListener("keydown", onUsageKeyDown, true);
  }, []);

  const refreshWindow = () => {
    if (refreshingRef.current) return;

    if (showingLimits) {
      refreshingRef.current = true;
      setIsRefreshing(true);
      void refreshLimits().finally(() => {
        refreshingRef.current = false;
        setIsRefreshing(false);
      });
      return;
    }
    const nextWindow = makeWindow(windowDays, undefined, isPast24Hours ? "hour" : "day");
    if (
      nextWindow.sinceDay !== window.sinceDay ||
      nextWindow.untilDay !== window.untilDay ||
      nextWindow.sinceTime !== window.sinceTime ||
      nextWindow.untilTime !== window.untilTime
    ) {
      setWindowSelection({ days: windowDays, window: nextWindow });
    }
    refreshingRef.current = true;
    setIsRefreshing(true);
    void refresh(nextWindow).finally(() => {
      refreshingRef.current = false;
      setIsRefreshing(false);
    });
  };
  const connectedLimitIds = [...presentations]
    .filter(
      ([environmentId, presentation]) =>
        presentation.connection.phase === "connected" &&
        presentation.serverConfig !== null &&
        (selectedEnvironmentIds === null || selectedEnvironmentIds.has(environmentId)),
    )
    .map(([environmentId]) => environmentId);
  const connectedLimitsEnvironments = environmentIdsKey(connectedLimitIds);
  // Progress follows the environments selected now: a refresh still pending for one of them shows
  // it, and one left behind by a deselected or disconnected environment does not.
  const autoRefreshing = anyRefreshPending(pendingRefreshes, connectedLimitIds);
  const refreshActive = showingLimits
    ? isRefreshing || autoRefreshing
    : isRefreshing || isPartial || showingKept || carried === null;
  const autoRefreshLimits = useEffectEvent(() => {
    void refreshLimits(true);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes provider limits from the server when the connected environment set changes
  useEffect(() => {
    if (showingLimits && connectedLimitsEnvironments) autoRefreshLimits();
  }, [showingLimits, connectedLimitsEnvironments]);

  const days = enumerateDays(shownWindow.sinceDay, shownWindow.untilDay);
  const hours =
    shownWindow.sinceTime === undefined || shownWindow.untilTime === undefined
      ? []
      : enumerateHourStarts(shownWindow.sinceTime, shownWindow.untilTime);
  const showChatGptSharing =
    !hiddenProviders.has("codex") &&
    [...presentationsWithProviders].some(
      ([id, presentation]) =>
        (selectedEnvironmentIds === null || selectedEnvironmentIds.has(id)) &&
        (presentation.serverConfig?.providers ?? []).some(usesChatGptSharing),
    );

  const windowLabel =
    shownHourly && shownWindow.sinceTime !== undefined && shownWindow.untilTime !== undefined
      ? gt`${{ start: formatDateTimeShort(shownWindow.sinceTime, shownWindow.timeZone, hour12, locale) }} to ${{ end: formatDateTimeShort(shownWindow.untilTime, shownWindow.timeZone, hour12, locale) }}`
      : gt`${{ start: formatDayShort(shownWindow.sinceDay, locale) }} to ${{ end: formatDayShort(shownWindow.untilDay, locale) }}`;
  const windowOptionLabel = WINDOW_OPTIONS.find((option) => option.days === windowDays)?.label;
  // The header is the sheet's own chrome: where you are, the three views, refresh and close.
  const topbarContent = (
    <div className="usage-header-row">
      <h1 className="usage-title">
        <T>Usage</T>
      </h1>
      <UsageSwitch
        label={gt`Usage metric`}
        value={metric}
        options={METRIC_OPTIONS.map((option) => ({
          value: option.value,
          label: m(option.label),
          title: shortcutTitle(option),
        }))}
        onChange={(value) => {
          if (isUsageMetric(value)) selectMetric(value);
        }}
      />
      <span className="usage-refresh" data-refreshing={refreshActive ? "" : undefined}>
        <Button
          onClick={refreshWindow}
          aria-label={showingLimits ? gt`Refresh limits` : gt`Refresh usage`}
          aria-busy={isRefreshing}
          disabled={isRefreshing || (!showingLimits && !canReadDiagnostics)}
          size="icon-sm"
          variant="ghost"
        >
          <RefreshIcon size="sm" refreshing={refreshActive} />
        </Button>
      </span>
    </div>
  );

  // What the view is about: which machines and providers, and over what period. Limits are always
  // current, so they have no period.
  const usageControls = (
    <>
      <div role="group" aria-label={gt`Usage filters`} className="usage-chips">
        <UsageEnvironmentFilter
          environments={environments}
          selectedEnvironments={selectedEnvironments}
          selectedEnvironmentIds={selectedEnvironmentIds}
          onSelectionChange={setSelectedEnvironmentIds}
          showUsageStatus={!showingLimits}
          refreshing={refreshingUsage}
          isPartial={isPartial}
          duplicateSources={merged.duplicateSources}
          contractMismatches={merged.contractMismatches}
          onOpenModelPrices={() => setPriceDialog({})}
        />
        <UsageProviderFilter
          hiddenProviders={hiddenProviders}
          onChange={(next) => updatePreferences({ hiddenProviders: next })}
        />
      </div>
      {showingLimits ? null : (
        <div className="usage-period">
          <span className="usage-window-label">{windowLabel}</span>
          <UsageSwitch
            className="usage-period-switch"
            label={gt`Usage period`}
            value={String(windowDays)}
            options={WINDOW_OPTIONS.map((option) => ({
              value: String(option.days),
              label: m(option.label),
              title: shortcutTitle(option),
            }))}
            onChange={(value) => selectWindow(Number(value))}
          />
          <div className="usage-select usage-period-select">
            <Select
              value={String(windowDays)}
              onValueChange={(value) => selectWindow(Number(value))}
            >
              <SelectTrigger
                aria-label={gt`Usage period`}
                size="compact"
                variant="ghost"
                className="w-auto min-w-0"
              >
                <SelectValue>{windowOptionLabel && m(windowOptionLabel)}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {WINDOW_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.days}
                    value={String(option.days)}
                    title={shortcutTitle(option)}
                  >
                    {m(option.label)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>
      )}
    </>
  );

  return (
    <AppRouteModal label={gt`Usage`} actionsRef={modalActionsRef}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center gap-1 border-b ps-5 pe-2">
          {topbarContent}
          <AppRouteModalClose />
        </header>

        <div className="usage-scroll flex min-h-0 flex-1 flex-col">
          <ScrollArea className="min-h-0 flex-1" observeContent>
            <WorkspacePageContainer width="wide" className="usage-page">
              <UsageControlsProvider value={usageControls}>
                {selectedEnvironments.length === 0 ? (
                  <div className="usage-stack">
                    <UsageControlsSlot />
                    <p className="text-sm text-muted-foreground">
                      {environments.length === 0
                        ? showingLimits
                          ? gt`Connect an environment to see limits.`
                          : gt`Connect an environment to see usage.`
                        : showingLimits
                          ? gt`Select an environment to see limits.`
                          : gt`Select an environment to see usage.`}
                    </p>
                    {environments.length === 0 ? (
                      <div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void navigate({ to: "/settings/connections" })}
                        >
                          {gt`Add an environment`}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : showingLimits ? (
                  <UsageLimitsSection
                    selectedEnvironmentIds={selectedEnvironmentIds}
                    hiddenProviders={hiddenProviders}
                    now={limitsNow}
                    accessPrompts={accessPrompts}
                    refreshing={isRefreshing || autoRefreshing}
                    onRetry={refreshWindow}
                  />
                ) : accessPrompts.length > 0 ? (
                  <UsageAccessQuestion prompts={accessPrompts} />
                ) : carried === null ? (
                  <UsageSkeleton
                    providerCount={recalledProviderCount(
                      selectionKey(
                        selectedEnvironmentIds,
                        hiddenProviders,
                        environments.map((environment) => environment.environmentId),
                      ),
                      4,
                    )}
                  />
                ) : !canReadDiagnostics ? (
                  <div className="usage-stack">
                    <UsageControlsSlot />
                    <div className="space-y-2 py-12 text-center text-sm text-muted-foreground">
                      {selectedEnvironments.map((environment) => (
                        <p key={environment.environmentId}>
                          {selectedEnvironments.length > 1
                            ? gt`${{ environment: environment.label }}: ${{ error: environment.error }}`
                            : environment.error}
                        </p>
                      ))}
                    </div>
                  </div>
                ) : (
                  <UsageOverview
                    merged={merged}
                    shownWindow={shownWindow}
                    hour12={hour12}
                    days={days}
                    hours={hours}
                    showingKept={showingKept}
                    metric={metric === "tokens" ? "tokens" : "cost"}
                    selectedEnvironments={selectedEnvironments}
                    hiddenProviders={hiddenProviders}
                    refreshingUsage={refreshingUsage}
                    showChatGptSharing={showChatGptSharing}
                    selectionKey={selectionKey(
                      selectedEnvironmentIds,
                      hiddenProviders,
                      environments.map((environment) => environment.environmentId),
                    )}
                    viewKey={viewKey}
                    contributors={contributors}
                    onSelectModel={selectUsageModel}
                    onOpenModelPrices={() => setPriceDialog({})}
                  />
                )}
              </UsageControlsProvider>
            </WorkspacePageContainer>
          </ScrollArea>
        </div>
      </div>
      {showingLimits ? null : (
        <UsageModelDialogHost
          models={merged.models}
          environments={shown?.environments ?? selectedEnvironments}
          metric={metric === "tokens" ? "tokens" : "cost"}
          chartWindow={{
            days,
            hours,
            resolution: shownHourly ? "hour" : "day",
            timeZone: shownWindow.timeZone,
            referenceTime: shownWindow.untilTime,
            hour12,
          }}
          onSetPrice={(model) => setPriceDialog({ model })}
        />
      )}
      {priceDialog ? (
        <UsagePriceOverrides
          usage={environments}
          initialSelectedEnvironmentIds={selectedEnvironmentIds}
          initialModel={priceDialog.model}
          onOpenChange={(open) => {
            if (!open) setPriceDialog(null);
          }}
        />
      ) : null}
    </AppRouteModal>
  );
}

function UsageOverview({
  merged,
  shownWindow,
  hour12,
  days,
  hours,
  showingKept,
  metric,
  selectedEnvironments,
  hiddenProviders,
  refreshingUsage,
  showChatGptSharing,
  selectionKey: selection,
  viewKey,
  contributors,
  onSelectModel,
  onOpenModelPrices,
}: {
  readonly merged: MergedUsage;
  readonly shownWindow: UsageSummaryInput;
  readonly hour12: boolean;
  readonly days: readonly string[];
  readonly hours: readonly string[];
  readonly showingKept: boolean;
  readonly metric: "tokens" | "cost";
  readonly selectedEnvironments: readonly EnvironmentUsageStatus[];
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly refreshingUsage: boolean;
  readonly showChatGptSharing: boolean;
  readonly selectionKey: string;
  readonly viewKey: string;
  readonly contributors: readonly UsageContributor[];
  readonly onSelectModel: (key: string) => void;
  readonly onOpenModelPrices: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const [breakdown, setBreakdown] = useState<"model" | "time">("model");
  // A provider row lights its series in the chart and sets the others back. The pointer does it
  // while over the row, a tap or Enter keeps it until the next one, and keyboard focus does it
  // too; Escape clears all of them.
  const [hoveredProvider, setHoveredProvider] = useState<UsageProviderKind | null>(null);
  const [pinnedProvider, setPinnedProvider] = useState<UsageProviderKind | null>(null);
  const [focusedRow, setFocusedRow] = useState<UsageProviderKind | null>(null);
  // The provider a pin was dropped for, until the next pin, so the status line can say so.
  const [clearedPin, setClearedPin] = useState<UsageProviderKind | null>(null);
  const announcedProvider = pinnedProvider ?? focusedRow;
  const focusedProvider = hoveredProvider ?? announcedProvider;
  const togglePinned = (provider: UsageProviderKind) => {
    setClearedPin(null);
    setPinnedProvider((current) => (current === provider ? null : provider));
  };
  const shownHourly = shownWindow.resolution === "hour";
  const loading = usageLoading(showingKept, selectedEnvironments, refreshingUsage, hiddenProviders);
  // Copy the primitive; JSX reads of loading.partial would merge all derivations into one compiler cache
  // scope.
  const loadingPartial = loading.partial === true;
  const unpricedShare = formatPercent(merged.costQuality.unpricedShare, undefined, locale);
  const loadingProviders = new Set(
    PROVIDER_ORDER.filter((provider) => loading.everyProvider || loading.providers.has(provider)),
  );
  const providersWithData = new Set(providersWithUsage(merged.providers));
  // Only loading.providers excludes hidden providers without data. Filter a fresh array so the compiler can
  // cache independently.
  const activeProviders = [...PROVIDER_ORDER].filter(
    (provider) => providersWithData.has(provider) || loading.providers.has(provider),
  );
  // A row that left the list (another period or filter) can no longer clear its own pin, hover or
  // focus, and would leave every other series dimmed.
  const listed = (provider: UsageProviderKind | null) =>
    provider === null || activeProviders.includes(provider);
  if (!listed(pinnedProvider)) {
    setClearedPin(pinnedProvider);
    setPinnedProvider(null);
  }
  if (!listed(hoveredProvider)) setHoveredProvider(null);
  if (!listed(focusedRow)) setFocusedRow(null);
  const chartLoadingProviders = new Set(
    activeProviders.filter((provider) => loadingProviders.has(provider)),
  );
  const sourceMessages = usageSourceMessages(
    selectedEnvironments.flatMap(
      (environment) =>
        environment.summary?.sources.filter(
          (source) => !hiddenProviders.has(source.fingerprint.provider),
        ) ?? [],
    ),
    m,
  );
  const breakdownPeriods: readonly (DailyTotals | HourlyTotals)[] = (
    shownHourly ? merged.hourly : merged.daily
  ).toReversed();
  const breakdownModels =
    breakdown === "model" && metric === "tokens"
      ? sortModelsByTokens(merged.models)
      : merged.models;
  const unpricedModels = breakdownModels.filter(isModelCostUnknown);
  const breakdownPeak = breakdownModels.reduce(
    (peak, model) => Math.max(peak, metric === "tokens" ? model.totalTokens : model.costUsd),
    0,
  );
  const rankedProviders = rankProvidersByMetric(activeProviders, merged.providers, metric);
  // The active metric leads the figure columns, then the share, then the other measure.
  const leadingColumns =
    metric === "tokens"
      ? (["tokens", "share", "cost"] as const)
      : (["cost", "share", "tokens"] as const);
  const leader = leadingProvider(merged.providers, metric);
  const providerCount = providersWithData.size;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remembers the settled provider count in a module cache for the next skeleton
  useEffect(() => {
    // Only a settled answer counts, and a settled zero is one.
    if (loadingPartial) return;
    rememberProviderCount(selection, providerCount);
    rememberSnapshot(viewKey, contributors, { window: shownWindow, merged });
  }, [selection, providerCount, loadingPartial, viewKey, contributors, shownWindow, merged]);

  return (
    <div aria-busy={loadingPartial} className="usage-stack">
      {sourceMessages.map((message) => (
        <p key={message} className="mb-4 text-sm text-muted-foreground">
          {message}
        </p>
      ))}
      {leader === null ? null : (
        <UsageOverviewHeadline
          metric={metric}
          provider={PROVIDER_PRESENTATION[leader.provider].label}
          share={wholePercent(leader.share)}
          total={
            metric === "cost"
              ? formatUsd(merged.costUsd, locale)
              : formatTokens(merged.totalTokens, locale)
          }
          days={shownHourly ? 1 : days.length}
          loading={loadingPartial}
        />
      )}
      <UsageControlsSlot />
      <section className="usage-panel usage-summary">
        <div className="usage-summary-side">
          <div className="flex flex-col gap-1">
            <p className="usage-hero">
              {metric === "cost"
                ? formatUsd(merged.costUsd, locale)
                : formatTokens(merged.totalTokens, locale)}
            </p>
            <p className="usage-hero-meta inline-flex items-center gap-1 text-xs">
              <span>
                <span>
                  {gt`${plural(
                    { count: merged.sessions },
                    {
                      one: part`${{ formatted: formatCount(merged.sessions, locale) }} session`,
                      other: part`${{ formatted: formatCount(merged.sessions, locale) }} sessions`,
                    },
                  )}`}
                </span>
                {metric === "cost" && ` · ${gt`API estimate`}`}
              </span>
              {metric === "cost" && merged.costQuality.unpricedShare > 0 && (
                <Popover>
                  <PopoverTrigger
                    openOnHover
                    render={<InlineButton tone="muted" />}
                    aria-label={gt`Unpriced usage details`}
                  >
                    <InfoIcon className="size-3" aria-hidden />
                  </PopoverTrigger>
                  <PopoverPopup side="top" tooltipStyle>
                    <T>
                      API estimate excludes <Var>{unpricedShare}</Var> unpriced records.
                    </T>
                  </PopoverPopup>
                </Popover>
              )}
            </p>
          </div>

          {showChatGptSharing ? (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                <T>ChatGPT shared usage</T>
              </span>
              <ChatGptUsageButton size="xs" />
            </div>
          ) : null}

          {rankedProviders.map((provider) => {
            const totals = merged.providers.find((entry) => entry.provider === provider);
            const share = metric === "cost" ? (totals?.costShare ?? 0) : (totals?.tokenShare ?? 0);
            const providerSessions = totals?.sessions ?? 0;
            const formatted = formatCount(providerSessions, locale);
            const sessionLabel = gt`${plural(
              { count: providerSessions },
              { one: part`${{ formatted }} session`, other: part`${{ formatted }} sessions` },
            )}`;
            const providerLoading = loadingProviders.has(provider);
            const awaitingData = providerLoading && !providersWithData.has(provider);
            return (
              <div
                key={provider}
                role="button"
                tabIndex={0}
                aria-pressed={pinnedProvider === provider}
                className="usage-provider"
                data-dim={focusedProvider !== null && focusedProvider !== provider ? "" : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setHoveredProvider(provider);
                }}
                onPointerLeave={() => setHoveredProvider(null)}
                onClick={() => togglePinned(provider)}
                onFocus={(event) => {
                  if (event.currentTarget.matches(":focus-visible")) setFocusedRow(provider);
                }}
                onBlur={() => setFocusedRow(null)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    togglePinned(provider);
                  } else if (event.key === "Escape" && focusedProvider !== null) {
                    // The press that clears the highlight is spent; the next one closes the page.
                    event.stopPropagation();
                    setPinnedProvider(null);
                    setFocusedRow(null);
                    setHoveredProvider(null);
                  }
                }}
              >
                <dl className="flex items-baseline justify-between gap-4">
                  <dt className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                    <ProviderMark provider={provider} className="size-4" />
                    <span className="whitespace-nowrap">
                      {PROVIDER_PRESENTATION[provider].label}
                    </span>
                  </dt>
                  <dd className={cn("shrink-0 text-sm font-medium text-foreground tabular-nums")}>
                    {awaitingData
                      ? "-"
                      : metric === "cost"
                        ? formatUsd(totals?.costUsd ?? 0, locale)
                        : formatTokens(totals?.totalTokens ?? 0, locale)}
                  </dd>
                </dl>
                <span
                  aria-hidden
                  className={cn("usage-share-mini", awaitingData && "invisible")}
                  style={
                    {
                      "--usage-accent": PROVIDER_PRESENTATION[provider].color,
                      "--usage-share": `${Math.round(share * 100)}%`,
                    } as CSSProperties
                  }
                />
                <p className={cn("usage-provider-facts", awaitingData && "invisible")}>
                  <span>{sessionLabel}</span>
                  <span aria-hidden>·</span>
                  <span>
                    {metric === "cost"
                      ? gt`${{ share: formatPercent(share, undefined, locale) }} of cost · ${{ tokens: formatTokens(totals?.totalTokens ?? 0, locale) }} ${plural({ n: Math.round(totals?.totalTokens ?? 0) }, { one: "token", other: "tokens" })}`
                      : gt`${{ share: formatPercent(share, undefined, locale) }} of tokens · ${{ cost: formatUsd(totals?.costUsd ?? 0, locale) }}`}
                  </span>
                </p>
              </div>
            );
          })}
        </div>

        <p role="status" className="sr-only">
          {announcedProvider === null
            ? clearedPin === null
              ? ""
              : gt`${{ provider: PROVIDER_PRESENTATION[clearedPin].label }} is not in this view, so no provider is dimmed.`
            : gt`Showing ${{ provider: PROVIDER_PRESENTATION[announcedProvider].label }} in the chart. Other providers are dimmed.`}
        </p>
        <div className="usage-summary-chart">
          <h2 className="usage-heading">
            {shownHourly
              ? metric === "tokens"
                ? gt`Hourly processed tokens`
                : gt`Hourly cost`
              : metric === "tokens"
                ? gt`Daily processed tokens`
                : gt`Daily cost`}
          </h2>
          <UsageProviderChart
            providers={activeProviders}
            loadingProviders={chartLoadingProviders}
            days={days}
            daily={merged.daily}
            hours={hours}
            hourly={merged.hourly}
            metric={metric}
            focusedProvider={focusedProvider}
            referenceTime={shownWindow.untilTime}
            resolution={shownHourly ? "hour" : "day"}
            timeZone={shownWindow.timeZone}
            hour12={hour12}
          />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="usage-heading">
          <T>Totals</T>
        </h2>
        {/* The same five tiles on every tab; the tab's own metric stands forward. */}
        <dl className="usage-panel usage-metrics">
          <Metric label={gt`Processed tokens`} value={formatTokens(merged.totalTokens, locale)} />
          <Metric label={gt`Cached input`} value={formatTokens(merged.cachedInputTokens, locale)} />
          <Metric
            label={gt`Uncached input`}
            value={formatTokens(merged.uncachedInputTokens, locale)}
          />
          <Metric
            label={gt({ context: "output tokens" })`Output`}
            value={formatTokens(merged.outputTokens, locale)}
          />
          <Metric
            label={gt`Cache savings`}
            hint={gt`What you would have paid without cached input.`}
            value={formatCacheSavings(merged.costQuality, m, locale)}
          />
        </dl>
      </section>

      {merged.totalTokens > 0 ? (
        <section className="usage-share-grid">
          {metric === "tokens" ? (
            <UsageShareBar
              label={gt`Tokens by type`}
              segments={tokenTypeSegments(merged)}
              format={(value) => formatTokens(value, locale)}
            />
          ) : (
            <>
              <UsageShareBar
                label={gt`Cost by type`}
                segments={costTypeSegments(merged.categoryCost)}
                format={(value: number) => formatUsd(value, locale)}
              />
              {merged.speedCost.fast + merged.speedCost.ultrafast > 0 ? (
                <UsageShareBar
                  label={gt`Cost by speed`}
                  segments={speedCostSegments(merged.speedCost)}
                  format={(value: number) => formatUsd(value, locale)}
                  aside={<SpeedPremium premiumUsd={merged.speedCost.premium} />}
                />
              ) : null}
            </>
          )}
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="usage-heading">
            <T>Breakdown</T>
          </h2>
          <UsageSwitch
            label={gt`Usage breakdown`}
            value={breakdown}
            options={[
              { value: "model", label: gt`Model` },
              { value: "time", label: shownHourly ? gt`Hour` : gt`Day` },
            ]}
            onChange={setBreakdown}
          />
        </div>

        {breakdown === "model" ? (
          <>
            <div className="usage-panel overflow-x-auto">
              <table className="usage-table">
                <thead>
                  <tr className="usage-table-head text-right">
                    <th className="py-2 pr-3 pl-2 text-left font-normal">#</th>
                    <th className="w-full py-2 text-left font-normal">
                      <T>Model</T>
                    </th>
                    {leadingColumns.map((column, position) => (
                      <th
                        key={column}
                        className={cn(
                          "py-2 pl-6 font-normal",
                          column === "share" && "hidden sm:table-cell",
                          position === leadingColumns.length - 1 && "pr-2",
                        )}
                      >
                        {column === "cost" ? (
                          <T>Cost</T>
                        ) : column === "tokens" ? (
                          <T>Tokens</T>
                        ) : (
                          <T context="column heading, percentage share">Share</T>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {breakdownModels.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-muted-foreground">
                        <T>No activity in this window.</T>
                      </td>
                    </tr>
                  ) : (
                    breakdownModels.map((model, index) => {
                      const key = `${model.provider}:${model.model}`;
                      const value = metric === "tokens" ? model.totalTokens : model.costUsd;
                      const hasBar = value > 0 && breakdownPeak > 0;
                      const share = modelShare(model, metric === "tokens" ? "tokens" : "cost");
                      return (
                        <tr
                          key={key}
                          className="usage-table-row relative text-right whitespace-nowrap tabular-nums"
                        >
                          <td className="py-2.5 pr-3 pl-2 text-left text-xs">{index + 1}</td>
                          <td className="py-2.5 text-left whitespace-normal">
                            <button
                              type="button"
                              onClick={() => onSelectModel(key)}
                              className={cn(
                                "flex items-center gap-2 text-left text-foreground outline-none after:absolute after:inset-0",
                                !hasBar && "py-1",
                              )}
                            >
                              <ProviderMark provider={model.provider} className="size-3.5" />
                              {model.model}
                            </button>
                            {hasBar ? (
                              <div aria-hidden className="usage-row-bar">
                                <div
                                  className="usage-row-bar-fill"
                                  style={{
                                    width: `max(0.5rem, ${(value / breakdownPeak) * 100}%)`,
                                    backgroundColor: PROVIDER_PRESENTATION[model.provider].color,
                                  }}
                                />
                              </div>
                            ) : null}
                          </td>
                          {leadingColumns.map((column, position) => (
                            <td
                              key={column}
                              className={cn(
                                "py-2.5 pl-6",
                                column === "cost" && "text-foreground",
                                column === "share" && "hidden sm:table-cell",
                                position === leadingColumns.length - 1 && "pr-2",
                              )}
                            >
                              {column === "cost" ? (
                                isModelCostUnknown(model) ? (
                                  <UnpricedCell />
                                ) : (
                                  formatUsd(model.costUsd, locale)
                                )
                              ) : column === "tokens" ? (
                                formatTokens(model.totalTokens, locale)
                              ) : share === null ? (
                                ""
                              ) : (
                                formatPercent(share, undefined, locale)
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {unpricedModels.length > 0 ? (
              <p className="usage-table-note">
                <InfoIcon className="size-3.5 shrink-0" aria-hidden />
                <span>
                  {gt`${plural(
                    { count: unpricedModels.length },
                    {
                      one: part`${{ count: unpricedModels.length }} model has no known price, so its ${{
                        tokens: formatTokens(
                          unpricedModels.reduce((sum, model) => sum + model.totalTokens, 0),
                          locale,
                        ),
                      }} tokens are not in the cost.`,
                      other: part`${{ count: unpricedModels.length }} models have no known price, so their ${{
                        tokens: formatTokens(
                          unpricedModels.reduce((sum, model) => sum + model.totalTokens, 0),
                          locale,
                        ),
                      }} tokens are not in the cost.`,
                    },
                  )}`}
                </span>
                <InlineButton tone="muted" onClick={onOpenModelPrices}>
                  <T>Set a price</T>
                </InlineButton>
              </p>
            ) : null}
          </>
        ) : (
          <div
            className="usage-panel overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            role="region"
            aria-label={gt`Usage breakdown by time`}
            tabIndex={0}
          >
            <table className="usage-table whitespace-nowrap">
              <colgroup>
                <col className="w-2/5" />
              </colgroup>
              <thead>
                <tr className="usage-table-head text-left">
                  <th className="py-2 pl-2 font-normal">{shownHourly ? gt`Hour` : gt`Day`}</th>
                  {activeProviders.map((provider) => (
                    <th key={provider} className="py-2 pl-4 text-right font-normal">
                      {PROVIDER_PRESENTATION[provider].label}
                    </th>
                  ))}
                  <th className="py-2 pl-4 text-right font-normal">
                    <T>Total</T>
                  </th>
                  <th className="py-2 pr-2 pl-4 text-right font-normal">
                    <T>Tokens</T>
                  </th>
                </tr>
              </thead>
              <tbody>
                {breakdownPeriods.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeProviders.length + 3}
                      className="py-6 text-center text-muted-foreground"
                    >
                      <T>No activity in this window.</T>
                    </td>
                  </tr>
                ) : (
                  breakdownPeriods.map((period) => (
                    <tr
                      key={"hourStart" in period ? period.hourStart : period.day}
                      className="usage-table-row"
                    >
                      <td className="py-2 pl-2 text-foreground">
                        {"hourStart" in period
                          ? breakdownHourLabel(
                              period.hourStart,
                              hours,
                              shownWindow.timeZone,
                              hour12,
                              locale,
                            )
                          : formatDayShort(period.day, locale)}
                      </td>
                      {activeProviders.map((provider) => (
                        <td
                          key={provider}
                          className="py-2 pl-4 text-right text-muted-foreground tabular-nums"
                        >
                          {formatUsd(period.byProvider.get(provider)?.costUsd ?? 0, locale)}
                        </td>
                      ))}
                      <td className="py-2 pl-4 text-right text-foreground tabular-nums">
                        {formatUsd(period.costUsd, locale)}
                      </td>
                      <td className="py-2 pr-2 pl-4 text-right text-muted-foreground tabular-nums">
                        {formatTokens(period.totalTokens, locale)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** "Unpriced" with the reason on hover or focus. */
function UnpricedCell() {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="usage-unpriced" tabIndex={0} />}>
        <T>Unpriced</T>
      </TooltipTrigger>
      <TooltipPopup side="top">
        <span className="block max-w-60">
          {gt`No price is known for this model, so its cost is left out of the estimate.`}
        </span>
      </TooltipPopup>
    </Tooltip>
  );
}

function ProviderMark({
  provider,
  className,
}: {
  readonly provider: UsageProviderKind;
  readonly className: string;
}) {
  const presentation = PROVIDER_PRESENTATION[provider];
  return (
    <ProviderInstanceIcon
      driverKind={presentation.driverKind}
      displayName={presentation.label}
      iconClassName={`usage-mark ${className}`}
    />
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  /** What the figure means, for one that a first-time reader would not know. */
  readonly hint?: string;
}) {
  const gt = useGT();
  return (
    <div className="usage-metric">
      <dt className="inline-flex items-center gap-1">
        {label}
        {hint ? (
          <Popover>
            <PopoverTrigger
              openOnHover
              render={<InlineButton tone="muted" />}
              aria-label={gt`What ${{ metric: label }} means`}
            >
              <InfoIcon className="size-3" aria-hidden />
            </PopoverTrigger>
            <PopoverPopup side="top" tooltipStyle>
              {hint}
            </PopoverPopup>
          </Popover>
        ) : null}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

function UsageCoverageNotice({
  environments,
  duplicateSources,
  contractMismatches,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly duplicateSources: readonly string[];
  readonly contractMismatches: MergedUsage["contractMismatches"];
}) {
  const gt = useGT();
  const m = useMessages();
  const failed = environments.filter((environment) => environment.error !== null);
  const mismatchByEnvironment = new Map(
    contractMismatches.map((mismatch) => [mismatch.environmentId, mismatch]),
  );
  const incompatible = environments.flatMap((environment) => {
    const mismatch = mismatchByEnvironment.get(environment.environmentId);
    return mismatch === undefined ? [] : [{ environment, mismatch }];
  });
  if (failed.length === 0 && incompatible.length === 0 && duplicateSources.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1 border-t border-border px-2 py-2 text-xs text-muted-foreground">
      {failed.map((environment) => (
        <span key={environment.label}>
          {gt`${{ environment: environment.label }}: ${{ error: environment.error }}`}
        </span>
      ))}
      {incompatible.map(({ environment, mismatch }) => (
        <span key={environment.environmentId}>
          {formatUsageContractMismatch(environment.label, mismatch, m)}
        </span>
      ))}
      {duplicateSources.length > 0 ? (
        <span>
          {gt`Counted once across environments sharing a transcript directory: ${{ sources: duplicateSources.join(", ") }}`}
        </span>
      ) : null}
    </div>
  );
}

function UsageEnvironmentFilter({
  environments,
  selectedEnvironments,
  selectedEnvironmentIds,
  onSelectionChange,
  showUsageStatus,
  refreshing,
  isPartial,
  duplicateSources,
  contractMismatches,
  onOpenModelPrices,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly onSelectionChange: (ids: ReadonlySet<EnvironmentId> | null) => void;
  readonly showUsageStatus: boolean;
  readonly refreshing: boolean;
  readonly isPartial: boolean;
  readonly duplicateSources: readonly string[];
  readonly contractMismatches: MergedUsage["contractMismatches"];
  readonly onOpenModelPrices: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [menuOpen, setMenuOpen] = useState(false);
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const orderedEnvironments = useOrderWhileOpen(
    environments,
    (environment) => environment.environmentId,
    menuOpen,
  );
  const allSelected = selectedEnvironmentIds === null;
  const label = allSelected
    ? gt`All environments`
    : selectedEnvironments.length === 1
      ? selectedEnvironments[0]!.label
      : gt`${plural(
          { count: selectedEnvironments.length },
          {
            one: part`${{ count: selectedEnvironments.length }} environments`,
            other: part`${{ count: selectedEnvironments.length }} environments`,
          },
        )}`;
  const hasIssue =
    selectedEnvironments.some((environment) => environment.error !== null) ||
    contractMismatches.length > 0;

  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger render={<button type="button" className="usage-chip" />}>
        <span className="min-w-0 truncate">{label}</span>
        <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
          {showUsageStatus && hasIssue ? (
            <CircleAlertIcon
              className="size-3.5 text-warning-foreground"
              aria-label={gt`Some environments could not report usage`}
            />
          ) : (
            <ChevronDownIcon className="size-3.5" aria-hidden />
          )}
        </span>
      </MenuTrigger>
      <MenuPopup
        align="start"
        onKeyDown={(event) =>
          handleHighlightedPinKeyDown(
            event,
            keybindings,
            orderedEnvironments,
            (environment) => environment.environmentId,
            (environment) => setEnvironmentPinned(environment.environmentId, !environment.pinned),
          )
        }
      >
        <MenuCheckboxItem
          checked={allSelected}
          closeOnClick={false}
          onCheckedChange={(checked) => onSelectionChange(checked ? null : new Set())}
        >
          <T>All environments</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        {orderedEnvironments.map((environment, index) => {
          const checked =
            selectedEnvironmentIds === null ||
            selectedEnvironmentIds.has(environment.environmentId);
          const progress = usageEnvironmentProgress(environment, refreshing);
          const status =
            environment.error !== null
              ? gt`Unavailable`
              : environment.summary !== null &&
                  !isCompatibleUsageContractVersion(
                    environment.summary.contractVersion,
                    USAGE_CONTRACT_VERSION,
                  )
                ? gt`Update required`
                : !environment.isConnected
                  ? gt`Connecting…`
                  : progress.phase === "loading"
                    ? gt`Scanning…`
                    : progress.phase === "stale"
                      ? gt`Refreshing…`
                      : progress.phase === "partway"
                        ? updatingProvidersLabel(progress.providers, providerLabel, m)
                        : gt({ context: "environment usage status" })`Ready`;
          const showPinnedBreak = isPinnedSectionBoundary(
            orderedEnvironments,
            index,
            (candidate) => candidate.pinned,
          );
          return (
            <Fragment key={environment.environmentId}>
              {showPinnedBreak ? <MenuSeparator /> : null}
              <MenuCheckboxItem
                data-pin-item-id={environment.environmentId}
                checked={checked}
                closeOnClick={false}
                onCheckedChange={(nextChecked) => {
                  const next = new Set(selectedEnvironments.map((entry) => entry.environmentId));
                  if (nextChecked) next.add(environment.environmentId);
                  else next.delete(environment.environmentId);
                  onSelectionChange(next.size === environments.length ? null : next);
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {environment.label}
                  </span>
                  {showUsageStatus ? (
                    <span
                      className={cn(
                        "shrink-0 text-xs text-muted-foreground",
                        environment.error !== null && "text-destructive",
                      )}
                    >
                      {status}
                    </span>
                  ) : null}
                  <ProjectPinButton
                    name={environment.label}
                    pinned={environment.pinned}
                    shortcutLabel={pinShortcutLabel}
                    onToggle={() =>
                      setEnvironmentPinned(environment.environmentId, !environment.pinned)
                    }
                  />
                </span>
              </MenuCheckboxItem>
            </Fragment>
          );
        })}
        {environments.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            <T>No environments connected.</T>
          </p>
        ) : null}
        {showUsageStatus && isPartial ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            <T>Totals are partial while selected environments scan.</T>
          </p>
        ) : null}
        {showUsageStatus ? (
          <UsageCoverageNotice
            environments={selectedEnvironments}
            duplicateSources={duplicateSources}
            contractMismatches={contractMismatches}
          />
        ) : null}
        <MenuSeparator />
        <MenuItem onClick={onOpenModelPrices}>
          <SlidersHorizontalIcon aria-hidden />
          <T>Model prices</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function UsageProviderFilter({
  hiddenProviders,
  onChange,
}: {
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly onChange: (hiddenProviders: readonly UsageProviderKind[]) => void;
}) {
  const gt = useGT();
  const visible = PROVIDER_ORDER.filter((provider) => !hiddenProviders.has(provider));
  const label =
    visible.length === PROVIDER_ORDER.length
      ? gt`All providers`
      : visible.length === 0
        ? gt`No providers`
        : visible.length === 1
          ? PROVIDER_PRESENTATION[visible[0]!].label
          : gt`${plural(
              { count: visible.length },
              {
                one: part`${{ count: visible.length }} providers`,
                other: part`${{ count: visible.length }} providers`,
              },
            )}`;

  return (
    <Menu>
      <MenuTrigger render={<button type="button" className="usage-chip" />}>
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuCheckboxItem
          checked={hiddenProviders.size === 0}
          closeOnClick={false}
          onCheckedChange={(checked) => onChange(checked ? [] : PROVIDER_ORDER)}
        >
          <T>All providers</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        {PROVIDER_ORDER.map((provider) => (
          <MenuCheckboxItem
            key={provider}
            checked={!hiddenProviders.has(provider)}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              onChange(
                PROVIDER_ORDER.filter((entry) =>
                  entry === provider ? !checked : hiddenProviders.has(entry),
                ),
              )
            }
          >
            <span className="flex min-w-0 items-center gap-2">
              <ProviderMark provider={provider} className="size-3.5" />
              <span className="truncate">{PROVIDER_PRESENTATION[provider].label}</span>
            </span>
          </MenuCheckboxItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

/**
 * Built from the same panels, rows and heights as the loaded page, so data arriving fills the
 * layout in place. The provider count is the last one shown for this selection.
 */
function UsageSkeleton({ providerCount }: { readonly providerCount: number }) {
  const gt = useGT();
  return (
    <div className="usage-stack usage-skeleton-stack">
      <header className="usage-headline-block" aria-hidden>
        <div className="usage-headline-skeleton">
          <Skeleton className="h-full w-full max-w-xl" />
        </div>
        <p className="usage-updating" />
      </header>
      <UsageControlsSlot />
      <section className="usage-panel usage-summary">
        <p role="status" className="usage-skeleton-note">
          {gt`Reading usage…`}
        </p>
        <div className="usage-summary-side" aria-hidden>
          <div className="flex flex-col gap-1">
            <div className="usage-hero-skeleton">
              <Skeleton className="h-full w-44" />
            </div>
            <Skeleton className="h-4 w-36" />
          </div>
          {PROVIDER_ORDER.slice(0, Math.min(providerCount, PROVIDER_ORDER.length)).map(
            (provider) => (
              <div key={provider} className="usage-provider">
                <div className="flex h-[1.3125rem] items-center justify-between gap-4">
                  <span className="flex items-center gap-2">
                    <Skeleton shape="pill" className="size-4 shrink-0" />
                    <Skeleton className="h-3.5 w-20" />
                  </span>
                  <Skeleton className="h-3.5 w-14" />
                </div>
                <div className="usage-share-mini-skeleton">
                  <Skeleton shape="pill" className="h-full w-full" />
                </div>
                <Skeleton className="h-[1.125rem] w-36" />
              </div>
            ),
          )}
        </div>

        <div className="usage-summary-chart" aria-hidden>
          <Skeleton className="h-5 w-24" />
          <div className="flex flex-1 flex-col gap-1">
            <Skeleton className="ml-16 min-h-56 flex-1" />
            <Skeleton className="ml-16 h-4" />
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-hidden>
        <h2 className="usage-heading">
          <T>Totals</T>
        </h2>
        <MetricSkeletons
          labels={[
            gt`Processed tokens`,
            gt`Cached input`,
            gt`Uncached input`,
            gt({ context: "output tokens" })`Output`,
            gt`Cache savings`,
          ]}
        />
      </section>

      <section className="usage-share-grid" aria-hidden>
        <div className="usage-panel usage-panel-plain usage-share">
          <Skeleton className="h-5 w-28" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="usage-share-row">
              <Skeleton className="h-4 w-24" />
              <div className="usage-share-track">
                <Skeleton shape="pill" className="h-full w-full" />
              </div>
              <Skeleton className="h-4 w-14 justify-self-end" />
              <Skeleton className="h-4 w-10 justify-self-end" />
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-hidden>
        <div className="flex items-center justify-between gap-3">
          <h2 className="usage-heading">
            <T>Breakdown</T>
          </h2>
          <Skeleton shape="pill" className="h-7 w-28" />
        </div>
        <div className="usage-panel">
          <Skeleton className="m-2 h-44" />
        </div>
      </section>
    </div>
  );
}

function MetricSkeletons({ labels }: { readonly labels: readonly string[] }) {
  return (
    <div className="usage-panel usage-metrics">
      {labels.map((label) => (
        <div key={label} className="usage-metric">
          <dt>{label}</dt>
          <Skeleton className="h-7 w-16" />
        </div>
      ))}
    </div>
  );
}
