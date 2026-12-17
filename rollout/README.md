# StillBroken rollout

サイトごとに検査対象と配信ファイルを選ぶ、小さな更新ツールです。
Python 3.9以降、Git、シンボリックリンクとファイルロックを使えるPOSIX環境が必要です。
1回の実行で1回確認します。サーバーで定期実行すれば、開発用PCの起動は不要です。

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
  those outputs to your own alert system. The tool sends no emails.
- One lock covers each state directory. Keep that directory private and
  on a local filesystem. If the process is killed during activation, the
  next run restores the last confirmed link before polling. A failing
  release may be visible briefly during the health check. Keep older
  release directories until no consumers use them. Prune them manually
  while the scheduler is stopped, preserving the active and pending paths.
- Rollback restores the symlink only. Use side-effect-free checks. For
  applications that cache code or run continuously, plan process reloads
  separately. To deploy a source fix, push a new commit or a Git revert.
