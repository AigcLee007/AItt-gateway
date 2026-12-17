#!/bin/bash
set -euo pipefail
case "$AW_APP" in
  codex) app_name=Codex; bundle_id=com.openai.codex ;;
  claude-desktop) app_name=Claude; bundle_id=com.anthropic.claudefordesktop ;;
  *) exit 1 ;;
esac
destination="/Applications/$app_name.app"
if [ ! -d "$destination" ]; then destination="$HOME/Applications/$app_name.app"; fi
running() {
  /usr/bin/pgrep -f "^$destination/Contents/MacOS/" >/dev/null 2>&1
}
result() {
  local version="" is_running=false
  if [ -d "$destination" ]; then
    version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$destination/Contents/Info.plist")
    if running; then is_running=true; fi
  fi
  /bin/rm -f "$AW_RESULT"
  /usr/bin/plutil -create xml1 "$AW_RESULT"
  /usr/bin/plutil -insert version -string "$version" "$AW_RESULT"
  /usr/bin/plutil -insert running -bool "$is_running" "$AW_RESULT"
  /usr/bin/plutil -insert message -string "${1:-}" "$AW_RESULT"
  /usr/bin/plutil -convert json -o - "$AW_RESULT"
}
case "$AW_ACTION" in
  status) result ;;
  close)
    if running; then /usr/bin/osascript -e "tell application id \"$bundle_id\" to quit"; fi
    for ((i=0; i<40; i++)); do
      if ! running; then result; exit 0; fi
      /bin/sleep 0.25
    done
    echo 'client-running' >&2; exit 1
    ;;
  launch)
    /usr/bin/open "$destination"
    for ((i=0; i<60; i++)); do
      if running; then result; exit 0; fi
      /bin/sleep 0.25
    done
    echo 'launch-failed' >&2; exit 1
    ;;
  install)
    if running; then echo 'client-running' >&2; exit 1; fi
    work=$(/usr/bin/mktemp -d)
    mounted=false
    staged=""
    backup=""
    cleanup() {
      if "$mounted"; then /usr/bin/hdiutil detach "$work/mount" -quiet || true; fi
      if [ -n "$backup" ] && [ -d "$backup" ] && [ ! -d "$destination" ]; then /bin/mv "$backup" "$destination"; fi
      if [ -n "$staged" ] && [ -d "$staged" ]; then /bin/rm -rf "$staged"; fi
      /bin/rm -rf "$work"
    }
    trap cleanup EXIT
    /bin/mkdir -p "$work/mount"
    /usr/bin/hdiutil attach "$AW_FILE" -mountpoint "$work/mount" -readonly -nobrowse -quiet
    mounted=true
    source="$(/usr/bin/find "$work/mount" -maxdepth 1 -type d -name '*.app' -print -quit)"
    [ -d "$source" ]
    actual=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$source/Contents/Info.plist")
    [ "$actual" = "$bundle_id" ]
    executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$source/Contents/Info.plist")
    /usr/bin/lipo "$source/Contents/MacOS/$executable" -verify_arch "$AW_ARCH"
    /usr/bin/codesign --verify --deep --strict "$source"
    if [ ! -d "$(dirname "$destination")" ]; then /bin/mkdir -p "$(dirname "$destination")"; fi
    if [ ! -w "$(dirname "$destination")" ]; then
      destination="$HOME/Applications/$app_name.app"
      /bin/mkdir -p "$HOME/Applications"
      if running; then echo 'client-running' >&2; exit 1; fi
    fi
    staged=$(/usr/bin/mktemp -d "$(dirname "$destination")/.aittcoway-install.XXXXXX")
    incoming="$staged/$app_name.app"
    /usr/bin/ditto "$source" "$incoming"
    if [ -d "$destination" ]; then
      backup="$staged/previous.app"
      /usr/bin/ditto "$destination" "$backup"
      /bin/rm -rf "$destination"
    fi
    if ! /usr/bin/ditto "$incoming" "$destination"; then
      if [ -n "$backup" ] && [ -d "$backup" ]; then /usr/bin/ditto "$backup" "$destination"; fi
      exit 1
    fi
    result installed
    ;;
  *) exit 1 ;;
esac
