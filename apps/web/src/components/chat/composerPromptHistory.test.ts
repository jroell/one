import { ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  buildComposerPromptHistoryEntries,
  recallableComposerPrompt,
  recallComposerMessage,
  stepComposerPromptHistory,
  type ComposerPromptHistoryPosition,
} from "./composerPromptHistory";

const entries = buildComposerPromptHistoryEntries([
  { id: "m1", role: "user", text: "first" },
  { id: "a1", role: "assistant", text: "reply" },
  { id: "m2", role: "user", text: "second" },
  { id: "m3", role: "user", text: "third" },
]);

function backward(position: ComposerPromptHistoryPosition | null, currentPrompt: string) {
  return stepComposerPromptHistory({ direction: "backward", entries, position, currentPrompt });
}

function forward(position: ComposerPromptHistoryPosition | null, currentPrompt: string) {
  return stepComposerPromptHistory({ direction: "forward", entries, position, currentPrompt });
}

describe("recallableComposerPrompt", () => {
  it("removes canonical references without restoring dangling chips", () => {
    const sent =
      "Look at [Terminal](t3-context://v1/terminal/term-1) please\n    indented  code\n![image](t3-context://v1/image/img-1)";
    expect(recallableComposerPrompt(sent)).toBe("Look at please\n    indented  code");
    expect(recallableComposerPrompt("![image](t3-context://v1/image/img-1)")).toBe("");
  });

  it("keeps the first line's indentation", () => {
    const code = '    if ready:\n        print("go")';
    expect(recallableComposerPrompt(code)).toBe(code);
    expect(recallableComposerPrompt(`Ultrathink:\n${code}`)).toBe(code);
    expect(recallableComposerPrompt(`![image](t3-context://v1/image/img-1)\n${code}`)).toBe(code);
  });

  it("strips only real trailing review comments", () => {
    const review = (note: string) =>
      `<review_comment sectionId="s" filePath="f.ts" startIndex="1" endIndex="1">${note}</review_comment>`;
    const prose = "Handle <review_comment> tags:";
    expect(recallableComposerPrompt(`${prose}\n\n${review("note")}`)).toBe(prose);
    const fenced = review("\n```diff\n+</review_comment>\n```\n");
    expect(recallableComposerPrompt(`Fix\n${review("a")}\n${fenced}`)).toBe("Fix");
    const bigDiff = review(`\n\`\`\`diff\n${"x".repeat(32_001)}\n\`\`\`\n`);
    expect(recallableComposerPrompt(`Fix\n${bigDiff}`)).toBe("Fix");
    const example = "Use <review_comment>example</review_comment>";
    expect(recallableComposerPrompt(example)).toBe(example);
  });

  it("strips appended context blocks back to the text the user wrote", () => {
    const terminal = (line: number) =>
      `<terminal_context>\n- shell line ${line}:\n  okay\n</terminal_context>`;
    const kept = `Why does this fail?\n${terminal(1)}\nIs it the shell?`;
    expect(recallableComposerPrompt(`${kept}\n\n${terminal(4)}`)).toBe(kept);
    expect(
      recallableComposerPrompt(`Explain @shell:4 now\n\n${terminal(4)}\n\n${terminal(7)}`),
    ).toBe("Explain now");
    for (const [sent, expected] of [
      ["version @shell:4.5", "version @shell:4.5"],
      ["请看@shell:4", "请看@shell:4"],
      ["see @shell:4px and @shell:4", "see @shell:4px and"],
      ["Check @shell:4.", "Check."],
    ]) {
      expect(recallableComposerPrompt(`${sent}\n\n${terminal(4)}`)).toBe(expected);
    }
    const inline = "Write <preview_annotation>\na\n</preview_annotation> or <preview_annotation>";
    expect(recallableComposerPrompt(`${inline}\nb\n</preview_annotation>`)).toBe(
      `${inline}\nb\n</preview_annotation>`,
    );
  });
});

describe("buildComposerPromptHistoryEntries", () => {
  it("skips messages sent by automations, agents, and One", () => {
    const typed = buildComposerPromptHistoryEntries([
      { id: "m1", role: "user", text: "typed" },
      { id: "m2", role: "user", text: "scheduled", scheduledTaskId: ScheduledTaskId.make("task") },
      {
        id: "scheduled-task-message:task:1:scheduled",
        role: "user",
        text: "[Triggered by schedule task: Daily]\n\nlegacy scheduled",
      },
      { id: "m3", role: "user", text: "from agent", createdBy: "agent", creationSource: "mcp" },
      { id: "m4", role: "user", text: "from server", createdBy: "agent", creationSource: "server" },
    ]);
    expect(typed.map((entry) => entry.id)).toEqual(["m1"]);
  });
});

describe("stepComposerPromptHistory", () => {
  it("walks back from the newest entry", () => {
    const first = backward(null, "");
    expect(first).toMatchObject({
      position: { entryId: "m3", recalled: "third" },
      prompt: "third",
    });
    expect(backward(first!.position, "third")?.prompt).toBe("second");
  });

  it("walks forward and empties the composer past the newest entry", () => {
    const newer = forward({ entryId: "m2", recalled: "second" }, "second");
    expect(newer?.prompt).toBe("third");
    expect(forward(newer!.position, "third")).toEqual({
      position: null,
      prompt: "",
      mentions: { threadContexts: [], environmentContexts: [] },
    });
  });

  it("treats an edited recall as a fresh draft", () => {
    const position: ComposerPromptHistoryPosition = { entryId: "m3", recalled: "third" };
    expect(backward(position, "third edited")).toBeNull();
    expect(forward(position, "third edited")).toBeNull();
    expect(backward(position, "")?.position).toEqual({ entryId: "m3", recalled: "third" });
  });
});

describe("recalling a sent message into the composer", () => {
  // The format an earlier build wrote between the tags, word for word.
  const shipped =
    'The person asked for a quiz. Ask three questions. Reply with only a fenced code block labelled quiz that holds JSON in this shape: {"questions":[{"question":"...","options":["...","...","..."],"correct":0,"explanation":"..."}]}. Give three options for each question, the index of the right one as correct, and a sentence of explanation.';
  const tagged = `Another round of three questions.\n\n<one-instructions>\n${shipped}\n</one-instructions>`;
  const typedTags =
    "Another round of three questions.\n\n<one-instructions>\nReply with only JSON.\n</one-instructions>";

  it("brings back the words a person sent, never the app's context that rode beside them", () => {
    const sent = {
      text: "Another round of three questions.",
      context: { version: 1 as const, records: [], agentContext: "Reply with only JSON." },
    };
    expect(recallComposerMessage(sent).prompt).toBe("Another round of three questions.");
    // Up arrow in an empty composer fills it from the same history.
    const [entry] = buildComposerPromptHistoryEntries([
      { id: "m1", role: "user", ...sent },
    ] as never);
    expect(entry?.prompt).toBe("Another round of three questions.");
  });

  it("cuts the instructions an earlier build wrote between the tags, and keeps tags a person typed with other words", () => {
    expect(recallComposerMessage({ text: tagged }).prompt).toBe(
      "Another round of three questions.",
    );
    expect(recallComposerMessage({ text: typedTags }).prompt).toBe(typedTags);
  });
});
