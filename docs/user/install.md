# Install One

One runs coding agents on your computer (or server) and lets you control them from the desktop app, web app, or mobile app. Install One on the machine where your agents will run first.

One is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It has no published downloads, app store listings, or package manager packages yet, so you build it from [the One repository](https://github.com/jroell/one).

> **Upstream installers install T3 Code, not One.** The `t3.codes` install scripts, `npx t3`, Homebrew, winget, Scoop, AUR, Nix, the App Store, and Google Play all install upstream T3 Code. One and T3 Code can run side by side: an installed One app keeps its data in `~/.one`, T3 Code keeps its data in `~/.t3`.

## Requirements

- [Vite+](https://viteplus.dev/guide/) (`vp`), which installs the Node.js version the repository pins.
- [Rust](https://rustup.rs/) for the desktop app and its resource monitor.
- On macOS, Xcode Command Line Tools (`xcode-select --install`). Building the iOS app needs full Xcode.
- At least one installed, authenticated coding agent (provider) before starting a thread. You can launch One first and set up providers from the [Welcome page](#import-projects-and-conversations) or **Settings → Providers**.

## Run from source

```bash
git clone https://github.com/jroell/one.git
cd one
vp i
vp run dev
```

Open the pairing URL printed in the terminal. `vp run dev:desktop` opens the desktop shell instead, and `vp run dev --share` makes the server reachable from your other devices over Tailscale ([Remote access](./remote-access.md)).

## Desktop app

Build an installer from the repository. Installers are written to `release/` and are not signed:

| Platform              | Command                         |
| --------------------- | ------------------------------- |
| macOS (Apple Silicon) | `vp run dist:desktop:dmg:arm64` |
| macOS (Intel)         | `vp run dist:desktop:dmg:x64`   |
| Linux (AppImage)      | `vp run dist:desktop:linux`     |
| Windows (installer)   | `vp run dist:desktop:win`       |

An app you build opens normally on the Mac that built it. If you copy it to another Mac, macOS blocks it the first time because it is not signed: open **System Settings → Privacy & Security** and choose **Open Anyway**.

A desktop app you built yourself does not update itself. To update, pull the latest code and build again ([Updating One](./updating.md)).

### The `t3` command

The desktop app bundles the `t3` command and sets it up on first launch (manage anytime under **Settings → About → t3 command**). Use **Add to PATH** if needed, then open a new terminal.

| Task                          | Command                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| Start server and open web app | `t3` (or `t3 ./my-project`)                                             |
| Start server without browser  | `t3 serve`                                                              |
| Open a folder in the app      | `t3 app` (or `t3 app ../my-project`)                                    |
| Set up remote access          | `t3 up` ([Remote access](./remote-access.md))                           |
| Run in the background         | `t3 service install` ([Background service](./background-service.md))    |
| Reclaim database space        | `t3 doctor` ([Details](./background-service.md#reclaim-database-space)) |

Do not run `t3 update` on a One machine: it downloads upstream T3 Code. If `t3` reports a server is already running, connect with `t3 pair` or pass a separate `--base-dir`. Run `t3 --help` for all commands.

You can also drag folders from your file manager onto the desktop sidebar.

### Windows Subsystem for Linux

Select a WSL distro in **Settings → Sharing & access** to run agents and projects inside WSL (install provider CLIs inside that distro). One manages its own server runtime inside WSL automatically. With **WSL only** on, the `t3` command installs inside that distro, where it uses the same server and data as the app.

## Mobile app

The mobile app is built from `apps/mobile`; the store apps are upstream T3 Code. See [Build the mobile companion app](https://github.com/jroell/one#3-build-the-mobile-companion-app-android-and-ios) in the README. The mobile app connects to a server on another machine via [remote access](./remote-access.md).

If the mobile app crashes on launch, open **Settings → Diagnostics** on the next launch to copy recent startup crash reports.

## Remote machines over SSH

When you add a machine over SSH, One installs a matching `t3` server on it from upstream's releases, because One does not publish its own server downloads. That server is upstream T3 Code's build of the same version.

## Providers

In **Settings → Providers**, select the machine running your agents. Choose **Add provider** for another account. If the service can't find a working CLI, set **Command** to its absolute path on that machine.

| Provider           | Install and authenticate                                                                                                                | Guide                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**          | **Set up** on the Welcome page installs [Codex CLI](https://developers.openai.com/codex/cli) and signs in, or run `codex login`.        | [Codex](./providers-codex.md)             |
| **Claude**         | **Set up** on the Welcome page installs [Claude Code](https://claude.com/product/claude-code) and signs in, or run `claude auth login`. | [Claude](./providers-claude.md)           |
| **Grok Build**     | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                     | [Grok Build](./providers-grok.md)         |
| **Antigravity**    | **Set up** on the Welcome page installs Google's CLI (or the managed runtime) and signs in with Google.                                 | [Antigravity](./providers-antigravity.md) |
| **OpenCode**       | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                  | [OpenCode](./providers-opencode.md)       |
| **Kiro**           | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                | [Kiro](./providers-kiro.md)               |
| **Pi**             | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                               | [Pi](./providers-pi.md)                   |
| **Muse Code**      | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                           | [Muse Code](./providers-muse.md)          |
| **fx**             | Install [fx](https://fx.sh) and run `fx login`.                                                                                         | [fx](./providers-fx.md)                   |
| **GitHub Copilot** | Install the [Copilot CLI](./providers-copilot.md) (`npm install -g @github/copilot`), then sign in from the Welcome page or Settings.   | [GitHub Copilot](./providers-copilot.md)  |
| **ACP Registry**   | Add other agents in **Settings → Providers → Add provider → More agents**.                                                              | [ACP](./providers-acp.md)                 |

### Provider check timeouts

If a working CLI times out, set `T3CODE_CODEX_PROBE_TIMEOUT_MS=60000` on the server or in [`service.env`](./background-service.md#configure-the-service-environment) and restart. Replace `CODEX` with `CLAUDE`, `CURSOR` (Grok Build), `ANTIGRAVITY`, `KIRO`, `FX`, `PI`, `MUSE`, `OPENCODE`, `COPILOT` or `ACP_REGISTRY`.

## Import projects and conversations

Open **Settings → Projects → Import projects and their threads** on the right environment, or **Settings → About → Welcome page → Open**. Choose **Review all** for Claude Code, Codex and Pi sessions active in the last 30 days. Enable Pi under **Add more agents** first. For your home, Downloads or temp directory, add the folder as a project first.

Repeat for more than 100 conversations or 4 GiB per project. Import skips duplicates and inactive sessions older than 30 days. It also skips sessions over 4 GiB, 100,000 records or 32 MiB of retained history. Imported threads keep the first prompt and recent messages (200 total), omitting attachments and tool activity. For an old T3 database, see [V1 recovery](./updating.md#recover-v1-threads).
