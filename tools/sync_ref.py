# -*- coding: utf-8 -*-
"""
sync_ref.py — git 443 被阻断时，通过 GitHub REST API 重建 commit/tree/blob 对象，
把本地 master 精确对齐到远程 HEAD（SHA 级一致）。
原理：commit/tree 对象可由 API 返回的元数据逐字节重建；blob 直接用 API 内容。
"""
import base64
import json
import subprocess
import sys
import urllib.request
from email.utils import format_datetime
from datetime import datetime, timezone

OWNER = 'y85556138-sudo'
REPO = 'minigame-room-sort'


def get_token():
    inp = 'protocol=https\nhost=github.com\n\n'
    out = subprocess.run(['git', 'credential', 'fill'], input=inp,
                         capture_output=True, text=True).stdout
    for line in out.splitlines():
        if line.startswith('password='):
            return line.split('=', 1)[1]
    raise SystemExit('no token')


TOKEN = get_token()


def api(url):
    req = urllib.request.Request(url)
    req.add_header('Authorization', 'Bearer ' + TOKEN)
    req.add_header('Accept', 'application/vnd.github+json')
    req.add_header('User-Agent', 'sync-ref')
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def git_in(args, data=None):
    return subprocess.run(['git'] + args, input=data, capture_output=True).stdout


def iso_to_git(date_str):
    # '2026-12-13T06:00:00Z' -> (epoch, '+0000')
    dt = datetime.fromisoformat(date_str.replace('Z', '+00:00'))
    epoch = int(dt.timestamp())
    tz = dt.strftime('%z') or '+0000'
    return epoch, tz


def ensure_blob(sha, path):
    # 本地已有该对象？
    if subprocess.run(['git', 'cat-file', '-e', sha], capture_output=True).returncode == 0:
        return
    info = api('https://api.github.com/repos/%s/%s/contents/%s' % (OWNER, REPO, path))
    raw = base64.b64decode(info['content'])
    got = git_in(['hash-object', '-w', '--stdin'], raw).decode().strip()
    print('blob written', path, got == sha and 'MATCH' or 'MISMATCH(%s)' % got)


def ensure_tree(sha):
    if subprocess.run(['git', 'cat-file', '-e', sha], capture_output=True).returncode == 0:
        return
    info = api('https://api.github.com/repos/%s/%s/git/trees/%s' % (OWNER, REPO, sha))
    lines = []
    for e in info['tree']:
        mode = e['mode']
        typ = 'tree' if e['type'] == 'tree' else 'blob'
        if e['type'] == 'tree':
            ensure_tree(e['sha'])
        else:
            ensure_blob(e['sha'], e['path'])
        lines.append('%s %s %s\t%s' % (mode, typ, e['sha'], e['path']))
    data = ('\n'.join(lines) + '\n').encode()
    got = git_in(['mktree'], data).decode().strip()
    print('tree written', got == sha and 'MATCH' or 'MISMATCH(%s)' % got)


def ensure_commit(sha, depth=0):
    if subprocess.run(['git', 'cat-file', '-e', sha], capture_output=True).returncode == 0:
        return
    info = api('https://api.github.com/repos/%s/%s/commits/%s' % (OWNER, REPO, sha))
    for p in info['parents']:
        ensure_commit(p['sha'], depth + 1)
    ensure_tree(info['commit']['tree']['sha'])
    ae, atz = iso_to_git(info['commit']['author']['date'])
    ce, ctz = iso_to_git(info['commit']['committer']['date'])
    an = info['commit']['author']['name']
    aem = info['commit']['author']['email']
    cn = info['commit']['committer']['name']
    cem = info['commit']['committer']['email']
    lines = ['tree ' + info['commit']['tree']['sha']]
    for p in info['parents']:
        lines.append('parent ' + p['sha'])
    lines.append('author %s <%s> %d %s' % (an, aem, ae, atz))
    lines.append('committer %s <%s> %d %s' % (cn, cem, ce, ctz))
    lines.append('')
    msg = info['commit']['message']
    if not msg.endswith('\n'):
        msg += '\n'
    data = ('\n'.join(lines) + msg).encode()
    got = git_in(['hash-object', '-w', '-t', 'commit', '--stdin'], data).decode().strip()
    print('commit rebuilt', sha[:10], got == sha and 'MATCH' or 'MISMATCH(%s)' % got)
    if got != sha:
        sys.exit('commit rebuild mismatch, aborting')


def main():
    head = sys.argv[1]
    ensure_commit(head)
    subprocess.run(['git', 'update-ref', 'refs/heads/master', head], check=True)
    print('refs/heads/master ->', head)


if __name__ == '__main__':
    main()
