# StillBroken rollout

サイトごとに検査対象と配信ファイルを選ぶ、小さな更新ツールです。
Python 3.9以降、Git、シンボリックリンクとファイルロックを使えるPOSIX環境が必要です。
1回の実行でブランチを照合します。サーバーで定期実行すれば、開発用PCの起動は不要です。

1. 信頼できるGitHubリポジトリのブランチを取得し、指定ファイルだけを候補版にコピーします。
2. テストを実行し、候補版で対象一覧の全件を再検査します。未確認、重複、欠落、別のコミットの結果は不合格です。
3. GitHubの先頭と現行版を再確認し、`current` リンクを切り替えます。
4. 反映直後の確認に失敗したら、直前のリンクを復元します。初回の場合はリンクを取り除きます。

**実行前の注意**　検査コマンドは候補版のコードを実行します。信頼する変更だけが入るブランチを使い、
専用の低権限ユーザーと非公開の作業ディレクトリを用意してください。認証情報を渡す必要はありません。
切り戻せるのはリンクです。DB操作、外部への送信、起動中のプロセスへの変更は対象外です。

## Test locally

From the repository root, run `python3 -B rollout/test_rollout.py`.
The tests use disposable local Git repositories. No GitHub account, hosting account,
browser or credentials are needed.

## Run a site check

The sample updates the **monitoring code** used to check a site. It leaves the
website files alone. Use the [inventory format](../README.md)
in the main README. Set your own measurement ID and site. This example expects
two public works with IDs `garden` and `quiz`. Generate the target IDs and the
inventory from the same trusted snapshot. Keep them stable throughout a run.

Use Node.js 22+ and an isolated local checkout. Install Playwright next to the
adapter, outside the managed release. Keep the installer, configuration, reports
and state outside any public document root.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
```

Save this as `deployment.json`. Replace the absolute paths with your own.
Only use a repository whose maintainers you trust to run code on this machine.

```json
{
  "repository": "https://github.com/attrip/attrip-core.git",
  "branch": "main",
  "files": ["monitor.mjs", "stillbroken.mjs", "monitor-site.mjs", "index.mjs", "card.mjs", "test.mjs"],
  "targets": ["garden", "quiz"],
  "test": ["node", "--test", "test.mjs"],
  "verify": ["node", "/srv/checks/rollout/verify-site.mjs", "/srv/checks/inventory.json"],
  "health": ["node", "--input-type=module", "-e", "import { checkPageView, discoverWorks } from './index.mjs'"],
  "timeout": 1800
}
```

```sh
python3 rollout/rollout.py deployment.json /srv/checks/state
```

Point consumers at `/srv/checks/state/current`. Each run reads the configured
branch. Call the same command with `--recheck` to force a fresh candidate.
The example checks the browser's outbound requests before delivery. It does
not verify server-side analytics ingestion. Provide your own verifier for
consent flows, additional request origins or other kinds of site checks.

For unattended updates, schedule the command with an account that can find
Git, Python and your hook executables. Example cron entry:

```cron
*/15 * * * * cd /srv/checks && /usr/bin/python3 rollout/rollout.py deployment.json /srv/checks/state
```

## Retry missing targets / 未検査分だけの再試行

Add these optional fields to the deployment object. Omit either to disable it.
Use the mail example only after configuring local sendmail and replacing the
recipient. No credentials or site-specific mail settings are bundled.

```json
{
  "retryDelays": [5, 15, 30, 60],
  "notify": ["python3", "/srv/checks/rollout/notify-mail.py", "ops@example.org"]
}
```

初回に119件のうち108件を検査できたら、次は残り11件だけを検査します。
上の設定では、未検査分が残る間だけ5秒、15秒、30秒、60秒と順に待ちます。
判定済みの不合格は再試行で上書きしません。期限内に全件が合格しなければ切り替えません。

- `retryDelays` defaults to `[]`. Give up to ten integer delays, each 0–3600 seconds.
  Budget for one timeout per attempt plus delays. Results live only for this run.
- On each attempt the verify command receives remaining IDs in `SB_TARGETS` and
  the full snapshot in `SB_ALL_TARGETS`. Return exit code zero and the usual
  report with just the **completed** checks. Omit an ID only when a check could
  not finish. For example, return `"checks":[]` if Chromium cannot launch.
  The included Playwright adapter does this automatically.
- Explicit failure, unknown or repeated IDs, stale revisions, invalid reports,
  nonzero hook exits and timeouts stop the rollout. A custom verifier must
  catch transient interruption itself to return partial progress.

## Failure and recovery notifications / 失敗・復旧通知

同じ版・同じ工程の失敗は連続通知しません。復旧時は1回通知します。
送信できなかった通知は非公開の状態ディレクトリに保存し、次回以降に古い順に再送します。
通知が届いたか分からないまま処理が中断される場合に備え、受信側でもイベントIDで重複を防げます。

The optional `notify` command runs under the lock in the private state directory,
after rollback or successful completion. Read JSON from `SB_EVENT`. Here is a
local preview that sends no mail.

```sh
SB_EVENT='{"event":"failure","id":"demo","revision":null,"phase":"verify","previous":null,"time":0}' \
  python3 rollout/notify-mail.py --preview ops@example.org
