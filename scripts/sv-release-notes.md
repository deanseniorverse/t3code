T3 Code (SV) {{VERSION}}: a fork of [T3 Code](https://github.com/pingdotgg/t3code) with extra features listed in [FORK.md](https://github.com/{{REPO}}/blob/{{BRANCH}}/FORK.md). Signed and notarized, so macOS opens it without a warning.

## Requirements

- A Mac with Apple Silicon (M1 or later). There is no Intel build.
- macOS {{MIN_MACOS}} or later.

## Install by hand

1. Download [`T3-Code-{{VERSION}}-arm64.dmg`]({{DMG_URL}}).
2. Open it and drag **T3 Code (SV)** into **Applications**.
3. Open **T3 Code (SV)** from Applications.

After that the app updates itself from this repository's releases. To check for an update, open Settings → General.

## Install with an agent

Agents: run these steps in order, one command at a time, without `sudo`. Stop and report the error if any step fails.

1. Check the Mac: `uname -m` prints `arm64`, and `sw_vers -productVersion` is {{MIN_MACOS}} or later.
2. If T3 Code (SV) is already installed (`/Applications/T3 Code (SV).app` exists), stop: it updates itself from Settings → General, so it needs no reinstall.
3. Download the disk image:
   `curl -fL -o "$TMPDIR/T3-Code-SV.dmg" "{{DMG_URL}}"`
4. Mount it:
   `hdiutil attach -nobrowse -readonly -mountpoint "$TMPDIR/t3-code-sv" "$TMPDIR/T3-Code-SV.dmg"`
5. Confirm it is the signed, notarized app. The command prints `accepted` and `source=Notarized Developer ID`:
   `spctl -a -vv -t exec "$TMPDIR/t3-code-sv/T3 Code (SV).app"`
6. Copy it into Applications:
   `ditto "$TMPDIR/t3-code-sv/T3 Code (SV).app" "/Applications/T3 Code (SV).app"`
7. Unmount the image and delete the download:
   `hdiutil detach "$TMPDIR/t3-code-sv"`, then `rm "$TMPDIR/T3-Code-SV.dmg"`
8. Tell the person to quit the official T3 Code app if it is open, then open the new one:
   `open "/Applications/T3 Code (SV).app"`

## Good to know

- **One T3 Code at a time.** T3 Code (SV) and the official T3 Code share the same data in `~/.t3`, so quit one before opening the other. Your threads and projects appear in both.
- **Keychain prompt.** If macOS asks whether T3 Code (SV) may access "t3code Safe Storage", click **Always Allow**. This happens only on a Mac that ran an unsigned earlier build. If the prompt keeps returning: open Keychain Access, find "t3code Safe Storage", go to Access Control, remove T3 Code (SV), add `/Applications/T3 Code (SV).app` again, and save.
- **Do not sign out to make a prompt go away.** Signing out clears the app's saved machines and sign-ins.

Built from `{{BRANCH}}` at {{COMMIT}}.
