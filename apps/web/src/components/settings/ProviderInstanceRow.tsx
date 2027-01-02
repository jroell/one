import { isProviderCheckPending } from "@t3tools/client-runtime/state/provider-instance-display";
import { getProviderStatusKey, providerPlanLabel } from "@t3tools/client-runtime/provider-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ProviderInstanceConfig,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT, useMessages } from "gt-react";
import { ArrowUpCircleIcon, ChevronRightIcon, InfoIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import {
  type ProjectOverrideControl,
  ProviderEnableControl,
  providerInstanceView,
  ProviderTitleIcon,
} from "./ProviderInstanceParts";
import { providerStatusChip, type SettingsStatus, SettingsStatusChip } from "./settingsStatus";
import { useWaitedLongerThan } from "./useWaitedLongerThan";

/** How long an enabled provider may go unreported before the list says so. */
export const UNREPORTED_PROVIDER_MS = 10_000;

/** The chip that says a provider's state once, in the list and on its own page. */
export function useProviderStatusChip(
  provider: ServerProvider | undefined,
  enabled: boolean,
): { readonly chip: SettingsStatus | null; readonly reportOverdue: boolean } {
  // Checking only while a report may still come: an enabled provider the server never lists (a
  // driver it does not know, a failed probe) must not read "Checking" forever.
  const unreported = enabled && provider === undefined;
  const reportOverdue = useWaitedLongerThan(unreported, UNREPORTED_PROVIDER_MS);
  if (!enabled) return { chip: "off", reportOverdue };
  if (provider === undefined) {
    return { chip: reportOverdue ? "attention" : "checking", reportOverdue };
  }
  // An ACP agent that is not prepared reports the same fields as one still being checked.
  if (provider.driver !== "acpRegistry" && isProviderCheckPending(provider)) {
    return { chip: "checking", reportOverdue };
  }
  const key = getProviderStatusKey({ ...provider, enabled });
  // Not set up yet is a step to take, not a failure.
  const needsSetup = !provider.installed || provider.auth.status === "unauthenticated";
  return {
    chip: key === "error" && needsSetup ? "attention" : providerStatusChip(key),
    reportOverdue,
  };
}

/** A provider in the list: its version, whether it is signed in and working, and its switch. */
export function ProviderInstanceRow({
  environmentId,
  instanceId,
  instance,
  provider,
  badgeText,
  projectOverride,
  isUpdateDispatching,
  readOnly,
  onUpdate,
  onOpen,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly instance: ProviderInstanceConfig;
  readonly provider: ServerProvider | undefined;
  readonly badgeText: string | undefined;
  readonly projectOverride: ProjectOverrideControl | undefined;
  readonly isUpdateDispatching: boolean;
  readonly readOnly: boolean;
  readonly onUpdate: (next: ProviderInstanceConfig) => Promise<boolean>;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { name, enabled, summary, version, versionLabel, hasCompatibilityWarning } =
    providerInstanceView({ instance, provider, projectOverride, isUpdateDispatching }, m);
  const { chip, reportOverdue } = useProviderStatusChip(provider, enabled);
  const versionWarning = version.problem !== null || hasCompatibilityWarning;
  const versionNotice = version.problem ?? version.advisory?.title;
  const needsAttention = chip === "attention" || chip === "failed";
  // The chip says the state once. The line under the name adds only what the chip does not: the
  // plan, or why the provider needs attention. A headline that would repeat the chip is dropped.
  const detailLine =
    version.progress ??
    [
      reportOverdue
        ? gt`The server has not reported on this provider.`
        : chip === "checking"
          ? null
          : summary.account
            ? providerPlanLabel(summary.account)
            : chip !== null && summary.restatesStatus
              ? null
              : summary.headline,
      needsAttention && !reportOverdue ? summary.detail : null,
    ]
      .filter((part): part is string => Boolean(part))
      .join(" · ");
  const VersionIcon =
    version.problem === null && version.advisory?.checkFailed ? InfoIcon : ArrowUpCircleIcon;

  return (
    <div
      data-slot="settings-row"
      className="group relative flex min-h-18 items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/25 sm:px-4"
    >
      <div
        className={cn(
          "pointer-events-none flex min-w-0 flex-1 items-start gap-3 rounded-md text-left transition-opacity",
          !enabled && "opacity-60 group-hover:opacity-100",
        )}
      >
        <button
          type="button"
          className="pointer-events-auto absolute inset-0 cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={onOpen}
          data-provider-row={instanceId}
          aria-label={gt`Open ${{ provider: name }}`}
        />
        {/* As wide as an icon with its initials badge, so every name starts at the same place. */}
        <span className="flex w-8 shrink-0 justify-center">
          <ProviderTitleIcon instance={instance} badgeText={badgeText} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              dir="auto"
              className="max-w-full min-w-0 truncate text-sm font-medium text-foreground"
            >
              {name}
            </span>
            {versionLabel ? (
              <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground tabular-nums">
                {versionLabel}
              </span>
            ) : null}
            {chip ? <SettingsStatusChip status={chip} /> : null}
            {versionNotice ? (
              <>
                <VersionIcon
                  aria-hidden
                  className={cn(
                    "size-3.5 shrink-0",
                    versionWarning ? "text-warning" : "text-muted-foreground",
                  )}
                />
                <span className="sr-only">{versionNotice}</span>
              </>
            ) : null}
          </span>
          {detailLine ? (
            <span
              aria-live="polite"
              className="mt-0.5 block truncate text-xs leading-normal text-muted-foreground/80"
            >
              {detailLine}
            </span>
          ) : null}
        </span>
      </div>
      <span className="pointer-events-none relative flex h-5 shrink-0 items-center gap-1 *:pointer-events-auto">
        <ProviderEnableControl
          environmentId={environmentId}
          instance={instance}
          projectOverride={projectOverride}
          readOnly={readOnly}
          onUpdate={onUpdate}
        />
        <ChevronRightIcon
          aria-hidden
          className="pointer-events-none! size-4 shrink-0 text-muted-foreground"
        />
      </span>
    </div>
  );
}
