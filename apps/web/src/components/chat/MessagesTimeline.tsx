import type { ProviderMentionSkill } from "@t3tools/client-runtime/providerSkills";
import { readAloudController } from "../../speech/readAloud";
import { setReadAloudRevealer } from "../../speech/readAloudHighlight";
import { readAloudSourceAt } from "../../speech/readAloudHighlight";
import { toastReadAloudError } from "./ReadAloudButton";
import { T, useGT, useMessages, Var } from "gt-react";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import type { ThreadRunSummary } from "@t3tools/client-runtime/state/models";
import {
  historyGapSeamsByRow,
  INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE,
  threadErrorText,
  transitionThreadHistoryAutoLoad,
  type ThreadHistoryAutoLoadBoundary,
  type ThreadHistoryAutoLoadGap,
  type ThreadHistoryAutoLoadState,
  type ThreadHistoryAutoLoadViewport,
  type ThreadHistoryGapSeam,
} from "@t3tools/client-runtime/state/threads";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import type { ToolCallDiffTarget } from "../../diffPanelStore";
import { AudioPreviewUnmountContext } from "../files/AudioPreview";
import { ThreadFindTimelineContext } from "./ThreadFindProvider";
import { MarkdownFindContext } from "./markdownFindContext";
import { ChatCanvasTimelineContext } from "./ChatCanvasContext";
import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import {
  type RuntimeRequestId,
  type EnvironmentId,
  type MessageId,
  type RunAttemptId,
  type RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2Run,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import type { WorktreeSetupSnapshot } from "@t3tools/contracts/worktreeSetup";
import { WorkLogBlock, WorkLogRow } from "./WorkLog";
import {
  clearApprovalDecision,
  holdApprovalDecision,
  peekApprovalDecision,
  pruneApprovalDecisions,
} from "~/one/approvalDecision";
import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow";
import { deriveTimelineMinimapItems } from "./timelineMinimapItems";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  expandRunFold,
  INITIAL_RUN_FOLDS,
  runFoldsAfterLatestRunChange,
  toggleRunFold,
} from "@t3tools/client-runtime/work-log/run-folds";
import { resolveWorkGroupScrollAnchor } from "@t3tools/client-runtime/work-log/scroll-anchor";
import type { WorkflowOpening } from "@t3tools/client-runtime/state/subagentRuntime";
import { flushSync } from "react-dom";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { preserveReadingPosition } from "~/lib/preserveReadingPosition";
import { useStableCallback } from "~/hooks/useStableCallback";

const NOOP_USE_ARTIFACT_TEMPLATE = () => {};
const EMPTY_APPROVAL_MAP = new Map<never, never>();
const EMPTY_PENDING_APPROVALS: ReadonlyArray<PendingApproval> = [];
/** Work entries that a card's answer has just let into the thread, which arrive with its motion. */
const ArrivingEntriesContext = createContext<ReadonlySet<string>>(new Set());
const NO_ARRIVING_ENTRIES: ReadonlySet<string> = new Set();

const EMPTY_RESPONDING_REQUEST_IDS: TimelineRowSharedState["respondingRequestIds"] = [];

const NOOP_OPEN_ATTACHMENT = (_attachment: ChatFileAttachment) => {};

import { resolveChatListAnchoredEndSpace } from "@t3tools/shared/chatList";
import { CAPTAIN_ROLE_ITEM_PREFIX } from "@t3tools/shared/toolOutput";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import {
  createContext,
  memo,
  use,
  useContext,
  useLayoutEffect,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from "react";
import {
  LegendList,
  type LegendListRef,
  type MaintainScrollAtEndOptions,
} from "@legendapp/list/react";
import { type PendingApproval, type TimelineEntry } from "../../session-logic";
import type { CodexArtifactTemplate } from "@t3tools/shared/codexArtifactTemplates";
import { type ChatFileAttachment, type TurnDiffSummary } from "../../types";
import {
  ArrowRightIcon,
  BotIcon,
  CircleAlertIcon,
  MessagesSquareIcon,
  Minimize2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
} from "lucide-react";
import { Skeleton } from "../ui/skeleton";
import { ExpandedImagePreview } from "./ExpandedImagePreview";
import {
  CHAT_TIMELINE_ANCHOR_OFFSET,
  readTimelinePosition,
  type RememberedTimelinePosition,
  rememberTimelinePosition,
} from "./timelineScrollAnchoring";
import { AssistantSelectionToolbar } from "./AssistantSelectionToolbar";
import type { AssistantCitationSourceAnchor } from "~/lib/assistantTextSelection";
import type { ShortcutMatchContext } from "~/keybindings";
import { type AssistantCitationRequest } from "./AssistantCitationSource";
import { useAssistantCitationTarget } from "./useAssistantCitationTarget";
import { worktreeSetupAgentStarted } from "@t3tools/client-runtime/worktree-setup";
import { resolveCitationPhase, type CitedHistory } from "./citationProcedure";
import {
  resolveTimelineIsAtEnd,
  timelineEndBandCoversScrollRange,
  resolveTimelineMinimapHasPersistentGutter,
  resolveTimelineMinimapCurrentIndex,
  isTimelineMinimapTurnVisible,
  resolveTimelineMinimapVisibleRange,
  resolveTimelineMinimapHitStrip,
  TIMELINE_MINIMAP_TARGET_OFFSET,
  timelineTurnFoldRunIdsByEntryId,
  timelineRowHistoryEndOrdinal,
  timelineRowSpanIndices,
  liveAnswerPreview,
  type MessagesTimelineRow,
  type MessagesTimelineRowsInput,
  type TimelineLatestRun,
  timelineEntryRunId,
} from "./MessagesTimeline.logic";
import { type ThreadFindMatch } from "./threadFind";
import { useThreadFindNavigation } from "./useThreadFindNavigation";
import { TooltipProvider, TooltipScrollDismissArea } from "../ui/tooltip";
import { WorktreeSetupCard } from "./WorktreeSetupCard";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";
import { OneEmptyState } from "~/one/OneEmptyState";
import { useWorkspaceMode } from "~/one/workspaceMode";
import { forwardWheelToTimeline } from "~/one/timelineWheel";
import { quietedLiveWorkIds } from "~/one/chatQuietWork";
import { ChatArrivalContext, useChatArrival, useChatArrivalProps } from "~/one/chatArrival";
import { ChatQuizMessageContext } from "~/one/chatQuiz";
import { ChatStageBlock } from "~/one/ChatWaitingStage";
import {
  ChatEndHoldContext,
  ChatHandoffAnswerContext,
  ChatStageContext,
  ChatStageLayerContext,
  findChatStageTarget,
  findHandoffAnswerId,
  useChatStage,
} from "~/one/chatStage";
import {
  ApprovalSubjectContext,
  approvalCoveredEntryIds,
  deriveApprovalSubjects,
} from "~/one/chatApprovalSubject";
import { openRowsBelow } from "./rowsBelowFollow";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { ChatFollowUps } from "~/one/ChatFollowUps";
import { GuidedThreadFooter } from "~/one/GuidedThreadFooter";
import type { GuidedThreadInfo } from "~/one/guidedThread";
import { useVoiceStageOpen } from "~/one/voiceSession";
import {
  ChatFollowUpContext,
  resolveChatFollowUpTarget,
  NO_FOLLOW_UP,
} from "~/one/chatFollowUpTarget";
import { ChatNav } from "~/one/ChatNav";
import { deriveChatSections, NO_CHAT_SECTIONS, type ChatSection } from "~/one/chatSections";
import { chatFoldLabel } from "~/one/chatFoldLabel";
import { ChatNoticeLine } from "~/one/ChatNoticeLine";
import { ChatStatusScopeContext, publishChatStatus, type ChatStatusItem } from "~/one/chatStatus";
import {
  ChatNoticePlanContext,
  noticeDetail,
  planChatNotices,
  quietNotices,
} from "~/one/chatNotices";
import { ChatWaitingLine } from "~/one/ChatWaitingLine";
import { resolveOutlineCurrentIndex } from "~/one/chatOutlineLayout";
import { TimelineSystemDivider } from "./TimelineSystemDivider";

import { isFirstScreenReady, setFirstScreenReady } from "./firstScreenReady";
import { TimelineMinimap } from "./TimelineMinimap";
import {
  type TimelineRowSharedState,
  type TimelineRowActivityState,
  SelectedTimelineRowIdsCtx,
  TimelineRowCtx,
  TimelineRowActivityCtx,
  type WorkGroupViewState,
  type TimelineRow,
} from "./timelineRowContext";
import { threadLinkOrigins } from "./MarkdownThreadLink";
import { McpServerIconsProvider } from "./McpServerIconsContext";
import { TimelineRowTimestamp, ActivityShimmerOverlay } from "./TimelineRowParts";
import {
  WorkGroupSection,
  WorkingTimelineRow,
  WorkDisclosure,
  ThinkingTimelineRow,
  LiveWorkEntryTimelineRow,
  WorkGroupToggleTimelineRow,
} from "./TimelineWorkGroupRows";
import { ViewedImagesTimelineRow } from "./TimelineWorkEntryRow";
import { UserMessageRow } from "./TimelineUserMessageRow";
import {
  AssistantTimelineRow,
  AssistantMetaTimelineRow,
  ProposedPlanTimelineRow,
  HtmlRenderTimelineRow,
  SentMessageTimelineRow,
  HomeWidgetTimelineRow,
  McpAppTimelineRow,
} from "./TimelineAssistantRows";
import { V2EventTimelineRow } from "./TimelineV2EventRow";
import {
  lastUserMessageRowIndex,
  resolveTimelineOpeningTarget,
  holdTimelineRowTarget,
  startTimelinePositionRestore,
  type TimelineRowTarget,
} from "./useTimelinePositionRestore";
import {
  attachTimelineViewport,
  nextListOpening,
  type TimelineListOpening,
  type TimelineViewport,
} from "./timelineViewport";
import { useThreadFindPositionReader } from "./useThreadFindPositionReader";
import { ThreadActivityAnnouncer } from "./ThreadActivityAnnouncer";
import {
  useStableHandoffRuns,
  useIncrementalTimelineRows,
  useStableRows,
  useStableValue,
} from "./useTimelineRows";
import { useClientSettings } from "../../hooks/useSettings";
import { useAtomValue } from "@effect/atom-react";
import { serverEnvironment } from "../../state/server";

function timelineListStateFor(identity: string): {
  readonly identity: string;
  readonly rememberedPosition: RememberedTimelinePosition | undefined;
  readonly workGroupViewState: WorkGroupViewState;
} {
  const rememberedPosition = readTimelinePosition(identity);
  return {
    identity,
    rememberedPosition,
    workGroupViewState: rememberedPosition?.disclosures?.workGroupState ?? {
      scrollPositions: new Map(),
      expandedEntries: new Set(),
    },
  };
}

/** Chat mode's room, below the composer's own inset, for the last line to rest above it. */
const CHAT_END_GAP_PX = 24;

const TIMELINE_LIST_HEADER = <div className="h-3 sm:h-4" />;
const TIMELINE_LIST_FADE_HEADER = (
  <div className="h-[var(--workspace-titlebar-scroll-fade-height)]" />
);
function TimelineListFooter({
  composerInset,
  onGrow,
  status,
  children,
}: {
  readonly composerInset: number;
  readonly onGrow: (() => void) | undefined;
  readonly status: ReactNode;
  readonly children?: ReactNode;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reports growth of the footer's content, which the list does not follow
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || !onGrow) return;
    let height = content.offsetHeight;
    return observeResize(content, () => {
      const next = content.offsetHeight;
      if (next > height) onGrow();
      height = next;
    });
  }, [onGrow]);
  return (
    <div>
      <div ref={contentRef}>{children}</div>
      <div className="relative min-h-4 overflow-clip">
        {status === null ? null : (
          <div className="pointer-events-none absolute inset-x-0 top-0">{status}</div>
        )}
        <div aria-hidden style={{ height: composerInset }} />
        <div aria-hidden className="h-3 sm:h-4" />
      </div>
    </div>
  );
}

const EMPTY_TIMELINE_SKILLS: ReadonlyArray<ProviderMentionSkill> = [];
const TIMELINE_MAINTAIN_SCROLL_AT_END = {
  animated: false,
  on: {
    dataChange: true,
    footerLayout: false,
    itemLayout: true,
    layout: true,
  },
} as const satisfies MaintainScrollAtEndOptions;
const EMPTY_RUN_IDS: ReadonlySet<RunId> = new Set();
const EMPTY_TIMELINE_ENTRIES: ReadonlyArray<TimelineEntry> = [];
const TIMELINE_MAINTAIN_SCROLL_AT_END_SMOOTH = {
  ...TIMELINE_MAINTAIN_SCROLL_AT_END,
  animated: true,
} as const satisfies MaintainScrollAtEndOptions;

const CITED_HISTORY_LOADING: CitedHistory = { _tag: "loading" };

export interface MessagesTimelineHistoryControls {
  readonly hasMoreHistory: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onLoadEarlier: (throughEntryId?: string, runId?: RunId | null) => void;
  readonly gaps?: ReadonlyArray<ThreadHistoryGapSeam>;
  readonly onLoadGap?: (seamItemId: string) => Promise<unknown>;
}

/** Longer than a card's whole exit (press, fold, settle), so only a card that never reports hits it. */
const APPROVAL_LEAVE_FALLBACK_MS = 1200;

interface MessagesTimelineProps {
  pendingApprovals?: ReadonlyArray<PendingApproval>;
  heldApprovalRequestIds?: ReadonlySet<string> | undefined;
  /** Show the Approve and Decline chords on the card they answer. Only the chat view's own timeline does. */
  showApprovalChordHints?: boolean;
  /** The thread's messages have not arrived yet, so an empty list is not an empty thread. */
  detailLoading?: boolean;
  respondingRequestIds?: TimelineRowSharedState["respondingRequestIds"];
  canOperateThread?: boolean;
  onRespondToApproval?: TimelineRowSharedState["onRespondToApproval"];
  citationRequest?: AssistantCitationRequest | null;
  citationHistory?: CitedHistory;
  onCiteAssistantText?: (
    citation: AssistantCitation,
    sourceAnchor?: AssistantCitationSourceAnchor,
  ) => boolean;
  getShortcutContext?: (target?: EventTarget | null) => ShortcutMatchContext;
  onAskAssistantTextInSideChat?: (citation: AssistantCitation) => boolean;
  onReplyToResponse?: TimelineRowSharedState["onReplyToResponse"];
  isWorking: boolean;
  /** The thread is catching up from a cached copy, whose working state may be stale. */
  syncing?: boolean;
  /** The last read failed, so activity the projection still shows may be over. */
  stale?: boolean;
  runlessWorkActive?: boolean;
  activeTurnStartedAt?: string | null;
  /** Replaces "Thinking" while the active run's provider has not started a turn. */
  providerStartingLabel?: string | null;
  providerStarting?: NonNullable<ThreadRunSummary["providerStarting"]> | null;
  worktreeSetup?: WorktreeSetupSnapshot | null;
  onCancelWorktreeSetup?: () => void;
  retryableWorkspacePreparationRunIds?: ReadonlySet<RunId>;
  onRetryWorkspacePreparation?: (runId: RunId) => void;
  onWorktreeSetupWorkLocally?: () => void;
  onOpenWorktreeSetupTerminal?: (terminalId: string) => void;
  isPreparingWorktree?: boolean;
  isCompacting?: boolean;
  awaitingUser?: "approval" | "input" | null;
  /** Which request is waiting, so a second one of the same kind is announced too. */
  awaitingRequestId?: string | null;
  footer?: ReactNode;
  /** What a guided thread says about itself: shown with the last answer, or under the question until one arrives. */
  guided?: GuidedThreadInfo | null;
  /** A transient line in the timeline's existing end padding. */
  footerStatus?: ReactNode;

