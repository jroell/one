import { describe, expect, it } from "vite-plus/test";
import {
  EnvironmentId,
  ProviderDriverKind,
  ThreadId,
  TurnItemId,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import {
  isJsonToolText,
  threadReadTarget,
  toolArgumentLanguage,
  toolCallLines,
  turnItemOutputImages,
  turnItemOutputText,
} from "./itemDetail.ts";

describe("isJsonToolText", () => {
  it.each([
    ['{"screenshot":{"mimeType":"image/png"}}', true],
    ['[{"threadId":"thread-1"}]', true],
    ['{\n\n  "status": "completed"\n}', true],
    ['{\n  "count": 1\n}\n\n{\n  "count": 2\n}', true],
    ['{"id":1}\n{"id":2}', true],
    ['{"id":1}\n{"id":-9007199254740993}', true],
    ["false", true],
    ["null", true],
    ["42", true],
    ['"completed"', true],
    ['{"partial":', false],
    ['{"count":1}\n\nFinished.', false],
    ['{"count":1}\nFinished.', false],
    ['{"id":1}\n{"id":', false],
    ["1\n2\n3", false],
    ["No output.", false],
    ["", false],
  ] as const)("classifies %j as JSON: %s", (text, expected) => {
    expect(isJsonToolText(text)).toBe(expected);
  });
});

it("highlights the code argument of OpenCode's execute tool", () => {
  const code = "const answer: number = 42;";
  const codeArgument = { key: "code", text: code, inlineJson: false };
  const tool = {
    toolName: "execute",
    nativeItemRef: {
      driver: ProviderDriverKind.make("opencode"),
      nativeId: "call-execute",
      strength: "strong" as const,
    },
  };
  expect(toolArgumentLanguage(codeArgument, tool)).toBe("typescript");
  expect(toolArgumentLanguage(codeArgument, { ...tool, nativeItemRef: null })).toBeNull();
  expect(toolArgumentLanguage({ ...codeArgument, key: "description" }, tool)).toBeNull();
});

it("highlights JSON scalars inline and keeps structured JSON in blocks", () => {
  const { args } = toolCallLines({
    args: {
      limit: 100,
      includeSubagents: true,
      dryRun: false,
      cursor: null,
      query: "100",
      label: "",
      options: { dryRun: false },
      paths: ["README.md"],
    },
  });
  expect(
    args?.map((arg) => [arg.key, arg.text, arg.inlineJson, toolArgumentLanguage(arg)]),
  ).toEqual([
    ["limit", "100", true, "json"],
    ["includeSubagents", "true", true, "json"],
    ["dryRun", "false", true, "json"],
    ["cursor", "null", true, "json"],
    ["query", "100", false, null],
    ["label", '""', false, null],
    ["options", '{"dryRun":false}', false, "json"],
    ["paths", '["README.md"]', false, "json"],
  ]);
});

function toolItem(output: unknown): OrchestrationV2TurnItem {
  return {
    id: TurnItemId.make("images"),
    threadId: ThreadId.make("thread"),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: "completed",
    title: null,
    startedAt: null,
    completedAt: null,
    updatedAt: DateTime.makeUnsafe("2026-10-01T00:00:00Z"),
    type: "dynamic_tool",
    toolName: "screenshots",
    input: {},
    output,
  };
}

it("uses a thread read's saved link and keeps unfinished calls in their requested environment", () => {
  const source = EnvironmentId.make("source");
  const remote = EnvironmentId.make("remote");
  const threadId = ThreadId.make("task(1)");
  const read = {
    ...toolItem(undefined),
    type: "dynamic_tool",
    toolName: "mcp__t3-code__t3_thread_read",
    input: { args: { threadId, environmentId: remote } },
  } as Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>;
  expect(threadReadTarget(read, source)).toEqual({
    ref: { threadId, environmentId: remote },
    title: null,
  });
  expect(
    threadReadTarget(
      {
        ...read,
        input: { threadId },
        output: {
          thread: {
            threadId,
            title: "Saved title",
            link: "[Saved title](<t3-thread://v2/remote/task(1)>)",
          },
        },
      },
      source,
    ),
  ).toEqual({ ref: { threadId, environmentId: remote }, title: "Saved title" });
});

describe("tool image output parsing", () => {
  it.each(["image-only", "summary", "json"] as const)(
    "keeps structured fields beside %s content",
    (shape) => {
      const content = [
        { type: "image", mimeType: "image/png" },
        ...(shape === "image-only"
          ? []
          : [{ type: "text", text: shape === "summary" ? "Sunny" : '{"temp":21}' }]),
      ];
      for (const structuredContent of [
        { temp: 21 },
        { type: "text", text: "Sunny", temp: 21 },
        { content: [{ type: "text", text: "Sunny" }], temp: 21 },
      ]) {
        const item = toolItem({ structuredContent, content });
        expect(turnItemOutputText(item)).toBe(JSON.stringify(structuredContent, null, 2));
        expect(turnItemOutputImages(item)).toHaveLength(1);
      }
      for (const structuredContent of [null, {}, [], "", undefined]) {
        expect(turnItemOutputText(toolItem({ structuredContent, content }))).toBe(
          shape === "image-only" ? null : shape === "summary" ? "Sunny" : '{\n  "temp": 21\n}',
        );
        expect(
          turnItemOutputText(
            toolItem({ structuredContent, content: [{ type: "text", text: "   " }] }),
          ),
        ).toBeNull();
      }
      const unrecognized = {
        structuredContent: null,
        content: [{ type: "audio", data: "abc" }],
      };
      expect(turnItemOutputText(toolItem(unrecognized))).toBe(
        JSON.stringify(unrecognized, null, 2),
      );
      expect(
        turnItemOutputText(
          toolItem({
            content: [{ type: "text", text: "File contents" }],
            structuredContent: { path: "read.ts", ready: true },
          }),
        ),
      ).toBe("File contents");
    },
  );
  it.each(["array", "content", "structured"] as const)(
    "keeps markers for images beyond the served positions in %s output",
    (shape) => {
      // Detail responses retain image metadata after the server strips image bytes.
      const image = { type: "image", mimeType: "image/png" };
      const blocks = Array.from({ length: 8 }, () => ({ ...image }));
      const wrap = (content: unknown[]) =>
        shape === "array"
          ? content
          : shape === "structured"
            ? { content, structuredContent: { temp: 21 } }
            : { content };
      const withinLimit = toolItem(wrap(blocks));
      expect(turnItemOutputText(withinLimit)).toBe(
        shape === "structured" ? '{\n  "temp": 21\n}' : null,
      );
      expect(turnItemOutputImages(withinLimit)).toHaveLength(8);

      const overflow = toolItem(
        wrap([
          ...blocks,
          { type: "text", text: "Two additional screenshots:" },
          { ...image, sizeBytes: 100 },
          { type: "image", source: { type: "base64", media_type: "image/jpeg" } },
        ]),
      );
      expect(turnItemOutputImages(overflow)).toHaveLength(8);
      expect(turnItemOutputText(overflow)).toBe(
        (shape === "structured" ? '{\n  "temp": 21\n}' : "Two additional screenshots:") +
          "\n[image]\n[image]",
      );
    },
  );
});

describe("tool text output formatting", () => {
  it("shows a Claude MCP result's JSON text once when the envelope includes metadata", () => {
    const payload = { projects: [{ id: "project-1", title: "Example" }], nextCursor: 20 };
    const output = {
      content: JSON.stringify(payload),
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "T3 Code", version: "0.1.14" } },
      structuredContent: payload,
    };
    expect(turnItemOutputText(toolItem(output))).toBe(JSON.stringify(payload, null, 2));
  });

  it.each([
    '{"id":1234567890123456789,"name":"x"}',
    '{"id":1}\n{"id":-9007199254740993}',
    '{"id":9.007199254740993e15}',
    '{"id":1e309}',
    '{"ratio":1e-400}',
    '{"price":123456789012345.6789}',
    '{"ratio":0.1234567890123456789}',
  ])("keeps %j as returned when parsing would change a number", (text) => {
    expect(turnItemOutputText(toolItem({ content: [{ type: "text", text }] }))).toBe(text);
  });

  it.each([
    '{"id":42,"note":"12345678901234567890"}',
    '{"price":1.50,"rate":25e-1}',
    '{"ratio":0.00e-400}',
  ])("still pretty-prints %j", (text) => {
    expect(turnItemOutputText(toolItem({ content: [{ type: "text", text }] }))).toBe(
      JSON.stringify(JSON.parse(text), null, 2),
    );
  });
});

