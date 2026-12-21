import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "vite-plus/test";

import { devAppPattern } from "./dev-app-cleanup.ts";
import { makeDevelopmentEnvironmentScript } from "./electron-launcher.mjs";

import { isBundleRunning, retireLegacyLauncherBundles } from "./electron-launcher.mjs";

it("removes and unregisters a development bundle left under the old name, but not one that is running", () => {
  const runtimeDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "launcher-runtime-"));
  const oldDev = NodePath.join(runtimeDir, "T3 Code (Dev).app");
  const oldBeta = NodePath.join(runtimeDir, "T3 Code (Beta).app");
  const current = NodePath.join(runtimeDir, "One (Dev).app");
  for (const bundle of [oldDev, oldBeta, current]) NodeFS.mkdirSync(bundle);
  const unregistered = [];
  try {
    const retired = retireLegacyLauncherBundles(runtimeDir, {
      isRunning: (bundle) => bundle === oldBeta,
      unregister: (bundle) => unregistered.push(bundle),
      log: () => {},
    });
    assert.deepEqual(retired, [oldDev]);
    assert.deepEqual(unregistered, [oldDev]);
    assert.isFalse(NodeFS.existsSync(oldDev));
    assert.isTrue(NodeFS.existsSync(oldBeta), "a running bundle stays");
    assert.isTrue(NodeFS.existsSync(current), "the current bundle is never touched");
  } finally {
    NodeFS.rmSync(runtimeDir, { recursive: true, force: true });
  }
});

it("keeps a running legacy bundle whose name has parentheses, using the real process check", async () => {
  const runtimeDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "launcher-runtime-"));
  const oldDev = NodePath.join(runtimeDir, "T3 Code (Dev).app");
  const oldBeta = NodePath.join(runtimeDir, "T3 Code (Beta).app");
  for (const bundle of [oldDev, oldBeta]) NodeFS.mkdirSync(bundle);
  const running = NodeChildProcess.spawn(
    process.execPath,
    ["-e", "setTimeout(() => {}, 60000)", NodePath.join(oldDev, "Contents", "MacOS", "T3 Code")],
    { stdio: "ignore" },
  );
  try {
    await NodeEvents.once(running, "spawn");
    const retired = retireLegacyLauncherBundles(runtimeDir, {
      unregister: () => {},
      log: () => {},
    });
    assert.deepEqual(retired, [oldBeta]);
    assert.isTrue(NodeFS.existsSync(oldDev), "the running bundle stays");
    assert.isFalse(NodeFS.existsSync(oldBeta), "the idle bundle goes");
  } finally {
    running.kill();
    NodeFS.rmSync(runtimeDir, { recursive: true, force: true });
  }
});

it("treats a bundle as running when the process list cannot be read", () => {
  assert.isTrue(isBundleRunning("/x/T3 Code (Dev).app", () => null));
  assert.isFalse(isBundleRunning("/x/T3 Code (Dev).app", () => "/bin/zsh\n/usr/bin/ssh"));
  assert.isTrue(
    isBundleRunning("/x/T3 Code (Dev).app", () => "/x/T3 Code (Dev).app/Contents/MacOS/T3 Code"),
  );
});

it
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Native pgrep is unavailable on Windows.
  .skipIf(NodeOS.platform() === "win32")
  .each([
    "/tmp/t3-feature.one/apps/desktop",
    "/tmp/t3-feature.one [two](three)+?^${four}|back\\slash*/apps/desktop",
  ])("dev cleanup matches only the literal root argument: %s", async (desktopDir) => {
  const pattern = devAppPattern(desktopDir);
  const flag = `--t3code-dev-root=${desktopDir}`;
  const argvCases = [
    [flag],
    [flag, "main.cjs"],
    [flag.replace(".one", "Xone")],
    [`${flag}-two`],
    [`prefix${flag}`],
    [`--t3code-dev-root=/other${desktopDir}`],
  ];
  const children = [];
  try {
    for (const args of argvCases) {
      const child = NodeChildProcess.spawn(
        process.execPath,
        ["-e", "process.send('ready'); setInterval(() => {}, 1000)", "--", ...args],
        { stdio: ["ignore", "ignore", "inherit", "ipc"] },
      );
      children.push(child);
      await Promise.race([
        NodeEvents.once(child, "message"),
        NodeEvents.once(child, "exit").then(() => {
          throw new Error("Fixture exited before readiness");
        }),
      ]);
    }
    // Use the native ERE engine, but never execute the launcher's signal-producing command.
    const result = NodeChildProcess.spawnSync(
      "pgrep",
      ["-P", String(process.pid), "-f", "--", pattern],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const matches = result.stdout.trim().split(/\s+/).map(Number);
    assert.sameMembers(
      matches,
      children.slice(0, 2).map((child) => child.pid),
    );
  } finally {
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = NodeEvents.once(child, "exit");
        child.kill("SIGTERM");
        await exited;
      }),
    );
  }
});

it("dev environment script carries the desktop user data override into link cold starts", () => {
  const script = makeDevelopmentEnvironmentScript({
    VITE_DEV_SERVER_URL: "http://127.0.0.1:5733",
    T3CODE_DESKTOP_USER_DATA_DIR: "/tmp/side-by-side-profile",
  });
  assert.include(
    script,
    `if [ -z "\${T3CODE_DESKTOP_USER_DATA_DIR:-}" ]; then export T3CODE_DESKTOP_USER_DATA_DIR='/tmp/side-by-side-profile'; fi`,
  );
});
