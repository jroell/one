import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { useSyncExternalStore } from "react";

import { stepFence, type Fence } from "./chatSections";
import { getVoiceExit, subscribeVoiceExit } from "./voiceStageMotion";

/**
 * A spoken conversation, one turn at a time:
 * listening -> sending -> thinking -> speaking -> listening ...
 */
export type VoiceStage = "off" | "listening" | "sending" | "thinking" | "speaking";

/** A message of the conversation, as voice chat sees it. */
export type VoiceMessage = Readonly<{
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  streaming: boolean;
  /** Narration the agent sent mid-turn, apart from its answer. */
  commentary?: boolean;
  /** The run this message belongs to; a steer shares the run it redirects. Absent in a draft. */
  runId?: string | null;
  /** The id the composer gave a user message when it sent it. Where absent, `id` is that id. */
  messageId?: string;
  /** The person redirected a run that was already going, so this is not a new question. */
  steer?: boolean;
}>;

/** Where the conversation stood when a question was sent. The answer is whatever follows. */
export type ReplyAnchor = Readonly<{ afterId: string | null; count: number }>;

/** The reply being read aloud. Fixed when reading begins, so later messages cannot replace it. */
export type SpokenReply = Readonly<{
  id: string;
  text: string;
  runId?: string | null;
  /** A message from voice chat itself (the connection dropped), not an answer from the thread. */
  kind?: "notice";
  /**
   * False while the answer is still being written: `text` is what can already be read, and it only
   * grows. Absent means the reply is complete.
   */
  final?: boolean;
  /** Where the current message begins in `text`; earlier answers of the same turn come before it. */
  segmentStart?: number;
}>;

export type VoiceSessionState = Readonly<{
  stage: VoiceStage;
  /** The thread (or draft) this conversation belongs to. Voice chat never follows you to another thread. */
  threadKey: string | null;
  /** Started in an unsent draft, whose key changes once when its first message is sent. */
  startedAsDraft: boolean;
  /** The conversation as it stood when the current question was sent; only what follows can be its answer. */
  sentAfter: ReplyAnchor | null;
  /** The send in flight, so only the composer call that carries it can name the question's id. */
  submission: string | null;
  /** The id the composer gave the sent question, so its row can be told from another client's prompt. */
  messageId: string | null;
  /** The reply being read aloud. */
  reply: SpokenReply | null;
  /** Replies and runs already read in this conversation; none is read twice. */
  readIds: ReadonlyArray<string>;
  readRuns: ReadonlyArray<string>;
  /** What the microphone had heard when the question was sent; shown until the thread has its own row. */
  heard: string;
  /** Why the last turn could not be sent, shown with a way to try again. */
  error: string | null;
  /** The person muted the microphone: voice chat keeps its place but does not listen. */
  muted: boolean;
}>;

export type VoiceSessionEvent =
  | { readonly type: "start"; readonly threadKey: string; readonly isDraft?: boolean }
  /** The draft this conversation started in became a saved thread when its first question was sent. */
  | { readonly type: "promoted"; readonly threadKey: string }
  | { readonly type: "stop" }
  | {
      readonly type: "sent";
      readonly after: ReplyAnchor;
      readonly submission: string;
      readonly heard?: string;
    }
  /** The composer is sending `submission`'s question to the thread under this id. */
  | { readonly type: "identified"; readonly submission: string; readonly messageId: string }
  | { readonly type: "working" }
  /**
   * The answer can be read. `reply` is the finished answer, or the part written so far when its
   * `final` is false; null when the turn ended with nothing to read.
   */
  | { readonly type: "replied"; readonly reply: SpokenReply | null }
  /** More of the answer being read was written, or it is now complete. */
  | { readonly type: "grew"; readonly reply: SpokenReply }
  /** Reading ended. With `replyId`, only the reply that was being read can end it. */
  | { readonly type: "spoken"; readonly replyId?: string }
  /** The question could not be sent or ran into a limit. With `submission`, only that send can fail it. */
  | { readonly type: "failed"; readonly message?: string; readonly submission?: string }
  /** The thread now shows the question's own text; it replaces what the microphone had heard. */
  | { readonly type: "asked"; readonly text: string }
  /** The person asked to try the microphone again. */
  | { readonly type: "retried" }
  /** The person turned the microphone off or back on; it holds across turns until changed. */
  | { readonly type: "muted"; readonly muted: boolean };

