#!/bin/bash
# Fork-only: builds this checkout and installs it as T3 Code (SV).
#
#   scripts/update-sv-app.sh              build, then install
#   scripts/update-sv-app.sh --no-build   install the newest DMG in release/
#   scripts/update-sv-app.sh --rollback   swap back to the previous install
#   scripts/update-sv-app.sh --status     show what is installed
#   scripts/update-sv-app.sh --restart    quit and reopen the app
#
# Safe to run from inside T3 Code: the install runs detached, so it finishes after the app quits.
set -euo pipefail

APP_NAME="T3 Code (SV)"
DATA_DIR="t3code-sv"
LEGACY_NAME="T3 Code (Deno)"
LEGACY_DATA="t3code-deno"
BUNDLE_ID="io.seniorverse.t3code"
INSTALL_DIR="${T3_SV_INSTALL_DIR:-/Applications}"
APP_PATH="$INSTALL_DIR/$APP_NAME.app"
STATE_DIR="${T3_SV_STATE_DIR:-$HOME/Library/Caches/t3code-sv}"
STAGED="$STATE_DIR/staged.app"
PREVIOUS="$STATE_DIR/previous.app"
LOG="$STATE_DIR/update.log"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SELF="$REPO/scripts/update-sv-app.sh"

die() {
  echo "error: $*" >&2
  exit 1
}

bundle_id() {
  plutil -extract CFBundleIdentifier raw "$1/Contents/Info.plist" 2>/dev/null || true
}

app_version() {
  plutil -extract CFBundleShortVersionString raw "$1/Contents/Info.plist" 2>/dev/null || echo "?"
}

is_running() {
  # Not pgrep: pgrep -x does not find this app's name on macOS.
  [ -z "${T3_SV_INSTALL_DIR:-}" ] && ps -axo comm= | grep -xF "/Applications/$1.app/Contents/MacOS/$1" >/dev/null
}

show_status() {
  if [ -d "$APP_PATH" ]; then
    echo "installed: $APP_PATH, version $(app_version "$APP_PATH"), $(stat -f '%Sm' "$APP_PATH/Contents/Info.plist")"
  else
    echo "installed: none"
  fi
  if [ -d "$PREVIOUS" ]; then
    echo "rollback:  version $(app_version "$PREVIOUS"), $(stat -f '%Sm' "$PREVIOUS/Contents/Info.plist")"
  else
    echo "rollback:  none"
  fi
  if is_running "$APP_NAME"; then echo "running:   yes"; else echo "running:   no"; fi
  [ -f "$LOG" ] && echo "last log:  $LOG"
  return 0
}

build() {
  export PATH="$HOME/.cargo/bin:$HOME/.local/share/vite-plus/bin:$PATH"
  command -v vp >/dev/null || die "vp is not installed"
  cd "$REPO"
  [ -z "$(git status --porcelain)" ] || echo "note: building uncommitted changes too"
  echo "building $(git rev-parse --abbrev-ref HEAD) at $(git rev-parse --short HEAD), about 10 minutes..."
  vp i
  env -u GITHUB_REPOSITORY -u T3CODE_DESKTOP_UPDATE_REPOSITORY vp run dist:desktop:dmg:arm64
}

newest_dmg() {
  local dmg
  dmg="$(ls -t "$REPO"/release/*-arm64.dmg 2>/dev/null | head -1 || true)"
  [ -n "$dmg" ] || die "no DMG in release/; run without --no-build"
  echo "$dmg"
}

# Everything that can fail on a bad DMG happens here, before the app is closed.
stage_dmg() {
  local dmg="$1" mount
  mount="$(mktemp -d /tmp/t3-sv-dmg.XXXXXX)"
  hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$dmg" >/dev/null
  rm -rf "$STAGED"
  local copied=0
  ditto "$mount/$APP_NAME.app" "$STAGED" && copied=1
  hdiutil detach "$mount" >/dev/null || true
  rmdir "$mount" 2>/dev/null || true
  [ "$copied" = 1 ] || die "could not copy $APP_NAME.app out of $dmg"
  [ "$(bundle_id "$STAGED")" = "$BUNDLE_ID" ] || die "$dmg is not $APP_NAME"
}

notify() {
  osascript -e "display notification \"$1\" with title \"$APP_NAME\"" >/dev/null 2>&1 || true
}

quit_app() {
  local name="${1:-$APP_NAME}"
  is_running "$name" || return 0
  echo "quitting $name..."
  notify "${QUIT_REASON:-Restarting}. It reopens in about 15 seconds; open it yourself if it does not."
  osascript -e "quit app \"$name\"" >/dev/null 2>&1 || true
  local waited=0
  while is_running "$name"; do
    [ "$waited" -lt 60 ] || return 1
    sleep 1
    waited=$((waited + 1))
  done
}