```

A failure is identified by candidate revision (possibly null) and phase.
A recovery has `event: "recovery"`, a null phase and the last incident in
`previous`. The next successful poll after a failure revalidates the candidate
even if the active files are unchanged. A first success sends nothing.

Exit zero only after accepting delivery. A nonzero exit leaves the event in
`notifications.json` and fails the command without undoing a successful
activation. Delivery is at least once. Deduplicate by `id` if needed. The sample
sets `X-StillBroken-Event` for that purpose. Configuration and lock acquisition
errors occur before the notifier is available. Monitor the scheduler separately.

## Hook and recovery contract

- The CLI accepts GitHub HTTPS URLs and absolute local Git paths. It expects
  SHA-1 commits. Upgrades must descend from the active release. An unchanged
  file set and configuration skip the hooks. Changes to external files at
  unchanged paths require `--recheck`.
- List individual regular files. Directory entries, symlinks and traversal
  are rejected. File contents are copied without preserving executable mode.
  Use an interpreter. Run commands as argument arrays without shell expansion.
- Commands inherit the caller's environment. Use a dedicated account with
  minimal permissions and a trusted branch. This tool provides no sandbox.
  Each command has its own timeout in seconds. The working directory is
  the candidate for `test` and `verify`, then the active release for `health`.
  Keep build outputs and logs outside the candidate. Scripts can use
  `SB_REVISION`, `SB_RELEASE`, `SB_CURRENT` and `SB_TARGETS` (a JSON array).
- Return zero for success. The verifier writes one JSON object to stdout.
  Use the actual candidate revision and exactly one boolean result per ID.
  Send diagnostics to stderr. Example shape:

```json
{"revision":"<SB_REVISION>","checks":[{"id":"garden","pass":true},{"id":"quiz","pass":true}]}
```

- Successful runs print a JSON status of `activated` or `unchanged`.
  Errors return a nonzero exit code and a JSON error on stderr. Connect
  those outputs to your own alert system or configure the optional notification hook.
- One lock covers each state directory. Keep that directory private and
  on a local filesystem. If the process is killed during activation, the
  next run restores the last confirmed link before polling. A failing
  release may be visible briefly during the health check. Keep older
  release directories until no consumers use them. Prune them manually
  while the scheduler is stopped, preserving the active and pending paths.
- Rollback restores the symlink only. Use side-effect-free checks. For
  applications that cache code or run continuously, plan process reloads
  separately. To deploy a source fix, push a new commit or a Git revert.

## Verify inbox delivery

Run this separately from the deployment scheduler. Each invocation with
`--send-test` submits two real synthetic messages (failure then recovery).
It never changes the active release or the incident queue. Use a dedicated
recipient with IMAP over TLS on port 993 and a configured local sendmail.
Supply SB_IMAP_PASSWORD from a secret manager at runtime. Use an app password
where supported. OAuth-only servers require a different reader.

```sh
export SB_IMAP_HOST=imap.example.org SB_IMAP_USER=ops@example.org
# Inject SB_IMAP_PASSWORD into the environment before running.
python3 -B rollout/check_delivery.py --send-test --timeout 120 --interval 5 \
  -- python3 "$PWD/rollout/notify-mail.py" ops@example.org