export const VOICE_SESSION_OFF: VoiceSessionState = {
  stage: "off",
  threadKey: null,
  startedAsDraft: false,
  sentAfter: null,
  submission: null,
  messageId: null,
  reply: null,
  readIds: [],
  readRuns: [],
  heard: "",
  error: null,
  muted: false,
};

export function reduceVoiceSession(
  state: VoiceSessionState,
  event: VoiceSessionEvent,
): VoiceSessionState {
  switch (event.type) {
    case "start":
      return state.stage === "off"
        ? {
            ...VOICE_SESSION_OFF,
            stage: "listening",
            threadKey: event.threadKey,
            startedAsDraft: event.isDraft === true,
          }
        : state;
    case "promoted":
      // Only a draft that has sent its question can turn into a thread.
      return state.startedAsDraft && state.stage !== "off" && state.stage !== "listening"
        ? { ...state, threadKey: event.threadKey, startedAsDraft: false }
        : state;
    case "stop":
      return VOICE_SESSION_OFF;
    case "sent":
      return state.stage === "listening"
        ? {
            ...state,
            stage: "sending",
            sentAfter: event.after,
            submission: event.submission,
            messageId: null,
            reply: null,
            heard: event.heard ?? "",
            error: null,
          }
        : state;
    case "identified":
      return (state.stage === "sending" || state.stage === "thinking") &&
        state.submission === event.submission &&
        state.messageId === null
        ? { ...state, messageId: event.messageId }
        : state;
    case "working":
      return state.stage === "sending" ? { ...state, stage: "thinking" } : state;
    case "replied":
      // A reply can be seen finished before any frame showed the thread working.
      if (state.stage === "thinking") {
        // A turn that ends with nothing to read goes straight back to listening.
        return event.reply === null
          ? {
              ...state,
              stage: "listening",
              sentAfter: null,
              submission: null,
              messageId: null,
              reply: null,
            }
          : { ...state, stage: "speaking", reply: event.reply, ...markRead(state, event.reply) };
      }
      return state.stage === "sending" && event.reply !== null
        ? { ...state, stage: "speaking", reply: event.reply, ...markRead(state, event.reply) }
        : state;
    case "grew":
      // Only an answer still being written grows, and a finished one never reopens.
      if (state.stage !== "speaking" || state.reply?.final !== false) return state;
      return { ...state, reply: event.reply, ...markRead(state, event.reply) };
    case "spoken":
      if (state.stage !== "speaking") return state;
      // A late end event of an earlier reading must not finish this one.
      if (event.replyId !== undefined && event.replyId !== state.reply?.id) return state;
      return {
        ...state,
        stage: "listening",
        sentAfter: null,
        submission: null,
        messageId: null,
        reply: null,
      };
    case "failed":
      // Nothing was heard or the send was refused: listen again rather than hang.
      if (event.submission !== undefined && event.submission !== state.submission) return state;
      return state.stage === "sending" || state.stage === "thinking"
        ? {
            ...state,
            stage: "listening",
            sentAfter: null,
            submission: null,
            messageId: null,
            error: event.message ?? null,
          }
        : state;
    case "asked":
      return (state.stage === "sending" || state.stage === "thinking") && state.heard !== event.text
        ? { ...state, heard: event.text }
        : state;
    case "retried":
      return state.stage === "listening" && state.error !== null
        ? { ...state, error: null }
        : state;
    case "muted":
      return state.stage === "off" || state.muted === event.muted
        ? state
        : { ...state, muted: event.muted };
  }
}

/** A reply counts as read once it is complete; until then later answers of its turn can still join it. */
function markRead(
  state: VoiceSessionState,
  reply: SpokenReply,
): Pick<VoiceSessionState, "readIds" | "readRuns"> {
  if (reply.final === false) return { readIds: state.readIds, readRuns: state.readRuns };
  return {
    readIds: [...state.readIds, reply.id],
    readRuns:
      reply.runId == null || state.readRuns.includes(reply.runId)
        ? state.readRuns
        : [...state.readRuns, reply.runId],
  };
}

/** Records where the conversation stands, so the answer to the next question can be told from what came before. */
export function replyAnchor(messages: ReadonlyArray<VoiceMessage>): ReplyAnchor {
  return { afterId: messages.at(-1)?.id ?? null, count: messages.length };
}

/**
 * Where the spoken question's own turn stands: not in the thread yet, waiting or running, held in
 * the queue, or over. "Over" includes a run that was cancelled or failed before it started.
 */
export type OwnTurn = "unknown" | "open" | "held" | "ended";

const OPEN_RUN_STATUSES: ReadonlySet<string> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

