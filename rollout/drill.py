"""Simulate one missing probe and verify the resulting administrator email."""
import argparse
from datetime import date
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import uuid

from check_delivery import data, received
from daily_delivery import DEFAULTS, cycle, open_inbox
from rollout import atomic_json, require

SUBJECT = '[StillBroken] [TEST] Missing mail drill'


def drill(config, admin, kind, timeout, interval):
    day = date.today().isoformat()
    ids = {key: uuid.uuid4().hex for key in DEFAULTS}
    token = ids[kind]
    subject = admin.get('subject', SUBJECT)
    require(isinstance(subject, str) and subject.strip(), 'Missing test subject')
    # Use a separate, explicitly test-aware hook. Never fall back to live alerting.
    trial = dict(config, alert=admin['drillAlert'], notify=['/usr/bin/false'])
    gmail = 'gmail' in admin
    if gmail:
        from gmail_receipt import Connector, Gmail
        options = admin['gmail']
        reader = Connector(options) if 'connector' in options else Gmail(options)
    else:
        reader = open_inbox(admin)
    with tempfile.TemporaryDirectory() as folder, reader as inbox:
        if not gmail:
            data(inbox.select('INBOX', readonly=True))
        root = Path(folder)
        atomic_json(root / 'delivery.json', dict(
            day=day, ids=ids, status='pending', id=uuid.uuid4().hex,
            delivered=[key for key in ids if key != kind], checkAfter=0))
        print(json.dumps(dict(simulated=kind, id=token)), flush=True)
        status = cycle(root, trial, lambda: open_inbox(config), day, drill=True)
        require(status == 'alerted', 'No test alert accepted')
        print(json.dumps(dict(accepted=kind, id=token)), flush=True)
        end = time.monotonic() + timeout
        while True:
            found = inbox.received(token, subject) if gmail else received(inbox, token, subject)
            if found:
                print(json.dumps(dict(delivered=kind, id=token)), flush=True)
                return
            remaining = end - time.monotonic()
            if remaining <= 0:
                raise TimeoutError('Administrator receipt unconfirmed')
            time.sleep(min(remaining, interval))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('config', type=Path)
    parser.add_argument('admin', type=Path)
    parser.add_argument('--send-test', required=True, action='store_true')
    parser.add_argument('--missing', choices=list(DEFAULTS), default='recovery')
    parser.add_argument('--timeout', type=int, default=120)
    parser.add_argument('--interval', type=int, default=5)
    args = parser.parse_args()
    if min(args.timeout, args.interval) < 1:
        parser.error('Times must be positive seconds')
    drill(json.loads(args.config.read_text()), json.loads(args.admin.read_text()),
          args.missing, args.timeout, args.interval)


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except Exception as exc:
        sys.exit('Administrator receipt unconfirmed: ' + type(exc).__name__)
