import type {
  EnvironmentThreadStatus,
  ThreadSyncPhase,
} from "@t3tools/client-runtime/state/threads";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "./i18n/messages";

/** True while the transcript on screen may lag the server: not live, whether or not a status shows. */
export function threadTranscriptMayLag(input: {
  readonly shellExists: boolean;
  readonly status: EnvironmentThreadStatus;
}): boolean {
  return input.shellExists && input.status !== "live" && input.status !== "deleted";
}

export function threadSyncLabel(
  phase: ThreadSyncPhase,
  resolve: MessageResolver = mSource,
): string {
  switch (phase) {
    case "loading":
      return resolve(msg("Loading messages..."));
    case "syncing":
      return resolve(msg("Syncing messages..."));
    case "failed":
      return resolve(msg("Could not sync messages"));
  }
}
