"""Run one scheduled mailbox check. Subsequent runs recheck the same IDs."""
import argparse
from datetime import date
import fcntl
import imaplib
import json
import os
from pathlib import Path
import ssl
import sys
import time
import uuid

from check_delivery import data, received, submit
from rollout import atomic_json, command, require

DEFAULTS = {'failure': '[StillBroken] [TEST] Rollout failed',
            'recovery': '[StillBroken] [TEST] Rollout recovered'}


def cycle(root, config, connect, day, clock=time.time, *, drill=False):
    path = root / 'delivery.json'
    state = json.loads(path.read_text()) if path.exists() else {}
    subjects = config.get('subjects', DEFAULTS)
    grace = config.get('graceSeconds', 600)
    require(set(subjects) == set(DEFAULTS) and len(set(subjects.values())) == 2
            and all(isinstance(v, str) and v.strip() for v in subjects.values()), 'Invalid subjects')
    require(type(grace) is int and grace > 0, 'Invalid grace')
    for key in ('notify', 'alert'):
        args = config[key]
        require(isinstance(args, list) and args and all(isinstance(v, str) and v for v in args),
                'Invalid command')
    if state.get('day') != day:
        state = dict(day=day, ids={}, delivered=[], status='pending', id=uuid.uuid4().hex)
    if state['status'] in ('ok', 'alerted'):
        return state['status']

    def save():
        state['checkAfter'] = clock() + grace
        atomic_json(path, state)

    with connect() as mail:
        data(mail.select('INBOX', readonly=True))
        submit(config['notify'], state['ids'], save)
        for kind, token in state['ids'].items():
            if kind not in state['delivered'] and received(mail, token, subjects[kind]):
                state['delivered'].append(kind)
                atomic_json(path, state)
    missing = {k: v for k, v in state['ids'].items() if k not in state['delivered']}
    if not missing:
        state['status'] = 'ok'
    elif clock() >= state['checkAfter']:
        payload = dict(day=day, id=state['id'], missing=missing)
        if drill:
            payload['drill'] = True
        env = {k: v for k, v in os.environ.items() if not k.startswith('SB_IMAP_')}
        command(config['alert'], root, dict(env, SB_MISSING=json.dumps(payload)), 30)
        state['status'] = 'alerted'
    atomic_json(path, state)
    return state['status']


def open_inbox(config):
    password = Path(config['passwordFile'])
    require(not password.stat().st_mode & 0o077, 'Private password file required')
    mail = imaplib.IMAP4_SSL(config['host'], timeout=20, ssl_context=ssl.create_default_context())
    try:
        mail.login(config['user'], password.read_text().rstrip('\r\n'))
    except Exception:
        mail.shutdown()
        raise
    return mail


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('config', type=Path)
    parser.add_argument('state', type=Path)
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    root = args.state.resolve()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not root.stat().st_mode & 0o077, 'Private directory required')

    with (root / 'delivery.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        status = cycle(root, config, lambda: open_inbox(config), date.today().isoformat())
        print(json.dumps(dict(status=status)))


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except Exception as exc:
        sys.exit('Daily delivery check incomplete: ' + type(exc).__name__)
