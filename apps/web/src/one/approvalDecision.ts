import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import { useSyncExternalStore } from "react";

/**
 * The answer a person has just given a waiting approval, by whatever way they gave it: the card's
 * button or a keyboard chord. The card reads it to show the pressed button, and keeps it to name
 * the outcome while it leaves.
 */
const decisions = new Map<RuntimeRequestId, ProviderApprovalDecision>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Requests whose card a timeline is showing; the timeline ends their record, nobody else. */
const held = new Map<RuntimeRequestId, number>();

/** A timeline shows the card of `requestId`. Returns the call that ends the hold. */
export function holdApprovalDecision(requestId: RuntimeRequestId): () => void {
  held.set(requestId, (held.get(requestId) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (held.get(requestId) ?? 1) - 1;
    if (count <= 0) held.delete(requestId);
    else held.set(requestId, count);
  };
}

export function isApprovalDecisionHeld(requestId: RuntimeRequestId): boolean {
  return held.has(requestId);
}

export function noteApprovalDecision(
  requestId: RuntimeRequestId,
  decision: ProviderApprovalDecision,
): void {
  decisions.set(requestId, decision);
  emit();
}

export function peekApprovalDecision(
  requestId: RuntimeRequestId,
): ProviderApprovalDecision | undefined {
  return decisions.get(requestId);
}

export function clearApprovalDecision(requestId: RuntimeRequestId): void {
  if (decisions.delete(requestId)) emit();
}

/**
 * Drops the recorded answer of each request in `candidates` that `keep` rejects. A timeline passes
 * the requests it has shown, so it cannot drop an answer that belongs to another timeline.
 */
export function pruneApprovalDecisions(
  candidates: Iterable<RuntimeRequestId>,
  keep: (requestId: RuntimeRequestId) => boolean,
): void {
  let removed = false;
  for (const requestId of candidates) {
    if (!keep(requestId) && decisions.delete(requestId)) removed = true;
  }
  if (removed) emit();
}

const failed = (result: unknown): boolean =>
  typeof result === "object" &&
  result !== null &&
  (result as { _tag?: unknown })._tag === "Failure";

/**
 * Records the answer, sends it, and takes the record back when the send fails. A refused answer
 * comes back as a failure result, not a rejection, so both end the record: a card that stays
 * waiting must not read as pressed.
 */
export async function answerApproval(
  requestId: RuntimeRequestId,
  decision: ProviderApprovalDecision,
  respond: (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => Promise<unknown>,
): Promise<void> {
  noteApprovalDecision(requestId, decision);
  try {
    if (failed(await respond(requestId, decision))) clearApprovalDecision(requestId);
  } catch {
    clearApprovalDecision(requestId);
  }
}

export function useApprovalDecision(
  requestId: RuntimeRequestId,
): ProviderApprovalDecision | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => decisions.get(requestId),
  );
}
