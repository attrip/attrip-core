import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import daily_delivery as daily
import check_delivery as check


class Daily(unittest.TestCase):
    def setUp(self):
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        stack.enter_context(patch.dict(os.environ, SB_IMAP_PASSWORD='fixture'))
        self.send = stack.enter_context(patch.object(check, 'command'))
        self.alert = stack.enter_context(patch.object(daily, 'command'))
        self.find = stack.enter_context(patch.object(daily, 'received', return_value=False))
        self.present = set()
        self.find.side_effect = lambda mail, token, subject: subject in self.present

    def select(self, name, readonly):
        assert name == 'INBOX' and readonly
        return 'OK', []

    def tick(self, now=0, day='today'):
        return daily.cycle(self.root, dict(notify=['send'], alert=['alert']),
                           lambda: contextlib.nullcontext(self), day, lambda: now)

    def payload(self):
        env = self.alert.call_args.args[2]
        self.assertNotIn('SB_IMAP_PASSWORD', env)
        return json.loads(env['SB_MISSING'])

    def test_delay_and_next_day(self):
        self.assertEqual(self.tick(), 'pending')
        self.present.update(daily.DEFAULTS.values())
        self.assertEqual(self.tick(900), 'ok')
        self.tick(1800)
        self.assertEqual(self.send.call_count, 2)
        self.tick(86400, 'tomorrow')
        self.assertEqual(self.send.call_count, 4)
        self.alert.assert_not_called()

    def test_one_missing(self):
        self.present.add(daily.DEFAULTS['failure'])
        self.tick()
        self.tick(599)
        self.alert.assert_not_called()
        self.assertEqual(self.tick(600), 'alerted')
        self.tick(900)
        self.alert.assert_called_once()
        event = json.loads(self.send.call_args.args[2]['SB_EVENT'])
        self.assertEqual(self.payload()['missing'], {'recovery': event['id']})
        self.assertEqual(self.send.call_count, 2)

    def test_retry_alert(self):
        self.tick()
        self.alert.side_effect = [RuntimeError(), None]
        with self.assertRaises(RuntimeError):
            self.tick(900)
        first = self.payload()
        self.assertEqual(set(first['missing']), set(daily.DEFAULTS))
        self.assertEqual(self.tick(1800), 'alerted')
        self.assertEqual(self.payload(), first)

    def test_unavailable(self):
        self.tick()
        self.find.side_effect = OSError()
        with self.assertRaises(OSError):
            self.tick(900)
        self.alert.assert_not_called()

    def test_partial_submission(self):
        self.send.side_effect = [None, RuntimeError(), None]
        with self.assertRaises(RuntimeError):
            self.tick()
        self.assertEqual(self.tick(900), 'pending')
        self.assertEqual(self.send.call_count, 3)
        self.alert.assert_not_called()


if __name__ == '__main__':
    unittest.main()
