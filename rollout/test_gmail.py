import contextlib
import io
import json
import unittest
from unittest.mock import Mock, patch

import daily_delivery
import drill
from gmail_receipt import confirmed, Gmail
from test_delivery import Inbox

TOKEN = 'a' * 32
ACCOUNT = 'ops@example.org'


def receipt(token, labels=None):
    return dict(account=ACCOUNT, emails=[dict(subject=drill.SUBJECT,
                labels=labels or ['INBOX'], snippet='Alert ID ' + token)])


class GmailTests(unittest.TestCase):
    def test_filters(self):
        self.assertTrue(confirmed(receipt(TOKEN), TOKEN, drill.SUBJECT))
        for labels in (['SPAM'], ['TRASH'], ['INBOX', 'DRAFT'], ['SENT']):
            self.assertFalse(confirmed(receipt(TOKEN, labels), TOKEN, drill.SUBJECT))
        self.assertFalse(confirmed(receipt(TOKEN), TOKEN, 'unrelated'))
        self.assertFalse(confirmed(receipt(TOKEN + 'b'), TOKEN, drill.SUBJECT))
        self.assertFalse(confirmed(receipt('truncated'), TOKEN, drill.SUBJECT))

    def test_api(self):
        reader = Gmail.__new__(Gmail)
        reader.session = Mock()
        reader.account = ACCOUNT
        reader.get = Mock(side_effect=[
            {'emailAddress': ACCOUNT}, {'messages': [{'id': '42'}]},
            dict(labelIds=['INBOX'], snippet=TOKEN,
                 payload={'headers': [{'name': 'Subject', 'value': drill.SUBJECT}]})])
        with reader:
            self.assertTrue(reader.received(TOKEN, drill.SUBJECT))
        self.assertEqual(reader.get.call_args_list[1].kwargs['q'], '"' + TOKEN + '"')
        reader.session.close.assert_called_once()

    def test_wrong_account_blocks_send(self):
        with patch('rollout.command', return_value=b'{"account":"other@example.org"}'), \
             patch.object(daily_delivery, 'command') as send, self.assertRaises(ValueError):
            drill.drill({}, dict(gmail=dict(account=ACCOUNT, connector=['reader']),
                                 drillAlert=['alert']), 'failure', 1, 1)
        send.assert_not_called()

    def test_connector_drill(self):
        output = io.StringIO()
        def query(args, folder, env, timeout):
            q = env['SB_GMAIL_QUERY']
            if not q:
                return json.dumps(dict(account=ACCOUNT))
            event = json.loads(send.call_args.args[2]['SB_MISSING'])
            token = event['missing']['recovery']
            self.assertEqual(q, 'in:inbox "' + token + '"')
            return json.dumps(receipt(token))
        with patch('rollout.command', side_effect=query), \
             patch.object(daily_delivery, 'command') as send, \
             patch.object(drill, 'open_inbox', return_value=contextlib.nullcontext(Inbox())) as imap, \
             contextlib.redirect_stdout(output):
            drill.drill({}, dict(gmail=dict(account=ACCOUNT, connector=['reader']),
                                 drillAlert=['alert']), 'recovery', 1, 1)
        imap.assert_called_once_with({})
        send.assert_called_once()
        self.assertIn('delivered', output.getvalue())
        self.assertNotIn(ACCOUNT, output.getvalue())


if __name__ == '__main__':
    unittest.main()
