# FAQ

## What do I pay for?

One is free. Use your existing Claude Code subscription or another [provider account](./install.md#providers). T3 Connect includes [three host machines](./remote-access.md#more-machines-with-t3-chat). A phone or browser controls a host and doesn't count toward this limit.

## Can I add a bunch of accounts for one provider?

One does not switch between a pile of accounts for you, because that risks provider TOS bans.

A separate work account is fine. Setup for two: [Codex](./providers-codex.md#use-multiple-accounts) · [Claude](./providers-claude.md#multiple-accounts-and-presets). For a bigger pool, manage them outside One with a self-hosted proxy like [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI). Theo, who makes T3 Code, shows a setup with 6 Claude subscriptions and 3 Codex subscriptions in [this video](https://www.youtube.com/watch?v=D8PikZ1KhUo) and explains the setup in [this guide](https://gist.github.com/t3dotgg/59a521d2ee8d70aaf90e280c175072af), which you can hand to your agent. It can still get an account banned. After you set up a hub, One can show its pooled limits under Usage. [Connect a hub](./usage.md#connect-a-cliproxyapi-hub)

## Can I use local models or an API key?

See [Claude routers](./providers-claude.md#openrouter-and-local-routers) and [text generation](./text-generation.md) for titles and summaries. Chat requires a configured agent.

## Where does my code go?

Your host runs the agent, which sends context to its provider. [T3 Connect](./remote-access.md) routes remote sessions through a Cloudflare tunnel when a direct route isn't available. Check [telemetry and mobile diagnostics](./telemetry.md) separately.

## Why is my provider missing?

Check the CLI and sign-in on the host. Set its [Command](./install.md#providers) if the server uses a different `PATH`. For connection failures check [environment diagnostics](./t3-connect-troubleshooting.md).

## Open source licenses

Open **Settings → About → Legal → Open source licenses → View licenses** or **Settings → About → Open source licenses** on mobile. One is an unofficial fork of T3 Code. The [MIT license](../../LICENSE) covers source code only. Public forks need [their own branding](../../TRADEMARK.md).
