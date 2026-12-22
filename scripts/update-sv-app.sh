#!/bin/bash
# Fork-only: builds this checkout and installs it as T3 Code (SV).
#
#   scripts/update-sv-app.sh                build signed and notarized, install, then print how to publish
#   scripts/update-sv-app.sh --unsigned     build unsigned and install, for a quick local test only
#   scripts/update-sv-app.sh --signed       build signed and notarized into release/, no install
#   scripts/update-sv-app.sh --publish      publish the newest signed build as a GitHub release
#   scripts/update-sv-app.sh --no-build     install the newest DMG in release/
#   scripts/update-sv-app.sh --rollback     swap back to the previous install
#   scripts/update-sv-app.sh --status       show what is installed
#   scripts/update-sv-app.sh --restart      quit and reopen the app
#   scripts/update-sv-app.sh --verify DMG   exit 0 only if the app in DMG is signed and notarized
#
# A signed build needs a clean tree, and T3_SV_APPLE_ID in the environment or in .env.local.
#
# Safe to run from inside T3 Code: the install runs detached, so it finishes after the app quits.
set -euo pipefail

APP_NAME="T3 Code (SV)"
DATA_DIR="t3code-sv"
LEGACY_NAME="T3 Code (Deno)"
LEGACY_DATA="t3code-deno"
BUNDLE_ID="io.seniorverse.t3code"
TEAM_ID="PR8TC238LJ"
RELEASE_REPO="deanseniorverse/t3code"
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
  echo "building unsigned $(git rev-parse --abbrev-ref HEAD) at $(git rev-parse --short HEAD), about 10 minutes..."
  vp i
  env -u GITHUB_REPOSITORY -u T3CODE_DESKTOP_UPDATE_REPOSITORY vp run dist:desktop:dmg:arm64
}

# Releases number patch*100+n on upstream's version, so they sort above every earlier release
# and stay plain semver, which the stable update channel requires.
release_version() {
  local base major minor patch floor last
  base="$(node -p "require('$REPO/apps/server/package.json').version")"
  IFS=. read -r major minor patch <<<"$base"
  floor=$((patch * 100))
  last="$(gh release list -R "$RELEASE_REPO" --limit 200 --json tagName --jq '.[].tagName' |
    sed -n "s/^v$major\.$minor\.\([0-9]*\)\$/\1/p" |
    awk -v f="$floor" '$1 > f && $1 < f + 100' | sort -n | tail -1)"
  echo "$major.$minor.$((${last:-$floor} + 1))"
}

# Notarizes with the App Store Connect API key in ~/.appstoreconnect where there is one, otherwise
# with the Apple ID in T3_SV_APPLE_ID and fastlane's app-specific password.
notarize_env() {
  local cfg="$HOME/.appstoreconnect/config.json" key
  if [ -z "${T3_SV_APPLE_ID:-}" ] && [ -f "$REPO/.env.local" ]; then
    T3_SV_APPLE_ID="$(sed -n 's/^T3_SV_APPLE_ID=//p' "$REPO/.env.local" | tail -1)"
  fi
  if [ -f "$cfg" ]; then
    key="$(node -p "require('$cfg').keyPath")"
    printf '%s\n' "APPLE_API_KEY=${key/#\~/$HOME}" \
      "APPLE_API_KEY_ID=$(node -p "require('$cfg').keyId")" \
      "APPLE_API_ISSUER=$(node -p "require('$cfg').issuerId")"
    return 0
  fi
  [ -n "${T3_SV_APPLE_ID:-}" ] && [ -n "${FASTLANE_APPLE_APPLICATION_SPECIFIC_PASSWORD:-}" ] ||
    die "no notarization login: add ~/.appstoreconnect, or set T3_SV_APPLE_ID (environment or .env.local) with FASTLANE_APPLE_APPLICATION_SPECIFIC_PASSWORD"
  printf '%s\n' "APPLE_ID=$T3_SV_APPLE_ID" \
    "APPLE_APP_SPECIFIC_PASSWORD=$FASTLANE_APPLE_APPLICATION_SPECIFIC_PASSWORD" \
    "APPLE_TEAM_ID=$TEAM_ID"
}

build_signed() {
  local version line notarize=()
  while IFS= read -r line; do notarize+=("$line"); done < <(notarize_env)
  [ "${#notarize[@]}" -gt 0 ] || exit 1
  security find-identity -v -p codesigning | grep -q "Developer ID Application: .*($TEAM_ID)" ||
    die "no Developer ID Application certificate for team $TEAM_ID in the keychain"
  cd "$REPO"
  [ -z "$(git status --porcelain)" ] || die "commit first: a signed build has only committed code (--unsigned builds a dirty tree)"
  version="$(release_version)"
  export PATH="$HOME/.cargo/bin:$HOME/.local/share/vite-plus/bin:$PATH"
  command -v vp >/dev/null || die "vp is not installed"
  echo "building signed $version from $(git rev-parse --short HEAD), about 15 minutes with notarization..."
  vp i
  env -u GITHUB_REPOSITORY \
    T3CODE_DESKTOP_SIGNED=true \
    T3CODE_DESKTOP_VERSION="$version" \
    T3CODE_DESKTOP_UPDATE_REPOSITORY="$RELEASE_REPO" \
    "${notarize[@]}" \
    vp run dist:desktop:dmg:arm64
  codesign --verify --deep --strict "$REPO/release/mac-arm64/$APP_NAME.app" 2>/dev/null ||
    echo "note: could not verify the app bundle under release/mac-arm64"
  BUILT_DMG="$REPO/release/T3-Code-$version-arm64.dmg"
  [ -f "$BUILT_DMG" ] || die "the build did not produce $BUILT_DMG"
  notarized_app "$BUILT_DMG" || die "the app in $BUILT_DMG is not signed and notarized"
  echo "built $BUILT_DMG"
}

