import { describe, expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { mSource as m } from "gt-react";
import type { Thread } from "../types";
import { makeThreadFixture } from "../test-fixtures";
import {
  buildRootGroups,
  buildProjectActionItems,
  buildThreadActionItems,
  cachedThreadActionItems,
  itemTimestamp,
  withTimestampAt,
  resolveItemContent,
  filterCommandPaletteGroups,
  reduceCommandPaletteUiState,
  resolveAddProjectEntry,
  createCommandPaletteSearchState,
  reduceCommandPaletteSearchState,
  type CommandPaletteUiState,
} from "./CommandPalette.logic";

describe("reduceCommandPaletteUiState", () => {
  it("starts a new session when a shortcut replaces the active mode", () => {
    let state: CommandPaletteUiState = {
      open: false,
      mode: "command",
      openIntent: null,
      session: 0,
    };
    state = reduceCommandPaletteUiState(state, { _tag: "OpenNewThreadIn" });
    expect(state).toMatchObject({ open: true, openIntent: { kind: "new-thread-in" }, session: 1 });
    state = reduceCommandPaletteUiState(state, { _tag: "ToggleMode", mode: "files" });
    expect(state).toMatchObject({ mode: "files", openIntent: null, session: 2 });
    state = reduceCommandPaletteUiState(state, { _tag: "OpenAddProject" });
    expect(state).toMatchObject({
      mode: "command",
      openIntent: { kind: "add-project" },
      session: 3,
    });
  });
});

describe("resolveAddProjectEntry", () => {
  const local = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");

  it("asks for an environment when there is a choice or no connected default", () => {
    expect(
      resolveAddProjectEntry([{ environmentId: local }, { environmentId: remote }], local),
    ).toEqual({ kind: "choose-environment" });
    expect(resolveAddProjectEntry([{ environmentId: local }], null)).toEqual({
      kind: "choose-environment",
    });
  });
});

const LOCAL_ENVIRONMENT_ID = EnvironmentId.make("environment-local");
const PROJECT_ID = ProjectId.make("project-1");

function makeThread(overrides: Partial<Thread> = {}): Thread {
  return makeThreadFixture({
    id: ThreadId.make("thread-1"),
    environmentId: LOCAL_ENVIRONMENT_ID,
    projectId: PROJECT_ID,
    title: "Thread",
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    runtime: null,
    messages: [],
    proposedPlans: [],
    createdAt: "2026-03-01T00:00:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    deletedAt: null,
    updatedAt: "2026-03-01T00:00:00.000Z",
    latestRun: null,
    branch: null,
    worktreePath: null,
    ...overrides,
  });
}

describe("buildThreadActionItems", () => {
  it("shows a cached thread row's time as of each opening, not as of when the row was built", () => {
    const built = Date.parse("2026-03-20T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(built);
    try {
      const thread = makeThread({ updatedAt: new Date(built - 2 * 60_000).toISOString() });
      const deps = [[thread]];
      const open = () =>
        cachedThreadActionItems(deps, () =>
          buildThreadActionItems({
            threads: [thread],
            projectByKey: new Map([
              [`${thread.environmentId}:${thread.projectId}`, { title: "P" }],
            ]),
            icon: null,
            runThread: async (_thread) => undefined,
          }),
        );

      const first = open();
      expect(itemTimestamp(first[0]!)).toBe("2m ago");

      vi.setSystemTime(built + 60 * 60_000);
      const second = open();
      expect(second, "the expensive part is still cached").toBe(first);
      expect(itemTimestamp(second[0]!)).toBe("1h ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts what a caller renders for the title suffix on the item, apart from the description", () => {
    const [item] = buildThreadActionItems({
      threads: [makeThread()],
      projectByKey: new Map([[`${LOCAL_ENVIRONMENT_ID}:${PROJECT_ID}`, { title: "Project" }]]),
      icon: null,
      renderTitleSuffix: () => "harness mark",
      contextOf: (thread, { projectTitle }) => ({
        key: `${thread.environmentId}:${thread.projectId}`,
        label: projectTitle ?? "",
      }),
      runThread: async (_thread) => undefined,
    });

    expect(resolveItemContent(item!).titleSuffixContent).toBe("harness mark");
    expect(item?.description).toBe("Project");
    expect(item?.context).toEqual({
      key: `${LOCAL_ENVIRONMENT_ID}:${PROJECT_ID}`,
      label: "Project",
    });
  });

  it("builds the row elements of a thread only when its row asks for them, and only once", () => {
    const renderLeadingContent = vi.fn(() => "status");
    const renderDescription = vi.fn(() => "described");
    const items = buildThreadActionItems({
      threads: Array.from({ length: 50 }, (_, index) =>
        makeThread({ id: ThreadId.make(`thread-${index}`) }),
      ),
      projectByKey: new Map(),
      icon: null,
      renderLeadingContent,
      renderDescription,
      runThread: async (_thread) => undefined,
    });

    expect(items).toHaveLength(50);
    expect(renderLeadingContent).not.toHaveBeenCalled();
    expect(renderDescription).not.toHaveBeenCalled();

    const row = resolveItemContent(items[3]!);
    expect(resolveItemContent(items[3]!)).toBe(row);
    expect(row).toMatchObject({ titleLeadingContent: "status", description: "described" });
    expect(renderLeadingContent).toHaveBeenCalledTimes(1);
    expect(renderDescription).toHaveBeenCalledTimes(1);
  });

  it("orders groups by their best match, so a strong thread is not under a weak action", () => {
    const action = (value: string, title: string) => ({
      kind: "action" as const,
      value,
      searchTerms: [title],
      title,
      icon: null,
      run: async () => undefined,
    });
    const threadSearchItems = buildThreadActionItems({
      threads: [makeThread({ title: "Upgrade to pnpm 12" })],
      projectByKey: new Map(),
      icon: null,
      runThread: async () => undefined,
    });
    const labels = (query: string) =>
      filterCommandPaletteGroups({
        activeGroups: [
          { value: "actions", label: "Actions", items: [action("action:upload", "Upload file")] },
        ],
        query,
        isInSubmenu: false,
        projectSearchItems: [],
        threadSearchItems,
      }).map((group) => group.label);

    expect(labels("upgrade")).toEqual(["Threads"]);
    expect(labels("upl")).toEqual(["Actions"]);
    // A short query still finds a command by a keyword it equals.
    const prGroups = filterCommandPaletteGroups({
      activeGroups: [
        {
          value: "actions",
          label: "Actions",
          items: [
            {
              kind: "action",
              value: "action:open-prs",
              searchTerms: ["Open pull requests", "pr", "prs", "review"],
              title: "Open pull requests",
              icon: null,
              run: async () => undefined,
            },
            action("action:project", "Project settings"),
          ],
        },
      ],
      query: "pr",
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: [],
    });
    expect(prGroups.flatMap((group) => group.items.map((item) => item.value))).toEqual([
      "action:open-prs",
      "action:project",
    ]);
    expect(labels("up")).toEqual(["Actions", "Threads"]);
    expect(labels("pnpm up")).toEqual(["Threads"]);
  });

  it("labels a thread by its latest run, not only its last message", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-04T00:01:00.000Z"));
    try {
      const [item] = buildThreadActionItems({
        threads: [
          makeThread({
            latestUserMessageAt: "2026-03-01T00:00:00.000Z",
            latestRun: {
              runId: RunId.make("run-1"),
              status: "completed",
              requestedAt: "2026-03-01T00:00:00.000Z",
              startedAt: "2026-03-01T00:00:00.000Z",
              completedAt: "2026-03-04T00:00:00.000Z",
              assistantMessageId: null,
            },
          }),
        ],
        projectByKey: new Map(),
        icon: null,
        runThread: async () => undefined,
      });

      // One builds the label when the row shows (c1d4ec2bbd), so read it through itemTimestamp.
      expect(item && itemTimestamp(item)).toBe("1m ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("reuses a thread's search subject across builds", () => {
    const threads = [makeThread({ title: "Upgrade to pnpm 12" })];
    const build = () =>
      buildThreadActionItems({
        threads,
        projectByKey: new Map(),
        icon: null,
        runThread: async () => undefined,
      })[0]?.threadSearch;

    const subject = build();
    expect(subject?.title).toBe(threads[0]!.title);
    expect(build()).toBe(subject);
  });

  it("hides subagent threads and delegated tasks but keeps forks", () => {
    const parentId = ThreadId.make("parent");
    const delegatedId = ThreadId.make("delegated");
    const items = buildThreadActionItems({
      threads: [
        makeThread({ id: parentId, title: "Parent" }),
        makeThread({
          id: delegatedId,
          title: "Delegated task",
          delegatedFrom: {
            environmentId: LOCAL_ENVIRONMENT_ID,
            threadId: parentId,
            title: "Parent",
          },
        }),
        makeThread({
          id: ThreadId.make("subagent"),
          title: "Subagent",
          lineage: {
            rootThreadId: parentId,
            parentThreadId: parentId,
            relationshipToParent: "subagent",
          },
        }),
        makeThread({
          id: ThreadId.make("fork"),
          title: "Fork",
          lineage: {
            rootThreadId: parentId,
            parentThreadId: parentId,
            relationshipToParent: "fork",
          },
        }),
      ],
      projectByKey: new Map(),
      icon: null,
      runThread: async () => undefined,
    });

    expect(items.map((item) => item.value).toSorted()).toEqual([
      "thread:environment-local:fork",
      "thread:environment-local:parent",
    ]);
  });

  it("ranks word-start title matches above newer mid-word matches", () => {
    const items = buildThreadActionItems({
      threads: [
        makeThread({
          id: ThreadId.make("mid-word"),
          title: "Fix oauth redirect",
          updatedAt: "2026-03-20T00:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("word-start"),
          title: "Clean up auth tokens",
          updatedAt: "2026-03-02T00:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("branch-word-start"),
          title: "Refactor login",
          branch: "feature/auth-cleanup",
          updatedAt: "2026-03-01T00:00:00.000Z",
        }),
      ],
      projectByKey: new Map(),
      icon: null,
      runThread: async () => undefined,
    });

    const groups = filterCommandPaletteGroups({
      activeGroups: [],
      query: "auth",
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: items,
    });

    expect(groups[0]?.items.map((item) => item.value)).toEqual([
      "thread:environment-local:word-start",
      "thread:environment-local:branch-word-start",
      "thread:environment-local:mid-word",
    ]);
  });

  it("excludes orphan remote delegates and departed handoff copies even outside delegatedUnderParent", () => {
    const items = buildThreadActionItems({
      threads: [
        makeThread({ id: ThreadId.make("listed"), title: "Deploy fix" }),
        makeThread({
          id: ThreadId.make("orphan-delegate"),
          title: "Deploy fix",
          delegatedFrom: {
            environmentId: EnvironmentId.make("env-remote"),
            threadId: ThreadId.make("archived-parent"),
            title: "Deploy fix",
          },
        }),
        makeThread({
          id: ThreadId.make("departed-copy"),
          title: "Deploy fix",
          handoff: {
            handoffId: "h-1",
            state: "departed",
            environmentId: EnvironmentId.make("env-remote"),
            label: "Remote",
            threadId: ThreadId.make("continued"),
          },
        }),
      ],
      projectByKey: new Map(),
      icon: null,
      runThread: async () => undefined,
    });

    expect(items.map((item) => item.value)).toEqual(["thread:environment-local:listed"]);
  });

  it("strips home-directory prefixes from project search terms while preserving description", () => {
    const project = {
      id: PROJECT_ID,
      environmentId: LOCAL_ENVIRONMENT_ID,
      title: "Web App",
      displayName: "Web App",
      workspaceRoot: "/Users/theo/code/web-app",
      repositoryIdentity: null,
      defaultModelSelection: null,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      scripts: [],
    };
    const [item] = buildProjectActionItems({
      projects: [project],
      valuePrefix: "project",
      icon: () => null,
      runProject: async () => undefined,
    });

    expect(item?.description).toBe("/Users/theo/code/web-app");
    expect(item?.searchTerms).toContain("code/web-app");
    expect(item?.searchTerms.join(" ").toLowerCase()).not.toContain("theo");
    expect(item?.searchTerms.join(" ").toLowerCase()).not.toContain("users");
  });

  it("does not match scratch threads on the 'No project' placeholder title", () => {
    const scratchProjectId = ProjectId.make("scratch");
    const items = buildThreadActionItems({
      threads: [
        makeThread({
          id: ThreadId.make("scratch-1"),
          projectId: scratchProjectId,
          title: "Quick investigation",
        }),
      ],
      projectByKey: new Map([
        [`${LOCAL_ENVIRONMENT_ID}:${scratchProjectId}`, { title: "No project", isScratch: true }],
      ]),
      icon: null,
      runThread: async () => undefined,
    });

    const groups = filterCommandPaletteGroups({
      activeGroups: [],
      query: "project",
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: items,
    });

    expect(groups).toEqual([]);
  });
});

it.each(["#10839", "https://github.com/pingdotgg/t3code/pull/10839"])(
  "finds linked threads from PR query %s",
  (query) => {
    const items = buildThreadActionItems({
      threads: [
        makeThread({
          title: "Implementation",
          pullRequests: [
            {
              host: "github.com",
              repository: "pingdotgg/t3code",
              number: 10839,
              url: "https://github.com/pingdotgg/t3code/pull/10839",
              source: "manual",
              linkedAt: "2026-09-08T00:00:00Z",
              snapshot: null,
              stack: null,
            },
          ],
        }),
        makeThread({ id: ThreadId.make("unrelated"), title: "Other work" }),
      ],
      projectByKey: new Map(),
      icon: null,
      runThread: async () => undefined,
    });
    const groups = filterCommandPaletteGroups({
      activeGroups: [],
      query,
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: items,
    });
    expect(groups.flatMap((group) => group.items.map((item) => item.title))).toEqual([
      "Implementation",
    ]);
  },
);

describe("command palette search return", () => {
  const picker = { addonIcon: null, groups: [] };

  it("restores each parent query when backing out of nested pickers", () => {
    let state = createCommandPaletteSearchState(">new thread");
    state = reduceCommandPaletteSearchState(state, { type: "push", view: picker });
    expect(state.query).toBe("");
    state = reduceCommandPaletteSearchState(state, { type: "query", query: "remote project" });
    state = reduceCommandPaletteSearchState(state, {
      type: "push",
      view: { ...picker, initialQuery: "~/" },
    });
    expect(state.query).toBe("~/");

    state = reduceCommandPaletteSearchState(state, { type: "query", query: "" });
    state = reduceCommandPaletteSearchState(state, { type: "back" });
    expect(state.query).toBe("remote project");
    expect(state.views).toHaveLength(1);
    state = reduceCommandPaletteSearchState(state, { type: "back" });
    expect(state.query).toBe(">new thread");
    expect(state.views).toHaveLength(0);
  });
});

describe("buildRootGroups", () => {
  const action = (value: string, title: string, section?: "thread" | "view" | "git") => ({
    kind: "action" as const,
    value,
    searchTerms: [title],
    title,
    icon: null,
    ...(section ? { section } : {}),
    run: async () => undefined,
  });
  const recent = [action("thread:env:1", "Fix the build")];
  const actions = [
    action("action:usage", "Open usage"),
    action("command:diff.toggle", "Toggle diff panel", "view"),
    action("action:new-thread", "New thread in t3code"),
    action("command:composer.branch", "Switch branch", "git"),
  ];

  it("lists recent threads first, then actions under their headings in a fixed order", () => {
    const groups = buildRootGroups({ actionItems: actions, recentThreadItems: recent });

    expect(groups.map((group) => [group.label, group.items.map((item) => item.title)])).toEqual([
      ["Recent threads", ["Fix the build"]],
      ["Thread", ["New thread in t3code"]],
      ["View", ["Toggle diff panel"]],
      ["Git", ["Switch branch"]],
      ["Navigate", ["Open usage"]],
    ]);
  });

  it("names the place once beside Recent threads only when every recent row is in the same place by identity", () => {
    const row = (value: string, key: string, label: string) => ({
      ...action(value, value),
      context: { key, label },
    });
    const same = buildRootGroups({
      actionItems: [],
      recentThreadItems: [
        row("thread:env:1", "env\u0000p1\u0000main", "server · Local · main"),
        row("thread:env:2", "env\u0000p1\u0000main", "server · Local · main"),
      ],
    });
    expect(same[0]?.caption?.label).toBe("server · Local · main");

    const otherBranch = buildRootGroups({
      actionItems: [],
      recentThreadItems: [
        row("thread:env:1", "env\u0000p1\u0000main", "server · Local · main"),
        row("thread:env:2", "env\u0000p1\u0000other", "server · Local · other"),
      ],
    });
    expect(otherBranch[0]?.caption).toBeUndefined();

    // Two different projects that happen to have the same title are not one place.
    const sameLabelDifferentProject = buildRootGroups({
      actionItems: [],
      recentThreadItems: [
        row("thread:env:1", "env\u0000p1\u0000main", "server · Local · main"),
        row("thread:env:2", "env\u0000p2\u0000main", "server · Local · main"),
      ],
    });
    expect(sameLabelDifferentProject[0]?.caption).toBeUndefined();

    const single = buildRootGroups({
      actionItems: [],
      recentThreadItems: [row("thread:env:1", "env\u0000p1\u0000main", "server · Local · main")],
    });
    expect(single[0]?.caption).toBeUndefined();
  });

  it("labels a recent thread row with the time the list orders it by (its last open), not the thread's last update, as the row draws", () => {
    const now = Date.parse("2026-03-20T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);
    try {
      const opened = makeThread({
        id: ThreadId.make("opened"),
        updatedAt: new Date(now - 3 * 3_600_000).toISOString(),
        opens: { openedAt: now - 60_000, score: 1, picks: [] },
      });
      const idle = makeThread({
        id: ThreadId.make("idle"),
        updatedAt: new Date(now - 2 * 3_600_000).toISOString(),
      });
      const recentThreadItems = buildThreadActionItems({
        threads: [opened, idle],
        projectByKey: new Map([[`${opened.environmentId}:${opened.projectId}`, { title: "P" }]]),
        icon: null,
        runThread: async (_thread) => undefined,
      });

      const groups = buildRootGroups({ actionItems: [], recentThreadItems });

      expect(groups[0]?.items.map((item) => itemTimestamp(item))).toEqual(["1m ago", "2h ago"]);
      vi.setSystemTime(now + 60 * 60_000);
      expect(groups[0]?.items.map((item) => itemTimestamp(item))).toEqual(["1h ago", "3h ago"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("labels a message-search row with when the matching message was written, not when its thread last moved", () => {
    const now = Date.parse("2026-03-20T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);
    try {
      const thread = makeThread({ updatedAt: new Date(now).toISOString() });
      const [row] = buildThreadActionItems({
        threads: [thread],
        projectByKey: new Map([[`${thread.environmentId}:${thread.projectId}`, { title: "P" }]]),
        icon: null,
        runThread: async (_thread) => undefined,
      });
      expect(itemTimestamp(row!), "the thread moved just now").toBe("just now");

      const matched = withTimestampAt(row!, new Date(now - 7 * 24 * 3_600_000).toISOString(), m);

      expect(itemTimestamp(matched)).toBe("7d ago");
      vi.setSystemTime(now + 24 * 3_600_000);
      expect(itemTimestamp(matched)).toBe("8d ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps every action heading when the list is narrowed to actions with >", () => {
    const rootGroups = buildRootGroups({ actionItems: actions, recentThreadItems: recent });
    const labels = (query: string) =>
      filterCommandPaletteGroups({
        activeGroups: rootGroups,
        query,
        isInSubmenu: false,
        projectSearchItems: [],
        threadSearchItems: [],
      }).map((group) => group.label);

    expect(labels(">")).toEqual(["Thread", "View", "Git", "Navigate"]);
    expect(labels(">diff")).toEqual(["View"]);
  });
});

describe("cachedThreadActionItems", () => {
  const item = {
    kind: "action",
    value: "thread:a",
    searchTerms: [],
    title: "A",
    icon: null,
  } as const;

  it("builds again only when an input changed, treating equal arrays and maps as unchanged", () => {
    const build = vi.fn(() => [{ ...item, run: async () => undefined }]);
    const threads = [{ id: "a" }];
    const inputs = (locale: string) => [
      threads,
      [1, 2],
      new Map([["env", { label: "Local", kind: "local" }]]),
      locale,
    ];

    const first = cachedThreadActionItems(inputs("en"), build);
    expect(cachedThreadActionItems(inputs("en"), build)).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);

    cachedThreadActionItems(inputs("de"), build);
    expect(build).toHaveBeenCalledTimes(2);

    cachedThreadActionItems([[{ id: "a" }], [1, 2], new Map(), "de"], build);
    expect(build).toHaveBeenCalledTimes(3);
  });
});
