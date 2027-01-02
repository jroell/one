# Updating One

One is built from [the One repository](https://github.com/jroell/one), so updating One means pulling the latest code and building again. The repository takes in upstream T3 Code improvements and fixes every day, so pulling also brings those.

Clients and servers can run on different machines and must share a compatible orchestration protocol. Update every machine you connect to from the same code.

## Update One

From your clone of the repository:

```bash
git pull
vp i
```

Then restart what you run:

| What you run                         | Next step                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| `vp run dev` or `vp run dev:desktop` | Stop it and start it again.                                                              |
| A desktop app you built              | Build the installer again ([Install One](./install.md#desktop-app)) and replace the app. |
| The `t3` background service          | Reinstall the desktop app, then run `t3 service restart`.                                |
| The mobile app                       | Build it again from `apps/mobile` ([Install One](./install.md#mobile-app)).              |

A desktop app you built does not update itself, and the mobile app has no over-the-air updates.

## What not to use on a One machine

These install upstream T3 Code in place of One:

- `t3 update`, and **Update server** for a machine that runs the `t3` background service.
- The `t3.codes` install scripts and `npx t3`.
- Homebrew, winget, Scoop, AUR, Nix, the App Store, and Google Play.

Machines you added over SSH already run upstream's `t3` server ([Install One](./install.md#remote-machines-over-ssh)), so updating those from **Settings → Environments** is fine.

## Update providers

Open **Settings → Providers** and click **Update** on a provider or **Update all** across connected environments. Running chats keep using their current CLI until they end; new sessions and model catalogs refresh automatically. (Provider update checks in **Settings → Maintenance** must be enabled to fetch model catalog updates.)

Turn on **Automatically update provider CLIs** (**Automatic updates** on mobile) in **Settings → Providers → Advanced** to install compatible updates per environment when no agent is working or waiting for your approval. A new release is installed once it has been out for a day, and a failed update is retried once a day later (requires provider update checks).

## Continue threads after restarts

**Settings → Maintenance → Continue threads after restarts** is enabled by default. After an update, crash, or reboot (once One starts again), supported active threads automatically resume, and threads waiting on subagents or monitors are woken and notified that background work stopped.

- Threads waiting for your approval/answer/secret—or archived, snoozed, or settled—are not auto-resumed. A settled captain is, because it keeps working.
- After 3 consecutive crash recoveries of an unfinished turn, the thread waits for your next message.
- Coming from T3 Code V1? Read [Recover V1 threads](#recover-v1-threads).

## Troubleshooting

- **Version mismatch**: Update whichever side (app or server) the connection notice names, from the same code.
- **Failed update**: Run `vp i` again, confirm you rebuilt on the host machine (not just the client), and check that only one server owns the One home directory (`~/.one` for an installed app).
- **Update refused: run the command from the refusal on the server machine**: With a large database, or after an earlier database upgrade timed out, the server refuses an update from the app and keeps running. Stop the background service, copy the database file the message names (with any `-wal` and `-shm` files beside it), then run the command from the message in a terminal outside One, since stopping the service closes One's terminals. It has no time limit but makes no backup, and the server is down until the upgrade ends. Follow "Upgrading database (N of M)" in `userdata/logs/boot-service.log` in that One home.
- **Desktop won't start**: If the recovery window reports an incompatible migration history, a newer build already wrote to the database: build that commit or a later one again. Otherwise use **Copy details** in the recovery window for a bug report, then rebuild from the last commit that worked (`git checkout <commit>`, `vp i`, build again).

### Update refused: old service launcher

Updating from the app replaces the server, but the background service's launcher keeps running until the service restarts. A launcher from before December 17, 2026 can damage the database if an update rolls back, so One refuses the update and leaves everything running.

- If the message gives a `t3 service restart` command, run it on the server machine, wait for the server to reconnect, then update again.
- Otherwise, rebuild and reinstall One on that machine from this repo, as in [Update One](#update-one), then run `t3 service restart`.

## Recover V1 threads

First launch copies `state.sqlite` to `statev2.sqlite`. Later changes don't sync. Messages carry over, live sessions and checkpoints don't. Repeat key constraints on the next turn.

One does not have a whole-thread export command. Before a major server update, stop the server and back up your `userdata` directory (`~/.t3/userdata` by default, or `<base-dir>/userdata`).

If a migrated transcript is missing, inspect your backup read-only without pointing a server at it:

```sh
sqlite3 -readonly /path/to/recovery-copy/state.sqlite
```

```sql
-- List legacy threads
.headers on
.mode tabs
SELECT thread_id, title, updated_at
FROM projection_threads
ORDER BY updated_at DESC;

-- Print one transcript
SELECT role, text, created_at
FROM projection_thread_messages
WHERE thread_id = '<thread-id>'
  AND role IN ('user', 'assistant')
ORDER BY created_at, message_id;
```