describe("ACP tool call content output", () => {
  it("shows the text of ACP content entries, not their JSON", () => {
    // ACP agents report a tool's result as content entries; the adapter stores them when no rawOutput is sent.
    const output = [
      { type: "content", content: { type: "text", text: "Cloud config is up to date." } },
      { type: "content", content: { type: "text", text: "2 profiles loaded." } },
    ];
    expect(turnItemOutputText(toolItem(output))).toBe(
      "Cloud config is up to date.\n2 profiles loaded.",
    );
  });
});

describe("MCP app tool output", () => {
  it("shows the tool result, not the app wrapper", () => {
    const text = "Notice\nview\tcount\n/home\t42";
    const item = toolItem({
      t3McpApp: {
        attachmentId: "app-html",
        server: "repro",
        tool: "aggregate_rum_events",
        resourceUri: "ui://repro/dataviz",
      },
      result: { content: [{ type: "text", text }] },
    });
    expect(turnItemOutputText(item)).toBe(text);
  });

  it("reads a result with metadata and marks images it cannot preview", () => {
    const item = toolItem({
      t3McpApp: {
        attachmentId: "app-html",
        server: "repro",
        tool: "chart",
        resourceUri: "ui://repro/chart",
      },
      result: {
        content: [
          { type: "text", text: "chart" },
          { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
        ],
        _meta: { "ui/resourceUri": "ui://repro/chart" },
      },
    });
    expect(turnItemOutputText(item)).toBe("chart\n[image]");

    const bounded = toolItem({
      t3McpApp: {
        attachmentId: "app-html",
        server: "repro",
        tool: "chart",
        resourceUri: "ui://repro/chart",
      },
      result: [
        { type: "text", text: "chart" },
        { type: "image", mimeType: "image/png" },
      ],
    });
    expect(turnItemOutputText(bounded)).toBe("chart\n[image]");
  });
});

describe("file search output text", () => {
  function searchItem(
    results: Extract<OrchestrationV2TurnItem, { type: "file_search" }>["results"],
    status: OrchestrationV2TurnItem["status"] = "completed",
  ): OrchestrationV2TurnItem {
    const {
      toolName: _toolName,
      input: _input,
      output: _output,
      ...base
    } = toolItem(null) as Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>;
    return { ...base, type: "file_search", pattern: "needle", status, results };
  }

  it("prints matches under one heading per file", () => {
    expect(
      turnItemOutputText(
        searchItem([
          { fileName: "src/one.ts", line: 2, preview: "  const needle = 1;" },
          { fileName: "src/two.ts", line: 7, column: 3, preview: "needle()" },
          { fileName: "src/one.ts", line: 9, preview: "return needle;" },
        ]),
      ),
    ).toBe("src/one.ts\n2:   const needle = 1;\n9: return needle;\n\nsrc/two.ts\n7:3: needle()");
  });

  it("keeps a plain file list one path per line", () => {
    expect(turnItemOutputText(searchItem([{ fileName: "a.ts" }, { fileName: "b.ts" }]))).toBe(
      "a.ts\nb.ts",
    );
  });

  const ripgrepError =
    "rg: src/cycle: Too many levels of symbolic links (os error 62)\nrg: src/missing: No such file or directory (os error 2)";
  it.each([
    [JSON.stringify({ message: ripgrepError }), ripgrepError],
    [JSON.stringify({ message: "Timed out after 25s" }), "Timed out after 25s"],
    [ripgrepError, ripgrepError],
    ['{"message":"Search failed","code":"EACCES"}', '{"message":"Search failed","code":"EACCES"}'],
  ])("renders a failed search diagnostic as text", (preview, expected) => {
    expect(turnItemOutputText(searchItem([{ fileName: "src", preview }], "failed"))).toBe(expected);
  });

  it("keeps a numbered match from a failed search", () => {
    expect(
      turnItemOutputText(
        searchItem([{ fileName: "src/a.ts", line: 3, preview: "needle" }], "failed"),
      ),
    ).toBe("src/a.ts\n3: needle");
  });
});

describe("tool results wrapped in content blocks", () => {
  const literal = '{"type":"text","text":""}';

  it("unwraps a typed content block once, with real line breaks", () => {
    const wrapped = [
      { type: "content", content: { type: "text", text: '{\n  "name": "demo"\n}' } },
    ];
    expect(turnItemOutputText(toolItem(wrapped))).toBe('{\n  "name": "demo"\n}');
  });

  it("keeps literal JSON a real text block carries, and does not decode it a second time", () => {
    for (const payload of [literal, '{"type":"text","text":"hello"}']) {
      for (const output of [
        { type: "text", text: payload },
        [{ type: "content", content: { type: "text", text: payload } }],
      ]) {
        const text = turnItemOutputText(toolItem(output));
        expect(JSON.parse(text ?? "")).toEqual(JSON.parse(payload));
      }
    }
  });

  it("unwraps a content block that carries _meta", () => {
    const wrapped = [
      { type: "content", _meta: { source: "tool" }, content: { type: "text", text: "hello" } },
    ];
    expect(turnItemOutputText(toolItem(wrapped))).toBe("hello");
  });

  it("shows each block of a mixed array, with an unknown one as its own JSON", () => {
    const mixed = [
      { type: "content", content: { type: "text", text: "first" } },
      { type: "text", text: "second" },
      { kind: "other", value: 1 },
    ];
    expect(turnItemOutputText(toolItem(mixed))).toBe(
      `first\nsecond\n${JSON.stringify({ kind: "other", value: 1 }, null, 2)}`,
    );
  });

  it("keeps an array of unknown blocks as one JSON value", () => {
    const unknown = [{ kind: "a" }, { kind: "b" }];
    expect(turnItemOutputText(toolItem(unknown))).toBe(JSON.stringify(unknown, null, 2));
  });

  it("reads the text and uri of wrapped resources", () => {
    const text = turnItemOutputText(
      toolItem([
        {
          type: "content",
          content: { type: "resource", resource: { uri: "file:///a", text: "body" } },
        },
        { type: "content", _meta: {}, content: { type: "resource_link", uri: "file:///b" } },
      ]),
    );
    expect(text).toBe("body\nfile:///b");
  });

  it("previews an image inside a wrapper, with or without _meta, instead of printing [image]", () => {
    const image = { type: "image", mimeType: "image/png", data: "AAAA" };
    for (const wrapper of [
      { type: "content", content: image },
      { type: "content", _meta: { n: 1 }, content: image },
    ]) {
      const item = toolItem([wrapper, { type: "text", text: "caption" }]);
      expect(turnItemOutputImages(item)).toHaveLength(1);
      expect(turnItemOutputText(item)).toBe("caption");
    }
  });

  it("keeps structured output beside a wrapped image and wrapped caption", () => {
    const image = { type: "image", mimeType: "image/png", data: "AAAA" };
    const item = toolItem({
      content: [
        { type: "content", content: image },
        { type: "content", content: { type: "text", text: "Caption" } },
      ],
      structuredContent: { accounted: 21 },
    });
    expect(turnItemOutputText(item)).toBe(JSON.stringify({ accounted: 21 }, null, 2));
    expect(turnItemOutputImages(item)).toHaveLength(1);
    const bare = toolItem({
      content: [image, { type: "text", text: "Caption" }],
      structuredContent: { accounted: 21 },
    });
    expect(turnItemOutputText(item)).toBe(turnItemOutputText(bare));
  });

  it("reports no text for a result that really is empty", () => {
    expect(turnItemOutputText(toolItem({ type: "text", text: "" }))).toBeNull();
    expect(
      turnItemOutputText(toolItem([{ type: "content", content: { type: "text", text: "" } }])),
    ).toBeNull();
  });
});
