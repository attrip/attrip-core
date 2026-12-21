"""Example alert hook for a local sendmail installation."""
import argparse
from email.message import EmailMessage
import json
import os
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('administrator')
args = parser.parse_args()
event = json.loads(os.environ['SB_MISSING'])
message = EmailMessage()
message['To'] = args.administrator
message['Subject'] = '[StillBroken] Missing test mail for ' + event['day']
message['X-StillBroken-Event'] = event['id']
body = '\n'.join(f'{kind}: {token}' for kind, token in event['missing'].items())
if event.get('drill') is True:
    message.replace_header('Subject', '[StillBroken] [TEST] Missing mail drill')
    body = 'Simulated incident only. No action required.\n' + body
message.set_content(body)
subprocess.run(['/usr/sbin/sendmail', '-oi', '--', args.administrator],
               input=message.as_bytes(), check=True)
