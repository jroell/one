import { backgroundActivityOverrideSettings } from "@t3tools/client-runtime/provider-advanced";
import { isProviderUpdateActive } from "@t3tools/client-runtime/provider-update";
import { SettingsGroup } from "./SettingsGroup";
import { destructiveConfirm } from "~/confirmDialog";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import type { AcpRegistryUrlAuthAction } from "@t3tools/contracts/acpRegistry";
import {
  AuthSettingsWriteScope,
  AuthProvidersManageScope,
  AuthOrchestrationReadScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import {
  ProviderDriverKind,
  type ProviderInstanceConfig,
  type ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import { type ServerProvider, resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import {
  resolveProviderInstanceEnabled,
  type ServerSettings,
  type ServerSettingsPatch,
  type UnifiedSettings,
} from "@t3tools/contracts/settings";
import {
  type ModelPreferenceWrite,
  outstandingModelWrites,
  settleModelWrite,
} from "@t3tools/client-runtime/provider-models";
import {
  finishProviderInstanceSave,
  observeProviderInstance,
  rebaseProviderInstance,
  startProviderInstanceSave,
  trackProviderInstance,
} from "@t3tools/client-runtime/provider-instance-saves";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import { providerAccountStatus } from "@t3tools/client-runtime/provider-sign-in";
import { useEnvironmentScope, readEnvironmentScope } from "../../state/session";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  buildProviderInstanceOverridePatch,
  canManageProviderAccount,
  canWriteProviderOverride,
  classifyProviderEnvironmentAccess,
  deriveProviderInstanceRows,
  planProviderInstanceUpdate,
  type ProviderEnvironmentAccess,
  providerEnvironmentUnavailableText,
  providerInstanceFailureText,
  providerInstanceName,
  type ProviderInstanceSave,
  type ProviderInstanceRow as ProviderInstanceRowModel,
  providerInstanceRemovalPrompt,
  readCodexSetupMode,
  removedInstanceManagedAgent,
  resolveProviderInstanceEnablement,
  resolveRemoteOperateAccess,
  settleProviderInstanceSave,
} from "@t3tools/client-runtime/provider-instance-settings";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  getBackgroundActivityPresetSettings,
  resolveServerBackgroundActivitySettings,
} from "@t3tools/shared/backgroundActivitySettings";
import * as Arr from "effect/Array";
import * as Duration from "effect/Duration";
import * as Result from "effect/Result";
import { InfoIcon, PlusIcon } from "lucide-react";
import {
  type ComponentProps,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getMessages, msg, plural, T, useGT, useMessages, Var } from "gt-react";

import {
  useEnvironmentSettings,
  usePersistEnvironmentProviderInstanceMutation,
  useUpdateEnvironmentSettings,
  useUpdateEnvironmentModelPreferences,
} from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useRegisterSettingsBreadcrumbTail } from "./settingsBreadcrumbTail";
import { commitFocusedField, focusProviderTarget } from "./providerInstanceFocus";
import { ensureLocalApi } from "../../localApi";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { cn } from "../../lib/utils";
import { useEnvironments, type EnvironmentPresentation } from "../../state/environments";
import {
  EMPTY_SERVER_PROVIDERS,
  latestProviderCheckedAt,
  providerLastCheckedAtAtom,
  providerManualRefreshStampAtom,
  providersIgnoringCheckedAtAtom,
  serverEnvironment,
} from "../../state/server";
import { useEnvironmentSessionState } from "../../state/session";
import { useProjects } from "../../state/entities";
import { useAtomCommand } from "../../state/use-atom-command";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { ProviderUpdatesAction, UncheckedProvidersNote } from "../ProviderUpdatesAction";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { SettingsEmptyState } from "./SettingsEmptyState";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { AddProviderInstanceDialog } from "./AddProviderInstanceDialog";
import { useManagedPolicy } from "~/state/managedPolicy";
import { ExpandableText } from "./ExpandableText";
import { IntervalSecondsField } from "./IntervalSecondsField";
import { ProviderInstanceDetail } from "./ProviderInstanceDetail";
import { ProviderInstanceRow } from "./ProviderInstanceRow";
import { useSecretSources } from "./SecretSourceInput";
import { TextGeneratorsSettings } from "./TextGeneratorsSettings";
import { UsageProviderSettings } from "./UsageProviderSettings";
import { ExplainControl } from "./explain/ExplainControl";
import { ProviderSetupSection, useProviderProgramActions } from "./ProviderSetupSection";
import { ProviderAuthenticationSection } from "./ProviderAuthenticationSection";
import { useCodexCliSwitch } from "./CodexCliSwitch";
import { CodexSetupSection, CodexManagedRuntimeFields } from "./CodexSetupSection";
import { providerClients } from "./providerDriverMeta";
import { useSearchableSetting, useSettingsSubsection } from "./settingsSearch";
import { CompactIdleThreadsRow } from "./SettingsPanels";
import { durationToSeconds, PROVIDER_HEALTH_INTERVAL_STEP_SECONDS } from "./SettingsPanels.logic";
import {
  PolicyTooltip,
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

async function confirmProviderInstanceRemoval(row: ProviderInstanceRowModel): Promise<boolean> {
  const resolve = await getMessages();
  const { question, consequence } = providerInstanceRemovalPrompt(row, resolve);
  const confirmLabel = resolve(row.isDefault ? msg("Reset provider") : msg("Remove provider"));
  const confirmed = await settlePromise(() =>
    ensureLocalApi().dialogs.confirm(
      `${question}\n${consequence}`,
      destructiveConfirm(confirmLabel),
    ),
  );
  return confirmed._tag === "Success" && confirmed.value;
}

function modelListChanges(current: ReadonlyArray<string>, next: ReadonlyArray<string>) {
  const currentSet = new Set(current);
  const nextSet = new Set(next.map((model) => model.trim()).filter(Boolean));
  return [...new Set([...currentSet, ...nextSet])]
    .filter((model) => currentSet.has(model) !== nextSet.has(model))
    .map((model) => ({ model, selected: nextSet.has(model) }));
}

function configuredBinaryPath(config: unknown): string {
  if (config === null || typeof config !== "object" || !("binaryPath" in config)) return "";
  return typeof config.binaryPath === "string" ? config.binaryPath.trim() : "";
}

// Subscribe only in the label so checkedAt updates and manual refreshes do not rerender the panel.
function ProviderLastChecked({
  environmentId,
  isRefreshing,
}: {
  readonly environmentId: EnvironmentId;
  readonly isRefreshing: boolean;
}) {
  const lastCheckedAt = useAtomValue(providerLastCheckedAtAtom(environmentId));
  const lastCheckedRelative = useRelativeTimeState(lastCheckedAt);
  const gt = useGT();

  if (!isRefreshing && lastCheckedRelative.status !== "relative") return null;

  return (
    <span aria-live="polite" className="hidden truncate text-xs text-muted-foreground sm:inline">
      {isRefreshing || lastCheckedRelative.status !== "relative" ? (
        <T>Checking…</T>
      ) : lastCheckedRelative.suffix ? (
        <T context="the time is an elapsed time such as 5m">
          Checked{" "}
          <span className="tabular-nums">
            <Var>{lastCheckedRelative.value}</Var>
          </span>{" "}
          ago
        </T>
      ) : (
        gt`Checked ${{ time: lastCheckedRelative.value }}`
      )}
    </span>
  );
}

function ProviderSettingsPlaceholder({
  icon,
  title,
  description,
  children,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly children?: ReactNode;
}) {
  const searchableSetting = useSearchableSetting();
  return (
    <SettingsSection {...searchableSetting("providers")} variant="plain">
      <SettingsGroup divided={false} className="flex min-h-80">
        <SettingsEmptyState
          icon={icon}
          title={title}
          description={description}
          action={children ? <div className="max-w-xl">{children}</div> : undefined}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

function EnvironmentUnavailablePlaceholder({
  environment,
  access,
}: {
  readonly environment: EnvironmentPresentation;
  readonly access: Exclude<ProviderEnvironmentAccess, { kind: "editable" | "read-only" }>;
}) {
  const m = useMessages();
  const { title, description, error } = providerEnvironmentUnavailableText(access, environment, m);
  // Wedged devices can remain here indefinitely; a spinner would continuously repaint.
  return (
    <ProviderSettingsPlaceholder
      icon={
        <EnvironmentMachineIcon kind={resolveEnvironmentMachineKind(environment.serverConfig)} />
      }
      title={title}
      description={description}
    >
      {error ? (
        <ExpandableText
          key={environment.environmentId}
          text={error}
          className="w-full text-left font-mono text-xs leading-relaxed text-muted-foreground"
        />
      ) : null}
    </ProviderSettingsPlaceholder>
  );
}

/** Which provider is open, and how to open one or go back to the list. */
interface ProviderPageTarget {
  /** The provider open as its own page, or undefined for the list. */
  readonly openInstanceId?: ProviderInstanceId | undefined;
  readonly onOpenInstance: (instanceId: ProviderInstanceId | null) => void;
  /** The row to focus when the list is shown, from the history entry the list came back to. */
  readonly returnFocusRow?: string | undefined;
}

export function ProviderSettingsPanel({
  environmentId,
  projectIds,
  ...target
}: ProviderPageTarget & {
  readonly environmentId: EnvironmentId;
  readonly projectIds: readonly ProjectId[];
}) {
  const gt = useGT();
  const { environments, isReady } = useEnvironments();
  const environment = environments.find((entry) => entry.environmentId === environmentId);
  return (
    <SettingsPageContainer key={environmentId} className="@container/providers">
      {environment ? (
        <AccessGatedProviderSettings
          environment={environment}
          projectIds={projectIds}
          {...target}
        />
      ) : (
        <ProviderSettingsPlaceholder
          icon={<EnvironmentMachineIcon kind={resolveEnvironmentMachineKind(null)} />}
          title={isReady ? gt`Device unavailable` : gt`Loading devices`}
          description={
            isReady
              ? gt`Reconnect this device to set up its provider, or select another device.`
              : gt`Reading connected execution environments.`
          }
        />
      )}
    </SettingsPageContainer>
  );
}

function AccessGatedProviderSettings({
  environment,
  projectIds,
  ...target
}: ProviderPageTarget & {
  readonly environment: EnvironmentPresentation;
  readonly projectIds: readonly ProjectId[];
}) {
  const sessionState = useEnvironmentSessionState(environment.environmentId);
  const access = classifyProviderEnvironmentAccess({
    connectionPhase: environment.connection.phase,
    hasServerConfig: environment.serverConfig !== null,
    operateAccess: resolveRemoteOperateAccess({
      session: sessionState.data,
      isPending: sessionState.isPending,
      hasError: sessionState.hasError,
    }),
  });
  if (access.kind !== "editable" && access.kind !== "read-only") {
    return <EnvironmentUnavailablePlaceholder environment={environment} access={access} />;
  }
  return (
    <EnvironmentProviderSettings
      environmentId={environment.environmentId}
      environmentLabel={environment.label}
      readOnly={access.kind === "read-only"}
      projectIds={projectIds}
      {...target}
    />
  );
}

const NO_PROJECT_IDS: readonly ProjectId[] = [];
const NO_FAVORITES: UnifiedSettings["favorites"] = [];

/**
 * One environment's providers. The list and each provider are pages of their own: opening a
 * provider replaces the list, and the header's trail returns to it.
 */
export function EnvironmentProviderSettings({
  environmentId,
  environmentLabel,
  readOnly = false,
  openInstanceId,
  onOpenInstance,
  returnFocusRow,
  projectIds = NO_PROJECT_IDS,
}: ProviderPageTarget & {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly projectIds?: readonly ProjectId[];
  readonly readOnly?: boolean;
}) {
  const resolveNow = useMessages();
  const subsection = useSettingsSubsection();
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const settings = useEnvironmentSettings(environmentId);
  const managedPolicy = useManagedPolicy(environmentId);
  // A policy that allows no provider leaves nothing to add.
  const canAddProvider =
    !readOnly && managedPolicy?.limits?.providers?.allowedDrivers?.length !== 0;
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const session = useEnvironmentSessionState(environmentId);
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const canRefreshProviders = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const saveModelPreferences = useUpdateEnvironmentModelPreferences(environmentId);
  const [storedModelWrites, setModelWrites] = useState<ReadonlyArray<ModelPreferenceWrite>>([]);
  const modelWrites = outstandingModelWrites(storedModelWrites, settings);
  if (modelWrites !== storedModelWrites) setModelWrites(modelWrites);
  // Shows a change at once and takes it back if it fails, so quick changes build on each other.
  const modelSettings: Pick<ServerSettings, "favorites" | "providerModelPreferences"> =
    modelWrites.reduce<ServerSettings>(
      (applied, { patch }) => applyServerSettingsPatch(applied, patch),
      settings,
    );
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const serverProviders = useAtomValue(providersIgnoringCheckedAtAtom(environmentId));
  // Hide overrides on older servers that silently ignore providerInstances patches.
  const supportsProjectProviderOverrides = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.capabilities.projectProviderInstanceOverrides === true,
  );
  const refreshServerProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const updateProvider = useAtomCommand(serverEnvironment.updateProvider, {
    reportFailure: false,
  });
  const uninstallAcpRegistryManagedBinary = useAtomCommand(
    serverEnvironment.uninstallAcpRegistryManagedBinary,
    { reportFailure: false },
  );
  const acceptAcpRegistryUrlAuth = useAtomCommand(serverEnvironment.acceptAcpRegistryUrlAuth, {
    reportFailure: false,
  });
  const [isRefreshingProviders, setIsRefreshingProviders] = useState(false);
  const [isAddInstanceDialogOpen, setIsAddInstanceDialogOpen] = useState(false);
  const [updatingProviderInstanceIds, setUpdatingProviderInstanceIds] = useState<
    ReadonlySet<ProviderInstanceId>
  >(() => new Set());
  const createdInstanceId = useRef<ProviderInstanceId | null>(null);
  const readOpenInstance = useStableCallback(() => openInstanceId);
  const refreshingRef = useRef(false);
  const updatingInstanceIdsRef = useRef<Set<ProviderInstanceId>>(new Set());

  const acceptUrlAuthentication = useStableCallback(
    (instanceId: ProviderInstanceId, action: AcpRegistryUrlAuthAction) => {
      void acceptAcpRegistryUrlAuth({
        environmentId,
        input: { instanceId, elicitationId: action.elicitationId },
      }).then((result) => {
        if (result._tag === "Success" && !result.value.accepted) {
          toastManager.add({
            type: "warning",
            title: gt`Authentication request expired`,
            description: gt`Refresh the provider and start the authentication flow again.`,
          });
          return;
        }
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add({
            type: "error",
            title: gt`Could not continue authentication`,
            description:
              error instanceof Error
                ? (thrownErrorMessage(error, resolveNow) ?? error.message)
                : gt`The authentication request expired.`,
          });
        }
      });
    },
  );

  const resolvedBackgroundActivity = resolveServerBackgroundActivitySettings(settings);
  const providerHealthPreset = getBackgroundActivityPresetSettings(
    resolvedBackgroundActivity.profile,
  ).providerHealthRefreshInterval;
  const providerHealthRefreshIntervalSeconds = durationToSeconds(
    resolvedBackgroundActivity.providerHealthRefreshInterval,
  );
  const defaultProviderHealthRefreshIntervalSeconds = durationToSeconds(providerHealthPreset);

  const refreshProviders = () => {
    if (refreshingRef.current || !readEnvironmentScope(environmentId, AuthOrchestrationReadScope))
      return;
    refreshingRef.current = true;
    setIsRefreshingProviders(true);
    const refreshedEnvironmentId = environmentId;
    void (async () => {
      const result = await refreshServerProviders({
        environmentId: refreshedEnvironmentId,
        input: { refreshModels: true, reloadSecrets: true },
      });
      refreshingRef.current = false;
      setIsRefreshingProviders(false);
      if (result._tag === "Success") {
        const serverCheckedAt = latestProviderCheckedAt(
          registry.get(serverEnvironment.providersValueAtom(refreshedEnvironmentId)) ??
            EMPTY_SERVER_PROVIDERS,
        );
        registry.set(providerManualRefreshStampAtom(refreshedEnvironmentId), {
          refreshedAt: new Date().toISOString(),
          serverCheckedAt,
        });
      } else if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Could not refresh providers`,
          description:
            error instanceof Error
              ? (errorDisplayMessage(error, resolveNow) ?? error.message)
              : gt`The environment did not answer.`,
        });
      }
    })();
  };

  const runProviderUpdate = useStableCallback(
    async (candidate: Pick<ServerProvider, "driver" | "instanceId">, targetVersion?: string) => {
      if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
      // Guard re-entry with a ref; deferred state updates cannot gate dispatch.
      if (updatingInstanceIdsRef.current.has(candidate.instanceId)) {
        return;
      }
      updatingInstanceIdsRef.current.add(candidate.instanceId);
      setUpdatingProviderInstanceIds((previous) => new Set(previous).add(candidate.instanceId));

      const result = await updateProvider({
        environmentId,
        input: {
          provider: candidate.driver,
          instanceId: candidate.instanceId,
          ...(targetVersion ? { targetVersion } : {}),
        },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not update ${{ provider: PROVIDER_DISPLAY_NAMES[candidate.driver] ?? candidate.driver }}`,
            description:
              error instanceof Error
                ? (errorDisplayMessage(error, resolveNow) ?? error.message)
                : gt`The provider update command could not be started.`,
          }),
        );
      }
      updatingInstanceIdsRef.current.delete(candidate.instanceId);
      setUpdatingProviderInstanceIds((previous) => {
        if (!previous.has(candidate.instanceId)) {
          return previous;
        }
        const next = new Set(previous);
        next.delete(candidate.instanceId);
        return next;
      });
    },
  );

  const rows = deriveProviderInstanceRows(settings, serverProviders, openInstanceId);
  // A provider that was asked for but is gone is not swapped for another account.
  const openRow = rows.find((row) => row.instanceId === openInstanceId);
  const openInstanceMissing = openInstanceId !== undefined && openRow === undefined;
  const openInstance = useStableCallback((instanceId: ProviderInstanceId | null) => {
    // Leaving a provider commits the field being typed in.
    commitFocusedField();
    onOpenInstance(instanceId);
  });
  const backToList = useStableCallback(() => openInstance(null));
  // Where focus goes when the page changes: the provider's title when one opens, the row it was
  // opened from when the list comes back. The control that held focus is gone by then.
  const openProviderId = openRow?.instanceId ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves DOM focus to the page that just replaced the focused control
  useEffect(() => {
    focusProviderTarget(openProviderId, openProviderId === null ? (returnFocusRow ?? null) : null);
  }, [openProviderId, returnFocusRow]);
  useRegisterSettingsBreadcrumbTail(
    openRow === undefined
      ? null
      : providerInstanceName(openRow.explicitInstance ?? { driver: openRow.driver }),
    gt`Its account, launch settings and models on this device.`,
    backToList,
    openRow?.driver === "codex" ? "codex-provider" : undefined,
  );

  const updateInstance = useStableCallback(
    async (
      instanceId: ProviderInstanceId,
      previous: ProviderInstanceConfig,
      next: ProviderInstanceConfig,
    ) => {
      const { patch, providerInstanceMutation } = planProviderInstanceUpdate({
        settings,
        providers: serverProviders,
        instanceId,
        previous,
        next,
        canWriteSettings: readEnvironmentScope(environmentId, AuthSettingsWriteScope),
      });
      const save = settleProviderInstanceSave(
        await persistProviderInstance(providerInstanceMutation, patch),
        providerInstanceMutation,
        resolveNow,
      );
      if (!save.saved && save.error !== null) {
        toastManager.add({
          type: "error",
          title: gt`Could not save provider settings`,
          description: save.error,
        });
      }
      return save;
    },
  );

  const removeInstance = useStableCallback(async (row: ProviderInstanceRowModel) => {
    if (!(await confirmProviderInstanceRemoval(row))) return;
    const { instanceId } = row;
    const result = await persistProviderInstance({ operation: "remove", instanceId });
    if (result._tag === "Failure") {
      const error = providerInstanceFailureText(result, resolveNow);
      if (error === null) return;
      toastManager.add({
        type: "error",
        title: row.isDefault ? gt`Could not reset provider` : gt`Could not remove provider`,
        description: error,
      });
      return;
    }
    const name = providerInstanceName(row.explicitInstance ?? { driver: row.driver });
    toastManager.add({
      type: "success",
      title: row.isDefault
        ? gt`${{ provider: name }} reset to its defaults`
        : gt`Removed ${{ provider: name }}`,
    });
    // The confirm and the save may outlast the page they were started from.
    if (!row.isDefault && readOpenInstance() === instanceId) openInstance(null);
    const agentId =
      row.isDefault || row.explicitInstance === undefined
        ? null
        : removedInstanceManagedAgent(row.explicitInstance);
    if (agentId === null) return;

    // Concurrent removals race client snapshots; let the server decide whether the agent remains in use.
    const uninstallResult = await uninstallAcpRegistryManagedBinary({
      environmentId,
      input: { agentId },
    });
    if (uninstallResult._tag === "Failure" && !isAtomCommandInterrupted(uninstallResult)) {
      const error = squashAtomCommandFailure(uninstallResult);
      toastManager.add({
        type: "warning",
        title: gt`Provider removed, but its installed files remain`,
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, resolveNow) ?? error.message)
            : gt`Managed binary cleanup failed.`,
      });
    }
  });

  const writeProjectOverride = useStableCallback(
    (instanceId: ProviderInstanceId, next: boolean | undefined) => {
      updateSettings({
        projectSettingsOverrides: buildProviderInstanceOverridePatch(
          settings,
          projectIds,
          instanceId,
          next,
        ),
      });
    },
  );

  const openAddDialog = () => {
    createdInstanceId.current = null;
    setIsAddInstanceDialogOpen(true);
  };
  const readSettings = useStableCallback(() => settings);
  const updateModelPreferences = useStableCallback(async (patch: ServerSettingsPatch) => {
    setModelWrites((current) => [...current, { patch, saved: null }]);
    const result = await saveModelPreferences(patch);
    const saved = result?._tag === "Success";
    const latest = readSettings();
    setModelWrites((current) => settleModelWrite(current, patch, saved ? latest : null));
    return saved;
  });
  const actions: ProviderInstanceRowActions = {
    acceptUrlAuthentication,
    runProviderUpdate,
    updateInstance,
    removeInstance,
    writeProjectOverride,
    updateModelPreferences,
  };
  // resolveModelPreferences falls back to a fresh `[]`; keep it stable for the rows.
  const favorites = modelSettings.favorites?.length ? modelSettings.favorites : NO_FAVORITES;

  const providerEntries = providerInstanceEntriesFor(serverProviders, settings, null);
  const enablementOf = (row: ProviderInstanceRowModel) =>
    resolveProviderInstanceEnablement(
      settings,
      row,
      projectIds.length > 0 ? projectIds : null,
      supportsProjectProviderOverrides,
    );

  const renderInstance = (row: ProviderInstanceRowModel, view: "row" | "page") => {
    const enablement = enablementOf(row);
    return (
      <ProviderInstanceEntry
        key={row.instanceId}
        view={view}
        onOpen={() => openInstance(row.instanceId)}
        environmentId={environmentId}
        environmentLabel={environmentLabel}
        instanceId={row.instanceId}
        driver={row.driver}
        explicitInstance={row.explicitInstance}
        isDefault={row.isDefault}
        readOnly={readOnly}
        canWriteSettings={canWriteSettings}
        liveProvider={serverProviders.find((candidate) => candidate.instanceId === row.instanceId)}
        badgeText={providerEntries.find((entry) => entry.instanceId === row.instanceId)?.initials}
        isUpdateDispatching={updatingProviderInstanceIds.has(row.instanceId)}
        showProjectOverride={enablement.projectScoped}
        projectOverridden={enablement.overridden}
        projectOverrideMixed={enablement.mixed}
        projectOverrideEffectiveEnabled={enablement.enabled}
        projectOverrideDenied={enablement.projectDenial !== undefined}
        projectOverrideDisabled={
          enablement.projectDenial !== undefined ||
          !canWriteProviderOverride(
            session.hasError ? null : session.data,
            settings,
            projectIds,
            row.instanceId,
          )
        }
        modelPreferences={modelSettings.providerModelPreferences?.[row.instanceId]}
        favorites={favorites}
        actions={actions}
      />
    );
  };

  const readOnlyNotice = readOnly ? (
    <Alert variant="info" role="note">
      <InfoIcon />
      <AlertTitle>
        <T>Limited permissions</T>
      </AlertTitle>
      <AlertDescription>
        {gt`This session can view ${{ environment: environmentLabel }}'s providers but can't change their settings.`}
      </AlertDescription>
    </Alert>
  ) : null;

  // One provider opens as its own page; the list comes back through the header's trail.
  if (openRow !== undefined) {
    return (
      <>
        {readOnlyNotice}
        <div data-provider-editor="" className="contents">
          {renderInstance(openRow, "page")}
        </div>
      </>
    );
  }

  return (
    <>
      {readOnlyNotice}
      <SettingsSection
        {...searchableSetting("providers")}
        variant="plain"
        description={<UncheckedProvidersNote />}
        headerAction={
          <div className="flex min-w-0 items-center gap-2">
            <ExplainControl topic="providers" />
            <ProviderLastChecked
              environmentId={environmentId}
              isRefreshing={isRefreshingProviders}
            />
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  disabled={isRefreshingProviders || !canRefreshProviders}
                  aria-busy={isRefreshingProviders}
                  onClick={refreshProviders}
                  aria-label={gt`Refresh provider status`}
                >
                  <RefreshIcon refreshing={isRefreshingProviders} />
                </Button>
              }
              label={gt`Refresh provider status`}
            />
            <ProviderUpdatesAction />
          </div>
        }
      >
        <SettingsGroup divided={false} className="overflow-hidden">
          <div className="divide-y divide-border/50">
            {openInstanceMissing ? (
              <p className="px-3 py-3 text-sm text-(--settings-description) sm:px-4">
                {gt`This provider is no longer available on this device.`}
              </p>
            ) : null}
            {rows.length === 0 && !openInstanceMissing ? (
              <p className="px-3 py-3 text-sm text-(--settings-description) sm:px-4">
                <T>No providers yet. Add one to start working with an agent.</T>
              </p>
            ) : null}
            {rows.map((row) => renderInstance(row, "row"))}
            {canAddProvider ? (
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-3 text-left text-sm text-(--settings-description) transition-colors outline-none hover:bg-muted/25 hover:text-foreground focus-visible:bg-muted/25 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4"
                onClick={openAddDialog}
              >
                <PlusIcon className="size-4 shrink-0" />
                <T>Add provider</T>
              </button>
            ) : null}
          </div>
        </SettingsGroup>
      </SettingsSection>

      <UsageProviderSettings
        key={environmentId}
        environmentId={environmentId}
        environmentLabel={environmentLabel}
        sources={settings.usageLimitSources}
        readOnly={readOnly}
      />

      {/* The server drops text generators under a provider allow-list. */}
      {managedPolicy?.limits?.providers?.allowedDrivers === undefined ? (
        <TextGeneratorsSettings
          key={`text-generators:${environmentId}`}
          environmentId={environmentId}
          environmentLabel={environmentLabel}
          providers={serverProviders}
          readOnly={readOnly}
        />
      ) : null}

      <SettingsSection {...subsection("providers-advanced")}>
        <SettingsRow
          {...searchableSetting("provider-auto-update")}
          settingKeys={["autoUpdateProviders"]}
          description={gt`Install newer provider CLIs when no agent is working. Needs provider update checks; pinned or manually installed CLIs are left alone.`}
          control={
            <Switch
              checked={settings.autoUpdateProviders}
              disabled={readOnly || !canManageProviders}
              onCheckedChange={(checked) =>
                updateSettings({ autoUpdateProviders: Boolean(checked) })
              }
              aria-label={gt`Automatically update provider CLIs`}
            />
          }
        />
        <SettingsRow
          id={searchableSetting("provider-health-check-interval").id}
          title={
            <span className="inline-flex items-center gap-1.5">
              {searchableSetting("provider-health-check-interval").title}
              <PolicyTooltip>
                {gt`This interval is configured here, then the shared Background activity policy decides whether provider probes may run when the timer fires. Custom intervals appear as Advanced in Maintenance settings.`}
              </PolicyTooltip>
            </span>
          }
          description={gt`Refresh provider status, versions, and models in the background. Set to 0 to disable.`}
          resetAction={
            providerHealthRefreshIntervalSeconds !== defaultProviderHealthRefreshIntervalSeconds ? (
              <span
                inert={!canWriteSettings}
                className={!canWriteSettings ? "opacity-50" : undefined}
              >
                <SettingResetButton
                  ariaLabel={gt`Reset provider health check interval to default`}
                  onClick={() =>
                    updateSettings(
                      backgroundActivityOverrideSettings(
                        settings.backgroundActivity,
                        resolvedBackgroundActivity,
                        { providerHealthRefreshInterval: undefined },
                      ),
                    )
                  }
                />
              </span>
            ) : null
          }
          control={
            <div
              inert={!canWriteSettings}
              aria-disabled={!canWriteSettings || undefined}
              className={cn(
                "flex shrink-0 items-center gap-2",
                !canWriteSettings && "opacity-50 select-none",
              )}
            >
              <IntervalSecondsField
                labels={{
                  decrease: gt`Decrease provider health check interval`,
                  input: gt`Provider health check interval in seconds`,
                  increase: gt`Increase provider health check interval`,
                }}
                value={providerHealthRefreshIntervalSeconds}
                min={0}
                step={PROVIDER_HEALTH_INTERVAL_STEP_SECONDS}
                onCommit={(seconds, options) =>
                  updateSettings(
                    backgroundActivityOverrideSettings(
                      settings.backgroundActivity,
                      resolvedBackgroundActivity,
                      { providerHealthRefreshInterval: Duration.seconds(seconds) },
                    ),
                    options,
                  )
                }
              />
              <span className="text-xs text-muted-foreground">
                {gt`${plural(
                  { count: providerHealthRefreshIntervalSeconds },
                  { one: "second", other: "seconds" },
                )}`}
              </span>
            </div>
          }
        />
        <CompactIdleThreadsRow />
      </SettingsSection>

      {isAddInstanceDialogOpen && !readOnly ? (
        <AddProviderInstanceDialog
          open
          environmentId={environmentId}
          environmentLabel={environmentLabel}
          onOpenChange={(open) => {
            setIsAddInstanceDialogOpen(open);
            if (!open && createdInstanceId.current) openInstance(createdInstanceId.current);
          }}
          // Opened once the dialog closes, since it may still be signing the new account in.
          onCreated={(instanceId) => {
            createdInstanceId.current = instanceId;
          }}
          signInAfterAdding={false}
        />
      ) : null}
    </>
  );
}

