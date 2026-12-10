import { type LimitPace, usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";
import { T, useGT } from "gt-react";
import type { CSSProperties } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { behindPaceGap, meterState } from "./usageMeterState";

/**
 * A recessed channel with a matte fill for the share still left, and a notch where even spending
 * would be. When spending is ahead of the window, a hatched stretch spans the fill's end to the
 * notch. The fill slides in once on mount and eases to a new value on refresh.
 */
export function LimitMeter({
  remaining,
  timeLeft,
  pace,
  color,
  label,
  showUsed = false,
}: {
  readonly remaining: number;
  readonly timeLeft: number | null;
  readonly pace: LimitPace | null;
  readonly color: string;
  readonly label: string;
  /** Fill by the share used instead of the share left (the "Show usage consumed" setting). */
  readonly showUsed?: boolean;
}) {
  const gt = useGT();
  const state = meterState(remaining);
  const gap = behindPaceGap(remaining, timeLeft, pace);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const marker = timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed);
  // Showing use mirrors the channel: the stretch between the share left and even pace flips with it.
  const gapSpan = gap ? (showUsed ? { from: 100 - gap.to, to: 100 - gap.from } : gap) : null;
  const style = {
    "--usage-accent": color,
    "--usage-shift": `${displayed - 100}%`,
  } as CSSProperties;

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={displayed}
      aria-valuetext={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ remaining }}% left`}
      className="usage-meter"
      data-state={state}
      style={style}
    >
      <div className="usage-meter-channel">
        {gapSpan ? (
          <span
            aria-hidden
            className="usage-meter-gap"
            style={{ left: `${gapSpan.from}%`, width: `${gapSpan.to - gapSpan.from}%` }}
          />
        ) : null}
        {displayed > 0 ? <span aria-hidden className="usage-meter-fill" /> : null}
      </div>
      {timeLeft === null || marker === null ? null : (
        <Tooltip>
          <TooltipTrigger
            render={
              <span aria-hidden className="usage-meter-marker" style={{ left: `${marker}%` }} />
            }
          >
            <span className="usage-meter-caret" />
            <span className="usage-meter-notch" />
          </TooltipTrigger>
          <TooltipPopup side="top">
            <div className="flex flex-col gap-0.5">
              <span className="text-foreground">
                {showUsed
                  ? gt`Even pace: ${{ elapsed: marker }}% used by now`
                  : gt`Even pace: ${{ timeLeft }}% left by now`}
              </span>
              <span className="text-muted-foreground">
                <T>The line is where even spending would be.</T>
              </span>
              {gap ? (
                <span className="text-warning-foreground">
                  {gt`Behind even pace by ${{ gap: gap.to - gap.from }}%`}
                </span>
              ) : null}
            </div>
          </TooltipPopup>
        </Tooltip>
      )}
    </div>
  );
}
