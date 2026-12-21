"""Create a dedicated read-only grant interactively on a trusted desktop."""
import argparse
import os
from pathlib import Path

from gmail_receipt import SCOPE


def main():
    from google_auth_oauthlib.flow import InstalledAppFlow

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('desktop_client')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new private file')
    flow = InstalledAppFlow.from_client_secrets_file(args.desktop_client, [SCOPE])
    creds = flow.run_local_server(host='127.0.0.1', port=0, access_type='offline', prompt='consent')
    if not creds.refresh_token or set(creds.granted_scopes or creds.scopes) != {SCOPE}:
        raise RuntimeError('Expected a dedicated read-only grant')
    with args.output.open('x') as out:
        out.write(creds.to_json())


if __name__ == '__main__':
    os.umask(0o077)
    main()