export type OwnTurnRun = Readonly<{
  id: string;
  userMessageId: string;
  status: string;
  queueHeld?: boolean | undefined;
}>;

function runTurn(run: OwnTurnRun): OwnTurn {
  if (!OPEN_RUN_STATUSES.has(run.status)) return "ended";
  return run.status === "queued" && run.queueHeld === true ? "held" : "open";
}

/**
 * Follows the question voice chat sent through its run, which the server publishes as soon as the
 * request is accepted, even when it queues behind another run. The transcript row only appears when
 * a queued run starts, so it is needed only for a steer, which joins the run it redirects.
 */
export function ownTurnState(
  messages: ReadonlyArray<VoiceMessage>,
  runs: ReadonlyArray<OwnTurnRun>,
  messageId: string | null,
): OwnTurn {
  if (messageId === null) return "unknown";
  const own = runs.find((candidate) => candidate.userMessageId === messageId);
  if (own !== undefined) return runTurn(own);
  const steer = messages.find(
    (message) => message.role === "user" && (message.messageId ?? message.id) === messageId,
  );
  if (steer === undefined) return "unknown";
  const target = steer.runId == null ? undefined : runs.find((run) => run.id === steer.runId);
  return target === undefined ? "open" : runTurn(target);
}

export type ReplySelection = Readonly<{
  /** The id the composer gave the question that was sent. Until it is known, nothing is selected. */
  messageId?: string | null;
  /** Replies and runs already read in this conversation. */
  readIds?: ReadonlyArray<string>;
  readRuns?: ReadonlyArray<string>;
}>;

/**
 * The answer to the question voice chat sent after `anchor`: the last answer in the run of the
 * new user message with the id the composer gave the question, so another client's prompt, a steer
 * or a late message of another run does not count. A message without a run (a draft) is bounded by the
 * next question. Replies already read are skipped. The answer may still be streaming.
 */
export function selectReply(
  messages: ReadonlyArray<VoiceMessage>,
  anchor: ReplyAnchor,
  selection: ReplySelection = {},
): VoiceMessage | null {
  const anchored =
    anchor.afterId === null ? -1 : messages.findIndex((m) => m.id === anchor.afterId);
  const start = anchored >= 0 ? anchored + 1 : Math.min(anchor.count, messages.length);
  const after = messages.slice(start);
  const sentId = selection.messageId ?? null;
  if (sentId === null) return null;
  const questionIndex = after.findIndex(
    (message) => message.role === "user" && (message.messageId ?? message.id) === sentId,
  );
  if (questionIndex === -1) return null;
  const question = after[questionIndex];
  const turn = after.slice(questionIndex + 1);
  const runId = question?.runId ?? null;
  // Without a run, a new question from the person ends the window; a steer does not.
  const next = turn.findIndex((message) => message.role === "user" && message.steer !== true);
  const span = runId === null ? (next === -1 ? turn : turn.slice(0, next)) : turn;
  const readIds = selection.readIds ?? [];
  const readRuns = selection.readRuns ?? [];
  const answers = span.filter(
    (message) =>
      message.role === "assistant" &&
      message.commentary !== true &&
      (runId === null || message.runId === runId) &&
      !readIds.includes(message.id) &&
      (message.runId == null || !readRuns.includes(message.runId)),
  );
  return answers.at(-1) ?? null;
}

/**
 * Whether the thread shows a secret or link request that is still pending: the agent waits on it,
 * and its card sits behind voice chat's dialog. Cards inherited from the thread this one was
 * forked from are not answered here.
 */
export function hasPendingBlockingRequest(
  rows: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
): boolean {
  return rows.some(({ item, visibility }) => {
    if (visibility !== "local") return false;
    switch (item.type) {
      case "secret_request":
        return item.secretStatus === "pending";
      case "link_request":
        return item.linkStatus === "pending";
      default:
        return false;
    }
  });
}

/**
 * The feedback cards still pending. They are optional: the agent finishes without an answer, so
 * one left over from an earlier turn must not stop voice chat from starting. Only a card that was
 * not there when voice chat started ends it, so the person can see it.
 */
export function pendingFeedbackCardIds(
  rows: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
): ReadonlyArray<string> {
  return rows.flatMap(({ item, visibility }) =>
    visibility === "local" && item.type === "feedback_request" && item.feedbackStatus === "pending"
      ? [item.id]
      : [],
  );
}