# Printed by the detached install, so it reaches update.log even when the install quits the
# T3 Code session that started it.
publish_hint() {
  local version
  version="$(basename "$BUILT_DMG" | sed -n 's/^T3-Code-\(.*\)-arm64\.dmg$/\1/p')"
  printf '%s\n' \
    "Signed $version is ready to release to the team. It is not published." \
    "To release it: push $(git -C "$REPO" rev-parse --abbrev-ref HEAD), then run scripts/update-sv-app.sh --publish" \
    "To send it to your other Macs: t3-sv-update-all"
}

# electron-builder signs and notarizes the app, not the DMG around it.
notarized_app() {
  local mount ok=0
  mount="$(mktemp -d /tmp/t3-sv-dmg.XXXXXX)"
  hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$1" >/dev/null
  spctl -a -t exec "$mount/$APP_NAME.app" 2>/dev/null && xcrun stapler validate -q "$mount/$APP_NAME.app" && ok=1
  hdiutil detach "$mount" >/dev/null || true
  rmdir "$mount" 2>/dev/null || true
  [ "$ok" = 1 ]
}

publish_release() {
  local dmg version sha files=()
  dmg="$(newest_dmg)"
  version="$(basename "$dmg" | sed -n 's/^T3-Code-\(.*\)-arm64\.dmg$/\1/p')"
  [ -n "$version" ] || die "cannot read a version from $dmg"
  notarized_app "$dmg" || die "the app in $dmg is not signed and notarized; build it with --signed"
  grep -q "version: $version\$" "$REPO/release/latest-mac.yml" ||
    die "release/latest-mac.yml is not for $version"
  for f in "$dmg" "$dmg.blockmap" "${dmg%.dmg}.zip" "${dmg%.dmg}.zip.blockmap" "$REPO/release/latest-mac.yml"; do
    [ -f "$f" ] || die "missing $f"
    files+=("$f")
  done
  cd "$REPO"
  sha="$(git rev-parse HEAD)"
  git merge-base --is-ancestor "$sha" "origin/$(git rev-parse --abbrev-ref HEAD)" ||
    die "push $(git rev-parse --abbrev-ref HEAD) first, so the release points at a pushed commit"
  local branch min_macos notes
  branch="$(git rev-parse --abbrev-ref HEAD)"
  min_macos="$(unzip -p "${dmg%.dmg}.zip" "$APP_NAME.app/Contents/Info.plist" |
    plutil -extract LSMinimumSystemVersion raw -o - -)"
  notes="$(mktemp /tmp/t3-sv-notes.XXXXXX)"
  sed -e "s|{{VERSION}}|$version|g" -e "s|{{REPO}}|$RELEASE_REPO|g" -e "s|{{BRANCH}}|$branch|g" \
    -e "s|{{MIN_MACOS}}|$min_macos|g" -e "s|{{COMMIT}}|${sha:0:10}|g" \
    -e "s|{{DMG_URL}}|https://github.com/$RELEASE_REPO/releases/download/v$version/$(basename "$dmg")|g" \
    "$REPO/scripts/sv-release-notes.md" >"$notes"
  gh release create "v$version" -R "$RELEASE_REPO" --target "$sha" \
    --title "$APP_NAME $version" --notes-file "$notes" "${files[@]}"
  rm -f "$notes"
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
  if [ -n "${T3_SV_PUBLISH_HINT:-}" ]; then
    notify "Signed $(app_version "$APP_PATH") installed. It is not released to the team yet."
    echo "$T3_SV_PUBLISH_HINT"
  else
    notify "Update installed, version $(app_version "$APP_PATH"). Open the app if it did not come back."
  fi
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
    build_signed
    stage_dmg "$BUILT_DMG"
    T3_SV_PUBLISH_HINT="$(publish_hint)"
    export T3_SV_PUBLISH_HINT
    run_detached --install-staged
    ;;
  --unsigned)
    build
    stage_dmg "$(newest_dmg)"
    run_detached --install-staged
    echo "note: this unsigned build is for testing here only; t3-sv-update-all and --publish refuse it"
    ;;
  --verify)
    [ -f "${2:-}" ] || die "usage: --verify <dmg>"
    notarized_app "$2"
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
  --signed)
    build_signed
    ;;
  --publish)
    publish_release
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
    sed -n '2,15p' "$SELF" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