```

The reader opens INBOX read-only before sending. Each JSON line reports
`accepted` by the hook or `delivered` in INBOX with its unique ID.
Success requires both exact test subjects and their respective IDs in
plain-text bodies. Spam, archived mail and HTML-only messages do not count.
Polling does not mark messages read or resend mail. A nonzero exit can mean
partial delivery. Check the IDs before rerunning. The poll budget begins
after submission. Each hook has a 30-second limit and IMAP uses a separate
20-second socket timeout.

For custom mail hooks, use absolute paths after `--`. The hook runs in a
temporary directory with SB_EVENT containing `"probe": true` and a null
revision. Explicitly label these messages as tests, include the ID on its
own line and set `--failure` and `--recovery` to the two full test subjects
before `--`. Do not point this at a hook that triggers operational actions.
For offline tests run `python3 -B rollout/test_delivery.py`. No account needed.

## Daily delivery checks

Use a dedicated mailbox for the two synthetic messages and a separate
operator address for missing-mail alerts. Disable outbound mail on the
probe account if possible. Give the scheduler a private password file
(mode 600) outside the repository and web root. One state directory
per site and mailbox is required. Keep the state between runs.

Example /etc/checks/mail.json for a host with local sendmail:

```json
{
  "host": "imap.example.org",
  "user": "probe@example.org",
  "passwordFile": "/etc/checks/probe.secret",
  "graceSeconds": 600,
  "notify": ["/usr/bin/python3", "/srv/rollout/notify-mail.py", "probe@example.org"],
  "alert": ["/usr/bin/python3", "/srv/rollout/alert-missing.py", "ops@example.org"]
}
```

Keep daily_delivery.py, check_delivery.py and rollout.py together.
Use trusted absolute hook paths. For custom senders follow the probe
contract above and optionally set a JSON object named `subjects` with
`failure` and `recovery` set to their full expected subjects.

Example crontab (server local time, private log):

```cron
10,25,40 9 * * * umask 077; /usr/bin/python3 -B /srv/rollout/daily_delivery.py /etc/checks/mail.json /var/lib/checks/inbox >> /var/log/checks-mail.log 2>&1
```

- The first invocation each day submits both messages and checks INBOX.
  Later runs reuse accepted IDs and check outstanding mail. A failed
  submission is retried on the next run. Schedule at least one run after
  the grace period following the last submission.
- A successful read after the grace period with missing IDs invokes
  the alert hook once for the group. It receives SB_MISSING as JSON
  with day, stable id and a missing object mapping event names to IDs.
  Return zero on acceptance. Failed alert commands can be retried.
  Deduplicate on id if the receiver supports it. Prefer an independent
  transport if the test sender itself may be down.
- Status is pending, ok or alerted. No success or recovery alert is sent.
  On a new local date the previous state is replaced. Check the log for
  nonzero exits such as login errors, which do not prove missing mail.
  A scheduler outage or a final run before the deadline can leave a day
  unverified. This tests the probe inbox only. Configure retention separately.
- Test offline with `python3 -B rollout/test_daily_delivery.py`.

## Administrator delivery drill

Run this manually after setting up daily checks. It sends **one real test
alert** per invocation. Use a dedicated operations mailbox with IMAP over
TLS and permission to read it. To test an alternative destination, change
both the hook recipient and the mailbox being checked. A pass confirms
delivery to that particular inbox only.

Example /etc/checks/admin.json (keep private, password file mode 600):

```json
{
  "host": "imap.example.org",
  "user": "ops@example.org",
  "passwordFile": "/etc/checks/ops.secret",
  "drillAlert": ["/usr/bin/python3", "/srv/rollout/alert-missing.py", "ops@example.org"]
}
```

```sh
python3 -B rollout/drill.py /etc/checks/mail.json /etc/checks/admin.json \
  --missing recovery --send-test
