import contextlib
import io
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import check_delivery as check


class Inbox:
    def __init__(self):
        self.messages = {}
        self.searches = 0

    def select(self, name, readonly):
        assert name == 'INBOX' and readonly
        return 'OK', [b'0']

    def uid(self, action, *args):
        if action == 'search':
            self.searches += 1
            assert args[:2] == (None, 'BODY')
            token = args[2].encode()
            return 'OK', [token if self.searches > 1 and token in self.messages else b'']
        assert action == 'fetch' and args[1] == '(BODY.PEEK[])'
        return 'OK', [(b'', self.messages[args[0]])]


class Delivery(unittest.TestCase):
    def exercise(self, omit=None):
        mail = Inbox()
        sent = []
        original = check.command

        def preview(args, cwd, env, timeout):
            self.assertNotIn('SB_IMAP_PASSWORD', env)
            event = json.loads(env['SB_EVENT'])
            sent.append(event)
            raw = original(args, cwd, env, timeout)
            if event['event'] != omit:
                mail.messages[event['id'].encode()] = raw

        subjects = dict(failure='[StillBroken] [TEST] Rollout failed',
                        recovery='[StillBroken] [TEST] Rollout recovered')
        args = [sys.executable, str(Path(__file__).resolve().with_name('notify-mail.py')),
                '--preview', 'ops@example.org']
        with patch.dict(os.environ, SB_IMAP_PASSWORD='fixture'), patch.object(
                check, 'command', preview), contextlib.redirect_stdout(io.StringIO()):
            check.probe(mail, args, subjects, 0.1, 0.01)
        self.assertEqual([e['event'] for e in sent], ['failure', 'recovery'])
        self.assertNotEqual(sent[0]['id'], sent[1]['id'])
        self.assertEqual(sent[1]['previous']['phase'], 'verify')

    def test_delayed_mail_without_resend(self):
        self.exercise()

    def test_missing_recovery(self):
        with self.assertRaisesRegex(TimeoutError, 'INBOX: recovery'):
            self.exercise('recovery')

    def test_mismatch(self):
        self.assertFalse(check.matches('failure', 'ID abc', 'recovery', 'abc'))
        self.assertFalse(check.matches('failure', 'ID abc1', 'failure', 'abc'))
        self.assertFalse(check.matches('failure', 'ID old', 'failure', 'abc'))

    def test_no_send_on_inbox_error(self):
        mail = Inbox()
        mail.select = lambda *a, **k: ('NO', [])
        with patch.object(check, 'command') as send, self.assertRaises(RuntimeError):
            check.probe(mail, [], dict(failure='a', recovery='b'), 1, 1)
        send.assert_not_called()


if __name__ == '__main__':
    unittest.main()
