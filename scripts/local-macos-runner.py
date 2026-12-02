#!/usr/bin/env python3
"""One-job local Mac runner; registration token stays in memory across a UID-checked socket."""
import argparse
import ctypes
import json
import os
from pathlib import Path
import pwd
import re
import shlex
import shutil
import signal
import socket
import stat
import subprocess
import sys

SOCKET_DIR = Path('/Users/Shared/tuzi-runner-control-20261202')
SOCKET_PATH = SOCKET_DIR / 'register.sock'
REPOSITORY = 'AiW520/tuzi-switch'
REF = 'refs/heads/codex/verified-desktop-updates'
LABEL = 'tuzi-local-arm64-1202'


def peer_uid(connection):
    uid, gid = ctypes.c_uint(), ctypes.c_uint()
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.getpeereid(connection.fileno(), ctypes.byref(uid), ctypes.byref(gid)) != 0:
        raise OSError(ctypes.get_errno(), 'Cannot verify socket peer')
    return uid.value


def broker(args):
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    builder_uid = pwd.getpwnam('tuzi-builder').pw_uid
    if os.getuid() == builder_uid:
        raise RuntimeError('Broker must run as the authorizing account')
    if not re.fullmatch(r'[0-9a-f]{40}', args.sha) or not args.run_id.isdecimal():
        raise ValueError('Invalid pinned run or commit')
    SOCKET_DIR.mkdir(mode=0o755, exist_ok=True)
    info = SOCKET_DIR.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o022:
        raise RuntimeError('Unsafe broker directory')
    if SOCKET_PATH.exists():
        raise RuntimeError('Existing broker socket; do not overwrite')
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        listener.bind(str(SOCKET_PATH))
        os.chmod(SOCKET_PATH, 0o666)  # Authorization uses kernel peer UID, not a shared token file.
        listener.listen(4)
        listener.settimeout(3600)
        print('Broker ready; waiting for the standard build account.', flush=True)
        while True:
            connection, _ = listener.accept()
            with connection:
                connection.settimeout(15)
                if peer_uid(connection) != builder_uid:
                    connection.sendall(b'{"error":"unauthorized user"}\n')
                    continue
                # Fetch only after the authorized peer connects; never log token or gh output.
                result = subprocess.run(
                    ['gh', 'api', '--method', 'POST', f'repos/{REPOSITORY}/actions/runners/registration-token'],
                    capture_output=True, text=True, timeout=60)
                if result.returncode:
                    raise RuntimeError('GitHub runner registration authorization failed')
                token = json.loads(result.stdout)['token']
                payload = {'token': token, 'sha': args.sha, 'run_id': args.run_id,
                           'repository': REPOSITORY, 'ref': REF, 'label': LABEL}
                connection.sendall(json.dumps(payload).encode() + b'\n')
                print('One-job registration delivered to the build account; no credential file written.', flush=True)
                break
    finally:
        listener.close()
        if SOCKET_PATH.exists():
            SOCKET_PATH.unlink()


def client(args):
    if pwd.getpwuid(os.getuid()).pw_name != 'tuzi-builder':
        raise RuntimeError('Run this command as tuzi-builder, without sudo')
    groups = subprocess.check_output(['id', '-Gn'], text=True).split()
    if 'admin' in groups:
        raise RuntimeError('The runner account must remain a standard user')
    if shutil.disk_usage(Path.home()).free < 25_000_000_000:
        raise RuntimeError('At least 25 GB of free disk space is required before registration')
    broker_uid = pwd.getpwnam('sdy09').pw_uid
    for path, is_dir in ((SOCKET_DIR, True), (SOCKET_PATH, False)):
        info = path.lstat()
        if info.st_uid != broker_uid or (is_dir and (not stat.S_ISDIR(info.st_mode) or info.st_mode & 0o022)) or (not is_dir and not stat.S_ISSOCK(info.st_mode)):
            raise RuntimeError('Untrusted broker endpoint')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(90)
        connection.connect(str(SOCKET_PATH))
        if peer_uid(connection) != broker_uid:
            raise RuntimeError('Untrusted broker process')
        raw = b''
        while not raw.endswith(b'\n'):
            part = connection.recv(4096)
            if not part or len(raw) + len(part) > 16384:
                raise RuntimeError('Invalid registration response')
            raw += part
    data = json.loads(raw)
    if data.get('repository') != REPOSITORY or data.get('ref') != REF or data.get('label') != LABEL:
        raise RuntimeError('Unexpected registration target')
    if not re.fullmatch(r'[0-9a-f]{40}', data.get('sha', '')) or not data.get('run_id', '').isdecimal():
        raise RuntimeError('Missing pinned commit or run')
    runner = Path.home() / 'tuzi-actions-runner'
    if not (runner / 'config.sh').is_file() or (runner / '.runner').exists():
        raise RuntimeError('Runner missing or already registered; preserve existing state')
    hook = runner / 'check-approved-job.sh'
    checks = {'GITHUB_REPOSITORY': REPOSITORY, 'GITHUB_REF': REF, 'GITHUB_SHA': data['sha'],
              'GITHUB_RUN_ID': data['run_id'], 'GITHUB_EVENT_NAME': 'workflow_dispatch'}
    hook.write_text('#!/bin/bash\nset -euo pipefail\n' + ''.join(
        'test "${' + key + ':-}" = ' + shlex.quote(value) + '\n' for key, value in checks.items()))
    hook.chmod(0o700)
    env = os.environ.copy()
    env['PATH'] = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:' + env.get('PATH', '')
    env['ACTIONS_RUNNER_INPUT_TOKEN'] = data.pop('token')
    env['ACTIONS_RUNNER_HOOK_JOB_STARTED'] = str(hook)
    env['RUNNER_TOOL_CACHE'] = str(runner / '_tool')
    print('Registering a temporary runner for the approved run only.', flush=True)
    configured = subprocess.run([str(runner / 'config.sh'), '--unattended', '--ephemeral',
        '--url', f'https://github.com/{REPOSITORY}', '--name', f'tuzi-local-arm64-{data["run_id"]}',
        '--labels', LABEL, '--work', '_work'], cwd=runner, env=env, capture_output=True)
    env.pop('ACTIONS_RUNNER_INPUT_TOKEN', None)
    if configured.returncode:
        raise RuntimeError('Runner registration failed; diagnostic output withheld to protect credentials')
    print('Runner registered. Keep this terminal open; it exits after one job.', flush=True)
    result = subprocess.run(['/usr/bin/caffeinate', '-i', str(runner / 'run.sh')], cwd=runner, env=env)
    raise SystemExit(result.returncode)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['broker', 'client'])
    parser.add_argument('--sha')
    parser.add_argument('--run-id')
    args = parser.parse_args()
    try:
        if args.mode == 'broker':
            if not args.sha or not args.run_id:
                parser.error('Broker requires --sha and --run-id')
            broker(args)
        else:
            client(args)
    except Exception as error:
        print(f'Runner setup stopped: {error}', file=sys.stderr)
        raise SystemExit(1)
