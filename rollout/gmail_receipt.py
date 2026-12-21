"""Read-only Gmail receipts for Rollout drills. OAuth dependencies are optional."""
import argparse
import json
import os
from pathlib import Path
import re
import sys
import tempfile

from check_delivery import matches

SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
BASE = 'https://gmail.googleapis.com/gmail/v1/users/me/'


def confirmed(result, token, subject):
    """Check a trusted connector result without printing message content."""
    if not re.fullmatch('[0-9a-f]{32}', token) or not subject.strip():
        raise ValueError('Invalid receipt criteria')
    for mail in result['emails']:
        labels = mail['labels']
        if not isinstance(labels, list) or 'INBOX' not in labels:
            continue
        if {'SPAM', 'TRASH', 'DRAFT'} & set(labels):
            continue
        if matches(mail['subject'], mail['snippet'], subject, token):
            return True
    return False


class Connector:
    """Bridge a trusted, already authorized Gmail search command."""
    def __init__(self, options):
        self.args = options['connector']
        self.account = options['account']
        if not isinstance(self.args, list) or not self.args or not all(
                isinstance(arg, str) and arg for arg in self.args):
            raise ValueError('Invalid Gmail command')

    def query(self, query):
        from rollout import command
        with tempfile.TemporaryDirectory() as folder:
            output = command(self.args, folder, dict(os.environ, SB_GMAIL_QUERY=query), 30)
        result = json.loads(output)
        if result['account'].casefold() != self.account.casefold():
            raise ValueError('Unexpected Gmail account')
        return result

    def __enter__(self):
        self.query('')
        return self

    def __exit__(self, *exc):
        pass

    def received(self, token, subject):
        return confirmed(self.query('in:inbox "' + token + '"'), token, subject)


class Gmail:
    def __init__(self, options):
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import AuthorizedSession

        path = Path(options['tokenFile'])
        if path.stat().st_mode & 0o077:
            raise PermissionError('Private token file required')
        info = json.loads(path.read_text())
        if set(info.get('scopes', [])) != {SCOPE}:
            raise ValueError('Use a dedicated Gmail read-only grant')
        credentials = Credentials.from_authorized_user_info(info, scopes=[SCOPE])
        self.session = AuthorizedSession(credentials)
        self.account = options['account']

    def get(self, path, **params):
        response = self.session.get(BASE + path, params=params, timeout=15,
                                    allow_redirects=False)
        response.raise_for_status()
        return response.json()

    def __enter__(self):
        try:
            profile = self.get('profile', fields='emailAddress')
            if profile['emailAddress'].casefold() != self.account.casefold():
                raise ValueError('Unexpected Gmail account')
            return self
        except Exception:
            self.session.close()
            raise

    def __exit__(self, *exc):
        self.session.close()

    def received(self, token, subject):
        result = self.get('messages', labelIds='INBOX', q='"' + token + '"',
                          maxResults=10, fields='messages/id')
        for item in result.get('messages', []):
            msg = self.get('messages/' + item['id'], format='full',
                           fields='labelIds,snippet,payload/headers')
            headers = msg['payload']['headers']
            title = next((h['value'] for h in headers if h['name'].lower() == 'subject'), '')
            row = dict(subject=title, labels=msg['labelIds'], snippet=msg.get('snippet', ''))
            if confirmed({'emails': [row]}, token, subject):
                return True
        return False


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Check trusted Gmail connector JSON on stdin')
    parser.add_argument('token')
    parser.add_argument('subject')
    args = parser.parse_args()
    try:
        ok = confirmed(json.load(sys.stdin), args.token, args.subject)
    except (KeyError, TypeError, ValueError, AttributeError):
        sys.exit('Invalid receipt input')
    if not ok:
        sys.exit('Administrator receipt unconfirmed')
    print(json.dumps(dict(delivered=args.token)))