  listRef: React.RefObject<LegendListRef | null>;
  timelineEntries: ReadonlyArray<TimelineEntry>;
  latestRun: TimelineLatestRun | null;
  /** The run the screen reader announcer follows; see announcedRun. */
  announcedRun?: { readonly runId: RunId; readonly status: TimelineLatestRun["status"] } | null;
  /** See isDetailBehindShell. */
  detailBehindShell?: boolean;
  runningRunId?: RunId | null;
  turnDiffSummaries: ReadonlyArray<TurnDiffSummary>;
  routeThreadKey: string;
  displayThreadKey?: string;
  /** Off where another region already speaks the thread's status, like a subagent's bar. */
  announceTurnStatus?: boolean;
  onOpenToolDiff?: (target: ToolCallDiffTarget) => void;
  subagentRequests?: TimelineRowSharedState["subagentRequests"];
  workflowAgents?: MessagesTimelineRowsInput["workflowAgents"];
  onOpenThread: (
    threadId: OrchestrationV2TurnItem["threadId"],
    environmentId?: EnvironmentId,
    /** How the click asked to open a subagent or side chat; a plain click when absent. */
    intent?: SideThreadOpenIntent,
  ) => void;
  renderHtmlRender?: TimelineRowSharedState["renderHtmlRender"];
  turnItemSource?: TimelineRowSharedState["turnItemSource"];
  /**
   * The thread this one is a subagent or side chat of; `open` is absent when it cannot be
   * opened from here.
   */
  parentThreadLink?: {
    readonly title: string;
    /** A side chat's inherited rows collapse into this link. */
    readonly sideChat?: boolean;
    /** Where it runs, when that is another environment. */
    readonly environmentLabel?: string;
    /** What this thread is to it, when not its subagent or side chat: `Step of`, say. */
    readonly relation?: { readonly label: string; readonly actionLabel: string };
    readonly open?: () => void;
  } | null;
  workflowOpening?: WorkflowOpening | null;
  onForkFromRun?: (input: {
    readonly sourceThreadId: ThreadId;
    readonly runId: RunId;
  }) => Promise<void>;
  supportsConversationRollback: boolean;
  threadStartCheckpointAvailable?: boolean;
  availableRevertTurnCounts?: ReadonlyMap<RunId | null, number> | undefined;
  onRevertToTurnCount: (targetTurnCount: number, messageId: MessageId) => void;
  onUseArtifactTemplate?: (template: CodexArtifactTemplate) => void;
  onSendAppMessage?: (text: string) => Promise<void>;
  onRunShellCommand?: (command: string) => void;
  isRevertingCheckpoint: boolean;
  onImageExpand: (preview: ExpandedImagePreview) => void;
  onFileOpen?: (attachment: ChatFileAttachment) => void;
  onFileDownload?: (attachment: ChatFileAttachment) => void;
  activeThreadEnvironmentId: EnvironmentId;
  markdownCwd: string | undefined;
  resolvedTheme: "light" | "dark";
  timestampFormat: TimestampFormat;
  workspaceRoot: string | undefined;
  skills?: ReadonlyArray<ProviderMentionSkill>;
  runs: ReadonlyArray<OrchestrationV2Run>;
  anchorMessageId: MessageId | null;
  onAnchorReady: (messageId: MessageId, anchorIndex: number) => void;
  onAnchorSizeChanged: (messageId: MessageId, size: number) => void;
  contentInsetEndAdjustment: number;
  onIsAtEndChange: (isAtEnd: boolean) => void;
  /** Disable while reading history to prevent LegendList re-pinning near the bottom. */
  liveFollowEnabled: boolean;
  /** Receives the list's viewport when it mounts; the returned cleanup runs when it goes away. */
  onViewportAttach?: (viewport: TimelineViewport) => () => void;
  /** The footer's content grew, such as a new queued turn or status line. */
  onFooterGrow?: () => void;
  findOpen?: boolean;
  hideEmptyPlaceholder?: boolean;
  /** Composer space to center the empty state against; held steady through collapse. */
  emptyPlaceholderInset: number;
  topFadeEnabled?: boolean;
  historyControls?: MessagesTimelineHistoryControls | undefined;
  /** The composer under this timeline; without one, Chat mode offers no follow-up actions. */
  composerRef?: ComposerHandleRef | null;
  findExpanded?: boolean;
  findQuery?: string;
  activeFindMatch?: ThreadFindMatch | null;
  findNavigationId?: number;
  turnNavigationRef?: Ref<TimelineTurnNavigation>;
}

export interface TimelineTurnNavigation {
  /** Jumps like the minimap arrows; false when there is no turn that way. */
  step(direction: "previous" | "next"): boolean;
}

function liveTurnStart(rows: ReadonlyArray<MessagesTimelineRow>): number {
  const question = rows.findLastIndex(
    (row) => row.kind === "message" && row.message.role === "user",
  );
  if (question !== -1) return question + 1;
  return (
    rows.findLastIndex(
      (row) => row.kind === "message" && row.message.role === "assistant" && !row.message.streaming,
    ) + 1
  );
}

export function MessagesTimeline({
  awaitingSync = false,
  ...props
}: MessagesTimelineProps & {
  /** The entries are a kept copy shown as live, which its sync has not confirmed yet. */
  readonly awaitingSync?: boolean;
}) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Speech follows the displayed thread rather than the lifetime of virtualized message rows.
  useEffect(
    () => () => {
      readAloudController.stopMatching((id) => id.startsWith(`${props.routeThreadKey}:`));
    },
    [props.routeThreadKey],
  );
  const find = useContext(ThreadFindTimelineContext);
  const findOpen = find?.findOpen ?? props.findOpen;
  // Voice chat covers the whole window. The timeline under it keeps the props it had when voice
  // chat opened, so streamed tokens are not rendered into a view nobody sees, and it catches up
  // in one render when voice chat closes.
  const voiceOpen = useVoiceStageOpen();
  const [held, setHeld] = useState<MessagesTimelineProps | null>(null);
  if (voiceOpen && held === null) setHeld(props);
  if (!voiceOpen && held !== null) setHeld(null);
  const shown = held ?? props;
  const liveFollowEnabled = !findOpen && shown.liveFollowEnabled;
  // Entries that replace a syncing copy as the sync ends are its catch-up, not live growth: a
  // followed end follows them instantly, as it does while syncing, until the list has laid them
  // out. Tracked here so a sync re-renders the timeline only for such a catch-up.
  const ownerWindow = useOwnerWindow();
  const syncing = shown.syncing === true || awaitingSync;
  const listKey = shown.displayThreadKey ?? shown.routeThreadKey;
  const entries = shown.timelineEntries;
  const [syncingCopy, setSyncingCopy] = useState(() => (syncing ? { listKey, entries } : null));
  const [catchingUp, setCatchingUp] = useState(false);
  if (
    syncing
      ? syncingCopy?.listKey !== listKey || syncingCopy.entries !== entries
      : syncingCopy !== null
  ) {
    setSyncingCopy(syncing ? { listKey, entries } : null);
    const caughtUp =
      !syncing &&
      syncingCopy?.listKey === listKey &&
      syncingCopy.entries !== entries &&
      shown.isWorking &&
      liveFollowEnabled;
    if (caughtUp !== catchingUp) setCatchingUp(caughtUp);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- LegendList lays the catch-up rows out in its layout effects and reports nothing when their total size is unchanged; the next frame sees them laid out
  useLayoutEffect(() => {
    if (!catchingUp) return;
    const frame = ownerWindow.requestAnimationFrame(() => setCatchingUp(false));
    return () => ownerWindow.cancelAnimationFrame(frame);
  }, [catchingUp, ownerWindow]);
  return (
    <McpServerIconsProvider environmentId={shown.activeThreadEnvironmentId}>
      <ConversationTimeline
        {...shown}
        {...find}
        liveFollowEnabled={liveFollowEnabled}
        catchingUp={catchingUp}
      />
    </McpServerIconsProvider>
  );
}