```

Choose failure or recovery. The drill checks admin inbox access first,
then uses a temporary directory with a simulated expired deadline and one
synthetic delivered result. It searches the real probe inbox for a fresh
ID that was never sent. No daily state is read or written. The normal
alert and probe sender commands are never invoked.

Use a test-aware drillAlert command. It receives SB_MISSING with drill
set to true and must clearly mark the email as a simulation, including
the missing ID in plain text. Set subject in admin.json for a custom exact
subject (default `[StillBroken] [TEST] Missing mail drill`). Hooks run
in a temporary directory. If the host restricts sendmail by working
directory, use a trusted wrapper that changes to the permitted directory.

Look for delivered with the same ID as simulated and accepted. Only a
matching message in the administrator INBOX passes. The default wait is
120 seconds with 5-second polls. A nonzero exit means unconfirmed delivery.
Check the ID before repeating since a message may already be in transit.

## Gmail receipts without an app password

The administrator drill supports Gmail through an existing connector or
OAuth. The daily probe still uses its own dedicated IMAP inbox. Keep the
administrator credentials separate. Prefer a dedicated operations account.
A Gmail read-only grant can read the mailbox, even though this check only
searches for the random ID and requests labels, headers and a snippet.

### Existing Gmail connector

For a trusted search command, put this in admin.json and use the same
drill invocation above. Replace the example paths with your own adapter
and test-aware alert hook. No Google Python libraries are needed.

```json
{
  "gmail": {
    "account": "ops@example.org",
    "connector": ["/opt/site/gmail-search"]
  },
  "drillAlert": ["/usr/bin/python3", "/srv/rollout/alert-missing.py", "ops@example.org"]
}
```

The adapter runs in a temporary directory. With an empty SB_GMAIL_QUERY,
read the connected account profile and return only its address in a JSON
object under account. Fail if disconnected. For a nonempty query, run it
through the authorized connector and write one JSON object to stdout.
Derive account from the connected profile on every call. Example result:

```json
{"account":"ops@example.org","emails":[{"labels":["INBOX"],"subject":"[StillBroken] [TEST] Missing mail drill","snippet":"recovery: 0123456789abcdef0123456789abcdef"}]}
```

Use an empty emails array if still waiting. The adapter must exit nonzero
on errors. Keep credentials out of arguments, stdout and logs. The CLI
does not inherit a chat session's connector. If your connector only runs
inside a host application, pass its trusted search result directly to
the standalone checker via stdin instead. That mode checks a receipt only,
does not verify the account, and never sends. Verify the profile first.

```sh
python3 -B rollout/gmail_receipt.py 0123456789abcdef0123456789abcdef '[StillBroken] [TEST] Missing mail drill' < receipt.json
```

### Direct Gmail API

Follow the [Gmail Python quickstart](https://developers.google.com/workspace/gmail/api/quickstart/python)
to enable Gmail and create a desktop OAuth client. In a virtual environment
on a trusted desktop, run the following with a new private output path:

```sh
python -m pip install google-auth-oauthlib
python -B rollout/gmail_authorize.py /private/client.json /private/gmail-token.json
```

Sign in to the expected account and approve only gmail.readonly. Keep
the token file (including its refresh token) private, mode 600, outside
the repository and web root. Install the dependency on the runner too.
Use the admin.json example above, replacing the connector key and array
inside gmail with `"tokenFile": "/private/gmail-token.json"`. Run:

```sh
python -B rollout/drill.py /etc/checks/mail.json /etc/checks/admin.json --send-test
```

This sends a real test alert after the profile check. The reader checks
INBOX, the exact subject and the full missing ID in the same message.
Put the ID early in the plain-text body because snippets can be truncated.
An absent or truncated ID leaves delivery unconfirmed. The reader never
changes labels or marks messages read. Run offline tests with
`python3 -B rollout/test_gmail.py`.
