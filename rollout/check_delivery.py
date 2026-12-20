"""Send two test events and verify delivery in a read-only IMAP inbox."""
import argparse
from email import policy
from email.parser import BytesParser
import imaplib
import json
import os
import re
import ssl
import sys
import tempfile
import time
import uuid

from rollout import command


def matches(subject, body, expected, token):
    return subject.strip() == expected and bool(re.search(
        r'(?<![\w-])' + re.escape(token) + r'(?![\w-])', body))


def data(result):
    status, rows = result
    if status != 'OK':
        raise RuntimeError('IMAP operation failed')
    return rows


def received(mail, token, expected):
    data(mail.select('INBOX', readonly=True))
    ids = data(mail.uid('search', None, 'BODY', token))[0].split()
    for uid in ids:
        rows = data(mail.uid('fetch', uid, '(BODY.PEEK[])'))
        for row in rows:
            if isinstance(row, tuple):
                msg = BytesParser(policy=policy.default).parsebytes(row[1])
                part = msg.get_body(preferencelist=('plain',))
                if part and matches(str(msg['Subject']), part.get_content(), expected, token):
                    return True
    return False


def submit(notify, accepted, save):
    env = {k: v for k, v in os.environ.items() if not k.startswith('SB_IMAP_')}
    with tempfile.TemporaryDirectory() as work:
        for kind in ('failure', 'recovery'):
            if kind in accepted:
                continue
            failed = kind == 'failure'
            token = uuid.uuid4().hex
            event = dict(id=token, probe=True, event=kind, revision=None,
                         phase='verify' if failed else None, time=int(time.time()),
                         previous=None if failed else dict(phase='verify', revision=None))
            command(notify, work, dict(env, SB_EVENT=json.dumps(event)), 30)
            accepted[kind] = token
            save()
            print(json.dumps(dict(accepted=kind, id=token)), flush=True)


def probe(mail, notify, subjects, timeout, interval):
    if len(set(subjects.values())) != 2 or not all(subjects.values()):
        raise ValueError('Use distinct nonempty test subjects')
    # Check access before generating any mail. Never pass mailbox credentials to hooks.
    data(mail.select('INBOX', readonly=True))
    pending = {}
    submit(notify, pending, lambda: None)
    end = time.monotonic() + timeout
    while pending:
        for kind, token in list(pending.items()):
            if received(mail, token, subjects[kind]):
                del pending[kind]
                print(json.dumps(dict(delivered=kind, id=token)), flush=True)
        if pending:
            remaining = end - time.monotonic()
            if remaining <= 0:
                raise TimeoutError('Missing from INBOX: ' + ', '.join(pending))
            time.sleep(min(interval, remaining))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--send-test', required=True, action='store_true')
    parser.add_argument('--timeout', type=int, default=120)
    parser.add_argument('--interval', type=int, default=5)
    parser.add_argument('--failure', default='[StillBroken] [TEST] Rollout failed')
    parser.add_argument('--recovery', default='[StillBroken] [TEST] Rollout recovered')
    parser.add_argument('notify', nargs='+', help='After -- supply a test-aware mail command')
    args = parser.parse_args()
    if min(args.timeout, args.interval) < 1:
        parser.error('Times must be positive seconds')
    with imaplib.IMAP4_SSL(os.environ['SB_IMAP_HOST'], timeout=20,
                           ssl_context=ssl.create_default_context()) as mail:
        mail.login(os.environ['SB_IMAP_USER'], os.environ['SB_IMAP_PASSWORD'])
        probe(mail, args.notify, dict(failure=args.failure, recovery=args.recovery),
              args.timeout, args.interval)


if __name__ == '__main__':
    try:
        main()
    except TimeoutError as exc:
        sys.exit(str(exc))
    except Exception as exc:
        sys.exit('Delivery check failed: ' + type(exc).__name__)