# One open right after a quit can be lost while the old instance is still shutting down,
# so open until the app is seen running.
# Run from a T3 Code terminal, the shell carries ELECTRON_RUN_AS_NODE, and an app opened
# with it starts as plain Node and exits at once.
open_app() {
  local attempt
  for attempt in 1 2 3 4 5 6; do
    env -u ELECTRON_RUN_AS_NODE open "$APP_PATH" || true
    sleep 5
    if is_running "$APP_NAME"; then
      # A second open asks the running app to show its window in front.
      sleep 2
      env -u ELECTRON_RUN_AS_NODE open "$APP_PATH" || true
      return 0
    fi
    echo "$APP_NAME is not running after open, attempt $attempt"
  done
  echo "could not open $APP_NAME; open it by hand"
  return 0
}

# One-time move from the app's old name; delete once every Mac has run it.
retire_legacy_app() {
  if [ -d "$INSTALL_DIR/$LEGACY_NAME.app" ]; then
    if ! QUIT_REASON="Restarting as $APP_NAME" quit_app "$LEGACY_NAME"; then
      echo "FAILED: $LEGACY_NAME did not quit within 60 seconds; nothing changed"
      return 1
    fi
    rm -rf "$STATE_DIR/legacy.app"
    mv "$INSTALL_DIR/$LEGACY_NAME.app" "$STATE_DIR/legacy.app"
    echo "moved $LEGACY_NAME to $STATE_DIR/legacy.app"
  fi
  [ -z "${T3_SV_INSTALL_DIR:-}" ] || return 0
  local support="$HOME/Library/Application Support"
  if [ -d "$support/$LEGACY_DATA" ] && [ ! -e "$support/$DATA_DIR" ]; then
    mv "$support/$LEGACY_DATA" "$support/$DATA_DIR"
    echo "moved app data from $LEGACY_DATA to $DATA_DIR"
  fi
}

# Runs detached. Swaps the staged app in and restores the old one if the copy fails.
install_staged() {
  if ! QUIT_REASON="Restarting to install an update" quit_app; then
    echo "FAILED: $APP_NAME did not quit within 60 seconds; nothing changed"
    notify "Update not installed: the app did not quit. Quit it and run the update again."
    return 1
  fi
  retire_legacy_app || return 1
  sleep 1
  rm -rf "$PREVIOUS"
  [ ! -d "$APP_PATH" ] || mv "$APP_PATH" "$PREVIOUS"
  if ! mv "$STAGED" "$APP_PATH"; then
    [ ! -d "$PREVIOUS" ] || mv "$PREVIOUS" "$APP_PATH"
    echo "FAILED: could not install; kept the old app"
    [ -n "${T3_SV_INSTALL_DIR:-}" ] || open_app
    return 1
  fi
  echo "installed version $(app_version "$APP_PATH")"
  [ -z "${T3_SV_INSTALL_DIR:-}" ] || {
    echo "DONE"
    return 0
  }
  # Both apps share one T3 home, so only one may run at a time.
  if is_running "T3 Code (Beta)"; then
    echo "T3 Code (Beta) is running, so $APP_NAME was not opened"
  else
    open_app
  fi
  notify "Update installed, version $(app_version "$APP_PATH"). Open the app if it did not come back."
  echo "DONE"
}

restart_app() {
  if ! quit_app; then
    echo "FAILED: $APP_NAME did not quit within 60 seconds"
    return 1
  fi
  sleep 1
  open_app
  echo "DONE"
}

# Double fork: the work leaves the app's process tree, so quitting the app cannot stop it.
run_detached() {
  : >"$LOG"
  perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); exit 0 if fork; exec @ARGV' \
    /bin/bash "$SELF" "$1" >>"$LOG" 2>&1 </dev/null
  echo "working; if this terminal closes, the log is $LOG"
  until grep -qE '^(DONE|FAILED)' "$LOG"; do sleep 1; done
  cat "$LOG"
  ! grep -q '^FAILED' "$LOG"
}

mkdir -p "$STATE_DIR"

case "${1:-}" in
  "")
    build
    stage_dmg "$(newest_dmg)"
    run_detached --install-staged
    ;;
  --no-build)
    dmg="$(newest_dmg)"
    echo "using $dmg"
    stage_dmg "$dmg"
    run_detached --install-staged
    ;;
  --rollback)
    [ -d "$PREVIOUS" ] || die "no previous install to roll back to"
    rm -rf "$STAGED"
    mv "$PREVIOUS" "$STAGED"
    run_detached --install-staged
    ;;
  --status)
    show_status
    ;;
  --restart)
    run_detached --restart-detached
    ;;
  --restart-detached)
    trap '[ $? = 0 ] || echo "FAILED: restart stopped early; see the lines above"' EXIT
    restart_app
    ;;
  --install-staged)
    # The foreground waits for a DONE or FAILED line, so an unexpected exit must still print one.
    trap '[ $? = 0 ] || echo "FAILED: install stopped early; see the lines above"' EXIT
    install_staged
    ;;
  *)
    sed -n '2,9p' "$SELF" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
