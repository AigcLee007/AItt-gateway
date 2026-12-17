#!/bin/bash
set -euo pipefail
mode=$1
archive=$2
destination=$3
parent_pid=$4
record=$5
if [ "$mode" = prepare ]; then
  parent=$(dirname "$destination")
  [ -w "$parent" ]
  staged=$(/usr/bin/mktemp -d "$parent/.aittcoway-update.XXXXXX")
  trap '/bin/rm -rf "$staged"' EXIT
  /usr/bin/tar -tzf "$archive" > "$staged/entries"
  while IFS= read -r entry; do
    case "$entry" in Aittcoway.app|Aittcoway.app/|Aittcoway.app/*) ;; *) exit 1 ;; esac
    case "/$entry/" in *"/../"*|*"/./"*) exit 1 ;; esac
  done < "$staged/entries"
  /usr/bin/tar -xzf "$archive" -C "$staged"
  plist="$staged/Aittcoway.app/Contents/Info.plist"
  [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")" = com.aittcoway.gateway ]
  [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")" = "$AW_VERSION" ]
  executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist")
  /usr/bin/lipo "$staged/Aittcoway.app/Contents/MacOS/$executable" -verify_arch "$AW_ARCH"
  printf '%s' "$staged" > "$record"
  trap - EXIT
elif [ "$mode" = replace ]; then
  staged=$(/bin/cat "$record")
  case "$staged" in "$(dirname "$destination")"/.aittcoway-update.*) ;; *) exit 1 ;; esac
  for ((i=0; i<120; i++)); do
    if ! /bin/kill -0 "$parent_pid" 2>/dev/null; then break; fi
    /bin/sleep 1
  done
  if /bin/kill -0 "$parent_pid" 2>/dev/null; then exit 1; fi
  /usr/bin/ditto "$destination" "$staged/previous.app"
  /bin/rm -rf "$destination"
  if ! /usr/bin/ditto "$staged/Aittcoway.app" "$destination"; then
    /usr/bin/ditto "$staged/previous.app" "$destination"
    /usr/bin/open "$destination"
    exit 1
  fi
  if ! /usr/bin/open "$destination"; then
    /bin/rm -rf "$destination"
    /usr/bin/ditto "$staged/previous.app" "$destination"
    /usr/bin/open "$destination"
    exit 1
  fi
  /bin/rm -rf "$staged" || true
  /bin/rm -f "$archive" "$record"
else
  exit 1
fi
