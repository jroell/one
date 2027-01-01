import {
  Children,
  createContext,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { cn } from "../../lib/utils";
import { closeRowsBelow, openRowsBelow, type RowsClosing } from "./rowsBelowFollow";

const GroupedRows = createContext(false);

/** Groups may span virtualized timeline items. Each part owns its trailing space. */
export function WorkLogBlock({
  layout = "standalone",
  continues = false,
  children,
}: {
  layout?: "standalone" | "group-header" | "group-content";
  continues?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div
      className={
        continues || layout === "group-header"
          ? "pb-0"
          : layout === "group-content"
            ? "pb-1"
            : "pb-2"
      }
    >
      {children}
    </div>
  );
}

export function WorkLogList({ children }: { children: ReactNode }) {
  return (
    <GroupedRows value>
      <div className="flex min-w-0 flex-col ps-4">{children}</div>
    </GroupedRows>
  );
}

type RowContent = {
  icon?: ReactNode;
  label: ReactNode;
  /** Links right after the label. They sit outside a toggle, which would hide them from assistive tech. */
  beside?: ReactNode;
  trailing?: ReactNode;
  wrapLabel?: boolean;
};

const focusRingClassName =
  "rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";

type LineProps = Omit<ComponentProps<"div">, "className" | "style" | "children">;

function WorkLogLine({
  icon,
  label,
  beside,
  trailing,
  wrapLabel,
  ...lineProps
}: RowContent & LineProps) {
  const toggleRing = lineProps.role === "button" && focusRingClassName;
  return (
    <div
      {...(beside ? {} : lineProps)}
      data-one-work-line=""
      className={cn(
        "flex min-h-6 min-w-0 gap-1.5 text-sm leading-relaxed select-none [&_*]:select-none",
        wrapLabel ? "items-start" : "items-center",
        !beside && toggleRing,
      )}
    >
      <div
        {...(beside ? lineProps : {})}
        className={cn("flex min-w-0 items-baseline gap-1.5", beside ? toggleRing : "flex-1")}
      >
        {icon ? (
          <span className="relative min-w-6 shrink-0 leading-0" data-one-work-icon="">
            <span className="inline-block h-6 min-w-6 overflow-hidden align-[calc(0.5cap_-_0.75rem)]">
              <span className="flex size-full items-center justify-center">{icon}</span>
            </span>
          </span>
        ) : null}
        <div
          className={cn(
            "min-w-0 flex-1 text-secondary-label",
            // A wrapped label with no spaces still has to break, or the lane clips it unmarked.
            wrapLabel ? "wrap-anywhere" : "truncate [&_*]:whitespace-nowrap",
          )}
        >
          {label}
        </div>
      </div>
      {beside ? (
        <div className="mr-auto flex max-w-1/2 shrink-0 flex-wrap items-baseline gap-x-1.5">
          {beside}
        </div>
      ) : null}
      {trailing}
    </div>
  );
}

function useRowClassName(interactive: boolean, focusable = interactive) {
  const grouped = use(GroupedRows);
  return cn(
    "group/timeline-row relative w-full min-w-0 rounded-md px-0.5 text-left transition-colors",
    grouped ? "py-0" : "py-0.5",
    interactive && "cursor-pointer",
    focusable && focusRingClassName,
  );
}

export function WorkLogButton({
  icon,
  label,
  trailing,
  wrapLabel = false,
  ...buttonProps
}: RowContent & Omit<ComponentProps<"button">, "className" | "style" | "children">) {
  const className = useRowClassName(true);
  return (
    <button
      {...buttonProps}
      type="button"
      data-one-work-row=""
      data-one-interactive=""
      className={className}
    >
      <WorkLogLine icon={icon} label={label} trailing={trailing} wrapLabel={wrapLabel} />
    </button>
  );
}

type RowProps = Omit<ComponentProps<"div">, "className" | "style"> & {
  toggle?: LineProps | undefined;
};

/**
 * Div disclosure permits selectable detail and nested actions. `toggle` goes on
 * the header line only: assistive tech hides a button's children.
 */
export function WorkLogRow({
  icon,
  label,
  beside,
  trailing,
  wrapLabel = false,
  toggle,
  children,
  ...rowProps
}: RowContent & RowProps) {
  const className = useRowClassName(rowProps.onClick !== undefined, false);
  const detailsId = useId();
  return (
    <div
      {...rowProps}
      data-one-work-row=""
      data-one-interactive={rowProps.onClick !== undefined ? "" : undefined}
      className={className}
    >
      <WorkLogLine
        aria-controls={toggle ? detailsId : undefined}
        {...toggle}
        icon={icon}
        label={label}
        beside={beside}
        trailing={trailing}
        wrapLabel={wrapLabel}
      />
      {toggle ? <div id={detailsId}>{children}</div> : children}
    </div>
  );
}

const LIVE_EDGE_PX = 4;

const ClosingContext = createContext(false);
const ToggledContext = createContext(false);

/**
 * Keeps what a row opened showing while it closes. The row passes its details only while it is
 * open; when it stops, the last details stay mounted, marked as closing, until their closing
 * animations end, or at once when there are none (reduced motion).
 */
export function WorkLogCollapse({ children }: { children: ReactNode }) {
  const open = Children.toArray(children).length > 0;
  const [kept, setKept] = useState<ReactNode>(open ? children : null);
  if (open && kept !== children) setKept(children);
  // A row that mounts open is simply open. Only a person opening or closing it later moves the
  // rows below, so mounting many rows (a thread switch) measures nothing.
  const [wasOpen, setWasOpen] = useState(open);
  const [toggled, setToggled] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    setToggled(true);
  }
  const closing = !open && kept !== null;
  const hostRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the kept details once their closing animations have ended
  useEffect(() => {
    if (!closing) return;
    const animations = hostRef.current?.getAnimations({ subtree: true }) ?? [];
    if (animations.length === 0) {
      setKept(null);
      return;
    }
    let live = true;
    void Promise.all(animations.map((animation) => animation.finished.catch(() => undefined))).then(
      () => {
        if (live) setKept(null);
      },
    );
    return () => {
      live = false;
    };
  }, [closing]);
  if (kept === null) return null;
  return (
    <ClosingContext value={closing}>
      <ToggledContext value={toggled}>
        <div ref={hostRef} className="contents">
          {open ? children : kept}
        </div>
      </ToggledContext>
    </ClosingContext>
  );
}

