import { describe, expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { TerminalSummary } from "@t3tools/contracts/terminal";
import {
  applyTerminalMetadataStreamEvent,
  selectRunningSubprocessTerminalIds,
} from "@t3tools/client-runtime/state/terminal";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  attachedTerminalSessionAtom,
  retryTerminalSessionAttach,
  selectKnownTerminalSessions,
  terminalAttachFailed,
} from "./terminalSessions";

const attachCalls = vi.hoisted(() => [] as unknown[]);
// Like the real family, one attach atom per launch, so a refresh reaches the cached stream.
const attachStream = vi.hoisted(() => ({ evaluations: 0, atom: null as unknown, failed: false }));
const metadataAtom = await vi.hoisted(async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return Atom.make<AsyncResult.AsyncResult<ReadonlyArray<TerminalSummary>>>(
    AsyncResult.initial(true),
  );
});
vi.mock("./terminal", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    terminalEnvironment: {
      attach: (request: unknown) => {
        attachCalls.push(request);
        attachStream.atom ??= Atom.make(() => {
          attachStream.evaluations += 1;
          return attachStream.failed
            ? AsyncResult.failure(Cause.fail(new Error("attach failed")))
            : AsyncResult.initial(true);
        });
        return attachStream.atom;
      },
      metadata: () => metadataAtom,
    },
  };
});
vi.mock("./session", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const granted = Atom.make(AsyncResult.success({}));
  return {
    environmentSession: { sessionStateAtom: () => granted },
    sessionHasScope: () => true,
    useEnvironmentScope: () => true,
  };
});

const environmentA = EnvironmentId.make("environment-a");
const threadA = ThreadId.make("thread-a");
const threadB = ThreadId.make("thread-b");

function summary(
  threadId: string,
  terminalId: string,
  changes: Partial<TerminalSummary> = {},
): TerminalSummary {
  return {
    threadId,
    terminalId,
    cwd: "/repo",
    worktreePath: null,
    status: "running",
    pid: 123,
    exitCode: null,
    exitSignal: null,
    hasRunningSubprocess: true,
    label: "Terminal",
    updatedAt: "2026-09-04T00:00:00.000Z",
    ...changes,
  };
}

describe("selectKnownTerminalSessions", () => {
  it("changes only the affected group and preserves earlier snapshots", () => {
    const first = summary(threadA, "terminal-1");
    const second = summary(threadA, "terminal-2");
    const other = summary(threadB, "terminal-1");
    const metadata = [first, second, other];
    const beforeA = selectKnownTerminalSessions(metadata, environmentA, threadA);
    const beforeB = selectKnownTerminalSessions(metadata, environmentA, threadB);
    Object.freeze(beforeA);
    Object.freeze(beforeB);
    const exited = {
      ...second,
      status: "exited" as const,
      pid: null,
      exitCode: 0,
      hasRunningSubprocess: false,
      label: "Finished",
      updatedAt: "2026-09-04T00:00:01.000Z",
    };
    const next = [first, other, exited];
    const afterA = selectKnownTerminalSessions(next, environmentA, threadA);
    expect(selectKnownTerminalSessions(next, environmentA, threadB)).toBe(beforeB);
    expect(afterA).not.toBe(beforeA);
    expect(afterA[0]).toBe(beforeA[0]);
    expect(afterA[1]?.state).toMatchObject({
      status: "exited",
      hasRunningSubprocess: false,
      summary: { label: "Finished", pid: null, exitCode: 0 },
    });
    expect(selectRunningSubprocessTerminalIds(afterA)).toEqual(["terminal-1"]);
    expect(beforeA[1]?.state).toMatchObject({
      status: "running",
      hasRunningSubprocess: true,
      summary: { label: "Terminal", pid: 123 },
    });
    expect(selectKnownTerminalSessions(metadata, environmentA, threadA)).toBe(beforeA);

    const renamed = [first, exited, { ...other, label: "Renamed" }];
    expect(selectKnownTerminalSessions(renamed, environmentA, threadA)).toBe(afterA);
    expect(
      selectKnownTerminalSessions(renamed, environmentA, threadB)[0]?.state.summary?.label,
    ).toBe("Renamed");
    expect(selectKnownTerminalSessions([other], environmentA, threadA)).toEqual([]);
    expect(selectKnownTerminalSessions([other], environmentA, threadB)).toBe(beforeB);
  });
});

describe("retryTerminalSessionAttach", () => {
  it("re-runs the attach stream under a subscribed session, which refreshing the session atom does not", () => {
    const input = { threadId: threadA, terminalId: "terminal-retry", cwd: "/repo" };
    const atom = attachedTerminalSessionAtom(environmentA, input);
    const unsubscribe = appAtomRegistry.subscribe(atom, () => {});
    const attached = attachStream.evaluations;

    appAtomRegistry.refresh(atom);
    expect(attachStream.evaluations).toBe(attached);

    retryTerminalSessionAttach(environmentA, input);
    expect(attachStream.evaluations).toBeGreaterThan(attached);
    unsubscribe();
  });
});

describe("terminalAttachFailed", () => {
  it("is true only when the attachment result failed, not when the shell inside it did", () => {
    const input = { threadId: threadA, terminalId: "terminal-provenance", cwd: "/repo" };
    attachStream.failed = false;
    retryTerminalSessionAttach(environmentA, input);
    expect(terminalAttachFailed(environmentA, input)).toBe(false);
    attachStream.failed = true;
    retryTerminalSessionAttach(environmentA, input);
    expect(terminalAttachFailed(environmentA, input)).toBe(true);
    attachStream.failed = false;
  });
});

describe("attachedTerminalSessionAtom", () => {
  it("notifies only the terminal whose metadata changed", () => {
    const registry = AtomRegistry.make();
    try {
      const terminals = [threadA, threadB].flatMap((threadId) => [
        summary(threadId, "terminal-1", { hasRunningSubprocess: false }),
        summary(threadId, "terminal-2", { hasRunningSubprocess: false }),
      ]);
      let metadata: ReadonlyArray<TerminalSummary> = terminals;
      registry.set(metadataAtom, AsyncResult.success(metadata));
      const atomFor = (terminal: TerminalSummary) =>
        attachedTerminalSessionAtom(environmentA, {
          threadId: ThreadId.make(terminal.threadId),
          terminalId: terminal.terminalId,
          cwd: "/repo",
          cols: 80,
          rows: 24,
        });
      const notifications = terminals.map(() => 0);
      terminals.forEach((terminal, index) => {
        registry.subscribe(atomFor(terminal), () => notifications[index]!++, { immediate: true });
      });
      notifications.fill(0);

      const target = terminals[0]!;
      for (let step = 1; step <= 4; step += 1) {
        metadata = applyTerminalMetadataStreamEvent(metadata, {
          type: "upsert",
          terminal: {
            ...target,
            hasRunningSubprocess: step % 2 === 1,
            updatedAt: `2026-09-04T00:00:0${step}.000Z`,
          },
        });
        registry.set(metadataAtom, AsyncResult.success(metadata));
      }

      expect(notifications).toEqual([4, 0, 0, 0]);
      expect(registry.get(atomFor(target)).hasRunningSubprocess).toBe(false);
    } finally {
      registry.dispose();
    }
  });
});
