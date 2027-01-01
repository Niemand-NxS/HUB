#!/usr/bin/env python3
"""Baut updates.json aus den Commits aller Spiel-Repos (ein Eintrag pro Spiel und Tag)."""
import json, os, re, urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

OWNER = 'Niemand-NxS'
SKIP = {'hub', 'obsidianos', 'sm'}          # keine Spiele
DAYS = 45
UPLOAD = re.compile(r'^(add files via upload|(update|create|delete|rename) \S+)$', re.I)

def api(path):
    head = {'Accept': 'application/vnd.github+json', 'User-Agent': 'nxs-hub-updates'}
    if os.environ.get('GITHUB_TOKEN'):
        head['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    with urllib.request.urlopen(urllib.request.Request('https://api.github.com' + path, headers=head), timeout=30) as r:
        return json.load(r)

since = (datetime.now(timezone.utc) - timedelta(days=DAYS)).strftime('%Y-%m-%dT%H:%M:%SZ')
out = []
for repo in api(f'/users/{OWNER}/repos?per_page=100&type=owner'):
    name = repo['name']
    if name.lower() in SKIP or repo['private'] or repo['fork']:
        continue
    try:
        commits = api(f'/repos/{OWNER}/{name}/commits?since={since}&per_page=100')
    except Exception as e:
        print(name, 'übersprungen:', e)
        continue
    days = {}
    for c in commits:                        # neueste zuerst
        msg = c['commit']['message'].strip().split('\n')[0]
        if msg.lower().startswith('merge '):
            continue
        when = datetime.fromisoformat(c['commit']['committer']['date'].replace('Z', '+00:00'))
        day = days.setdefault(when.astimezone(ZoneInfo('Europe/Berlin')).date(), {'ts': int(when.timestamp() * 1000), 'm': []})
        text = 'Neue Version hochgeladen' if UPLOAD.match(msg) else msg[:160]
        if text not in day['m']:
            day['m'].append(text)
    for d in days.values():
        real = [m for m in d['m'] if m != 'Neue Version hochgeladen'] or d['m']
        text = ' · '.join(real[:3]) + (f' · und {len(real) - 3} weitere Änderungen' if len(real) > 3 else '')
        out.append({'g': name.lower(), 'gt': name, 'text': text, 'ts': d['ts']})

out.sort(key=lambda u: -u['ts'])
with open('updates.json', 'w', encoding='utf-8') as f:
    json.dump(out[:150], f, ensure_ascii=False, indent=0)
    f.write('\n')
print(len(out[:150]), 'Einträge')
