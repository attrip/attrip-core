"""Optional StillBroken Rollout hook for a configured local sendmail service."""
from email.message import EmailMessage
import argparse
import json
import os
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('recipient', help='One administrator mailbox')
    parser.add_argument('--preview', action='store_true', help='Print the email without sending')
    args = parser.parse_args()
    event = json.loads(os.environ['SB_EVENT'])
    failed = event['event'] == 'failure'
    message = EmailMessage()
    message['To'] = args.recipient
    test = event.get('probe') is True
    prefix = '[StillBroken] ' + ('[TEST] ' if test else '')
    message['Subject'] = prefix + ('Rollout failed' if failed else 'Rollout recovered')
    message['X-StillBroken-Event'] = event['id']
    phase = event['phase'] if failed else event['previous']['phase']
    message.set_content('\n'.join([
        *(['Delivery test only. No action required.'] if test else []),
        'Revision: ' + (event['revision'] or 'unknown'),
        'Failed stage: ' + phase,
        'Event ID: ' + event['id'],
    ]))
    data = message.as_bytes()
    if args.preview:
        sys.stdout.buffer.write(data)
    else:
        subprocess.run(['/usr/sbin/sendmail', '-oi', '--', args.recipient], input=data, check=True)


if __name__ == '__main__':
    main()
