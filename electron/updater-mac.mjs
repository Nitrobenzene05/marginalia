import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { access, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const quote = value => "'" + String(value).replaceAll("'", "'\"'\"'") + "'";

export function preflight({ appPath, writable }) {
  if (appPath.startsWith('/Volumes/') || appPath.includes('/AppTranslocation/')) {
    return { ok: false, code: 'readonly-volume' };
  }
  return { ok: true, admin: writable === false };
}

export function buildSwapScript({ appPath, zipPath, pid, heartbeatPath, version, waitSeconds = 12, relaunch = true }) {
  if (!Number.isSafeInteger(pid) || pid < 1 || !Number.isSafeInteger(waitSeconds) || waitSeconds < 0) {
    throw new TypeError('Invalid updater PID or wait time');
  }
  return [
    '#!/bin/sh',
    'set -eu',
    'PATH=/usr/bin:/bin:/usr/sbin:/sbin',
    'export PATH',
    `app=${quote(appPath)}`,
    `new=${quote(appPath + '.new')}`,
    `backup=${quote(appPath + '.backup')}`,
    `zip=${quote(zipPath)}`,
    `heartbeat=${quote(heartbeatPath)}`,
    `version=${quote(version)}`,
    `remaining=${waitSeconds}`,
    'updates=${heartbeat%/*}',
    'uid=${1:-$(/usr/bin/id -u)}',
    'script_dir=${2:-}',
    String.raw`stage=''
extract=''
old_version=''
owns_new=0
moved_old=0
committed=0

as_user() {
  if [ "$(/usr/bin/id -u)" = "$uid" ]; then "$@"
  else /usr/bin/sudo -u "#$uid" -- "$@"
  fi
}

plist() {
  /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist"
}

report_rollback() {
  [ -n "$old_version" ] || return 0
  as_user /bin/sh -c '
    umask 077
    marker=$(/usr/bin/mktemp "$1/rollback.json.XXXXXX") || exit 1
    printf "{\"failedVersion\":\"%s\",\"restoredVersion\":\"%s\"}\n" "$2" "$3" > "$marker" &&
      /bin/mv -f "$marker" "$1/rollback.json"
  ' rollback "$updates" "$version" "$old_version"
}`,
    ...(relaunch ? [String.raw`
open_app() {
  if [ "$(/usr/bin/id -u)" = "$uid" ]; then /usr/bin/open -n "$app"
  else /bin/launchctl asuser "$uid" /usr/bin/sudo -u "#$uid" -- /usr/bin/open -n "$app"
  fi
}

stop_new_app() {
  # Match the target bundle's executable and the original GUI user's UID.
  pids=$(/bin/ps -axww -o uid=,pid=,command= | APP_EXEC="$app/Contents/MacOS/$executable" APP_UID="$uid" /usr/bin/awk '
    $1 == ENVIRON["APP_UID"] {
      cmd = $0; sub(/^[[:space:]]*[0-9]+[[:space:]]+[0-9]+[[:space:]]+/, "", cmd)
      exe = ENVIRON["APP_EXEC"]
      if (cmd == exe || index(cmd, exe " ") == 1) print $2
    }')
  [ -z "$pids" ] || kill -KILL $pids 2>/dev/null || :
  for pid in $pids; do
    retries=5
    while kill -0 "$pid" 2>/dev/null && [ "$retries" -gt 0 ]; do
      /bin/sleep 1
      retries=$((retries - 1))
    done
  done
}`] : []),
    String.raw`
cleanup() {
  result=$?
  trap - 0
  restored=0
  if [ "$committed" = 0 ] && [ "$moved_old" = 1 ]; then
    if [ ! -e "$app" ]; then
      /bin/mv "$backup" "$app" && restored=1
    elif /bin/mv "$app" "$stage/failed.app"; then
      if /bin/mv "$backup" "$app"; then restored=1
      else /bin/mv "$stage/failed.app" "$app" || result=1
      fi
    fi
  elif [ "$committed" = 0 ] && [ -d "$app" ]; then
    restored=1
  fi
  if [ "$restored" = 1 ]; then`,
    ...(relaunch ? ['    report_rollback || :', '    open_app || :'] : ['    report_rollback || :']),
    String.raw`  fi
  [ "$owns_new" = 0 ] || /bin/rm -rf "$new"
  # Preserve a staged failed bundle if an I/O error prevented either restore.
  if [ -n "$stage" ] && [ -d "$app" ]; then /bin/rm -rf "$stage"; fi
  [ -z "$extract" ] || as_user /bin/rm -rf "$extract"
  [ -z "$script_dir" ] || as_user /bin/rm -rf "$script_dir"
  exit "$result"
}
trap cleanup 0`,
    `while kill -0 ${pid} 2>/dev/null; do /bin/sleep 1; done`,
    String.raw`old_version=$(plist "$app" CFBundleShortVersionString)
case "$old_version" in ''|*[!0-9A-Za-z.+-]*) old_version=''; exit 1;; esac
if [ -e "$backup" ] || [ -L "$backup" ] || [ -e "$new" ] || [ -L "$new" ]; then exit 1; fi
as_user /bin/rm -f "$heartbeat"
stage=$(/usr/bin/mktemp -d "$new.XXXXXX")
if [ "$(/usr/bin/id -u)" = "$uid" ]; then
  /usr/bin/ditto -x -k "$zip" "$stage"
else
  # Keep ZIP extraction outside the privileged process and copy the bundle into a private staging directory.
  extract=$(as_user /usr/bin/mktemp -d /tmp/marginalia-extract.XXXXXX)
  as_user /usr/bin/ditto -x -k "$zip" "$extract"
  if [ ! -d "$extract/Marginalia.app" ] || [ -L "$extract/Marginalia.app" ]; then exit 1; fi
  /usr/bin/ditto --noacl "$extract/Marginalia.app" "$stage/Marginalia.app"
  /usr/sbin/chown -hR 0:0 "$stage/Marginalia.app"
fi
bundle="$stage/Marginalia.app"
if [ ! -d "$bundle" ] || [ -L "$bundle" ]; then exit 1; fi
[ "$(plist "$bundle" CFBundleShortVersionString)" = "$version" ]
executable=$(plist "$bundle" CFBundleExecutable)
case "$executable" in ''|*/*|.|..) exit 1;; esac
if [ ! -f "$bundle/Contents/MacOS/$executable" ] || [ ! -x "$bundle/Contents/MacOS/$executable" ]; then exit 1; fi
if ! /usr/bin/xattr -dr com.apple.quarantine "$bundle"; then
  attributes=$(/usr/bin/xattr -r "$bundle")
  if printf '%s\n' "$attributes" | /usr/bin/grep -Eq '(^|: )com\.apple\.quarantine$'; then exit 1; fi
fi
/bin/mv "$bundle" "$new"
owns_new=1
/bin/mv "$app" "$backup"
moved_old=1
if ! /bin/mv "$new" "$app"; then exit 1; fi
owns_new=0`,
    ...(relaunch ? [String.raw`
if ! open_app; then stop_new_app; exit 1; fi
while :; do
  boot_version=$(/usr/bin/plutil -extract version raw -o - "$heartbeat" 2>/dev/null) || boot_version=''
  if [ "$boot_version" = "$version" ]; then break; fi
  if [ "$remaining" -eq 0 ]; then stop_new_app; exit 1; fi
  /bin/sleep 1
  remaining=$((remaining - 1))
done
committed=1
/bin/rm -rf "$backup"`] : ['committed=1']),
    'as_user /bin/rm -f "$zip"',
    '',
  ].join('\n');
}

function updateError(code, message) {
  return Object.assign(new Error(message), { code });
}

async function hashFile(file, signal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

export function createMacUpdater({ appPath, updateDir, heartbeatPath, fetch, pid = process.pid }) {
  async function inspect() {
    const writable = await access(path.dirname(appPath), constants.W_OK | constants.X_OK).then(() => true, () => false);
    return preflight({ appPath, writable });
  }

  async function download({ asset, version, checksum, signal, onProgress, onVerify }) {
    const partial = path.join(updateDir, `${version}.download`);
    const ready = path.join(updateDir, `${version}.ready.zip`);
    const existingHash = await hashFile(ready, signal).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (existingHash === checksum) return { ready, checksum };
    if (existingHash) await rm(ready);
    await rm(partial, { force: true });

    const hash = createHash('sha256');
    let transferred = 0;
    try {
      const response = await fetch(asset.browser_download_url, { signal });
      if (!response.ok || !response.body) throw updateError('network', `ZIP download returned ${response.status}`);
      const total = asset.size || Number(response.headers.get('content-length')) || 0;
      const meter = new Transform({
        transform(chunk, _encoding, callback) {
          hash.update(chunk);
          transferred += chunk.length;
          onProgress({ transferred, total, percent: total ? (transferred / total) * 100 : 0 });
          callback(null, chunk);
        },
      });
      await pipeline(response.body, meter, createWriteStream(partial, { flags: 'wx', mode: 0o600 }), { signal });
      onVerify();
      signal.throwIfAborted();
      if (hash.digest('hex') !== checksum) throw updateError('checksum', 'SHA-256 does not match the published ZIP');
      await rename(partial, ready);
      return { ready, checksum };
    } finally {
      await rm(partial, { force: true });
    }
  }

  async function launch({ version, payload, relaunch, admin }) {
    const actualHash = await hashFile(payload.ready).catch(() => null);
    if (actualHash !== payload.checksum) {
      await rm(payload.ready, { force: true });
      throw updateError('checksum', 'The downloaded ZIP no longer matches its SHA-256');
    }
    const source = buildSwapScript({ appPath, zipPath: payload.ready, pid, heartbeatPath, version, relaunch });
    let helperDir;
    try {
      if (admin) {
        // Pass the generated script as a quoted argument so the authorized shell cannot
        // pick up a modified user-writable script after the permission prompt.
        const command = `/usr/bin/nohup /bin/sh -c ${quote(source)} marginalia-swap ${process.getuid()} </dev/null >/dev/null 2>&1 &`;
        await exec('/usr/bin/osascript', ['-e', 'on run argv', '-e',
          'do shell script (item 1 of argv) with administrator privileges', '-e', 'end run', command]);
      } else {
        helperDir = await mkdtemp(path.join(os.tmpdir(), 'marginalia-update-'));
        const script = path.join(helperDir, 'swap.sh');
        await writeFile(script, source, { mode: 0o700, flag: 'wx' });
        await new Promise((resolve, reject) => {
          const child = spawn('/bin/sh', [script, String(process.getuid()), helperDir], { detached: true, stdio: 'ignore' });
          child.once('error', reject);
          child.once('spawn', () => { child.unref(); resolve(); });
        });
      }
    } catch (error) {
      if (helperDir) await rm(helperDir, { recursive: true, force: true }).catch(() => {});
      if (admin || error.code === 'EACCES' || error.code === 'EPERM') {
        throw updateError('permission', error.stderr?.trim() || error.message);
      }
      throw error;
    }
  }

  return { inspect, download, launch, clearBackup: () => rm(`${appPath}.backup`, { recursive: true, force: true }) };
}
