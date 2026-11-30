// @effect-diagnostics nodeBuiltinImport:off -- The scenario stages a local ACP executable.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { expect } from "e2e";

import { T3_HOME } from "../e2e.config.ts";
import { makeState, runPromise, test, WEB } from "./t3.ts";

const REPLY = "Tidied the math module.";
const ACP = `
import { createInterface } from "node:readline";

const sessionId = "zz-sync-worklog";
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\\n");
const update = (value) => send({ method: "session/update", params: { sessionId, update: value } });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (id === undefined) continue;
  if (method === "initialize") {
    send({ id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
  } else if (method === "session/new") {
    send({ id, result: { sessionId } });
  } else if (method === "session/prompt") {
    update({ sessionUpdate: "tool_call", toolCallId: "read", kind: "read", title: "Read", status: "pending", rawInput: { path: "src/math.ts" } });
    update({ sessionUpdate: "tool_call_update", toolCallId: "read", status: "completed", content: [{ type: "content", content: { type: "text", text: "export const sum = 1 + 1;" } }] });
    update({
      sessionUpdate: "tool_call", toolCallId: "edit", kind: "edit", title: "Edit src/math.ts", status: "completed",
      content: [{ type: "diff", path: "src/math.ts", oldText: "export const sum = 1 + 1;\\n", newText: "export const sum = 2;\\n", changes: [{ operation: "update", path: "src/math.ts" }] }],
    });
    update({ sessionUpdate: "tool_call", toolCallId: "run", kind: "execute", title: "Run tests", status: "pending", rawInput: { command: "npm test" } });
    update({ sessionUpdate: "tool_call_update", toolCallId: "run", status: "completed", content: [{ type: "content", content: { type: "text", text: "1 passed" } }] });
    update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: ${JSON.stringify(REPLY)} } });
    send({ id, result: { stopReason: "end_turn" } });
  } else {
    send({ id, error: { code: -32601, message: "Method not found" } });
  }
}
`;

test("zz sync: work rows open their details in light, dark and at 390 px", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("demo", { "src/math.ts": "export const sum = 1 + 1;\n" });
  const script = NodePath.join(project, "zz-acp.mjs");
  const settingsPath = NodePath.join(T3_HOME, "userdata/settings.json");
  const originalSettings = await NodeFSP.readFile(settingsPath, "utf8");
  const settings = JSON.parse(originalSettings);
  await NodeFSP.writeFile(script, ACP);
  settings.providerInstances["zz-agent"] = {
    driver: "acpRegistry",
    displayName: "Sync agent",
    enabled: true,
    config: { source: "local", commandPath: process.execPath, commandArgs: [script] },
  };
  try {
    await NodeFSP.writeFile(settingsPath, JSON.stringify(settings));
    const { cli } = makeState(T3_HOME);
    let threadId: string | undefined;
    for (let attempt = 0; attempt < 8 && threadId === undefined; attempt++) {
      const started = await runPromise(
        cli(
          ["thread", "start", project, "Tidy the math module", "--title", "Sync work rows", "--provider", "zz-agent", "--model", "default", "--wait", "--json"],
          [0, 1],
        ),
      );
      if (!started.stdout.includes("threadId")) continue;
      threadId = (JSON.parse(started.stdout) as { threadId: string }).threadId;
    }
    if (threadId === undefined) throw new Error("Could not start the turn.");

    await t3.open({ threadId });
    await screen.getByText(REPLY, { exact: true }).waitFor({ timeout: 60_000 });
    await screen.getByRole("button", "Worked for", { exact: false }).tap();
    await app.screenshot("rows-closed-light");
    const editRow = screen.getByRole("button", /math\.ts/).last();
    await editRow.tap();
    await app.screenshot("edit-open-light");
    await screen.getByRole("button", /npm test|Run tests/).first().tap();
    await screen.getByText("1 passed", { exact: false }).first().waitFor();
    await app.screenshot("command-open-light");
    const details = await browser.evaluate(() =>
      Array.from(document.querySelectorAll("[data-one-work-details]")).map((el) => ({
        kind: el.getAttribute("data-one-work-details"),
        left: Math.round(el.getBoundingClientRect().left),
        text: (el.textContent ?? "").slice(0, 80),
      })),
    );
    console.log("details", JSON.stringify(details));
    expect(details.length).toBeGreaterThan(0);
    await expect(screen.getByText("T3 Code", { exact: false })).toHaveCount(0);

    await browser.emulateMedia({ colorScheme: "dark" });
    await app.screenshot("rows-open-dark");
    await browser.setViewport({ width: 390, height: 844 });
    await app.screenshot("rows-open-390-dark");
    const overflow = await browser.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await NodeFSP.writeFile(settingsPath, originalSettings);
  }
});
