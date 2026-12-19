import { useGT } from "gt-react";
import { memo } from "react";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";

let compactFormat: { locale: string | undefined; format: Intl.NumberFormat } | undefined;
function compactDiffFormat(locale: string | undefined): Intl.NumberFormat {
  if (compactFormat === undefined || compactFormat.locale !== locale) {
    compactFormat = { locale, format: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }) };
  }
  return compactFormat.format;
}

function formatCompactDiffCount(value: number, decimal: Intl.NumberFormat): string {
  if (value < 1000) return decimal.format(value);
  if (value < 999_500) {
    const k = value / 1000;
    return `${decimal.format(k < 10 ? Math.round(value / 100) / 10 : Math.round(k))}k`;
  }
  if (value < 999_500_000) {
    const m = value / 1_000_000;
    return `${decimal.format(m < 10 ? Math.round(value / 100_000) / 10 : Math.round(m))}m`;
  }
  const b = value / 1_000_000_000;
  return `${decimal.format(b < 10 ? Math.round(value / 100_000_000) / 10 : Math.round(b))}b`;
}

/**
 * Exact counts below 100,000, then the short form (123k, 2.3m). For rows that keep their totals
 * on one line beside a label, where a seven-digit count would run out of the row.
 */
export function useDiffTotalFormat(): (count: number) => string {
  const locale = useFormattingLocale();
  const exact = new Intl.NumberFormat(locale);
  const decimal = compactDiffFormat(locale);
  return (count) =>
    count < 100_000 ? exact.format(count) : formatCompactDiffCount(count, decimal);
}

export const DiffStatLabel = memo(function DiffStatLabel(props: {
  additions: number;
  deletions: number;
  binary?: boolean;
  className?: string;
  layout?: "aligned" | "inline";
}) {
  const { additions, deletions, binary = false, className, layout = "aligned" } = props;
  const gt = useGT();
  const decimal = compactDiffFormat(useFormattingLocale());
  if (binary) {
    return (
      <span
        data-one-diff-binary=""
        className={cn(
          "justify-self-end whitespace-nowrap font-mono text-muted-foreground",
          layout === "aligned" && "inline-block text-right",
          className,
        )}
      >
        {gt`Binary`}
      </span>
    );
  }
  // A count of zero says nothing, so it is left out. The aligned layout keeps its empty cell, so
  // the other count stays in its column.
  return (
    <span
      role="group"
      aria-label={gt`${{ additions }} additions, ${{ deletions }} deletions`}
      className={cn(
        layout === "inline"
          ? "inline-flex items-center gap-1 tabular-nums align-middle"
          : "inline-grid grid-cols-[4ch_4ch] gap-2 text-right tabular-nums align-middle",
        className,
      )}
    >
      {additions > 0 ? (
        <span aria-hidden="true" className="font-mono text-diff-addition-foreground">
          +{formatCompactDiffCount(additions, decimal)}
        </span>
      ) : layout === "aligned" ? (
        <span aria-hidden="true" />
      ) : null}
      {deletions > 0 ? (
        <span aria-hidden="true" className="font-mono text-diff-deletion-foreground">
          -{formatCompactDiffCount(deletions, decimal)}
        </span>
      ) : null}
    </span>
  );
});
