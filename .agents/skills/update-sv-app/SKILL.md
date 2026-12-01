---
name: update-sv-app
description: Build and install Dean's T3 Code (SV) Mac app, roll it back, or fix it when it will not start. Use for "update the app", "new desktop build", "install the new build", "update every machine", "roll back", or "T3 Code is broken". Dean may be running this from the claude CLI in Terminal because T3 Code is down.
---

# Update T3 Code (SV)

The script is `scripts/update-sv-app.sh`, run from the repo root. Dean's fork works on branch `seniorverse`.

## Update

1. `scripts/update-sv-app.sh --status`, and `git status --short`. Tell Dean if uncommitted changes would go into the build.
2. Only if Dean asked for it, pull or rebase first. Never push, and never commit unasked.
3. Run `scripts/update-sv-app.sh` in the background. It builds signed and notarized, about 15 minutes, and refuses uncommitted changes: commit them first, with Dean's ask, or run `--unsigned` for a local test he asked for. An unsigned build brings back the keychain prompt and never leaves this Mac.
4. The script quits and reopens the app. Inside T3 Code, that ends your session: before you start, tell Dean this will happen and that a Mac notification confirms the install. From Terminal it reports DONE or FAILED.
5. When it finishes, read the end of `~/Library/Caches/t3code-sv/update.log`, which says the build is ready to release. Ask Dean whether to release it to the team (Release to the team, step 3).

## Update every machine

When Dean asks to update T3 Code everywhere, on his network or on his other machines, run his personal script `t3-sv-update-all`. It is on his PATH and lives outside this repo.

1. `t3-sv-update-all --status` shows what each machine has installed.
2. `t3-sv-update-all` sends the newest build in `release/` to the other machines and installs it there. It refuses a build that is not signed and notarized. Run it in the background.
3. `t3-sv-update-all --build` runs the Update steps above on this machine first, then sends that build.

It restarts T3 Code on each machine, which ends the threads running there, so tell Dean before you start. The script holds the machine list. Never copy that list, a machine name or an address into this repo.

## Release to the team

The team downloads signed builds from the fork's GitHub releases, and the app updates itself from them. Only on Dean's ask:

1. Commit everything; `--signed` refuses a dirty tree.
2. Run `scripts/update-sv-app.sh` (builds and installs here) or `--signed` (builds only) in the background. It signs and notarizes, about 15 minutes, with the Apple ID in `.env.local` (`T3_SV_APPLE_ID`). macOS may ask Dean once to let `codesign` use the certificate's key.
3. Push the branch, then run `scripts/update-sv-app.sh --publish`. Publishing is public and outward-facing, so it needs Dean's go-ahead in that turn.
4. After `--signed`, run `scripts/update-sv-app.sh --no-build` to install that build here too.

## T3 Code is broken

Fix Dean's app first, and find the cause second.

1. `scripts/update-sv-app.sh --status`, then read the end of `~/Library/Caches/t3code-sv/update.log` if the last update failed.
2. If it broke right after an update, run `scripts/update-sv-app.sh --rollback` and ask Dean to confirm it opens.
3. Otherwise read the end of `~/.t3/userdata/logs/desktop-main.log` and the other files in that folder.
4. Fix the code on `seniorverse`, run `vp run check:changed` (the Windows native-probe test in `scripts/build-desktop-artifact.test.ts` already fails), then update as above. Ask before committing.

T3 Code (Beta) is the fallback app while this one is down. Both share one T3 home, so quit one before opening the other.

## Rules

- `~/.t3/userdata` is Dean's live data: read it and copy from it, but never edit, delete, or start a dev server on it. A broken database is Dean's decision.
- `vp` is not on PATH by default: `export PATH="$HOME/.cargo/bin:$HOME/.local/share/vite-plus/bin:$PATH"`.
- Never kill by pattern. The script quits the app by name through macOS.