interface ProviderInstanceRowActions {
  readonly acceptUrlAuthentication: (
    instanceId: ProviderInstanceId,
    action: AcpRegistryUrlAuthAction,
  ) => void;
  readonly runProviderUpdate: (
    candidate: Pick<ServerProvider, "driver" | "instanceId">,
    targetVersion?: string,
  ) => Promise<void>;
  readonly updateInstance: (
    instanceId: ProviderInstanceId,
    previous: ProviderInstanceConfig,
    next: ProviderInstanceConfig,
  ) => Promise<ProviderInstanceSave>;
  readonly removeInstance: (row: ProviderInstanceRowModel) => Promise<void>;
  readonly writeProjectOverride: (
    instanceId: ProviderInstanceId,
    next: boolean | undefined,
  ) => void;
  readonly updateModelPreferences: (patch: ServerSettingsPatch) => Promise<boolean>;
}

const NO_MODELS: ReadonlyArray<string> = [];

/** Stable props let this boundary return cached cards even when settings rebuild parent row elements. */
function ProviderInstanceEntry({
  view,
  onOpen,
  environmentId,
  environmentLabel,
  instanceId,
  driver,
  explicitInstance,
  isDefault,
  readOnly,
  canWriteSettings,
  liveProvider,
  badgeText,
  isUpdateDispatching,
  showProjectOverride,
  projectOverridden,
  projectOverrideMixed,
  projectOverrideEffectiveEnabled,
  projectOverrideDenied,
  projectOverrideDisabled,
  modelPreferences,
  favorites,
  actions,
}: {
  /** The provider's row in the list, or everything about it on its own page. */
  readonly view: "row" | "page";
  readonly onOpen: () => void;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly instanceId: ProviderInstanceId;
  readonly driver: ProviderDriverKind;
  readonly explicitInstance: ProviderInstanceConfig | undefined;
  readonly isDefault: boolean;
  readonly readOnly: boolean;
  readonly canWriteSettings: boolean;
  readonly liveProvider: ServerProvider | undefined;
  readonly badgeText: string | undefined;
  readonly isUpdateDispatching: boolean;
  readonly showProjectOverride: boolean;
  readonly projectOverridden: boolean;
  readonly projectOverrideMixed: boolean;
  readonly projectOverrideEffectiveEnabled: boolean;
  readonly projectOverrideDenied: boolean;
  readonly projectOverrideDisabled: boolean;
  readonly modelPreferences:
    | { readonly hiddenModels: ReadonlyArray<string>; readonly modelOrder: ReadonlyArray<string> }
    | undefined;
  readonly favorites: UnifiedSettings["favorites"];
  readonly actions: ProviderInstanceRowActions;
}) {
  const gt = useGT();
  const m = useMessages();
  const allProjects = useProjects();
  const secretSources = useSecretSources(environmentId);
  const acpProjects =
    liveProvider?.driver === "acpRegistry"
      ? allProjects.filter((project) => project.environmentId === environmentId)
      : undefined;
  const [storedSaves, setSaves] = useState(() => trackProviderInstance(explicitInstance));
  const saves = observeProviderInstance(storedSaves, explicitInstance);
  if (saves !== storedSaves) setSaves(saves);
  const instance = (saves.reply ? saves.reply.instance : explicitInstance) ?? { driver };
  const driverOption = providerClients.get(driver);
  const hiddenModels = modelPreferences?.hiddenModels ?? NO_MODELS;
  const modelOrder = modelPreferences?.modelOrder ?? NO_MODELS;
  const favoriteModels = Arr.filterMap(favorites, (favorite) =>
    favorite.provider === instanceId ? Result.succeed(favorite.model) : Result.failVoid,
  );
  const projectOverride = showProjectOverride
    ? {
        overridden: projectOverridden,
        mixed: projectOverrideMixed,
        effectiveEnabled: projectOverrideEffectiveEnabled,
        disabled: projectOverrideDisabled,
        denial: projectOverrideDenied
          ? gt`This environment does not support this setting. Update One on it.`
          : undefined,
        onChange: (next: boolean) => actions.writeProjectOverride(instanceId, next),
        onReset: () => actions.writeProjectOverride(instanceId, undefined),
      }
    : undefined;
  const readInstance = useStableCallback(() => instance);
  const lastSave = useRef<Promise<ProviderInstanceConfig | undefined> | null>(null);
  // One save at a time, each on top of the one before: a save replaces the whole instance.
  const onUpdate = async (next: ProviderInstanceConfig) => {
    const previousSave = lastSave.current;
    let saved = false;
    const save = (async () => {
      const latest = (await previousSave) ?? readInstance();
      setSaves(startProviderInstanceSave);
      const result = await actions.updateInstance(
        instanceId,
        latest,
        rebaseProviderInstance(instance, next, latest),
      );
      saved = result.saved;
      const reply = result.saved ? result.instance : undefined;
      setSaves((current) =>
        finishProviderInstanceSave(current, reply ? { instance: reply } : null),
      );
      return reply;
    })();
    lastSave.current = save;
    await save;
    if (lastSave.current === save) lastSave.current = null;
    return saved;
  };
  const onRunUpdate =
    readOnly || liveProvider === undefined
      ? undefined
      : (targetVersion: string | undefined) => {
          if (!isUpdateDispatching && !isProviderUpdateActive(liveProvider)) {
            void actions.runProviderUpdate(liveProvider, targetVersion);
          }
        };

  const enabled = resolveProviderInstanceEnabled(instance);
  const codexSetupMode = driver === "codex" ? readCodexSetupMode(instance.config) : null;
  const codexCliSwitch = useCodexCliSwitch({
    environmentId,
    environmentLabel,
    instanceId,
    instance,
    name: providerInstanceName(instance),
    provider: liveProvider,
    readOnly,
    onUpdate,
  });
  const setupProps = {
    environmentId,
    environmentLabel,
    instanceId,
    provider: liveProvider,
    enabled,
    readOnly,
    displayName: driverOption?.label ?? liveProvider?.displayName ?? String(driver),
    ...(driver === "antigravity"
      ? { binaryPath: configuredBinaryPath(instance.config), managedRuntime: true }
      : {}),
  };
  // Managed Codex installs with its sign-in, and the others only where the server offers it.
  const programActions = useProviderProgramActions({
    ...setupProps,
    readOnly:
      readOnly ||
      codexSetupMode === "managed" ||
      (driver !== "antigravity" && liveProvider?.setup?.canInstall !== true),
  });
  const account: ComponentProps<typeof ProviderInstanceDetail>["account"] = ({
    signInKey,
    keyRow,
  }) =>
    driver === "antigravity" ? (
      <ProviderSetupSection {...setupProps} />
    ) : codexSetupMode === "managed" ? (
      <CodexSetupSection
        environmentId={environmentId}
        instanceId={instanceId}
        provider={liveProvider}
        enabled={enabled}
        readOnly={readOnly}
      />
    ) : readOnly ? (
      keyRow
    ) : liveProvider?.setup?.canInstall ? (
      // The server offers install only for the default command, so no binary path is custom here.
      <ProviderSetupSection {...setupProps} signInKey={signInKey} keyRow={keyRow} />
    ) : keyRow ? (
      keyRow
    ) : liveProvider && canManageProviderAccount(liveProvider) ? (
      <ProviderAuthenticationSection
        key={`${environmentId}:${instanceId}`}
        environmentId={environmentId}
        environmentLabel={environmentLabel}
        instanceId={instanceId}
        provider={liveProvider}
        readOnly={readOnly}
        signInKey={signInKey}
      />
    ) : signInKey ? (
      <SettingsRow
        title={gt`Account`}
        description={
          driver === "cursor" && liveProvider?.setup?.canAuthenticate === false
            ? gt`Uses the CURSOR_API_KEY set on ${{ environment: environmentLabel }}.`
            : liveProvider && !liveProvider.enabled
              ? providerAccountStatus(liveProvider, null, { discovering: false }, m)
              : undefined
        }
        control={
          <Button size="sm" variant="outline" onClick={signInKey.onUse}>
            {signInKey.action}
          </Button>
        }
      />
    ) : null;

  if (view === "row") {
    return (
      <ProviderInstanceRow
        environmentId={environmentId}
        instanceId={instanceId}
        instance={instance}
        provider={liveProvider}
        badgeText={badgeText}
        projectOverride={projectOverride}
        isUpdateDispatching={isUpdateDispatching}
        readOnly={readOnly}
        onUpdate={onUpdate}
        onOpen={onOpen}
      />
    );
  }
  return (
    <ProviderInstanceDetail
      environmentId={environmentId}
      instanceId={instanceId}
      instance={instance}
      driverOption={driverOption}
      provider={liveProvider}
      badgeText={badgeText}
      readOnly={readOnly}
      canWriteSettings={canWriteSettings}
      projectOverride={projectOverride}
      secretSources={secretSources}
      account={account}
      codexCliSwitch={codexCliSwitch}
      managedRuntime={
        codexSetupMode === "managed" ? (
          <CodexManagedRuntimeFields
            environmentId={environmentId}
            instanceId={instanceId}
            provider={liveProvider}
          />
        ) : null
      }
      acpProjects={acpProjects}
      hiddenModels={hiddenModels}
      favoriteModels={favoriteModels}
      modelOrder={modelOrder}
      isUpdateDispatching={isUpdateDispatching}
      onUpdate={onUpdate}
      onRemove={
        isDefault && explicitInstance === undefined
          ? undefined
          : {
              kind: isDefault ? "reset" : "remove",
              run: () =>
                void actions.removeInstance({ instanceId, driver, explicitInstance, isDefault }),
            }
      }
      programActions={programActions}
      onRunUpdate={onRunUpdate}
      onAcceptUrlAuth={
        readOnly ? undefined : (action) => actions.acceptUrlAuthentication(instanceId, action)
      }
      onHiddenModelsChange={(next, affectedModels) => {
        const hidden = new Set(next);
        return actions.updateModelPreferences({
          setModelsHidden: affectedModels.map((model) => ({
            provider: instanceId,
            model,
            hidden: hidden.has(model),
          })),
        });
      }}
      onToggleFavorite={(model) => {
        void actions.updateModelPreferences({
          setModelFavorites: [
            { provider: instanceId, model, favorite: !favoriteModels.includes(model) },
          ],
        });
      }}
      onFavoriteModelsChange={(next) => {
        void actions.updateModelPreferences({
          setModelFavorites: modelListChanges(favoriteModels, next).map(({ model, selected }) => ({
            provider: instanceId,
            model,
            favorite: selected,
          })),
        });
      }}
      onModelOrderChange={(nextOrder) => {
        void actions.updateModelPreferences({
          setProviderModelOrder: { provider: instanceId, modelOrder: nextOrder },
        });
      }}
    />
  );
}
