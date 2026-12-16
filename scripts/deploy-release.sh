#!/usr/bin/env bash
set -euo pipefail

: "${DEPLOY_HOST:?Missing DEPLOY_HOST}"
: "${DEPLOY_USER:?Missing DEPLOY_USER}"
: "${DEPLOY_PRIVATE_KEY:?Missing DEPLOY_PRIVATE_KEY}"
: "${DEPLOY_KNOWN_HOSTS:?Missing DEPLOY_KNOWN_HOSTS}"
: "${DEPLOY_ROOT:?Missing DEPLOY_ROOT repository variable}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
[[ "$DEPLOY_HOST" =~ ^[a-zA-Z0-9.-]+$ && "$DEPLOY_USER" =~ ^[a-zA-Z0-9_-]+$ ]]
[[ "$DEPLOY_PORT" =~ ^[0-9]+$ && "$DEPLOY_ROOT" =~ ^/[a-zA-Z0-9_./-]+$ ]]
[[ "$DEPLOY_ROOT" != *'..'* ]]
version=$(python3 -c 'import json; print(json.load(open("release/latest.json"))["version"])')
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
file="Aittcoway_${version}_x64-setup.exe"

ssh_dir=$(mktemp -d)
trap 'rm -rf "$ssh_dir"' EXIT
printf '%s\n' "$DEPLOY_PRIVATE_KEY" > "$ssh_dir/id"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$ssh_dir/known_hosts"
chmod 600 "$ssh_dir/id" "$ssh_dir/known_hosts"
ssh_args=(-i "$ssh_dir/id" -o BatchMode=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$ssh_dir/known_hosts")
remote="${DEPLOY_USER}@${DEPLOY_HOST}"
stage="${DEPLOY_ROOT}/.staging/${version}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
ssh "${ssh_args[@]}" -p "$DEPLOY_PORT" "$remote" "mkdir -p '$stage' '$DEPLOY_ROOT/releases'"
scp "${ssh_args[@]}" -P "$DEPLOY_PORT" "release/$file" "release/$file.sig" release/SHA256SUMS release/latest.json release/index.html "$remote:$stage/"
ssh "${ssh_args[@]}" -p "$DEPLOY_PORT" "$remote" bash -s -- "$DEPLOY_ROOT" "$stage" "$version" <<'REMOTE'
set -euo pipefail
root=$1
stage=$2
version=$3
exec 9>"$root/.publish.lock"
flock 9
cd "$stage"
sha256sum -c SHA256SUMS
destination="$root/releases/$version"
if [ -d "$destination" ]; then
  if ! cmp -s SHA256SUMS "$destination/SHA256SUMS"; then
    echo "::error::Version $version already exists with different checksums. Retry with the original artifact or bump the version." >&2
    exit 1
  fi
  cmp "Aittcoway_${version}_x64-setup.exe.sig" "$destination/Aittcoway_${version}_x64-setup.exe.sig"
  (cd "$destination" && sha256sum -c SHA256SUMS)
  rm "Aittcoway_${version}_x64-setup.exe" "Aittcoway_${version}_x64-setup.exe.sig" SHA256SUMS
else
  mkdir "$stage/package"
  mv "Aittcoway_${version}_x64-setup.exe" "Aittcoway_${version}_x64-setup.exe.sig" SHA256SUMS "$stage/package/"
  chmod 755 "$stage/package"
  chmod 644 "$stage/package/"*
  mv "$stage/package" "$destination"
fi
chmod 755 "$root" "$root/releases" "$destination"
chmod 644 "$destination/"*
python3 - "$root/latest.json" "$stage/latest.json" <<'PY'
import json, os, sys
current_path, incoming_path = sys.argv[1:]
incoming = json.load(open(incoming_path))
version = lambda value: tuple(int(part) for part in value.split('.'))
if os.path.exists(current_path):
    current = json.load(open(current_path))
    if version(incoming['version']) < version(current['version']):
        raise SystemExit('Refusing to replace latest with an older release')
os.chmod(incoming_path, 0o644)
os.replace(incoming_path, current_path)
os.chmod(os.path.join(os.path.dirname(incoming_path), "index.html"), 0o644)
os.replace(os.path.join(os.path.dirname(incoming_path), "index.html"), os.path.join(os.path.dirname(current_path), "index.html"))
PY
rmdir "$stage" 2>/dev/null || true
REMOTE
curl --fail --retry 3 --silent --show-error https://apiapi.work/aittcoway/latest.json -o published.json
python3 -c 'import json; a=json.load(open("release/latest.json")); b=json.load(open("published.json")); assert a == b, "Published manifest differs from release"'
