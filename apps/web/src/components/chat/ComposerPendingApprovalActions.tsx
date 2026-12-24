import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type {
  ProviderApprovalDecision,
  ProviderApprovalOption,
} from "@t3tools/contracts/providerPolicy";
import { PROJECT_APPROVAL_LABEL } from "@t3tools/client-runtime/state/thread-requests";
import { msg, useGT, useMessages } from "gt-react";
import { memo } from "react";
import { ChevronDownIcon, EllipsisIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { answerApproval, useApprovalDecision } from "~/one/approvalDecision";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { composerFloatingLayerProps } from "./composerEventScope";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { Unresolved } from "~/i18n/messages";
import { useEnvironmentScope } from "../../state/session";

interface ComposerPendingApprovalActionsProps {
  presentation?: "card";
  environmentId: EnvironmentId;
  requestId: RuntimeRequestId;
  isResponding: boolean;
  canRespond: boolean;
  disabled?: boolean;
  options?: ReadonlyArray<ProviderApprovalOption> | undefined;
  /** The key hints a card shows beside Approve and Decline, when those chords act on it. */
  shortcuts?: { readonly accept?: string | null; readonly decline?: string | null } | undefined;
  onRespondToApproval: (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
  ) => Promise<unknown>;
}

const DEFAULT_APPROVAL_OPTIONS = [
  {
    decision: "cancel",
    label: msg({ context: "verb, response to an approval request" })`Cancel the turn`,
  },
  {
    decision: "decline",
    label: msg({ context: "verb, response to an approval request" })`Decline`,
  },
  { decision: "acceptForSession", label: msg("Allow for the rest of this session") },
  {
    decision: "accept",
    label: msg({ context: "verb, response to an approval request" })`Approve`,
  },
] satisfies ReadonlyArray<Unresolved<ProviderApprovalOption>>;

export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  presentation,
  environmentId,
  requestId,
  isResponding,
  canRespond,
  disabled = false,
  options: providerOptions,
  shortcuts,
  onRespondToApproval,
}: ComposerPendingApprovalActionsProps) {
  const gt = useGT();
  const pressed = useApprovalDecision(requestId);
  const m = useMessages();
  const canRememberApproval = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  // Provider options carry server-authored labels; only the built-in defaults are translated.
  const options: ReadonlyArray<ProviderApprovalOption> =
    providerOptions ??
    DEFAULT_APPROVAL_OPTIONS.map((option) => ({ ...option, label: m(option.label) }));
  const primaryOptions = options.filter(
    (option) => option.decision === "decline" || option.decision === "accept",
  );
  const moreOptions = options.filter(
    (option) =>
      option.decision !== "decline" &&
      option.decision !== "accept" &&
      (option.scope !== "project" || canRememberApproval),
  );

  const card = presentation === "card";
  const primaryButtons = primaryOptions.map((option) => {
    // The pressed button keeps full contrast and says what is happening; the rest dim.
    const pending = card && isResponding && pressed === option.decision;
    const hint =
      card && !isResponding
        ? option.decision === "accept"
          ? shortcuts?.accept
          : option.decision === "decline"
            ? shortcuts?.decline
            : null
        : null;
    const buttonProps = {
      disabled: pending ? false : disabled || isResponding || !canRespond,
      ...(pending ? { "aria-disabled": true, "data-pending": "" } : {}),
      // The other action dims at once, from the press, not when the answer is on its way back.
      ...(card && pressed !== undefined && pressed !== option.decision && !pending
        ? { "data-dimmed": "" }
        : {}),
      "aria-description": option.warning,
      // The visible key hint is decoration, so the button keeps its plain name.
      ...(hint ? { "aria-label": option.label } : {}),
      onClick: () => {
        if (!disabled && !isResponding && canRespond) {
          void answerApproval(requestId, option.decision, onRespondToApproval);
        }
      },
    };
    const content = (
      <>
        {option.warning ? <TriangleAlertIcon className="size-3 shrink-0" /> : null}
        <span>
          {pending
            ? option.decision === "accept"
              ? gt`Approving…`
              : gt`Declining…`
            : option.label}
        </span>
        {hint ? (
          <Kbd aria-hidden data-approval-hint="">
            {hint}
          </Kbd>
        ) : null}
      </>
    );
    const button = (
      <Button
        key={option.decision}
        {...buttonProps}
        size={card ? "default" : "sm-multiline"}
        variant={option.decision === "accept" ? "default" : card ? "secondary" : "outline"}
      >
        {content}
      </Button>
    );
    return option.warning ? (
      <SharedTooltipTrigger key={option.decision} render={button} label={option.warning} />
    ) : (
      button
    );
  });
  const moreMenu =
    moreOptions.length > 0 ? (
      <Menu>
        <MenuTrigger
          disabled={disabled || isResponding || !canRespond}
          render={
            card ? (
              <Button size="default" variant="ghost-muted" aria-label={gt`More approval options`} />
            ) : (
              <Button size="icon-sm" variant="outline" aria-label={gt`More approval options`} />
            )
          }
        >
          {card ? (
            <>
              {gt({ context: "button that opens more approval options" })`More`}
              <ChevronDownIcon aria-hidden className="size-3" />
            </>
          ) : (
            <EllipsisIcon />
          )}
        </MenuTrigger>
        <MenuPopup {...composerFloatingLayerProps} side="top" align="end" width="content">
          {moreOptions.map((option) => {
            const item = (
              <MenuItem
                key={option.decision}
                disabled={disabled || isResponding || !canRespond}
                aria-description={option.warning}
                onClick={() => {
                  if (!disabled && !isResponding && canRespond)
                    void onRespondToApproval(requestId, option.decision);
                }}
              >
                {option.warning ? <TriangleAlertIcon className="size-3 text-warning" /> : null}
                <span className="min-w-0 whitespace-normal wrap-break-word">
                  {option.scope === "project" ? m(PROJECT_APPROVAL_LABEL) : option.label}
                </span>
              </MenuItem>
            );
            return option.warning ? (
              <SharedTooltipTrigger key={option.decision} render={item} label={option.warning} />
            ) : (
              item
            );
          })}
        </MenuPopup>
      </Menu>
    ) : null;
  return card ? (
    <>
      {moreMenu}
      {primaryButtons}
    </>
  ) : (
    <>
      {primaryButtons}
      {moreMenu}
    </>
  );
});