const ConversationTimeline = memo(function ConversationTimeline({
  pendingApprovals = EMPTY_PENDING_APPROVALS,
  heldApprovalRequestIds,
  showApprovalChordHints = false,
  detailLoading = false,
  respondingRequestIds = EMPTY_RESPONDING_REQUEST_IDS,
  canOperateThread = false,
  onRespondToApproval,
  citationRequest = null,
  citationHistory = CITED_HISTORY_LOADING,
  onCiteAssistantText,
  getShortcutContext,
  onAskAssistantTextInSideChat,
  onReplyToResponse,
  isWorking,
  syncing = false,
  stale = false,
  catchingUp = false,
  runlessWorkActive = false,
  activeTurnStartedAt = null,
  providerStartingLabel = null,
  providerStarting = null,
  worktreeSetup = null,
  footer = null,
  guided = null,
  footerStatus = null,
  onCancelWorktreeSetup,
  retryableWorkspacePreparationRunIds = EMPTY_RUN_IDS,
  onRetryWorkspacePreparation,
  onWorktreeSetupWorkLocally,
  onOpenWorktreeSetupTerminal,
  isPreparingWorktree = false,
  isCompacting = false,
  awaitingUser = null,
  awaitingRequestId = null,
  listRef,
  timelineEntries,
  findOpen = false,
  findExpanded = false,
  findQuery = "",
  activeFindMatch = null,
  findNavigationId = 0,
  turnNavigationRef,
  latestRun,
  announcedRun = null,
  detailBehindShell = false,
  runningRunId = null,
  turnDiffSummaries,
  routeThreadKey,
  displayThreadKey,
  announceTurnStatus = true,
  onOpenToolDiff,
  onOpenThread,
  subagentRequests,
  workflowAgents,
  renderHtmlRender,
  turnItemSource,
  parentThreadLink = null,
  workflowOpening = null,
  onForkFromRun,
  supportsConversationRollback,
  threadStartCheckpointAvailable = false,
  availableRevertTurnCounts,
  onRevertToTurnCount,
  onUseArtifactTemplate = NOOP_USE_ARTIFACT_TEMPLATE,
  onSendAppMessage,
  onRunShellCommand,
  isRevertingCheckpoint,
  onImageExpand,
  onFileOpen = NOOP_OPEN_ATTACHMENT,
  onFileDownload = NOOP_OPEN_ATTACHMENT,
  activeThreadEnvironmentId,
  markdownCwd,
  resolvedTheme,
  timestampFormat,
  workspaceRoot,
  skills = EMPTY_TIMELINE_SKILLS,
  runs: runsProp,
  anchorMessageId,
  onAnchorReady,
  onAnchorSizeChanged,
  contentInsetEndAdjustment: composerInsetEnd,
  onIsAtEndChange,
  liveFollowEnabled,
  onViewportAttach,
  onFooterGrow,
  hideEmptyPlaceholder = false,
  emptyPlaceholderInset,
  topFadeEnabled = false,
  historyControls,
  composerRef = null,
}: MessagesTimelineProps & { readonly catchingUp?: boolean }) {
  const m = useMessages();
  const windowsHost = useAtomValue(
    serverEnvironment.configValueAtom(activeThreadEnvironmentId),
    (config) => config?.environment.platform.os === "windows",
  );
  const windowsDrivePaths = useAtomValue(
    serverEnvironment.configValueAtom(activeThreadEnvironmentId),
    (config) => config?.environment.capabilities.windowsDrivePaths,
  );
  const gt = useGT();
  const canvas = use(ChatCanvasTimelineContext);
  const previewEndInset = canvas?.previewEndInset;
  const chatMode = useWorkspaceMode() === "chat";
  // Chat mode rests the last line a little further above the composer, clear of the pill's band.
  const contentInsetEndAdjustment =
    (previewEndInset == null ? composerInsetEnd : Math.max(composerInsetEnd, previewEndInset)) +
    (chatMode ? CHAT_END_GAP_PX : 0);
  const listIdentityKey = displayThreadKey ?? routeThreadKey;
  // LegendList keys its WeakMap size cache by keyExtractor; a per-mount instance lets
  // unmounted timelines and their detached DOM be collected.
  const [keyExtractor] = useState(createTimelineKeyExtractor);
  const openAtLastUserMessage = useClientSettings(
    (settings) => settings.openThreadsAtLastUserMessage,
  );
  // Snapshot restore positions on identity changes; ongoing scroll writes must not move them.
  // Find open at the opening is part of the snapshot: opening find later
  // announces its own navigation (threadFindStore's announceOpening).
  const [listState, setListState] = useState(() => ({
    ...timelineListStateFor(listIdentityKey),
    findOpenAtOpening: findOpen,
  }));
  const [runFolds, setRunFolds] = useState(
    () => listState.rememberedPosition?.disclosures?.runs ?? INITIAL_RUN_FOLDS,
  );
  const [expandedWorkGroupIds, setExpandedWorkGroupIds] = useState<ReadonlySet<string>>(
    () => listState.rememberedPosition?.disclosures?.workGroups ?? new Set(),
  );
  const [expandedAttemptIds, setExpandedAttemptIds] = useState<ReadonlySet<RunAttemptId>>(
    () => listState.rememberedPosition?.disclosures?.attempts ?? new Set(),
  );
  // A list that opens on a thread with find open takes the opening step below,
  // so the restore runs and releases follow once for find.
  const [positionedThreadKey, setPositionedThreadKey] = useState<string | null>(() =>
    listState.rememberedPosition?.atEnd === false || openAtLastUserMessage || findOpen
      ? null
      : listIdentityKey,
  );
  const restoringThreadPosition = positionedThreadKey !== listIdentityKey;
  const [alignedThreadKey, setAlignedThreadKey] = useState<string | null>(null);
  const ownerWindow = useOwnerWindow();
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [settlingListIdentity, setSettlingListIdentity] = useState<string | null>(listIdentityKey);
  const [playingAudioRows, setPlayingAudioRows] = useState<ReadonlyMap<HTMLAudioElement, string>>(
    () => new Map(),
  );
  const [fullscreenAppRowId, setFullscreenAppRowId] = useState<string | null>(null);
  let paintedRunFolds = runFolds;
  let paintedExpandedWorkGroupIds = expandedWorkGroupIds;
  let paintedExpandedAttemptIds = expandedAttemptIds;
  const identityChanged = listState.identity !== listIdentityKey;
  const { rememberedPosition, workGroupViewState } = identityChanged
    ? timelineListStateFor(listIdentityKey)
    : listState;
  if (identityChanged) {
    setPlayingAudioRows(new Map());
    setListState({
      identity: listIdentityKey,
      rememberedPosition,
      workGroupViewState,
      findOpenAtOpening: findOpen,
    });
    setPositionedThreadKey(null);
    setSettlingListIdentity(listIdentityKey);
    // A viewer pinned in another thread must not keep live follow off here,
    // nor when that thread comes back.
    setFullscreenAppRowId(null);
    paintedRunFolds = rememberedPosition?.disclosures?.runs ?? INITIAL_RUN_FOLDS;
    paintedExpandedWorkGroupIds = rememberedPosition?.disclosures?.workGroups ?? new Set();
    paintedExpandedAttemptIds = rememberedPosition?.disclosures?.attempts ?? new Set();
    setRunFolds(paintedRunFolds);
    setExpandedWorkGroupIds(paintedExpandedWorkGroupIds);
    setExpandedAttemptIds(paintedExpandedAttemptIds);
  }
  const citationThreadRef = parseScopedThreadKey(routeThreadKey);
  const openPullRequest = useStableCallback(useOpenPrLink(citationThreadRef ?? undefined));
  const [minimapStripMap] = useState(() => new Map<string, HTMLSpanElement>());
  const visibleMinimapStrips = useRef(new Set<HTMLSpanElement>());
  const normalizedFindQuery = findQuery.trim();
  const findActive = findExpanded;

  const preserveDisclosurePosition = useStableCallback(
    (anchorKey: string, pauseLiveFollow = false) => {
      const list = listRef.current;
      if (!list || (!pauseLiveFollow && isWorking && list.getState().isFollowingEnd)) return;
      list.cancelScroll();
      list.anchorVisibleContent({ key: anchorKey });
    },
  );
  const onToggleWorkEntry = useStableCallback((anchorKey: string) => {
    preserveDisclosurePosition(anchorKey, true);
  });

  // Turn and attempt folds reveal later rows rather than growing their own row.
  const onToggleTurnFold = useStableCallback((runId: RunId) => {
    preserveDisclosurePosition(`turn-fold:${runId}`);
    setRunFolds((folds) => toggleRunFold(folds, runId));
  });
  const onToggleWorkGroup = useStableCallback((groupId: string, anchorKey: string) => {
    preserveDisclosurePosition(anchorKey, true);
    setExpandedWorkGroupIds((existing) => {
      const next = new Set(existing);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  });
  const onToggleAttemptFold = useStableCallback((attemptId: RunAttemptId) => {
    preserveDisclosurePosition(`attempt-fold:${attemptId}`);
    setExpandedAttemptIds((existing) => {
      const next = new Set(existing);
      if (next.has(attemptId)) {
        next.delete(attemptId);
      } else {
        next.add(attemptId);
      }
      return next;
    });
  });

  const [observedLatestRun, setObservedLatestRun] = useState({
    identity: listIdentityKey,
    runId: latestRun?.runId,
    status: latestRun?.status,
  });
  if (
    observedLatestRun.identity !== listIdentityKey ||
    observedLatestRun.runId !== latestRun?.runId ||
    observedLatestRun.status !== latestRun?.status
  ) {
    setObservedLatestRun({
      identity: listIdentityKey,
      runId: latestRun?.runId,
      status: latestRun?.status,
    });
    const { runId, status } = observedLatestRun;
    if (observedLatestRun.identity === listIdentityKey && latestRun && runId && status) {
      setRunFolds((folds) => runFoldsAfterLatestRunChange(folds, { runId, status }, latestRun));
    }
  }

  const preferredToolCallVisibility = useClientSettings((settings) => settings.toolCallVisibility);
  // Find shows Zen as `hideAll`, but Zen ignores this toggle either way.
  const foldBackgroundUpdates = useClientSettings(
    (settings) => settings.foldBackgroundUpdates && settings.toolCallVisibility !== "zen",
  );
  const screenReaderAnnouncements = useClientSettings(
    (settings) => settings.screenReaderAnnouncements,
  );
  const toolCallVisibility =
    findActive && preferredToolCallVisibility === "zen" ? "hideAll" : preferredToolCallVisibility;
  const revealedMessageId = citationRequest?.citation.messageId ?? null;
  // Imported turns and post-steer work fold under synthetic keys, not the entries' run ids.
  const findFoldRunIds = findActive
    ? timelineTurnFoldRunIdsByEntryId(
        {
          timelineEntries,
          latestRun,
          runningRunId,
          isWorking,
          runlessWorkActive,
          toolCallVisibility,
          foldBackgroundUpdates,
          revealedMessageId,
        },
        m,
      )
    : null;
  const activeFindRunId =
    findActive && activeFindMatch ? findFoldRunIds?.get(activeFindMatch.entryId) : undefined;
  const [expandedFindRunId, setExpandedFindRunId] = useState<RunId | undefined>();
  if (expandedFindRunId !== activeFindRunId) {
    setExpandedFindRunId(activeFindRunId);
    if (activeFindRunId) {
      setRunFolds((folds) => expandRunFold(folds, activeFindRunId));
    }
  }
  // A cited response folded inside a turn opens its fold once per activation;
  // the user can fold it again. Only a citation that can still land opens one.
  // The marker stops the O(entries) fold lookup once the entry is found, since
  // the href stays in the URL after the citation settles.
  const [citationExpandedFor, setCitationExpandedFor] = useState<string | null>(null);
  // Back/Forward can restore an earlier activation key, so the marker clears
  // between activations and a revisit opens the fold again.
  if (!citationRequest && citationExpandedFor !== null) setCitationExpandedFor(null);
  const citedEntry =
    citationRequest &&
    citationExpandedFor !== citationRequest.key &&
    citationHistory._tag !== "failed"
      ? timelineEntries.find(
          (entry) =>
            (entry.kind === "message" &&
              entry.message.role === "assistant" &&
              entry.message.id === citationRequest.citation.messageId) ||
            ((entry.kind === "html-render" ||
              entry.kind === "sent-message" ||
              entry.kind === "proposed-plan") &&
              entry.id === citationRequest.citation.messageId),
        )
      : undefined;
  if (citationRequest && citedEntry) {
    const citedRunId = (
      findFoldRunIds ??
      timelineTurnFoldRunIdsByEntryId(
        {
          timelineEntries,
          latestRun,
          runningRunId,
          isWorking,
          runlessWorkActive,
          toolCallVisibility,
          foldBackgroundUpdates,
          revealedMessageId,
        },
        m,
      )
    ).get(citedEntry.id);
    setCitationExpandedFor(citationRequest.key);
    if (citedRunId) {
      setRunFolds((folds) => expandRunFold(folds, citedRunId));
    }
    const citedAttempt = citedEntry.attempt;
    if (citedAttempt?.status === "superseded") {
      setExpandedAttemptIds((previous) =>
        previous.has(citedAttempt.id) ? previous : new Set(previous).add(citedAttempt.id),
      );
    }
  }
  const { expandedRunIds } = activeFindRunId
    ? expandRunFold(paintedRunFolds, activeFindRunId)
    : paintedRunFolds;

  const activeFindAttemptId = activeFindMatch
    ? timelineEntries.find((entry) => entry.id === activeFindMatch.entryId)?.attempt?.id
    : undefined;
  const [expandedFindAttemptId, setExpandedFindAttemptId] = useState<RunAttemptId | undefined>();
  if (expandedFindAttemptId !== activeFindAttemptId) {
    setExpandedFindAttemptId(activeFindAttemptId);
    if (activeFindAttemptId) {
      setExpandedAttemptIds((previous) =>
        previous.has(activeFindAttemptId) ? previous : new Set(previous).add(activeFindAttemptId),
      );
    }
  }
  const visibleExpandedAttemptIds =
    activeFindAttemptId && !paintedExpandedAttemptIds.has(activeFindAttemptId)
      ? new Set(paintedExpandedAttemptIds).add(activeFindAttemptId)
      : paintedExpandedAttemptIds;

  const isVisiblePendingApproval = (approval: PendingApproval) =>
    !heldApprovalRequestIds?.has(approval.requestId);
  // A card that was just answered stays in the pending set, marked as leaving, until its exit
  // animation reports it is done; then the resolved row stands in.
  const visiblePendingApprovals = pendingApprovals.filter(isVisiblePendingApproval);
  const visiblePendingKey = visiblePendingApprovals.map((approval) => approval.requestId).join("|");
  const [seenApprovals, setSeenApprovals] =
    useState<ReadonlyMap<RuntimeRequestId, PendingApproval>>(EMPTY_APPROVAL_MAP);
  const [seenApprovalsKey, setSeenApprovalsKey] = useState("");
  const [seenApprovalsIdentity, setSeenApprovalsIdentity] = useState(listIdentityKey);
  const [leavingApprovals, setLeavingApprovals] =
    useState<
      ReadonlyMap<
        RuntimeRequestId,
        { readonly approval: PendingApproval; readonly decision: ProviderApprovalDecision | null }
      >
    >(EMPTY_APPROVAL_MAP);
  if (seenApprovalsIdentity !== listIdentityKey) {
    setSeenApprovalsIdentity(listIdentityKey);
    setSeenApprovals(new Map(visiblePendingApprovals.map((a) => [a.requestId, a])));
    setSeenApprovalsKey(visiblePendingKey);
    setLeavingApprovals(EMPTY_APPROVAL_MAP);
  } else if (seenApprovalsKey !== visiblePendingKey) {
    const current = new Map(visiblePendingApprovals.map((a) => [a.requestId, a]));
    // Held cards moved to the composer and can come back; only a request that is gone from the
    // whole pending list was answered.
    const stillPending = new Set(pendingApprovals.map((approval) => approval.requestId));
    const answered = [...seenApprovals.keys()].filter(
      (id) => !stillPending.has(id) && !leavingApprovals.has(id),
    );
    const staying = [...leavingApprovals].filter(([id]) => !current.has(id));
    setSeenApprovals(current);
    setSeenApprovalsKey(visiblePendingKey);
    if (
      staying.length !== leavingApprovals.size ||
      (answered.length > 0 && !prefersReducedMotion)
    ) {
      setLeavingApprovals(
        new Map([
          ...staying,
          ...(prefersReducedMotion
            ? []
            : answered.map(
                (id) =>
                  [
                    id,
                    {
                      approval: seenApprovals.get(id)!,
                      decision: peekApprovalDecision(id) ?? null,
                    },
                  ] as const,
              )),
        ]),
      );
    }
  }
  const [arrivingEntryIds, setArrivingEntryIds] = useState(NO_ARRIVING_ENTRIES);
  const onApprovalLeft = useStableCallback((requestId: RuntimeRequestId) => {
    clearApprovalDecision(requestId);
    // The change the card named is a row of the thread from now on: it arrives with the card's exit.
    const arrived = new Set(approvalCoveredEntryIds(timelineEntries, new Set([requestId])));
    for (const entry of timelineEntries) {
      const item = entry.kind === "work" ? entry.entry.projectedItem?.item : undefined;
      if (item?.type === "approval_request" && item.requestId === requestId) arrived.add(item.id);
    }
    if (arrived.size > 0) setArrivingEntryIds(arrived);
    setLeavingApprovals((previous) => {
      if (!previous.has(requestId)) return previous;
      const next = new Map(previous);
      next.delete(requestId);
      return next;
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an arriving entry keeps its mark only for the length of its motion
  useEffect(() => {
    if (arrivingEntryIds.size === 0) return;
    const timer = window.setTimeout(() => setArrivingEntryIds(NO_ARRIVING_ENTRIES), 800);
    return () => window.clearTimeout(timer);
  }, [arrivingEntryIds]);
  // A leaving card ends when its animations do. Whatever stops that (no card mounted for it, a
  // hidden tab, a removed element) must not keep the request leaving for the rest of the visit.
  const leavingKey = [...leavingApprovals.keys()].join("|");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends each leaving approval after a fixed time even if its card never reports
  useEffect(() => {
    if (leavingKey === "") return;
    const timers = leavingKey
      .split("|")
      .map((id) =>
        window.setTimeout(() => onApprovalLeft(id as RuntimeRequestId), APPROVAL_LEAVE_FALLBACK_MS),
      );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [leavingKey, onApprovalLeft]);
  // An answer kept for a request this timeline showed, once it is neither waiting nor leaving, is
  // dropped, whichever way the request left (reduced motion skips the leaving state). While a
  // timeline shows a request, lists elsewhere (child approvals) leave its answer to this timeline.
  const waitingKey = pendingApprovals.map((approval) => approval.requestId).join("|");
  const shownApprovals = useRef(new Map<RuntimeRequestId, () => void>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops recorded approval answers for requests that are gone
  useEffect(() => {
    const waiting = new Set(waitingKey === "" ? [] : (waitingKey.split("|") as RuntimeRequestId[]));
    const leaving = new Set(leavingKey === "" ? [] : (leavingKey.split("|") as RuntimeRequestId[]));
    const shown = shownApprovals.current;
    for (const id of [...waiting, ...leaving]) {
      if (!shown.has(id)) shown.set(id, holdApprovalDecision(id));
    }
    const stays = (id: RuntimeRequestId) => waiting.has(id) || leaving.has(id);
    pruneApprovalDecisions(shown.keys(), stays);
    for (const [id, release] of shown) {
      if (stays(id)) continue;
      release();
      shown.delete(id);
    }
  }, [waitingKey, leavingKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends the holds when the timeline goes away
  useEffect(() => {
    const shown = shownApprovals.current;
    return () => {
      for (const release of shown.values()) release();
      shown.clear();
    };
  }, []);
  const pendingApprovalRequestIds = new Set([
    ...visiblePendingApprovals.map((approval) => approval.requestId),
    ...leavingApprovals.keys(),
  ]);
  // Chat mode keeps a running turn's reads and commands behind the working line.
  const quietedEntryIds =
    chatMode && isWorking && latestRun?.turnEnded !== true
      ? quietedLiveWorkIds(timelineEntries, pendingApprovalRequestIds)
      : undefined;
  // The finished run the loaded history starts inside. A folded run's anchor is its start.
  const firstWork = timelineEntries.find((entry) => timelineEntryRunId(entry) !== null);
  const cutOffRunId =
    historyControls?.hasMoreHistory &&
    firstWork !== undefined &&
    !(firstWork.kind === "work" && firstWork.entry.projectedItem?.item.deferredWork)
      ? timelineEntryRunId(firstWork)
      : null;
  const cutOffRun = runsProp.find((run) => run.id === cutOffRunId && run.completedAt !== null);
  const rawRows = useIncrementalTimelineRows(`${listIdentityKey}\0${workspaceRoot ?? ""}`, {
    timelineEntries,
    quietedEntryIds,
    pendingApprovalRequestIds,
    latestRun,
    cutOffRun,
    runningRunId,
    expandedRunIds,
    subagentRequests,
    workflowAgents,
    expandedAttemptIds: visibleExpandedAttemptIds,
    expandedWorkGroupIds: paintedExpandedWorkGroupIds,
    isWorking,
    stale,
    runlessWorkActive,
    activeTurnStartedAt,
    turnDiffSummaries,
    supportsConversationRollback,
    threadStartCheckpointAvailable,
    historyGaps: historyControls?.gaps?.length ? historyControls.gaps : undefined,
    availableRevertTurnCounts,
    worktreeSetup,
    toolCallVisibility,
    foldBackgroundUpdates,
    revealedMessageId,
  });
  const rows = useStableRows(rawRows, listIdentityKey);
  const arrival = useChatArrival(
    listIdentityKey,
    () =>
      rows.flatMap((row) =>
        row.kind === "message" && row.message.role !== "system"
          ? [{ id: row.id, role: row.message.role, streaming: row.message.streaming }]
          : [],
      ),
    chatMode && !prefersReducedMotion,
  );
  const statusScope = use(ChatStatusScopeContext);
  const noticePlan = planChatNotices(rows, chatMode ? "chat" : "code");
  const chatSections = chatMode ? deriveChatSections(rows) : NO_CHAT_SECTIONS;
  const preparingWorkspace =
    chatMode && (isPreparingWorktree || worktreeSetup?.phase === "running");
  const quietStatus: ReadonlyArray<ChatStatusItem> = chatMode
    ? [
        ...(preparingWorkspace
          ? [
              {
                id: "workspace",
                kind: "working" as const,
                title: gt`Getting the workspace ready`,
                detail: null,
              },
            ]
          : []),
        ...quietNotices(noticePlan.values()).map((entry) => ({
          id: entry.id,
          kind: "notice" as const,
          title: entry.label,
          detail: noticeDetail(entry),
        })),
      ]
    : [];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the header's status dot lives outside this tree and reads what the conversation publishes
  useEffect(() => {
    if (!chatMode) return;
    publishChatStatus(statusScope, "conversation", quietStatus);
    return () => publishChatStatus(statusScope, "conversation", []);
  }, [chatMode, quietStatus, statusScope]);
  const [stageLayer, setStageLayer] = useState<HTMLElement | null>(null);
  const turnRunning = isWorking && latestRun?.turnEnded !== true;
  // The turn that is running now: every row after the last question you sent. A thread with no
  // question in it (one that was delegated or scheduled) starts it after the last finished answer.
  const liveTurnRows = turnRunning ? rows.slice(liveTurnStart(rows)) : [];
  const liveTurnIds = new Set(liveTurnRows.map((row) => row.id));
  const chatStage = useChatStage(
    listIdentityKey,
    chatMode ? findChatStageTarget(rows, { turnRunning, awaitingPerson: false }) : null,
    // A request that is pending, or leaving, has the screen: the stage waits, and does not return.
    awaitingUser !== null || pendingApprovalRequestIds.size > 0 || leavingApprovals.size > 0,
  );
  const handoffAnswerId =
    chatStage !== null && !chatStage.active ? findHandoffAnswerId(rows, chatStage.userRowId) : null;
  // A long turn can page its user message out; that thread opens at the end like any other.
  const anchorLastUserMessage =
    openAtLastUserMessage &&
    rememberedPosition?.atEnd !== false &&
    lastUserMessageRowIndex(rows) >= 0;
  const opensAwayFromEnd = rememberedPosition?.atEnd === false || anchorLastUserMessage;
  // A shrinking bottom inset is a layout settle: it can reveal an earlier row whose measured
  // height the animated follow only chases, so the end follows instantly until new rows land.
  const [insetShrink, setInsetShrink] = useState({
    inset: contentInsetEndAdjustment,
    rows: null as ReadonlyArray<MessagesTimelineRow> | null,
  });
  if (insetShrink.inset !== contentInsetEndAdjustment) {
    setInsetShrink({
      inset: contentInsetEndAdjustment,
      rows: contentInsetEndAdjustment < insetShrink.inset ? rows : insetShrink.rows,
    });
  }
  const insetSettling = insetShrink.rows === rows;
  const readAloudSettings = useClientSettings((settings) => settings.readAloud);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Lends the read-aloud player a way back to a reply that virtualization unmounted.
  useEffect(
    () =>
      setReadAloudRevealer((id) => {
        const index = rows.findIndex(
          (row) => row.kind === "message" && `${routeThreadKey}:${row.message.id}` === id,
        );
        if (index === -1) return false;
        void listRef.current?.scrollToIndex({
          index,
          animated: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          viewOffset: TIMELINE_MINIMAP_TARGET_OFFSET,
        });
        return true;
      }),
    [rows, routeThreadKey, listRef],
  );
  // Read aloud reads only finished replies, as the reply's own button does.
  const readableText = (messageId: string) => {
    const row = rows.find(
      (candidate) => candidate.kind === "message" && candidate.message.id === messageId,
    );
    return row?.kind === "message" &&
      row.message.role === "assistant" &&
      !row.message.streaming &&
      row.message.text.trim()
      ? row.message.text
      : null;
  };
  const readFromHere =
    readAloudSettings.provider === "off"
      ? undefined
      : {
          canRead: (messageId: string) => readableText(messageId) !== null,
          read: (messageId: string, node: Node, offset: number) => {
            const markdown = readableText(messageId);
            if (markdown === null) return;
            const id = `${routeThreadKey}:${messageId}`;
            const from = readAloudSourceAt(id, markdown, node, offset);
            void readAloudController
              .start(id, markdown, readAloudSettings, from ?? undefined, from !== null, undefined, {
                windowsDrivePaths,
                appOrigins: threadLinkOrigins(activeThreadEnvironmentId),
              })
              .then(() => toastReadAloudError(id, gt`Could not read aloud`));
          },
        };
  const matchedApprovalRequestIds = new Set<string>();
  for (const row of pendingApprovalRequestIds.size > 0 ? rows : []) {
    const entries =
      row.kind === "work" ? row.groupedEntries : row.kind === "work-live" ? [row.entry] : [];
    for (const entry of entries) {
      const item = entry.projectedItem?.item;
      if (item?.type === "approval_request") matchedApprovalRequestIds.add(item.requestId);
    }
  }
  const unmatchedPendingApprovals = pendingApprovals.filter(
    (approval) =>
      isVisiblePendingApproval(approval) && !matchedApprovalRequestIds.has(approval.requestId),
  );
  // Run status/timestamps change per stream event; keep them out of shared row context.
  const runs = useStableHandoffRuns(runsProp);
  const minimapItems = deriveTimelineMinimapItems(rows);
  const minimapRowIndices = minimapItems.map((item) => item.rowIndex);
  const restoreRowIndex = restoringThreadPosition
    ? (resolveTimelineOpeningTarget(rows, rememberedPosition, anchorLastUserMessage)?.index ?? -1)
    : -1;
  const restoringAlwaysRender =
    restoringThreadPosition && restoreRowIndex >= 0 ? { indices: [restoreRowIndex] } : undefined;
  const empty =
    rows.length === 0 &&
    unmatchedPendingApprovals.length === 0 &&
    !isWorking &&
    parentThreadLink === null &&
    historyControls === undefined &&
    footer === null;
  const [listOpening, setListOpening] = useState<TimelineListOpening>(() =>
    nextListOpening({ mounted: false }, !empty, listIdentityKey),
  );
  // A fresh LegendList hides its rows until it measures them. Keep the measured
  // viewport across a cold switch, with no rows from the previous thread.
  const loading = empty && syncing && hideEmptyPlaceholder;
  const showsEmptyState = empty && !(loading && listOpening.mounted);
  const nextOpening = nextListOpening(listOpening, !showsEmptyState, listIdentityKey);
  if (nextOpening !== listOpening) setListOpening(nextOpening);
  const listOpenedOn = nextOpening.mounted ? nextOpening.identity : null;
  const viewportRef = useRef<TimelineViewport | null>(null);
  // The list can attach twice on a cold open; a restore holding the first viewport would
  // release follow where nothing listens.
  const [attachedViewport, setAttachedViewport] = useState<TimelineViewport | null>(null);
  const navigateTimeline = () => viewportRef.current?.navigate({ releasesFollow: true });
  const restoreReady = restoringThreadPosition && rows.length > 0;
  const reportLeftEnd = useStableCallback(() => onIsAtEndChange(false));
  // A find jump is the reader's navigation only once it leaves the end: a match in the end
  // band keeps following. The DOM is read because LegendList's scroll state lags a frame.
  const releaseFollowAfterFindJump = () => {
    const node = viewportRef.current?.scrollNode;
    const leftEnd =
      node !== undefined &&
      resolveTimelineIsAtEnd({
        contentLength: node.scrollHeight,
        scroll: node.scrollTop,
        scrollLength: node.clientHeight,
      }) === false;
    if (!leftEnd) return;
    navigateTimeline();
    reportLeftEnd();
  };
  const [heldOpeningTarget, setHeldOpeningTarget] = useState<{
    readonly identity: string;
    readonly target: TimelineRowTarget;
  } | null>(null);
  // Another thread, a sent message or a citation jump owns the position from then on.
  if (
    heldOpeningTarget &&
    (heldOpeningTarget.identity !== listIdentityKey ||
      anchorMessageId !== null ||
      citationRequest !== null)
  ) {
    setHeldOpeningTarget(null);
  }
  // Z: syncs LegendList's scroll position with which thread it shows. The list
  // is not keyed per thread and reports no "new data" event, and the restore
  // must land before paint, after LegendList's own layout effects applied the
  // new data. A citation request that arrives mid-restore takes over.
  const { findOpenAtOpening } = identityChanged ? { findOpenAtOpening: findOpen } : listState;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores LegendList's scroll position for the shown thread before paint, after the list's own layout
  useLayoutEffect(() => {
    const list = listRef.current;
    const viewport = attachedViewport;
    if (!restoreReady || !list || !viewport) return;
    return startTimelinePositionRestore({
      list,
      viewport,
      listIdentityKey,
      listOpenedOn,
      rememberedPosition,
      anchorLastUserMessage,
      citationPending: citationRequest !== null,
      releaseForFind: findOpenAtOpening,
      onLeftEnd: reportLeftEnd,
      onAnchored: (target) => setHeldOpeningTarget({ identity: listIdentityKey, target }),
      onAligned: () => setAlignedThreadKey(listIdentityKey),
      onPositioned: setPositionedThreadKey,
    });
  }, [
    anchorLastUserMessage,
    attachedViewport,
    citationRequest,
    findOpenAtOpening,
    listIdentityKey,
    listOpenedOn,
    listRef,
    rememberedPosition,
    reportLeftEnd,
    restoreReady,
  ]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the opening user message in place as LegendList's rows resize after the restore
  useLayoutEffect(() => {
    const list = listRef.current;
    const viewport = attachedViewport;
    if (!heldOpeningTarget || heldOpeningTarget.identity !== listIdentityKey || !list || !viewport)
      return;
    return holdTimelineRowTarget({
      list,
      viewport,
      target: heldOpeningTarget.target,
      onDone: () => setHeldOpeningTarget(null),
    });
  }, [attachedViewport, heldOpeningTarget, listIdentityKey, listRef]);

  const [timelineViewportElement, setTimelineViewportElement] = useState<HTMLDivElement | null>(
    null,
  );
  const [timelineScrollNode, setTimelineScrollNode] = useState<HTMLElement | null>(null);
  const {
    target: readyCitationRequest,
    positioning: citationPositioning,
    onListLoad: onCitationListLoad,
    alwaysRender: citationAlwaysRender,
  } = useAssistantCitationTarget({
    request: citationRequest,
    phase: citationRequest
      ? resolveCitationPhase({
          history: citationHistory,
          messageId: citationRequest.citation.messageId,
          entries: timelineEntries,
          rows,
        })
      : null,
    viewport: timelineViewportElement,
    onManualNavigation: navigateTimeline,
  });
  const [findListReady, setFindListReady] = useState(false);
  const handleListLoad = () => {
    onCitationListLoad();
    setFindListReady(true);
  };
  const [minimapHasPersistentGutter, setMinimapHasPersistentGutter] = useState(false);
  // Every full-screen viewer reports false when it unmounts, so a row that leaves the list
  // while full screen releases its pin too.
  const onAppFullscreenChange = useStableCallback((rowId: string, fullscreen: boolean) => {
    setFullscreenAppRowId((current) => (fullscreen ? rowId : current === rowId ? null : current));
  });
  const selectedRowIds = useSelectedTimelineRowIds(timelineViewportElement);
  const alwaysRenderIndices = [
    ...(restoringAlwaysRender?.indices ?? []),
    ...timelineRowSpanIndices(rows, selectedRowIds),
  ];
  // Screen readers can only reach headings in the DOM. Keeping the first and
  // last messages mounted lets heading navigation wrap to either end.
  const firstMessageRow = rows.find(isMessageRow);
  const lastMessageRow = rows.findLast(isMessageRow);
  const alwaysRenderKeys = [
    ...(firstMessageRow ? [firstMessageRow.id] : []),
    ...(lastMessageRow && lastMessageRow !== firstMessageRow ? [lastMessageRow.id] : []),
    ...(citationAlwaysRender?.keys ?? []),
    ...(fullscreenAppRowId === null ? [] : [fullscreenAppRowId]),
    ...new Set(
      [...playingAudioRows].filter(([audio]) => audio.isConnected).map(([, rowId]) => rowId),
    ),
  ];
  const alwaysRender =
    alwaysRenderIndices.length === 0 && alwaysRenderKeys.length === 0
      ? undefined
      : {
          ...(alwaysRenderIndices.length === 0 ? {} : { indices: alwaysRenderIndices }),
          ...(alwaysRenderKeys.length === 0 ? {} : { keys: alwaysRenderKeys }),
        };
  const [minimapHitStrip, setMinimapHitStrip] = useState({ left: 0, width: 0 });
  const minimapRef = useRef<ComponentRef<typeof TimelineMinimap>>(null);
  // The turn the Chat outline marks, by message id and thread, so it never outlives either.
  const [outlineCurrent, setOutlineCurrent] = useState<{
    readonly threadKey: string;
    readonly id: string;
  } | null>(null);
  const outlineShownRef = useRef(false);
  const chatProgressRef = useRef<HTMLDivElement | null>(null);
  useImperativeHandle(turnNavigationRef, () => ({
    step: (direction) => minimapRef.current?.step(direction) ?? false,
  }));
  const handleAnchorReady = (info: { anchorIndex: number | undefined }) => {
    if (anchorMessageId !== null && info.anchorIndex !== undefined) {
      onAnchorReady(anchorMessageId, info.anchorIndex);
    }
  };
  const handleAnchorSizeChanged = (size: number) => {
    if (anchorMessageId !== null) {
      onAnchorSizeChanged(anchorMessageId, size);
    }
  };
  // Rows that are not loaded may hold the thread's first message, so a message sent below them is
  // a follow-up. Remembered per message: loading that history later must not pin it after all.
  const [followUpAnchorId, setFollowUpAnchorId] = useState<MessageId | null>(null);
  const anchorIsFollowUp =
    anchorMessageId !== null &&
    (followUpAnchorId === anchorMessageId || historyControls?.hasMoreHistory === true);
  if (anchorIsFollowUp && followUpAnchorId !== anchorMessageId) {
    setFollowUpAnchorId(anchorMessageId);
  }
  const anchoredEndSpaceConfig = resolveChatListAnchoredEndSpace(
    rows,
    anchorIsFollowUp ? null : anchorMessageId,
    (row) => (row.kind === "message" && row.message.role === "user" ? row.message.id : null),
    { anchorOffset: CHAT_TIMELINE_ANCHOR_OFFSET },
  );
  const anchoredEndSpace = anchoredEndSpaceConfig
    ? {
        ...anchoredEndSpaceConfig,
        onReady: handleAnchorReady,
        onSizeChanged: handleAnchorSizeChanged,
      }
    : undefined;
  const maintainVisibleContentPosition = {
    data: true,
    size: true,
  };

  const refreshMinimap = useStableCallback(() => {
    const state = listRef.current?.getState?.();
    if (restoringThreadPosition || state?.data !== rows) return;
    if (!state || minimapItems.length === 0) {
      return;
    }

    const firstBufferedIndex = state.startBuffered;
    const firstBufferedRow: HTMLElement | undefined =
      firstBufferedIndex == null ? undefined : state.elementAtIndex(firstBufferedIndex);
    const firstBufferedTop =
      firstBufferedIndex == null ? undefined : state.positionAtIndex(firstBufferedIndex);
    const viewport = listRef.current?.getScrollableNode() ?? undefined;
    // Cached row positions exclude the header and pending scroll adjustments.
    const scroll =
      firstBufferedRow && viewport && firstBufferedTop !== undefined
        ? firstBufferedTop +
          viewport.getBoundingClientRect().top -
          firstBufferedRow.getBoundingClientRect().top
        : state.scroll;
    const visibleRange = resolveTimelineMinimapVisibleRange({ ...state, scroll });
    // Long threads share a strip between items; it is in view if any of them is.
    const itemsPerStrip = new Map<HTMLSpanElement, number>();
    for (const item of minimapItems) {
      const strip = minimapStripMap.get(item.id);
      if (strip) itemsPerStrip.set(strip, (itemsPerStrip.get(strip) ?? 0) + 1);
    }
    // Each tick sits where its turn sits in the whole thread, so the ladder reads as a map.
    const lastRow = rows.length - 1;
    const total =
      lastRow < 0 ? 0 : (state.positionAtIndex(lastRow) ?? 0) + (state.sizeAtIndex(lastRow) ?? 0);
    const stripsInView = new Set<HTMLSpanElement>();
    for (const [index, item] of minimapItems.entries()) {
      const strip = minimapStripMap.get(item.id);
      if (!strip) continue;
      const position = state.positionAtIndex(item.rowIndex);
      // A shared strip keeps the even spacing the minimap gives it.
      if (itemsPerStrip.get(strip) === 1 && total > 0 && position !== undefined) {
        const top = `${Math.min(100, Math.max(0, (position / total) * 100)).toFixed(2)}%`;
        if (strip.style.top !== top) strip.style.top = top;
      }
      const inView = isTimelineMinimapTurnVisible(
        item.rowIndex,
        minimapItems[index + 1]?.rowIndex,
        visibleRange.start,
        visibleRange.end,
      );
      if (inView) stripsInView.add(strip);
    }
    for (const strip of visibleMinimapStrips.current) {
      if (!stripsInView.has(strip)) strip.dataset.inView = "false";
    }
    for (const strip of stripsInView) {
      if (strip.dataset.inView !== "true") strip.dataset.inView = "true";
    }
    visibleMinimapStrips.current = stripsInView;
    // Ignore rows ending within the offset minimap navigation leaves above its target, or
    // Next turn keeps retargeting the same row. 1px absorbs device-pixel scroll rounding.
    const currentInset = TIMELINE_MINIMAP_TARGET_OFFSET + 1;
    const currentRange = resolveTimelineMinimapVisibleRange({
      ...state,
      scroll: scroll + currentInset,
      scrollLength: state.scrollLength - currentInset,
    });
    const nextCurrentIndex = resolveTimelineMinimapCurrentIndex({
      visibleStart: currentRange.start,
      visibleEnd: currentRange.end,
      rowIndices: minimapRowIndices,
    });
    minimapRef.current?.setCurrentIndex(nextCurrentIndex);
    // The exact bottom, not the follow re-arm zone: Next can still scroll inside that zone.
    const physicallyAtEnd =
      viewport !== undefined &&
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1;
    minimapRef.current?.setAtEnd(physicallyAtEnd);
    if (chatMode && outlineShownRef.current) {
      const outlineIndex = resolveOutlineCurrentIndex({
        count: minimapItems.length,
        topAt: (index) => state.positionAtIndex(minimapItems[index]!.rowIndex) ?? 0,
        scroll,
        viewportHeight: state.scrollLength,
        atEnd: physicallyAtEnd,
      });
      const id = outlineIndex === null ? undefined : minimapItems[outlineIndex]?.id;
      setOutlineCurrent((current) =>
        id === undefined
          ? null
          : current?.id === id && current.threadKey === listIdentityKey
            ? current
            : { threadKey: listIdentityKey, id },
      );
    }
    const progressTrack = chatProgressRef.current;
    if (chatMode && progressTrack && viewport) {
      const range = viewport.scrollHeight - viewport.clientHeight;
      const read = range > 1 ? Math.min(1, Math.max(0, viewport.scrollTop / range)) : 0;
      progressTrack.style.setProperty("--one-chat-read", read.toFixed(3));
      // Shown while a long answer is being read; the finished page needs no line.
      progressTrack.style.setProperty(
        "--one-chat-read-visible",
        range > 1 && viewport.scrollTop > 8 && !physicallyAtEnd ? "1" : "0",
      );
    }
  });

  const minimapRefreshFrameRef = useRef<number | null>(null);
  const scheduleMinimapRefresh = useStableCallback(() => {
    if (minimapRefreshFrameRef.current !== null) return;
    // LegendList recycles row containers before React commits their positions.
    minimapRefreshFrameRef.current = ownerWindow.requestAnimationFrame(() => {
      minimapRefreshFrameRef.current = null;
      refreshMinimap();
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the minimap skips refreshes until the restore commits, and the restore can land without a scroll event
  useLayoutEffect(() => {
    if (!restoringThreadPosition) scheduleMinimapRefresh();
  }, [restoringThreadPosition, scheduleMinimapRefresh]);

  // The outline mark is measured only while the outline shows; showing it needs a first measurement.
  const onOutlineShownChange = useStableCallback((shown: boolean) => {
    outlineShownRef.current = shown;
    if (shown) scheduleMinimapRefresh();
  });

  // The measurement the last remember wrote, so a follow release can rewrite
  // it without reading render state from a listener.
  const lastRememberedRef = useRef<{
    readonly data: unknown;
    readonly threadKey: string;
    readonly position: Parameters<typeof rememberTimelinePosition>[1];
  } | null>(null);
  const rememberPosition = (followingEnd: boolean) => {
    const state = listRef.current?.getState?.();
    if (restoringThreadPosition || state?.data !== rows) return;
    const isAtEnd = resolveTimelineIsAtEnd(state);
    const position = state.data.length ? resolveWorkGroupScrollAnchor(state) : undefined;
    if (position && isAtEnd !== undefined) {
      const index = state.indexByKey(position.rowId);
      const row = index === undefined ? undefined : state.elementAtIndex(index);
      const element = listRef.current?.getScrollableNode();
      if (row && element) {
        const measured = {
          ...position,
          offsetWithinRow: element.getBoundingClientRect().top - row.getBoundingClientRect().top,
          scrollOffset: element.scrollTop,
          atEnd: isAtEnd,
          disclosures: {
            runs: paintedRunFolds,
            workGroups: paintedExpandedWorkGroupIds,
            attempts: paintedExpandedAttemptIds,
            workGroupState: workGroupViewState,
          },
        };
        lastRememberedRef.current = { data: rows, threadKey: listIdentityKey, position: measured };
        rememberTimelinePosition(listIdentityKey, measured, followingEnd);
      }
    }
    return isAtEnd;
  };
  // A switch between Code and Chat rewraps every row, which would leave the person at another
  // turn. The place measured before it (the turn at the top, or the end) is put back after it.
  const shownChatModeRef = useRef(chatMode);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the scroll position the person had back after the rows rewrap for the other mode, before paint
  useLayoutEffect(() => {
    if (shownChatModeRef.current === chatMode) return;
    shownChatModeRef.current = chatMode;
    const list = listRef.current;
    const viewport = viewportRef.current;
    const last = lastRememberedRef.current;
    if (!list || !viewport || last?.threadKey !== listIdentityKey) return;
    return startTimelinePositionRestore({
      list,
      viewport,
      listIdentityKey,
      listOpenedOn: null,
      rememberedPosition: last.position,
      // A mode switch puts back the measured place; it never re-anchors at the last question.
      anchorLastUserMessage: false,
      citationPending: false,
      releaseForFind: false,
      onLeftEnd: () => {},
      onAnchored: () => {},
      onAligned: () => {},
      onPositioned: () => {},
    });
  }, [chatMode, lastRememberedRef, listIdentityKey, listRef, shownChatModeRef, viewportRef]);

  // A follow release without a scroll after it would leave the position
  // remembered as following.
  const rememberReleasedPosition = () => {
    const last = lastRememberedRef.current;
    if (last && listRef.current?.getState().data === last.data) {
      rememberTimelinePosition(last.threadKey, last.position, false);
    }
  };

  // The turn ladder shows while the list scrolls and for a moment after; a flag on the scroller
  // drives it from CSS, so a scroll event never renders React.
  const scrollingFlagTimerRef = useRef<number | null>(null);
  const flagScrolling = () => {
    const viewport = listRef.current?.getScrollableNode();
    if (!viewport) return;
    viewport.dataset.scrolling = "";
    // The ladder's CSS reads the flag on this timeline's own container, so scrolling one timeline
    // does not show every other timeline's ladder, and no `:has()` rule on `html` is needed.
    const area = viewport.closest<HTMLElement>("[data-assistant-citation-viewport]");
    area?.setAttribute("data-timeline-scrolling", "");
    if (scrollingFlagTimerRef.current !== null) window.clearTimeout(scrollingFlagTimerRef.current);
    scrollingFlagTimerRef.current = window.setTimeout(() => {
      delete viewport.dataset.scrolling;
      area?.removeAttribute("data-timeline-scrolling");
      scrollingFlagTimerRef.current = null;
    }, 900);
  };

  // The first screen of this thread is ready once its rows (or its empty state, for an empty thread)
  // are laid out and two frames have been drawn. Thread changes clear it. The same state is on the
  // timeline root as `data-first-screen-ready` and in `firstScreenReady.ts`, for whatever has to
  // wait for the thread to be readable. A timeline that never settles reports ready after 90 frames.
  const rowCount = rows.length;
  // An empty thread or one still loading has no scroller; its placeholder is the root then.
  const [placeholderRoot, setPlaceholderRoot] = useState<HTMLDivElement | null>(null);
  const firstScreenRoot = timelineViewportElement ?? placeholderRoot;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the first-screen flag when the thread changes or the timeline goes away
  useEffect(() => {
    setFirstScreenReady(listIdentityKey, false);
    return () => setFirstScreenReady(listIdentityKey, false);
  }, [listIdentityKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- waits for the first rows to be laid out and painted, then marks the first screen ready
  useEffect(() => {
    const root = firstScreenRoot;
    // Remembered rows shown while the thread loads are a first screen; an empty list is not.
    if (!root || (detailLoading && rowCount === 0) || restoringThreadPosition) return;
    const dropAttribute = () => root.removeAttribute("data-first-screen-ready");
    if (isFirstScreenReady(listIdentityKey)) {
      // This thread already reported; only the root it is shown on has changed.
      root.setAttribute("data-first-screen-ready", "");
      return dropAttribute;
    }
    let frame = 0;
    let frames = 0;
    let cancelled = false;
    const markReady = () => {
      if (cancelled) return;
      root.setAttribute("data-first-screen-ready", "");
      setFirstScreenReady(listIdentityKey, true);
    };
    const check = () => {
      if (cancelled) return;
      frames += 1;
      const laidOut =
        rowCount === 0 ||
        [...root.querySelectorAll(".messages-timeline-row-frame")].some(
          (row) => row.getBoundingClientRect().height > 0,
        );
      if (laidOut || frames >= 90) {
        // Two frames: one to draw the rows, one so the draw has reached the screen.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(markReady);
        });
        return;
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      dropAttribute();
    };
  }, [detailLoading, firstScreenRoot, listIdentityKey, restoringThreadPosition, rowCount]);
  const gapSeamsByRow = historyGapSeamsByRow(
    historyControls?.gaps,
    rows,
    timelineRowHistoryEndOrdinal,
    (row) => (row.kind === "turn-fold" && !row.expanded ? row.runId : undefined),
  );
  const historyAutoLoadSuppressed =
    restoringThreadPosition ||
    settlingListIdentity !== null ||
    findActive ||
    citationPositioning ||
    anchoredEndSpace !== undefined;
  const historyAutoLoadRef = useRef<ThreadHistoryAutoLoadState>(
    INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE,
  );
  const autoLoadThreadKeyRef = useRef(listIdentityKey);
  const autoLoadSettleFrameRef = useRef<number | null>(null);
  const headerSizeRef = useRef(0);
  const handleListMetricsChange = useStableCallback((metrics: { readonly headerSize: number }) => {
    headerSizeRef.current = Number.isFinite(metrics.headerSize) ? metrics.headerSize : 0;
    scheduleMinimapRefresh();
  });
  const cancelAutoLoadSettleFrame = () => {
    if (autoLoadSettleFrameRef.current !== null) {
      ownerWindow.cancelAnimationFrame(autoLoadSettleFrameRef.current);
      autoLoadSettleFrameRef.current = null;
    }
  };
  const dispatchHistoryAutoLoad = (type: "scroll" | "intent-up" | "sync" | "layout-settled") => {
    if (historyControls === undefined && historyAutoLoadRef.current.phase === "idle") return;
    const listState = listRef.current?.getState?.();
    const scrollNode = listRef.current?.getScrollableNode();
    if (!listState || !scrollNode || listState.data !== rows) return;
    const viewport: ThreadHistoryAutoLoadViewport = {
      scrollOffset: scrollNode.scrollTop,
      viewportSize: scrollNode.clientHeight,
      contentSize: scrollNode.scrollHeight,
      timestampMs: performance.now(),
      suppressed: historyAutoLoadSuppressed,
    };
    const gaps: ThreadHistoryAutoLoadGap[] = [];
    if (gapSeamsByRow.size > 0 && historyControls?.onLoadGap) {
      const headerSize = headerSizeRef.current;
      for (const [rowId, seams] of gapSeamsByRow) {
        const rowPosition = rowId === null ? undefined : listState.positionByKey(rowId);
        const offset =
          rowId === null
            ? scrollNode.scrollHeight
            : rowPosition !== undefined && Number.isFinite(rowPosition)
              ? headerSize + rowPosition
              : Number.NaN;
        for (const seamItemId of seams) {
          gaps.push({ seamItemId, offset });
        }
      }
    }
    const firstRow = rows[0];
    const leadingItemId =
      firstRow === undefined
        ? null
        : firstRow.kind === "work" || firstRow.kind === "work-live"
          ? (firstRow.groupedEntries[0]?.id ?? firstRow.id)
          : firstRow.id;
    const boundary: ThreadHistoryAutoLoadBoundary = {
      hasMoreHistory: historyControls?.hasMoreHistory ?? false,
      loading: historyControls?.loading ?? false,
      error: historyControls?.error ?? null,
      leadingItemId,
      gaps,
    };
    const next = transitionThreadHistoryAutoLoad(historyAutoLoadRef.current, {
      type,
      viewport,
      boundary,
    });
    historyAutoLoadRef.current = next.state;
    if (next.effect?.type === "load" && historyControls) {
      if (next.effect.target.kind === "top") {
        historyControls.onLoadEarlier();
      } else {
        void historyControls.onLoadGap?.(next.effect.target.seamItemId);
      }
    }
  };
  const dispatchHistoryAutoLoadStable = useStableCallback(dispatchHistoryAutoLoad);

  const handleScroll = () => {
    flagScrolling();
    const state = listRef.current?.getState?.();
    if (restoringThreadPosition || state?.data !== rows) return;
    // A thread left scrolled up can reopen on an old copy too short to scroll. Its end is not
    // one the reader reached, so it must not re-arm follow or replace the remembered position.
    if (!(syncing && !liveFollowEnabled && timelineEndBandCoversScrollRange(state))) {
      const isAtEnd = rememberPosition(liveFollowEnabled && !anchoredEndSpace);
      if (isAtEnd !== undefined && !citationPositioning) {
        onIsAtEndChange(isAtEnd);
      }
    }
    scheduleMinimapRefresh();
    if (historyControls !== undefined || historyAutoLoadRef.current.phase !== "idle") {
      dispatchHistoryAutoLoad("scroll");
    }
  };
  const handleScrollStable = useStableCallback(handleScroll);
  const historyHasMore = historyControls?.hasMoreHistory ?? false;
  const historyLoading = historyControls?.loading ?? false;
  const historyError = historyControls?.error ?? null;
  const firstHistoryRow = rows[0];
  const historyLeadingItemId =
    firstHistoryRow === undefined
      ? null
      : firstHistoryRow.kind === "work" || firstHistoryRow.kind === "work-live"
        ? (firstHistoryRow.groupedEntries[0]?.id ?? firstHistoryRow.id)
        : firstHistoryRow.id;
  const historyGapsSignature =
    historyControls?.gaps?.map((gap) => `${gap.seamItemId}:${gap.ordinal}`).join(",") ?? "";
  const syncHistoryAutoLoadStable = useStableCallback(
    (snapshot: {
      readonly threadKey: string;
      readonly hasMoreHistory: boolean;
      readonly loading: boolean;
      readonly error: string | null;
      readonly leadingItemId: string | null;
      readonly gapsSignature: string;
      readonly suppressed: boolean;
    }) => {
      if (autoLoadThreadKeyRef.current !== snapshot.threadKey) {
        autoLoadThreadKeyRef.current = snapshot.threadKey;
        cancelAutoLoadSettleFrame();
        historyAutoLoadRef.current = transitionThreadHistoryAutoLoad(historyAutoLoadRef.current, {
          type: "reset",
        }).state;
      }
      dispatchHistoryAutoLoad("sync");
      if (historyAutoLoadRef.current.phase !== "settling") {
        cancelAutoLoadSettleFrame();
        return undefined;
      }
      cancelAutoLoadSettleFrame();
      autoLoadSettleFrameRef.current = ownerWindow.requestAnimationFrame(() => {
        autoLoadSettleFrameRef.current = null;
        if (historyAutoLoadRef.current.phase === "settling") {
          dispatchHistoryAutoLoadStable("layout-settled");
        }
      });
      return () => cancelAutoLoadSettleFrame();
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs the imperative scroll history auto-loader with thread switches, load completion, and layout settle
  useEffect(
    () =>
      syncHistoryAutoLoadStable({
        threadKey: listIdentityKey,
        hasMoreHistory: historyHasMore,
        loading: historyLoading,
        error: historyError,
        leadingItemId: historyLeadingItemId,
        gapsSignature: historyGapsSignature,
        suppressed: historyAutoLoadSuppressed,
      }),
    [
      historyAutoLoadSuppressed,
      historyError,
      historyGapsSignature,
      historyHasMore,
      historyLeadingItemId,
      historyLoading,
      listIdentityKey,
      syncHistoryAutoLoadStable,
    ],
  );
  const citationPositioningIdentityRef = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- citation positioning suppresses onIsAtEndChange during scroll, and settling emits no further scroll event
  useLayoutEffect(() => {
    if (citationPositioning) {
      citationPositioningIdentityRef.current = listIdentityKey;
      return;
    }
    const settledSameThread = citationPositioningIdentityRef.current === listIdentityKey;
    citationPositioningIdentityRef.current = null;
    if (settledSameThread) handleScrollStable();
  }, [citationPositioning, handleScrollStable, listIdentityKey]);

  const laneProbeRef = useRef<HTMLDivElement | null>(null);
  const measureTimelineGutter = (
    viewportElement: HTMLElement,
    observedLane?: HTMLElement | null,
  ) => {
    const lane =
      observedLane ??
      laneProbeRef.current ??
      viewportElement.querySelector<HTMLElement>("[data-timeline-root]");
    // ChatCanvas can shift the lane off center, so measure the gutter the minimap sits in.
    const sideGutter = lane
      ? lane.getBoundingClientRect().left - viewportElement.getBoundingClientRect().left
      : 0;
    const nextHasPersistentGutter = resolveTimelineMinimapHasPersistentGutter(sideGutter);
    setMinimapHasPersistentGutter((current) =>
      current === nextHasPersistentGutter ? current : nextHasPersistentGutter,
    );
    const nextHitStrip = resolveTimelineMinimapHitStrip(sideGutter);
    setMinimapHitStrip((current) =>
      current.left === nextHitStrip.left && current.width === nextHitStrip.width
        ? current
        : nextHitStrip,
    );
  };
  // Rows added, removed or rewrapped (chat width) change the content size,
  // which moves the scroll position, the overflow, and the content lane width.
  const handleContentSizeChanged = useStableCallback((laidOutData: unknown) => {
    // The first laid-out content of a newly shown thread ends its settling; a
    // frame the previous thread scheduled laid out the previous thread's rows.
    if (laidOutData === rows) {
      setSettlingListIdentity((current) => (current === listIdentityKey ? null : current));
      if (historyAutoLoadRef.current.phase === "settling") {
        cancelAutoLoadSettleFrame();
        dispatchHistoryAutoLoad("layout-settled");
      }
    }
    handleScroll();
  });
  const followUpTarget = chatMode
    ? resolveChatFollowUpTarget(rows, {
        turnRunning: isWorking,
        awaitingPerson: awaitingUser !== null || pendingApprovalRequestIds.size > 0,
        composerRef,
        guided: guided ?? null,
      })
    : NO_FOLLOW_UP;
  // When the turn ends the follow-ups open beneath the answer. The list must not follow that
  // growth to the end: text being read never moves, the extent just grows below it. The hold lasts
  // as long as what caused it: until the entrance motion has finished (at once without motion), and
  // it ends the moment a new message or a new turn arrives, which the list then follows.
  const followUpsReady = followUpTarget.ready;
  const [followUpsWereReady, setFollowUpsWereReady] = useState(followUpsReady);
  const [endHold, setEndHold] = useState({ holding: false, rows: 0 });
  const holdingEnd = endHold.holding;
  if (followUpsReady !== followUpsWereReady) {
    setFollowUpsWereReady(followUpsReady);
    if (followUpsReady) setEndHold({ holding: true, rows: rows.length });
  }
  if (endHold.holding && (isWorking || rows.length !== endHold.rows)) {
    setEndHold({ holding: false, rows: 0 });
  }
  const maintainScrollAtEnd =
    citationPositioning ||
    (restoringThreadPosition && opensAwayFromEnd) ||
    anchoredEndSpace ||
    holdingEnd ||
    !liveFollowEnabled ||
    fullscreenAppRowId !== null
      ? false
      : isWorking &&
          !syncing &&
          !prefersReducedMotion &&
          settlingListIdentity === null &&
          !insetSettling &&
          !catchingUp
        ? TIMELINE_MAINTAIN_SCROLL_AT_END_SMOOTH
        : TIMELINE_MAINTAIN_SCROLL_AT_END;
  // Legend animates every end pin of an animated list and queues resize pins behind a running
  // smooth scroll, so narrowing the timeline or shrinking its height pushes the live end away.
  // The scroll observer fires before Legend's item ResizeObserver, so also pin after rewrapped
  // rows finish measuring in the same frame before paint.
  const listViewportSizeRef = useRef<{ readonly width: number; readonly height: number } | null>(
    null,
  );
  const laneWidthRef = useRef<number | null>(null);
  const layoutResizedRef = useRef(false);
  const layoutResizeResetFrameRef = useRef<number | null>(null);
  const pendingResizePinRef = useRef(false);
  const markLayoutResized = () => {
    layoutResizedRef.current = true;
    if (layoutResizeResetFrameRef.current !== null) {
      ownerWindow.cancelAnimationFrame(layoutResizeResetFrameRef.current);
    }
    layoutResizeResetFrameRef.current = ownerWindow.requestAnimationFrame(() => {
      layoutResizeResetFrameRef.current = null;
      layoutResizedRef.current = false;
    });
  };
  const pinEndOnResize = useStableCallback((previousHeight?: number) => {
    if (maintainScrollAtEnd !== TIMELINE_MAINTAIN_SCROLL_AT_END_SMOOTH) return;
    const list = listRef.current;
    if (!list) return;
    const state = list.getState();
    // Scroll requests clear isFollowingEnd while settling, so also honor the pre-resize end band.
    if (
      !state.isFollowingEnd &&
      !resolveTimelineIsAtEnd({ ...state, scrollLength: previousHeight ?? state.scrollLength })
    ) {
      return;
    }
    if (pendingResizePinRef.current) return;
    pendingResizePinRef.current = true;
    queueMicrotask(() => {
      pendingResizePinRef.current = false;
      if (listRef.current !== list) return;
      flushSync(() => void list.scrollToEnd({ animated: false }));
    });
  });
  const pinEndOnViewportResize = useStableCallback(
    (event: { nativeEvent: { layout: { width: number; height: number } } }) => {
      const { width, height } = event.nativeEvent.layout;
      const previous = listViewportSizeRef.current;
      listViewportSizeRef.current = { width, height };
      if (previous === null || (previous.width === width && previous.height === height)) return;
      markLayoutResized();
      pinEndOnResize(previous.height);
    },
  );
  const handleItemSizeChanged = useStableCallback(() => {
    scheduleMinimapRefresh();
    if (layoutResizedRef.current) pinEndOnResize();
  });
  // The content lane only moves or changes width with the viewport, the chat
  // width setting or the canvas insets (which resize its row frame), never with
  // streamed content; measuring per content frame would force a layout on every chunk.
  const measuredLaneWidthRef = useRef<string | null>(null);
  const observeLaneWidth = (lane: HTMLDivElement | null) => {
    laneProbeRef.current = lane;
    const frame = lane?.parentElement;
    if (!lane || !frame) return;
    return observeResize([frame, lane], () => {
      const laneWidth = lane.clientWidth;
      if (laneWidth > 0) {
        const previousLaneWidth = laneWidthRef.current;
        laneWidthRef.current = laneWidth;
        if (previousLaneWidth !== null && previousLaneWidth !== laneWidth) {
          markLayoutResized();
        }
      }
      const widths = `${frame.clientWidth}:${laneWidth}`;
      if (widths === measuredLaneWidthRef.current) return;
      measuredLaneWidthRef.current = widths;
      const viewportElement = lane.closest<HTMLElement>("[data-assistant-citation-viewport]");
      if (viewportElement) measureTimelineGutter(viewportElement, lane);
    });
  };
  const attachTimelineViewportElement = (viewportElement: HTMLDivElement | null) => {
    setTimelineViewportElement(viewportElement);
    if (!viewportElement) return;
    const stopObserving = observeResize(viewportElement, () => {
      measureTimelineGutter(viewportElement);
      scheduleMinimapRefresh();
    });
    return () => {
      stopObserving();
      setTimelineViewportElement(null);
    };
  };

  // Built from props after the last hook so the compiler can memoize the row context; a map
  // made before a hook would rebuild it, and re-render every row, on each streamed update.
  const pendingApprovalsByRequestId = new Map([
    ...visiblePendingApprovals.map((approval) => [approval.requestId, approval] as const),
    ...[...leavingApprovals].map(([id, leaving]) => [id, leaving.approval] as const),
  ]);
  const leavingDecisions = new Map(
    [...leavingApprovals].map(([id, leaving]) => [id, leaving.decision] as const),
  );
  const approvalSubjects = deriveApprovalSubjects(timelineEntries, pendingApprovalRequestIds);
  // Anything the person does that makes an answer taller (a quiz revealing its explanation) asks
  // for the same hold.
  const holdEnd = useStableCallback(() => setEndHold({ holding: true, rows: rows.length }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the hold ends when the finite animations under the list have, which only the document timeline knows
  useEffect(() => {
    if (!endHold.holding) return;
    let live = true;
    const release = () => {
      if (live) setEndHold((hold) => ({ ...hold, holding: false }));
    };
    // Two frames on: a transition begins at the first style update after the change.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const running = (timelineViewportElement?.getAnimations({ subtree: true }) ?? []).filter(
          (animation) =>
            animation.playState === "running" &&
            animation.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY,
        );
        if (running.length === 0) release();
        else void Promise.allSettled(running.map((animation) => animation.finished)).then(release);
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [endHold, timelineViewportElement]);
  const candidateRowState: TimelineRowSharedState = {
    stale,
    pendingApprovals: pendingApprovalsByRequestId,
    leavingApprovals: leavingDecisions,
    onApprovalLeft,
    approvalChordHints: showApprovalChordHints,
    respondingRequestIds,
    canOperateThread,
    onRespondToApproval,
    onCiteAssistantText,
    onAskAssistantTextInSideChat,
    citationRequest: readyCitationRequest,
    onReplyToResponse,
    listRef,
    timestampFormat,
    routeThreadKey,
    threadRef: citationThreadRef,
    readAloudEnabled: readAloudSettings.provider !== "off",
    markdownCwd,
    resolvedTheme,
    workspaceRoot,
    windowsHost,
    windowsDrivePaths,
    skills,
    runs,
    activeThreadEnvironmentId,
    onRevertToTurnCount,
    onRunShellCommand,
    findActive,
    onImageExpand,
    onFileOpen,
    onUseArtifactTemplate,
    onSendAppMessage,
    onAppFullscreenChange,
    onFileDownload,
    openPullRequest,
    onOpenToolDiff,
    onOpenThread,
    subagentRequests,
    renderHtmlRender,
    turnItemSource,
    workflowOpening,
    onForkFromRun,
    onToggleTurnFold,
    onToggleAttemptFold,
    onToggleWorkGroup,
    onToggleWorkEntry,
    onCancelWorktreeSetup: onCancelWorktreeSetup ?? null,
    retryableWorkspacePreparationRunIds,
    onRetryWorkspacePreparation: onRetryWorkspacePreparation ?? null,
    onWorktreeSetupWorkLocally: onWorktreeSetupWorkLocally ?? null,
    onOpenWorktreeSetupTerminal: onOpenWorktreeSetupTerminal ?? null,
    workGroupViewState,
  };
  // The row context changes only when something it holds does, so a re-render of the timeline
  // that changes nothing leaves every row alone: the two approval maps and the thread reference are
  // rebuilt each render, and are compared by what they hold.
  const sharedState = useStableValue(candidateRowState, rowStateEqual);
  const compactionAwaitingRow =
    isCompacting &&
    !rows.some(
      (row) =>
        (row.kind === "context-compaction" && row.active) ||
        (row.kind === "working" && row.compacting),
    );
  const backgroundWorktreeSetup =
    worktreeSetup !== null &&
    worktreeSetup.phase === "running" &&
    worktreeSetupAgentStarted(worktreeSetup) &&
    latestRun?.startedAt != null
      ? worktreeSetup
      : null;
  const activityState: TimelineRowActivityState = {
    isWorking,
    isCompacting: compactionAwaitingRow,
    isRevertingCheckpoint,
    backgroundWorktreeSetup,
    awaitingUser: awaitingUser !== null,
    isPreparingWorktree,
    providerStartingLabel,
    providerStarting,
    latestRunId: latestRun?.runId ?? null,
    liveAnswerPreview:
      isWorking && toolCallVisibility === "zen" ? liveAnswerPreview(timelineEntries) : null,
  };
  // Mounted in both the empty and filled timeline so a thread's first turn
  // starts from a baseline instead of a fresh, silent region.
  const activityAnnouncer = (
    <ThreadActivityAnnouncer
      threadKey={announceTurnStatus ? listIdentityKey : null}
      status={awaitingUser ?? (isWorking ? "working" : "idle")}
      requestId={awaitingRequestId}
      runId={announcedRun?.runId ?? null}
      runStatus={announcedRun?.status ?? null}
      detailBehind={detailBehindShell}
      level={screenReaderAnnouncements}
      entries={screenReaderAnnouncements === "status" ? EMPTY_TIMELINE_ENTRIES : timelineEntries}
      workspaceRoot={workspaceRoot}
      windowsHost={windowsHost}
    />
  );
  const listHeaderLeadingContent =
    parentThreadLink === null ? (
      topFadeEnabled ? (
        TIMELINE_LIST_FADE_HEADER
      ) : (
        TIMELINE_LIST_HEADER
      )
    ) : (
      <div className="messages-timeline-row-frame">
        <div className="chat-content-lane pt-1 sm:pt-2">
          <TimelineSystemDivider
            label={
              parentThreadLink.relation?.label ??
              (parentThreadLink.sideChat
                ? gt({
                    context: "divider label; the parent thread title follows as a link",
                  })`Context from`
                : gt({
                    context: "divider label; the parent thread title follows as a link",
                  })`Subagent of`)
            }
            detail={
              parentThreadLink.environmentLabel === undefined
                ? parentThreadLink.title
                : gt`${{ title: parentThreadLink.title }} on ${{ environment: parentThreadLink.environmentLabel }}`
            }
            icon={parentThreadLink.sideChat ? MessagesSquareIcon : BotIcon}
            {...(parentThreadLink.open === undefined
              ? {}
              : {
                  actionLabel: parentThreadLink.relation?.actionLabel ?? gt`Open parent thread`,
                  onAction: parentThreadLink.open,
                })}
          />
        </div>
      </div>
    );
  const listHeader = (
    <>
      {parentThreadLink === null ? listHeaderLeadingContent : null}
      {historyControls ? <TimelineHistoryControl {...historyControls} /> : null}
      {parentThreadLink !== null ? listHeaderLeadingContent : null}
    </>
  );

  const registerTimeline = canvas?.registerTimeline;
  const shouldPreserveReadingPosition = useStableCallback(
    () =>
      !liveFollowEnabled &&
      !anchoredEndSpace &&
      !findActive &&
      !citationPositioning &&
      !restoringThreadPosition,
  );
  // Stable so the list attaches once per mount, not on every render.
  const setTimelineList = useStableCallback((list: LegendListRef | null) => {
    listRef.current = list;
    const scrollNode: HTMLElement | null = list?.getScrollableNode() ?? null;
    registerTimeline?.(scrollNode);
    setTimelineScrollNode(scrollNode);
    const viewport = scrollNode
      ? attachTimelineViewport(scrollNode, (frame) => {
          const rowId = frame.closest<HTMLElement>("[data-timeline-row-id]")?.dataset.timelineRowId;
          if (rowId && list) {
            list.cancelScroll();
            list.anchorVisibleContent({ key: rowId });
          }
        })
      : null;
    viewportRef.current = viewport;
    setAttachedViewport(viewport);
    const stopPreservingReadingPosition = scrollNode
      ? preserveReadingPosition(scrollNode, shouldPreserveReadingPosition)
      : undefined;
    const stopListeningToViewportNavigation = viewport?.subscribe((navigation) => {
      if (
        (navigation.source === "wheel" || navigation.source === "key") &&
        navigation.direction === "up" &&
        scrollNode &&
        scrollNode.scrollTop <= 1
      ) {
        dispatchHistoryAutoLoadStable("intent-up");
      }
    });
    const detachViewport = viewport ? onViewportAttach?.(viewport) : undefined;
    const stopRememberingRelease = viewport?.onFollowReleased(rememberReleasedPosition);
    let contentSizeFrame: number | null = null;
    // LegendList lays rows out from layout effects; the next frame sees them settled.
    let scheduledData: unknown = null;
    const scheduleContentSizeChanged = () => {
      if (!list) return;
      const laidOutData = list.getState().data;
      if (contentSizeFrame !== null) {
        if (scheduledData === laidOutData) return;
        ownerWindow.cancelAnimationFrame(contentSizeFrame);
      }
      scheduledData = laidOutData;
      contentSizeFrame = ownerWindow.requestAnimationFrame(() => {
        contentSizeFrame = null;
        handleContentSizeChanged(laidOutData);
      });
    };
    const stopListeningToContentSize = list
      ?.getState()
      .listen("totalSize", () => scheduleContentSizeChanged());
    const stopListeningToHeaderSize = list?.getState().listen("headerSize", (size) => {
      headerSizeRef.current = Number.isFinite(size) ? size : 0;
    });
    scheduleContentSizeChanged();
    return () => {
      stopListeningToContentSize?.();
      stopListeningToHeaderSize?.();
      stopListeningToViewportNavigation?.();
      stopPreservingReadingPosition?.();
      stopRememberingRelease?.();
      cancelAutoLoadSettleFrame();
      headerSizeRef.current = 0;
      if (contentSizeFrame !== null) ownerWindow.cancelAnimationFrame(contentSizeFrame);
      detachViewport?.();
      viewport?.dispose();
      if (viewportRef.current === viewport) viewportRef.current = null;
      setAttachedViewport((current) => (current === viewport ? null : current));
      if (minimapRefreshFrameRef.current !== null) {
        ownerWindow.cancelAnimationFrame(minimapRefreshFrameRef.current);
        minimapRefreshFrameRef.current = null;
      }
      if (layoutResizeResetFrameRef.current !== null) {
        ownerWindow.cancelAnimationFrame(layoutResizeResetFrameRef.current);
        layoutResizeResetFrameRef.current = null;
      }
      listViewportSizeRef.current = null;
      laneWidthRef.current = null;
      layoutResizedRef.current = false;
      listRef.current = null;
      registerTimeline?.(null);
      setTimelineScrollNode(null);
    };
  });

  useThreadFindPositionReader({
    threadKey: listIdentityKey,
    navigate: navigateTimeline,
    timelineViewportElement,
    findFoldRunIds,
    timelineEntries,
    latestRun,
    runningRunId,
    isWorking,
    runlessWorkActive,
    toolCallVisibility,
    foldBackgroundUpdates,
    rows,
    contentInsetEndAdjustment,
  });

  const activeFindDeferredTurnKey =
    activeFindMatch === null
      ? null
      : timelineEntries
          .flatMap((entry) => {
            if (entry.kind !== "work") return [];
            const deferredWork = entry.entry.projectedItem?.item.deferredWork;
            if (deferredWork?.deferredTurn !== true) return [];
            if (activeFindMatch.runId !== null && entry.entry.runId !== activeFindMatch.runId) {
              return [];
            }
            return [deferredWork.cursor];
          })
          .join("\n") || null;

  useThreadFindNavigation({
    // Find reveals its match only after the opening restore settles; both
    // scroll the list directly, so the restore would otherwise pull it back.
    listReady: findListReady && !restoringThreadPosition,
    historyControls,
    deferredTurnKey: activeFindDeferredTurnKey,
    entries: timelineEntries,
    container: timelineViewportElement,
    query: normalizedFindQuery,
    match: activeFindMatch,
    navigationId: findNavigationId,
    rowIndex: activeFindMatch ? rows.findIndex((row) => row.id === activeFindMatch.entryId) : -1,
    listRef,
    contentInsetEndAdjustment,
    onJump: releaseFollowAfterFindJump,
  });

  // LegendList moves rows one commit late; per-row providers prevent thread context leaks.
  const onAudioPlaybackChange = (rowId: string, event: SyntheticEvent) => {
    const audio = event.target;
    if (!(audio instanceof HTMLAudioElement)) return;
    setPlayingAudioRows((current) => {
      const playing = !audio.paused && !audio.ended;
      if (playing === current.has(audio)) return current;
      const next = new Map(current);
      if (playing) next.set(audio, rowId);
      else next.delete(audio);
      return next;
    });
  };
  const onAudioUnmount = useStableCallback((audio: HTMLAudioElement) => {
    setPlayingAudioRows((current) => {
      if (!current.has(audio)) return current;
      const next = new Map(current);
      next.delete(audio);
      return next;
    });
  });
  const gapRowsKey = gapSeamsByRow.size === 0 ? "" : JSON.stringify([...gapSeamsByRow]);
  const onLoadGap = historyControls?.onLoadGap;
  const gapControls = (rowId: string | null) =>
    onLoadGap
      ? gapSeamsByRow
          .get(rowId)
          ?.map((seam) => (
            <TimelineHistoryGap
              key={seam}
              loading={historyLoading}
              onLoad={() => onLoadGap(seam)}
            />
          ))
      : null;
  const renderItem = ({ item }: { item: MessagesTimelineRow }) => (
    <TimelineRowCtx value={sharedState}>
      {gapControls(item.id)}
      <div
        className="messages-timeline-row-frame"
        data-one-live-turn={liveTurnIds.has(item.id) ? "" : undefined}
        onPlayCapture={(event) => onAudioPlaybackChange(item.id, event)}
        onPauseCapture={(event) => onAudioPlaybackChange(item.id, event)}
        onEndedCapture={(event) => onAudioPlaybackChange(item.id, event)}
      >
        <div
          // An HTML preview can run wider than this lane, which stays the chat column's width.
          className={cn("chat-content-lane", item.kind !== "html-render" && "overflow-x-clip")}
          data-timeline-root="true"
        >
          <AudioPreviewUnmountContext value={onAudioUnmount}>
            <ChatArrivalContext value={arrival}>
              <ChatHandoffAnswerContext value={handoffAnswerId}>
                <ChatStageContext value={chatStage}>
                  <ChatStageLayerContext value={stageLayer}>
                    <ChatEndHoldContext value={holdEnd}>
                      <ApprovalSubjectContext value={approvalSubjects}>
                        <ChatNoticePlanContext value={noticePlan}>
                          <ChatFollowUpContext value={followUpTarget}>
                            <ArrivingEntriesContext value={arrivingEntryIds}>
                              <TimelineRowContent row={item} />
                            </ArrivingEntriesContext>
                          </ChatFollowUpContext>
                        </ChatNoticePlanContext>
                      </ApprovalSubjectContext>
                    </ChatEndHoldContext>
                  </ChatStageLayerContext>
                </ChatStageContext>
              </ChatHandoffAnswerContext>
            </ChatArrivalContext>
          </AudioPreviewUnmountContext>
        </div>
      </div>
    </TimelineRowCtx>
  );
  // The list redraws rows from this; a finished arrival animation must reach them.
  const listExtraData = {
    identity: listIdentityKey,
    liveTurnStartId: liveTurnRows[0]?.id ?? null,
    chatStageKey: chatStage && `${chatStage.userRowId}:${chatStage.active}`,
    sharedState,
    arrivalFresh: arrival.fresh,
    approvalSubjects,
    noticePlan,
    followUpTarget,
    handoffAnswerId,
    gapRowsKey,
    gapLoading: gapSeamsByRow.size > 0 && historyLoading,
  };
  const timelineListFooter = (
    <TimelineListFooter
      composerInset={anchoredEndSpace ? 0 : contentInsetEndAdjustment}
      onGrow={onFooterGrow}
      status={footerStatus}
    >
      {/* Zero-height probe inside the scroll container observes width changes without firing on streamed line wraps. */}
      <div
        className="messages-timeline-row-frame pointer-events-none h-0 overflow-hidden"
        aria-hidden="true"
      >
        <div ref={observeLaneWidth} className="chat-content-lane h-0" />
      </div>
      {gapControls(null)}
      {footer}
      {chatMode && guided && followUpTarget.rowId === null ? (
        <div className="chat-content-lane">
          <GuidedThreadFooter info={guided} answered={false} timestampFormat={timestampFormat} />
        </div>
      ) : null}
      {unmatchedPendingApprovals.length > 0 ? (
        <TimelineRowCtx value={sharedState}>
          <div className="messages-timeline-row-frame">
            <div className="chat-content-lane overflow-x-clip" data-timeline-root="true">
              <WorkLogBlock>
                {unmatchedPendingApprovals.map((approval) => (
                  <TimelinePendingApprovalRow key={approval.requestId} approval={approval} />
                ))}
              </WorkLogBlock>
            </div>
          </div>
        </TimelineRowCtx>
      ) : null}
    </TimelineListFooter>
  );

  // The Chat outline sits over the gutter, outside the scroller, so its wheel turns are passed on.
  const forwardMinimapWheel = (event: WheelEvent) => {
    const scrollNode = listRef.current?.getScrollableNode();
    if (scrollNode) forwardWheelToTimeline(event, scrollNode);
  };
  const selectMinimapItem = (item: (typeof minimapItems)[number]) => {
    navigateTimeline();
    void listRef.current?.scrollToIndex({
      index: item.rowIndex,
      animated: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      viewOffset: TIMELINE_MINIMAP_TARGET_OFFSET,
    });
  };
  // A heading is scrolled to once its row has mounted, which the jump to the row causes.
  const selectChatSection = (section: ChatSection) => {
    navigateTimeline();
    void listRef.current?.scrollToIndex({ index: section.rowIndex, animated: false });
    const reveal = () => {
      const row = timelineViewportElement?.querySelector(
        `[data-message-id="${CSS.escape(section.messageId)}"]`,
      );
      const heading = row?.querySelectorAll(".chat-markdown > :is(h1, h2, h3)")[
        section.headingIndex
      ];
      heading?.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    };
    requestAnimationFrame(() => requestAnimationFrame(reveal));
  };
  const minimap = timelineScrollNode ? (
    <TimelineMinimap
      ref={minimapRef}
      environmentId={activeThreadEnvironmentId}
      scrollNode={timelineScrollNode}
      items={minimapItems}
      hasPersistentGutter={minimapHasPersistentGutter}
      hitStrip={minimapHitStrip}
      stripMap={minimapStripMap}
      onMarksRegroup={scheduleMinimapRefresh}
      onSelect={selectMinimapItem}
    />
  ) : null;

  if (showsEmptyState) {
    return (
      <>
        {activityAnnouncer}
        <div
          ref={setPlaceholderRoot}
          className="relative flex h-full min-h-0 items-center justify-center ps-(--chat-lane-inset-start) pe-(--chat-lane-inset-end)"
          data-timeline-loading={hideEmptyPlaceholder ? "true" : undefined}
          style={{ paddingBottom: hideEmptyPlaceholder ? undefined : emptyPlaceholderInset }}
        >
          {footerStatus === null ? null : (
            <div className="chat-composer-lane pointer-events-none absolute inset-x-0 top-0">
              {listHeaderLeadingContent}
              {footerStatus}
            </div>
          )}
          {hideEmptyPlaceholder ? null : <OneEmptyState />}
        </div>
      </>
    );
  }

  return (
    <TooltipProvider>
      {activityAnnouncer}
      <MarkdownFindContext value={findActive}>
        <TimelineRowActivityCtx value={activityState}>
          <TooltipScrollDismissArea
            ref={attachTimelineViewportElement}
            className="relative h-full min-h-0 @container-size"
            data-assistant-citation-viewport="true"
            data-thread-find-key={listIdentityKey}
            data-timeline-loading={loading ? "true" : undefined}
            // Scopes the find ::highlight rules in index.css to a timeline that is searching.
            data-thread-find-highlights={findActive ? "" : undefined}
          >
            {(onCiteAssistantText || onAskAssistantTextInSideChat || readFromHere) &&
            citationThreadRef ? (
              <AssistantSelectionToolbar
                isWorking={isWorking}
                viewport={timelineViewportElement}
                threadRef={citationThreadRef}
                {...(onCiteAssistantText ? { onCite: onCiteAssistantText } : {})}
                {...(getShortcutContext ? { getShortcutContext } : {})}
                {...(onAskAssistantTextInSideChat
                  ? { onAskInSideChat: onAskAssistantTextInSideChat }
                  : {})}
                {...(readFromHere ? { readFromHere } : {})}
              />
            ) : null}
            <SelectedTimelineRowIdsCtx value={selectedRowIds}>
              <LegendList<MessagesTimelineRow>
                ref={setTimelineList}
                data={rows}
                extraData={listExtraData}
                keyExtractor={keyExtractor}
                getItemType={getItemType}
                renderItem={renderItem}
                estimatedItemSize={90}
                initialScrollAtEnd={!findActive && citationRequest === null && !opensAwayFromEnd}
                // Legend needs a data refresh to mount new pins without a scroll event.
                dataVersion={`${readyCitationRequest?.key ?? listIdentityKey}:${alwaysRenderKeys.join(",")}`}
                {...(alwaysRender ? { alwaysRender } : {})}
                onLoad={handleListLoad}
                {...(anchoredEndSpace ? { anchoredEndSpace } : {})}
                contentInsetEndAdjustment={anchoredEndSpace ? contentInsetEndAdjustment : 0}
                maintainScrollAtEnd={maintainScrollAtEnd}
                onLayout={pinEndOnViewportResize}
                // A restore owns the scroll position until it lands. Anchoring would
                // move it for the previous thread's header as the list swaps threads.
                maintainVisibleContentPosition={
                  findActive || citationPositioning || restoringThreadPosition
                    ? false
                    : maintainVisibleContentPosition
                }
                maintainScrollAtEndThreshold={1}
                onScroll={handleScroll}
                onItemSizeChanged={handleItemSizeChanged}
                onMetricsChange={handleListMetricsChange}
                // Keyboard scrolling only moves the focused element; F6 and clicks land here.
                tabIndex={-1}
                data-workspace-focus-default
                // LegendList defaults this to true and writes inline overflowX: "auto", overriding overflow-x-hidden.
                showsHorizontalScrollIndicator={false}
                className={cn(
                  "messages-timeline-scroll scrollbar-gutter-both h-full min-h-0 overflow-x-hidden overscroll-y-contain [overflow-anchor:none]",
                  topFadeEnabled && "topbar-scroll-fade",
                  // Scrolling to an unmeasured row lands a frame late; don't paint the rows it passes.
                  restoringThreadPosition &&
                    anchorLastUserMessage &&
                    restoreRowIndex >= 0 &&
                    alignedThreadKey !== listIdentityKey &&
                    "invisible",
                )}
                ListHeaderComponent={listHeader}
                ListFooterComponent={timelineListFooter}
              />
            </SelectedTimelineRowIdsCtx>
            {chatMode ? <div ref={setStageLayer} className="one-chat-stage-layer" /> : null}
            {chatMode ? (
              <ChatNav
                items={minimapItems}
                currentId={outlineCurrent?.threadKey === listIdentityKey ? outlineCurrent.id : null}
                threadKey={listIdentityKey}
                onSelect={selectMinimapItem}
                sections={chatSections}
                onSelectSection={selectChatSection}
                onWheel={forwardMinimapWheel}
                onShownChange={onOutlineShownChange}
                progressRef={chatProgressRef}
              >
                {minimap}
              </ChatNav>
            ) : (
              minimap
            )}
          </TooltipScrollDismissArea>
        </TimelineRowActivityCtx>
      </MarkdownFindContext>
    </TooltipProvider>
  );
});

function TimelineHistoryControl(props: MessagesTimelineHistoryControls) {
  const gt = useGT();
  const messages = useMessages();
  if (!props.hasMoreHistory && props.error === null) {
    return null;
  }
  return (
    <div className="messages-timeline-row-frame">
      <div className="chat-content-lane flex flex-col gap-1.5 pb-2">
        {props.hasMoreHistory ? (
          <TimelineHistoryDivider
            disabled={props.loading}
            aria-label={gt`Load earlier turns`}
            onClick={() => props.onLoadEarlier()}
          >
            {props.loading ? gt`Loading earlier turns…` : gt`Load earlier turns`}
          </TimelineHistoryDivider>
        ) : null}
        {props.error !== null ? (
          <p role="status" className="wrap-anywhere text-center text-muted-foreground text-xs">
            {threadErrorText(props.error, messages)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function TimelineHistoryGap({
  loading = false,
  onLoad,
}: {
  loading?: boolean;
  onLoad: () => Promise<unknown>;
}) {
  const gt = useGT();
  return (
    <div className="messages-timeline-row-frame">
      <div className="chat-content-lane pb-4">
        <TimelineHistoryDivider
          dashed
          disabled={loading}
          onClick={() => {
            void onLoad();
          }}
        >
          {loading ? gt`Loading skipped items…` : gt`Load skipped items`}
        </TimelineHistoryDivider>
      </div>
    </div>
  );
}

function TimelineHistoryDivider({
  dashed = false,
  children,
  ...props
}: {
  readonly dashed?: boolean;
  readonly children: ReactNode;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly "aria-label"?: string;
}) {
  const rule = cn(
    "h-px flex-1",
    dashed ? "border-border/70 border-t border-dashed" : "bg-border/70",
  );
  return (
    <button
      type="button"
      {...props}
      className="flex w-full cursor-pointer items-center gap-3 py-1.5 text-muted-foreground text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
    >
      <span aria-hidden="true" className={rule} />
      <span className="shrink-0">{children}</span>
      <span aria-hidden="true" className={rule} />
    </button>
  );
}

function isMessageRow(row: MessagesTimelineRow) {
  return row.kind === "message" && row.message.role !== "system";
}

// LegendList recycles a row's container once it leaves the draw buffer, which
// moves a native selection's ends onto other rows. Pin the selected rows, and the selected
// entries of an expanded tool group, which scrolls in a list of its own.
function useSelectedTimelineRowIds(viewport: HTMLElement | null) {
  const [rowIds, setRowIds] = useState<ReadonlyArray<string>>([]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to document selectionchange to track which timeline rows a native selection covers
  useEffect(() => {
    if (!viewport) return;
    // A thread pop-out shows the timeline in another window than the one running this code.
    const viewportDocument = viewport.ownerDocument;
    const update = () => {
      const selection = viewportDocument.getSelection();
      const range =
        selection && !selection.isCollapsed && selection.rangeCount > 0
          ? selection.getRangeAt(0)
          : null;
      const next: string[] = [];
      if (range?.intersectsNode(viewport)) {
        for (const row of viewport.querySelectorAll<HTMLElement>(
          "[data-timeline-row-id], [data-work-entry-id]",
        )) {
          const rowId = row.dataset.timelineRowId ?? row.dataset.workEntryId;
          if (rowId && range.intersectsNode(row)) next.push(rowId);
        }
      }
      setRowIds((current) =>
        current.length === next.length && current.every((id, i) => id === next[i]) ? current : next,
      );
    };
    viewportDocument.addEventListener("selectionchange", update);
    return () => {
      viewportDocument.removeEventListener("selectionchange", update);
      setRowIds([]);
    };
  }, [viewport]);
  return rowIds;
}

function createTimelineKeyExtractor() {
  return (item: MessagesTimelineRow) => item.id;
}

// LegendList estimates unmeasured rows from their type's average. Long messages of equal length
// can differ in height by orders of magnitude, so each gets its own type to avoid nested-update loops.
// A row whose height differs by a fixed amount (the room before a turn) gets its own type too, so the
// estimate matches what is measured and a jump lands where it was aimed.
function getItemType(item: MessagesTimelineRow) {
  if (item.kind !== "message") return item.kind;
  const lengthBucket = Math.max(0, Math.floor(Math.log2(item.message.text.length / 1000)));
  // A question that opens a turn has room above it that the first question does not, so the two
  // are estimated apart.
  const turn = item.afterAnswer === true ? "turn:" : "";
  return lengthBucket < 2
    ? `message:${turn}${item.message.role}:${lengthBucket}`
    : `message:${item.message.id}`;
}

function sameMap(
  a: ReadonlyMap<unknown, unknown> | undefined,
  b: ReadonlyMap<unknown, unknown> | undefined,
): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.size !== b.size) return false;
  for (const [key, value] of a) if (!b.has(key) || !Object.is(b.get(key), value)) return false;
  return true;
}

/** The row context holds the same things: its maps and thread reference compare by content, the rest by identity. */
function rowStateEqual(a: TimelineRowSharedState, b: TimelineRowSharedState): boolean {
  const keys = Object.keys(a) as Array<keyof TimelineRowSharedState>;
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (Object.is(a[key], b[key])) continue;
    if (key === "pendingApprovals" || key === "leavingApprovals") {
      if (!sameMap(a[key], b[key])) return false;
    } else if (key === "threadRef") {
      const x = a.threadRef;
      const y = b.threadRef;
      if (x?.environmentId !== y?.environmentId || x?.threadId !== y?.threadId) return false;
    } else return false;
  }
  return true;
}

const TimelineRowContent = memo(function TimelineRowContent({ row }: { row: TimelineRow }) {
  const isExpandedToolGroup = row.kind === "work" && row.isExpandedToolGroup;
  const isWorkLogEvent =
    row.kind === "event" &&
    (row.projectedItem.item.type === "subagent" ||
      row.projectedItem.item.type === "run_interrupt_result");
  const isWorkLogRow =
    row.kind === "work" ||
    row.kind === "work-live" ||
    row.kind === "work-toggle" ||
    row.kind === "thinking";
  const isCaptainMarker = row.id.startsWith(CAPTAIN_ROLE_ITEM_PREFIX);
  const isExpandedToolGroupHeader =
    (row.kind === "work-toggle" || row.kind === "work-live" || row.kind === "thinking") &&
    row.expanded === true;

  const arrival = use(ChatArrivalContext);
  const arrivalProps = useChatArrivalProps(arrival, row.kind === "message" ? row.id : null);
  const followUp = use(ChatFollowUpContext);
  const { timestampFormat } = use(TimelineRowCtx);
  const stage = use(ChatStageContext);
  const handoffAnswerId = use(ChatHandoffAnswerContext);
  // A turn's notices leave its activity rows for one quiet line: all of them in Chat, the sign-ins
  // for tools the turn never called in Code.
  const noticePlan = use(ChatNoticePlanContext).get(row.id);
  const arriving = use(ArrivingEntriesContext);
  const rowRef = useRef<HTMLDivElement>(null);
  const arrivingHere = (
    row.kind === "work" ? row.groupedEntries : row.kind === "work-live" ? [row.entry] : []
  )
    .filter((entry) => arriving.has(entry.projectedItem?.item.id ?? entry.id))
    .map((entry) => entry.id)
    .join("|");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the arrival motion of entries a card's answer let into this row
  useLayoutEffect(() => {
    if (arrivingHere === "") return;
    const stops = arrivingHere.split("|").flatMap((id) => {
      // A live row is one line without its own marker: the line itself arrives.
      const element =
        rowRef.current?.querySelector(`[data-work-entry-id="${CSS.escape(id)}"]`) ??
        (row.kind === "work-live" ? rowRef.current?.firstElementChild : null);
      return element instanceof HTMLElement ? [openRowsBelow(element, { fade: true })] : [];
    });
    return () => stops.forEach((stop) => stop());
  }, [arrivingHere, row.kind]);
  const workEntries =
    row.kind === "work" && noticePlan !== undefined
      ? row.groupedEntries.filter((entry) => !noticePlan.folded.has(entry.id))
      : row.kind === "work"
        ? row.groupedEntries
        : null;
  const showsWorkLog = isWorkLogRow && (row.kind !== "work" || (workEntries?.length ?? 0) > 0);
  return (
    <div
      {...arrivalProps}
      ref={rowRef}
      // The first answer after the stage cross-fades with its picture; the working line follows.
      data-chat-handoff={
        stage !== null &&
        !stage.active &&
        (row.kind === "working" || (row.kind === "message" && row.id === handoffAnswerId))
          ? ""
          : undefined
      }
      className={cn(
        (isWorkLogRow || isWorkLogEvent) && !isCaptainMarker
          ? undefined
          : row.kind === "turn-fold" || row.kind === "working"
            ? "pb-1.5"
            : row.kind === "message" && row.groupedWithNext
              ? "pb-1"
              : (row.kind === "message" &&
                    row.message.role === "assistant" &&
                    !row.showAssistantMeta) ||
                  row.kind === "worktree-setup" ||
                  row.kind === "context-compaction" ||
                  row.kind === "event" ||
                  row.kind === "attempt-fold" ||
                  row.kind === "html-render" ||
                  row.kind === "sent-message" ||
                  row.kind === "home-widget" ||
                  row.kind === "mcp-app" ||
                  row.kind === "viewed-images"
                ? "pb-2"
                : "pb-4",
        (row.kind === "message" && row.message.role === "assistant") ||
          row.kind === "assistant-meta"
          ? "group/assistant"
          : null,
      )}
      data-timeline-row-id={row.id}
      data-timeline-row-kind={row.kind}
      data-message-id={
        row.kind === "message" || row.kind === "assistant-meta" ? row.message.id : undefined
      }
      data-message-role={row.kind === "message" ? row.message.role : undefined}
      data-one-after={row.kind === "message" && row.afterAnswer ? "answer" : undefined}
    >
      {showsWorkLog ? (
        <WorkLogBlock
          continues={row.continuesWorkLog}
          layout={
            isExpandedToolGroup
              ? "group-content"
              : isExpandedToolGroupHeader
                ? "group-header"
                : "standalone"
          }
        >
          {row.kind === "work" ? (
            <WorkGroupSection
              anchorKey={row.id}
              groupedEntries={workEntries ?? row.groupedEntries}
              isExpandedToolGroup={row.isExpandedToolGroup}
              displayLabel={row.displayLabel}
            />
          ) : null}
          {row.kind === "work-live" ? <LiveWorkEntryTimelineRow row={row} /> : null}
          {row.kind === "work-toggle" ? <WorkGroupToggleTimelineRow row={row} /> : null}
          {row.kind === "thinking" ? <ThinkingTimelineRow row={row} /> : null}
        </WorkLogBlock>
      ) : null}
      {noticePlan !== undefined ? <ChatNoticeLine plan={noticePlan} /> : null}
      {row.kind === "turn-fold" ? <TurnFoldTimelineRow key={row.id} row={row} /> : null}
      {row.kind === "attempt-fold" ? <AttemptFoldTimelineRow row={row} /> : null}
      {row.kind === "context-compaction" ? <ContextCompactionTimelineRow row={row} /> : null}
      {row.kind === "message" && row.message.role === "user" ? <UserMessageRow row={row} /> : null}
      {row.kind === "message" && row.message.role === "assistant" ? (
        <ChatQuizMessageContext value={row.message.id}>
          <AssistantTimelineRow row={row} />
        </ChatQuizMessageContext>
      ) : null}
      {row.kind === "assistant-meta" ? <AssistantMetaTimelineRow row={row} /> : null}
      {row.kind === "proposed-plan" ? <ProposedPlanTimelineRow row={row} /> : null}
      {row.kind === "html-render" ? <HtmlRenderTimelineRow row={row} /> : null}
      {row.kind === "sent-message" ? <SentMessageTimelineRow row={row} /> : null}
      {row.kind === "home-widget" ? <HomeWidgetTimelineRow /> : null}
      {row.kind === "viewed-images" ? <ViewedImagesTimelineRow row={row} /> : null}
      {row.kind === "mcp-app" ? <McpAppTimelineRow row={row} /> : null}
      {row.kind === "working" ? <WorkingStatusRow row={row} /> : null}
      {row.kind === "worktree-setup" ? <WorktreeSetupTimelineRow row={row} /> : null}
      {row.kind === "event" ? <V2EventTimelineRow row={row} /> : null}
      {stage !== null && stage.userRowId === row.id ? <ChatStageBlock stage={stage} /> : null}
      {followUp.rowId === row.id && followUp.composerRef !== null ? (
        <>
          <ChatFollowUps
            ready={followUp.ready}
            composer={followUp.composerRef}
            answer={followUp.answer}
          />
          {followUp.guided === null ? null : (
            <GuidedThreadFooter
              info={followUp.guided}
              answered={followUp.ready}
              timestampFormat={timestampFormat}
            />
          )}
        </>
      ) : null}
    </div>
  );
});

/** Chat mode says "Waiting for you" while a request needs the person; the working line otherwise. */
function WorkingStatusRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
  const { awaitingUser, isCompacting, isPreparingWorktree } = use(TimelineRowActivityCtx);
  const chatMode = useWorkspaceMode() === "chat";
  const stage = use(ChatStageContext);
  // The waiting stage has its own arc and timer.
  if (chatMode && stage?.active === true) return null;
  return chatMode && awaitingUser && !row.compacting && !isCompacting && !isPreparingWorktree ? (
    <ChatWaitingLine since={row.createdAt} />
  ) : (
    <WorkingTimelineRow row={row} />
  );
}

function WorktreeSetupTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "worktree-setup" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const chatMode = useWorkspaceMode() === "chat";
  // Chat mode keeps preparation behind the header's status dot, and shows only what went wrong.
  const needsLook =
    row.snapshot.phase === "failed" ||
    (row.snapshot.phase === "done" &&
      row.snapshot.stages.some((stage) => stage.status === "failed"));
  if (chatMode && !needsLook) return null;
  const terminalId = row.snapshot.setupScript?.terminalId ?? null;
  const openTerminal = ctx.onOpenWorktreeSetupTerminal;
  const onOpenTerminal = openTerminal && terminalId ? () => openTerminal(terminalId) : null;
  return (
    <WorktreeSetupCard
      environmentId={ctx.activeThreadEnvironmentId}
      snapshot={row.snapshot}
      projectRoot={ctx.workspaceRoot}
      embedded={row.embedded}
      onCancel={row.embedded ? null : ctx.onCancelWorktreeSetup}
      onWorkLocally={
        !row.embedded && row.snapshot.phase === "running" ? ctx.onWorktreeSetupWorkLocally : null
      }
      onOpenTerminal={onOpenTerminal}
    />
  );
}

function ContextCompactionTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "context-compaction" }>;
}) {
  const gt = useGT();
  const label =
    row.title && row.compacted
      ? row.tokenCounts
        ? gt`${{ title: row.title }} ${{ before: row.tokenCounts.before }} → ${{ after: row.tokenCounts.after }} tokens`
        : row.title
      : row.label;
  const Icon = row.failed ? CircleAlertIcon : Minimize2Icon;
  const content = (
    <>
      {row.tokenCounts ? (
        <>
          {row.title ?? <T>Context compacted</T>}{" "}
          <span className="ml-1 text-muted-foreground text-xs tabular-nums">
            <T>
              (<Var>{row.tokenCounts.before}</Var>
              <ArrowRightIcon
                aria-hidden="true"
                className="mx-0.5 inline size-3 align-[-0.125em]"
              />
              <Var>{row.tokenCounts.after}</Var> tokens)
            </T>
          </span>
        </>
      ) : (
        label
      )}
      {row.failure ? (
        <span className="opacity-80">
          {" · "}
          <span className="select-text!">{row.failure}</span>
        </span>
      ) : null}
    </>
  );
  const renderRow = (highlighted: boolean) => (
    <WorkLogRow
      icon={
        <Icon
          aria-hidden
          className={cn(
            "block size-4 shrink-0 stroke-2",
            row.failed ? "text-destructive" : highlighted ? "text-foreground" : "text-icon-muted",
          )}
        />
      }
      label={
        <span className={cn(row.failed && "text-destructive", highlighted && "text-foreground")}>
          {content}
        </span>
      }
      wrapLabel
    />
  );
  return (
    <div
      role="separator"
      aria-label={row.failure ? `${label}: ${row.failure}` : label}
      className="py-1"
    >
      <div
        ref={row.active ? observeVisibleAnimation : undefined}
        className="one-shimmer-host relative w-fit max-w-full overflow-hidden"
      >
        {renderRow(false)}
        {row.active ? <ActivityShimmerOverlay>{renderRow(true)}</ActivityShimmerOverlay> : null}
      </div>
    </div>
  );
}

function useDeferredWorkLoading(
  row: { expanded: boolean; deferredWorkItemIds?: ReadonlyArray<string> },
  onToggle: () => void,
) {
  const gt = useGT();
  const ctx = use(TimelineRowCtx);
  const loadWork = useAtomCommand(threadEnvironment.loadEarlierHistory, { reportFailure: false });
  const ref = parseScopedThreadKey(ctx.routeThreadKey);
  const environmentId = ref?.environmentId;
  const threadId = ref?.threadId;
  const anchorsKey = row.deferredWorkItemIds?.join("\n") ?? "";
  const [failed, setFailed] = useState(false);
  const load = () => {
    if (!anchorsKey || environmentId === undefined || threadId === undefined) return;
    void Promise.all(
      anchorsKey
        .split("\n")
        .map((workAnchorId) => loadWork({ environmentId, input: { threadId, workAnchorId } })),
    ).then((results) =>
      setFailed(
        results.some((result) => result._tag === "Failure" || result.value._tag === "error"),
      ),
    );
  };
  const loadOnExpand = useEffectEvent(load);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Restored expanded folds load their deferred server history on mount.
  useEffect(() => {
    if (row.expanded && anchorsKey && environmentId && threadId) loadOnExpand();
  }, [row.expanded, anchorsKey, environmentId, threadId]);
  const error = anchorsKey && failed ? gt`Couldn't load work. Click to retry.` : null;
  const loading = ref !== null && row.expanded && anchorsKey !== "" && !failed;
  const toggle = () => {
    setFailed(false);
    if (error && row.expanded) load();
    else onToggle();
  };

  return { loading, error, toggle };
}

function WorkHistorySkeleton() {
  const gt = useGT();
  return (
    <div role="status" aria-label={gt`Loading work history`} className="space-y-2 px-1 pb-1 pt-3">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex items-center gap-2" aria-hidden="true">
          <Skeleton className="size-3 shrink-0" />
          <Skeleton
            shape="pill"
            className={index === 0 ? "h-2.5 w-2/5" : index === 1 ? "h-2.5 w-3/5" : "h-2.5 w-1/3"}
          />
        </div>
      ))}
    </div>
  );
}

function TurnFoldTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "turn-fold" }> }) {
  const ctx = use(TimelineRowCtx);
  const { loading, error, toggle } = useDeferredWorkLoading(row, () =>
    ctx.onToggleTurnFold(row.runId),
  );
  const m = useMessages();
  const label = useWorkspaceMode() === "chat" ? chatFoldLabel(row, m) : row.label;

  return (
    <div
      className="group/timeline-row border-b border-border/60 pb-2 pe-0.5 pt-1"
      data-one-turn-start={row.startsTurn ? "" : undefined}
      data-one-fold={row.quiet ? "quiet" : undefined}
    >
      <div className="relative flex items-center gap-1">
        <WorkDisclosure
          expanded={row.expanded}
          loading={loading}
          onToggle={toggle}
          agents={ctx.stale ? undefined : row.agents}
          label={error ? `${label} · ${error}` : label}
        />
        <TimelineRowTimestamp
          createdAt={row.createdAt}
          timestampFormat={ctx.timestampFormat}
          className="ms-auto"
        />
      </div>
      {loading ? <WorkHistorySkeleton /> : null}
    </div>
  );
}

function AttemptFoldTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "attempt-fold" }> }) {
  const ctx = use(TimelineRowCtx);
  const { loading, error, toggle } = useDeferredWorkLoading(row, () =>
    ctx.onToggleAttemptFold(row.attemptId),
  );
  const reasonId = useId();
  const Chevron = row.expanded ? ChevronDownIcon : ChevronRightIcon;

  return (
    <div className="border-b border-border/60 pb-1 pe-0.5">
      <button
        type="button"
        aria-expanded={row.expanded}
        data-scroll-anchor-ignore
        data-superseded-attempt-id={row.attemptId}
        onClick={toggle}
        aria-busy={loading}
        aria-label={error ? undefined : row.label}
        aria-describedby={error ? undefined : reasonId}
        className="flex w-full cursor-pointer select-none flex-wrap items-center gap-x-2.5 rounded-md p-1 text-start text-sm leading-relaxed text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        <span className="flex min-w-0 items-center gap-1 wrap-anywhere">
          {row.label}
          {error ? ` · ${error}` : ""}
          <Chevron className="size-3.5 shrink-0" />
        </span>
        {error ? null : (
          <span id={reasonId} className="min-w-0 wrap-anywhere text-xs text-muted-foreground">
            <T>Cut off by a steer</T>
          </span>
        )}
      </button>
      {loading ? <WorkHistorySkeleton /> : null}
    </div>
  );
}
