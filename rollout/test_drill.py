import contextlib
import io
import json
import unittest
from unittest.mock import patch

import daily_delivery
import drill
from test_delivery import Inbox


class Drill(unittest.TestCase):
    def setUp(self):
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        self.out = stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        self.admin = Inbox()
        self.probe = Inbox()
        self.config = {'alert': ['live'], 'notify': ['live-send']}
        self.target = {'drillAlert': ['drill-only']}
        self.connect = stack.enter_context(patch.object(drill, 'open_inbox', side_effect=[
            contextlib.nullcontext(self.admin), contextlib.nullcontext(self.probe)]))
        self.send = stack.enter_context(patch.object(daily_delivery, 'command'))
        self.submit = stack.enter_context(patch('check_delivery.command', side_effect=AssertionError))

    def test_delayed(self):
        def deliver(args, root, env, timeout):
            self.assertEqual(args, ['drill-only'])
            self.assertTrue((root / 'delivery.json').exists())
            event = json.loads(env['SB_MISSING'])
            self.assertIs(event['drill'], True)
            self.assertEqual(list(event['missing']), ['failure'])
            token = event['missing']['failure'].encode()
            self.admin.messages[token] = b'Subject: ' + drill.SUBJECT.encode() + b'\n\n' + token
        self.send.side_effect = deliver
        drill.drill(self.config, self.target, 'failure', 1, 0.001)
        self.send.assert_called_once()
        self.assertFalse(self.send.call_args.args[1].exists())
        self.assertIn('delivered', self.out.getvalue())

    def test_unconfirmed_no_resend(self):
        with self.assertRaises(TimeoutError):
            drill.drill(self.config, self.target, 'recovery', 0.01, 0.005)
        self.send.assert_called_once()
        self.assertNotIn('delivered', self.out.getvalue())

    def test_admin_unavailable(self):
        self.admin.select = lambda *a, **kw: ('NO', [])
        with self.assertRaises(RuntimeError):
            drill.drill(self.config, self.target, 'recovery', 1, 1)
        self.send.assert_not_called()

    def test_no_live_fallback(self):
        with self.assertRaises(KeyError):
            drill.drill(self.config, {}, 'recovery', 1, 1)
        self.send.assert_not_called()


if __name__ == '__main__':
    unittest.main()