export function WorkLogDetails({
  children,
  kind = "text",
  followLive = false,
}: {
  children: ReactNode;
  kind?: "text" | "panel" | "compact-panel" | "media";

  followLive?: boolean;
}) {
  const closing = use(ClosingContext);
  const toggled = use(ToggledContext);
  const revealRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef<RowsClosing | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the reveal's clip and the rows' slide below it once the row's content is in the DOM
  useLayoutEffect(() => {
    const reveal = revealRef.current;
    if (reveal === null || !toggled) return;
    if (!closing) {
      const wasClosing = closingRef.current;
      closingRef.current = null;
      if (wasClosing?.reopen()) return;
      return openRowsBelow(reveal);
    }
    closingRef.current = closeRowsBelow(reveal);
  }, [closing, toggled]);
  const atLiveEdgeRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pins the scroller's scrollTop to the bottom after each commit while following live output
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (followLive && atLiveEdgeRef.current && scroller) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  });
  return (
    <div ref={revealRef} data-one-work-reveal="" data-closing={closing ? "" : undefined}>
      <div>
        <div
          ref={scrollerRef}
          data-one-work-details={kind}
          aria-keyshortcuts={kind === "text" ? "Space Shift+Space" : undefined}
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            atLiveEdgeRef.current = scrollHeight - scrollTop - clientHeight <= LIVE_EDGE_PX;
          }}
          className={cn(
            "cursor-auto",
            kind === "text"
              ? "ms-7 flex max-h-96 flex-col gap-3 overflow-auto px-0.5 py-1 select-text"
              : kind === "panel"
                ? "ms-1 mt-0.5 mb-1.5"
                : kind === "compact-panel"
                  ? "ms-1 my-0.5"
                  : "ms-1 mt-1",
          )}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