/** How long reading may take before voice chat moves on, in case the speech engine never reports its end. */
export function speechDeadlineMs(text: string): number {
  return 10_000 + text.length * 120;
}

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
const CODE_MARK = "\u0001";
const CODE_SAYING = "The code is in the thread.";
const TABLE_MARK = "\u0002";

function countWord(count: number): string {
  return NUMBER_WORDS[count] ?? String(count);
}

function joinWithAnd(items: ReadonlyArray<string>): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The cells of a table row, without the outer pipes. */
function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

/** A GFM delimiter row: dashes with optional colons in each cell, as many cells as the header has. */
function isDelimiterRow(line: string, columns: number): boolean {
  if (!line.includes("-") || !line.includes("|")) return false;
  const cells = tableCells(line);
  return cells.length === columns && cells.every((cell) => /^:?-+:?$/.test(cell));
}

/** What a person would say about a table: its columns and how many rows it has, not its cells. */
function describeTable(lines: ReadonlyArray<string>): string {
  const header = tableCells(lines[0] ?? "")
    .map((cell) => cell.replace(/(\*\*|__|\*|_|`)/g, "").trim())
    .filter(Boolean);
  const rows = Math.max(0, lines.length - 2);
  const rowsText = rows === 1 ? "one row" : `${countWord(rows)} rows`;
  return header.length === 0
    ? `A table with ${rowsText}.`
    : `A table with ${rowsText} and columns ${joinWithAnd(header)}.`;
}

/**
 * Turns a reply into what a person would say aloud: link text without addresses, a table as one
 * sentence about its columns and rows, a code block as a pointer to the thread, headings as their
 * own sentences. The thread keeps the full reply; this is only what is read and shown on the stage.
 */
export function speakableText(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let fence: Fence | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const step = stepFence(fence, line);
    const opened = fence === null && step.fence !== null;
    fence = step.fence;
    if (step.onFence) {
      if (opened) blocks.push(CODE_MARK);
      continue;
    }
    const delimiter = lines[index + 1] ?? "";
    if (line.includes("|") && isDelimiterRow(delimiter, tableCells(line).length)) {
      const table = [line, delimiter];
      index += 2;
      while (
        index < lines.length &&
        (lines[index] ?? "").trim() !== "" &&
        lines[index]!.includes("|")
      ) {
        table.push(lines[index] ?? "");
        index += 1;
      }
      index -= 1;
      blocks.push(TABLE_MARK + describeTable(table));
      continue;
    }
    blocks.push(line);
  }
  const text = blocks
    .join("\n")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // A heading is a sentence of its own, so the voice stops after it.
    .replace(/^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/gm, (_line, title: string) =>
      /[.!?:]$/.test(title) ? title : `${title}.`,
    )
    .replace(/^\s{0,3}(>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(new RegExp(TABLE_MARK, "g"), "")
    .replace(/(\*\*|__|\*|_|~~)/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
  // Several code blocks in a row are one pointer.
  return text
    .replace(new RegExp(`(?:${CODE_MARK}\\s*)+`, "g"), `${CODE_SAYING}\n`)
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export type SilenceDetectorOptions = Readonly<{
  /** Level at or above which sound counts as speech. */
  speechLevel: number;
  /** Speech needed before a pause can end the turn. */
  minSpeechMs: number;
  /** Quiet time after speech that ends the turn. */
  silenceMs: number;
  /** A turn with less speech than this ends after `shortSilenceMs`: a quick "yes" needs no long wait. */
  shortTurnMs?: number;
  shortSilenceMs?: number;
  /** Raise the speech level above steady background noise (a fan, a busy room). */
  adaptToNoise?: boolean;
}>;

const DEFAULT_SILENCE_DETECTOR: SilenceDetectorOptions = {
  speechLevel: 0.06,
  minSpeechMs: 300,
  silenceMs: 1100,
  shortTurnMs: 1500,
  shortSilenceMs: 800,
  adaptToNoise: true,
};

/**
 * How fast the background estimate follows the level, per millisecond: down quickly, so the gaps
 * between words keep it at the room's level, and up slowly, so only a steady sound raises it.
 */
const NOISE_FALL_PER_MS = 1 / 150;
const NOISE_RISE_PER_MS = 1 / 4000;

/**
 * Decides when the speaker has finished: enough speech, then a pause.
 * Feed it one level sample per frame; it returns true once, at the end of the turn.
 */
export function createSilenceDetector(options: SilenceDetectorOptions = DEFAULT_SILENCE_DETECTOR) {
  let speechMs = 0;
  let quietMs = 0;
  let noise: number | null = null;
  let last: number | null = null;
  let finished = false;
  return {
    sample(level: number, nowMs: number): boolean {
      if (finished) return false;
      const delta = last === null ? 0 : Math.min(250, Math.max(0, nowMs - last));
      last = nowMs;
      if (options.adaptToNoise) {
        const rate = noise === null || level < noise ? NOISE_FALL_PER_MS : NOISE_RISE_PER_MS;
        noise = noise === null ? level : noise + (level - noise) * Math.min(1, delta * rate);
      }
      const threshold =
        noise === null ? options.speechLevel : Math.max(options.speechLevel, noise * 2 + 0.02);
      if (level >= threshold) {
        speechMs += delta;
        quietMs = 0;
        return false;
      }
      if (speechMs < options.minSpeechMs) return false;
      quietMs += delta;
      const shortTurn = options.shortTurnMs !== undefined && speechMs < options.shortTurnMs;
      const needed = shortTurn ? (options.shortSilenceMs ?? options.silenceMs) : options.silenceMs;
      if (quietMs < needed) return false;
      finished = true;
      return true;
    },
    reset() {
      speechMs = 0;
      quietMs = 0;
      noise = null;
      last = null;
      finished = false;
    },
  };
}

let session: VoiceSessionState = VOICE_SESSION_OFF;
const listeners = new Set<() => void>();

/** How a microphone start ended: recording began, the recorder reported an error, or nothing began. */
export type VoiceStartResult = "started" | "failed" | "declined";

type MicrophoneOperation = { readonly controller: AbortController; readonly cancel: () => void };

let microphone: MicrophoneOperation | null = null;

function releaseMicrophone(operation: MicrophoneOperation): void {
  operation.controller.abort();
  if (microphone === operation) microphone = null;
}

/**
 * Starts the one microphone operation this conversation owns, registering how to stop it before
 * the start begins, for a first attempt and a retry alike. An attempt that ends without recording
 * releases its own hold at once, whether or not the recorder's phase changed, so a dictation
 * started afterwards is not ours. The promise resolves once that is settled.
 */
export function beginMicrophone(
  start: (signal: AbortSignal) => Promise<VoiceStartResult>,
  cancel: () => void,
): Promise<void> {
  // A closed conversation starts nothing.
  if (session.stage === "off") return Promise.resolve();
  // A retry replaces the operation before it.
  microphone?.controller.abort();
  const operation: MicrophoneOperation = { controller: new AbortController(), cancel };
  microphone = operation;
  return start(operation.controller.signal).then(
    (result) => {
      if (result !== "started") releaseMicrophone(operation);
    },
    () => releaseMicrophone(operation),
  );
}

/** Whether a microphone operation this conversation began is still unsettled. */
export function ownsMicrophone(): boolean {
  return microphone !== null;
}

/**
 * The operation ended on its own, or the conversation is closing without stopping a
 * recording: drop the cancellation but still tell a start that is waiting to give up.
 */
export function settleMicrophone(): void {
  if (microphone) releaseMicrophone(microphone);
}

export function dispatchVoiceSession(event: VoiceSessionEvent): void {
  const next = reduceVoiceSession(session, event);
  if (next === session) return;
  session = next;
  if (next.stage === "off") {
    const operation = microphone;
    microphone = null;
    operation?.controller.abort();
    operation?.cancel();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }
  for (const listener of listeners) listener();
}

let submissionCount = 0;

/** A name for one spoken question's send, so a late report from an abandoned send names nothing. */
export function newVoiceSubmission(): string {
  submissionCount += 1;
  return `voice-submission-${submissionCount}`;
}

export function getVoiceSession(): VoiceSessionState {
  return session;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function subscribeStageOpen(listener: () => void): () => void {
  const stopSession = subscribe(listener);
  const stopExit = subscribeVoiceExit(listener);
  return () => {
    stopSession();
    stopExit();
  };
}

/**
 * Whether voice chat still covers the conversation: while the stage is open, and through the exit
 * beat after it, so the page behind is not brought up to date in the middle of the ring's flight.
 * A boolean snapshot, so it re-renders only when voice chat opens or its exit ends.
 */
export function useVoiceStageOpen(): boolean {
  return useSyncExternalStore(
    subscribeStageOpen,
    () => getVoiceSession().stage !== "off" || getVoiceExit() !== null,
    () => false,
  );
}

export function useVoiceSession(): VoiceSessionState {
  return useSyncExternalStore(subscribe, getVoiceSession, () => VOICE_SESSION_OFF);
}
