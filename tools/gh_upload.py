# -*- coding: utf-8 -*-
"""
gh_upload.py — 通过 GitHub Contents API 上传文件（git push 443 被阻断时的替代通道）
用法: python gh_upload.py <local_path> <repo_path> <commit_message>
token 从 `git credential fill` 读取，不落盘。
"""
import base64
import json
import subprocess
import sys
import urllib.request

OWNER = 'y85556138-sudo'
REPO = 'minigame-room-sort'
BRANCH = 'master'


def get_token():
    inp = 'protocol=https\nhost=github.com\n\n'
    out = subprocess.run(['git', 'credential', 'fill'], input=inp,
                         capture_output=True, text=True).stdout
    for line in out.splitlines():
        if line.startswith('password='):
            return line.split('=', 1)[1]
    raise SystemExit('no token found')


def api(method, url, payload=None, token=''):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header('Authorization', 'Bearer ' + token)
    req.add_header('Accept', 'application/vnd.github+json')
    req.add_header('User-Agent', 'gh-upload-script')
    with urllib.request.urlopen(req) as r:
        body = r.read()
    return json.loads(body) if body else {}


def main():
    local, repo_path, message = sys.argv[1], sys.argv[2], sys.argv[3]
    token = get_token()
    with open(local, 'rb') as f:
        content = f.read()
    b64 = base64.b64encode(content).decode()

    # 取已有文件 sha（不存在则新建）
    sha = None
    try:
        info = api('GET',
                   'https://api.github.com/repos/%s/%s/contents/%s?ref=%s'
                   % (OWNER, REPO, repo_path, BRANCH), token=token)
        sha = info.get('sha')
    except Exception:
        pass

    payload = {'message': message, 'content': b64, 'branch': BRANCH}
    if sha:
        payload['sha'] = sha
    # 内容走 stdin 传给 curl，避免 urllib 大数据中断 / 命令行过长
    proc = subprocess.run(
        ['curl', '-s', '-X', 'PUT',
         '-H', 'Authorization: Bearer ' + token,
         '-H', 'Accept: application/vnd.github+json',
         '-H', 'Content-Type: application/json',
         '--data-binary', '@-',
         'https://api.github.com/repos/%s/%s/contents/%s' % (OWNER, REPO, repo_path)],
        input=json.dumps(payload).encode(), capture_output=True)
    resp = json.loads(proc.stdout.decode('utf-8', 'ignore'))
    if 'commit' in resp:
        print('OK', repo_path, '->', resp['commit']['sha'][:8])
    else:
        print('FAIL', repo_path, json.dumps(resp)[:300])
        sys.exit(1)


if __name__ == '__main__':
    main()
