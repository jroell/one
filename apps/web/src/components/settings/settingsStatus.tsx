import { useGT } from "gt-react";

import { Badge } from "../ui/badge";
import type { ProviderStatusKey } from "@t3tools/client-runtime/provider-status";

/**
 * The one set of states a Settings row can be in, as chips: Ready, Needs attention, Failed, Off and
 * Coming soon, Desktop only, Checking (before the server has reported), plus In use for the device or route a list is using now and Connecting while it
 * is not yet known. The line under the name says why.
 */
export type SettingsStatus =
  | "ready"
  | "attention"
  | "failed"
  | "off"
  | "soon"
  | "connecting"
  | "inUse"
  | "desktopOnly"
  | "checking";

const VARIANTS = {
  ready: "success",
  attention: "warning",
  failed: "error",
  off: "secondary",
  soon: "outline",
  connecting: "secondary",
  inUse: "secondary",
  desktopOnly: "outline",
  checking: "secondary",
} as const;

export function SettingsStatusChip({
  status,
  className,
}: {
  readonly status: SettingsStatus;
  readonly className?: string;
}) {
  const gt = useGT();
  const label = {
    ready: gt({ context: "status chip: it works" })`Ready`,
    attention: gt`Needs attention`,
    failed: gt`Failed`,
    off: gt({ context: "status chip: switched off" })`Off`,
    soon: gt`Coming soon`,
    connecting: gt`Connecting…`,
    inUse: gt({ context: "status chip: this is the one being used now" })`In use`,
    desktopOnly: gt`Desktop only`,
    checking: gt({ context: "status chip: the server has not reported yet" })`Checking`,
  }[status];
  return (
    <Badge
      variant={VARIANTS[status]}
      dot={status !== "soon" && status !== "desktopOnly"}
      data-settings-status={status}
      {...(className === undefined ? {} : { className })}
    >
      {label}
    </Badge>
  );
}

/** The chip for a provider's state; a provider whose state is not yet known has none. */
export function providerStatusChip(key: ProviderStatusKey): SettingsStatus | null {
  switch (key) {
    case "ready":
      return "ready";
    case "warning":
      return "attention";
    case "error":
      return "failed";
    case "disabled":
      return "off";
    case "neutral":
      return null;
  }
}
