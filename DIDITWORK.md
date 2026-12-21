# DidItWork

Compare a Git change against daily counts from GA4 or other sources.
[Scheduled reports / サーバーでの自動測定](#scheduled-reports)

## Offline comparison

Requires Node.js 18+ and a local Git checkout. No network requests or credentials.
Use a trusted input file. Replace the hash with a commit in your checkout.

Gitの変更前後を同じ曜日で比較します。公開日を除き、翌日から指定日数を集計します。
日時はGA4プロパティのタイムゾーンに合わせてください。実際の公開日がコミット日と
違う場合は published を指定します。省略時はコミッターの現地日付を使います。

```json
{
  "repo": ".",
  "series": {
    "home": {"ga4":"report.json","field":"screenPageViews","paths":["/"]}
  },
  "changes": [
    {"label":"Homepage","sha":"abc1234","published":"2025-01-01","days":2,"metric":"home","breaks":[]}
  ]
}
```

Run `node diditwork.mjs input.json` from the directory containing your data.
Run tests with `node --test diditwork.test.mjs`.

Use a complete GA4 Data API runReport JSON response filtered to one site,
with date and pagePath dimensions. Use additive metrics only. Omit paths
to include all rows. For shared paths with different query strings, normalize
the intended URLs separately and supply daily totals instead. For example,
replace the home object above with the following to try a 25% increase.

```json
{"2024-12-26":3,"2024-12-27":1,"2025-01-02":0,"2025-01-03":5}
```

The baseline is the nearest equal-length block ending before the change
and starting on the same weekday as the observation window. Seven days
therefore compare to two weeks earlier. Default length is seven days.
Missing days are unknown. Supply explicit zeros only for verified coverage.
List tracking changes as ISO dates in breaks. A measurement change between
the windows, incomplete data or zero baseline suppresses percentage output.
Keep raw reports and private Git paths out of public repositories.

結果は観測値です。流入元、同時期の別の改修、母数や計測条件を確認し、
クリック率や再挑戦率を調べるときは対応するイベントと分母を別途用意してください。

## Scheduled reports

改善を公開した日を登録すると、サーバーだけで28日後に速報、32日後に確報をメールで送れます。
日付は公開翌日を1日目とし、公開日を含まない同じ曜日の期間と比較します。
例えば1月1日の変更なら、確報は前年11月28日〜12月25日と1月2日〜29日を比較します。
増減は観測値です。施策が原因とは断定できません。

### Server setup

Use Node 18+ on a Linux server with cron, flock and a configured sendmail-compatible
transport. Keep trusted configuration, credentials and state outside the web root
and Git. Restrict the directory to the cron user (0700). Use absolute paths.
Save one job per improvement as `/srv/reports/story.json` and change the example values.

```json
{
  "id": "story-intro",
  "published": "2026-01-01",
  "url": "https://example.org/story/",
  "keyword": "example story",
  "related": "https://example.org/guide/",
  "timeZone": "Asia/Tokyo",
  "days": 28,
  "lag": 3,
  "delay": 4,
  "breaks": [],
  "to": "editor@example.org",
  "stateDir": "/srv/reports/state",
  "source": ["/usr/bin/node", "/opt/attrip-core/diditwork-google.mjs", "/srv/reports/google.json"]
}
```

For Google reports, set up read access to the GA4 property and/or Search Console
site and enable the relevant APIs. Save `/srv/reports/google.json` as follows.

```json
{
  "property": "123456789",
  "site": "sc-domain:example.org",
  "tokenCommand": ["/srv/reports/access-token"]
}
```

Supply your own noninteractive token helper. It must print only a fresh OAuth
access token with analytics.readonly and/or webmasters.readonly scopes.
Omit property or site to disable that source. Use the GA4 reporting time zone.
Search Console uses Pacific dates, so day boundaries can differ.
GA4 matches host and exact path (query strings ignored). Optional related
counts same-origin destination views and sessions with the exact page referrer.
Sessions are summed daily and can span midnight. Search uses the exact canonical
URL and optional exact keyword. Search filtering may omit anonymized queries.
On days with site traffic, missing filtered rows count as zero. Sites with
genuine zero-traffic days can supply verified zeros via a custom source.

Preview with a historical job first. Dry runs invoke the source but never send
mail or write state. The optional date simulates the server clock.

```sh
/usr/bin/node /opt/attrip-core/diditwork-server.mjs /srv/reports/story.json --dry-run 2026-02-02
```

Install in the server user's crontab (server clock). Use the same lock for
manual runs. Keep it scheduled to catch up after downtime.

```cron
0 18,21 * * * /usr/bin/flock -n /srv/reports/story.lock /usr/bin/node /opt/attrip-core/diditwork-server.mjs /srv/reports/story.json
```

- Day 28 sends a preview through at most today minus lag days, shortening both
  windows until complete. Day 32 (days + delay) requires both full periods.
  Late starts skip the preview. Use delay >= lag >= 1 and lag <= days.
- Missing coverage or source failure at final sends one delay notice and retries
  on later runs. Monitor nonzero exits for transport or setup failures.
  Dates in breaks suppress percentages across tracking changes, as does a zero baseline.
- Each successful handoff stores a private JSON report per id, publication date
  and phase. Keep the state persistent and use a unique id for each change.
  Default sender is sendmail -i -t. Override sender with an argv array accepting
  a MIME message on stdin. Exit zero means accepted, not verified inbox delivery.
  A crash after handoff but before state rename can repeat a message.
- To use another analytics service, replace source with an argv array.
  It receives JSON on stdin with url, start, end (inclusive), timeZone and optional
  keyword and related. Return JSON on stdout with the same metrics every run,
  for example `{"series":{"views":{"2026-01-02":12,"2026-01-03":0}}}`.
  Include all measured dates for both windows. Omit unknown days or use null.
  Exit nonzero on errors. Commands execute with the cron user's permissions.

## Daily title experiments

毎日、記事候補から最大1件を選んでタイトルだけを変更します。変更前のタイトルと版を
保存し、7日間の速報と28日間の結果を集計します。別の日に2回悪化を確認し、
変更後の版がそのままなら元のタイトルへ戻します。公開後の確認と他者の編集の保護には
サイト側の連携が必要です。対象記事と新タイトルの作り方はサイトごとに指定できます。

### Try it locally

Run from the repository root with Node 18+. The demo edits a temporary JSON
record and advances a simulated clock. It needs no credentials or network.

```sh
node examples/daily-demo.mjs
node --test diditwork-daily.test.mjs
```

Expect watching → preview → decline → restored. The example uses synchronous
JavaScript callbacks. For cron, save a trusted configuration outside the web root
and use absolute paths to the commands below.

```json
{
  "stateDir": "/srv/editor/private/jobs",
  "timeZone": "Asia/Tokyo",
  "adapter": ["/srv/editor/site-adapter"],
  "source": ["/usr/bin/node", "/opt/attrip-core/diditwork-google.mjs", "/srv/editor/google.json"],
  "breaks": [],
  "paused": false
}
```

```sh
node diditwork-daily.mjs /srv/editor/config.json --dry-run
```

By default only list, read and analytics run. Inspect the selected title and
baseline, then test on staging before enabling the explicit live flag.
Schedule after analytics refresh. This example uses the server clock.

```cron
5 7,13 * * * /usr/bin/node /opt/attrip-core/diditwork-daily.mjs /srv/editor/config.json --live
```

### Connecting a CMS

Supply an executable adapter reading one JSON request on stdin and printing
one JSON response on stdout. All requests include op and today. See
[the local example](examples/daily-demo.mjs) for the four operations.

- **list** returns an array of eligible public posts and proposed plain-text
  titles. Limit this list to allowed posts. Exclude drafts, sensitive content,
  locked posts and active experiments. Never take a proposed title directly
  from untrusted search terms.
- **read** receives id. Return title, url and revision. Use a nonempty string
  revision that changes on any edit, including a change to publication status.
- **replace** receives id, url, expectedRevision and title. Atomically check
  the revision, canonical URL, public status and edit permissions at write time.
  Change only the title, purge relevant caches and return a fresh revision
  as `{"revision":"v43"}` or `{"conflict":true}` without writing. Use the same
  operation for restore. A separate read followed by a blind update is unsafe.
- **visible** receives id, url and title. Check the public heading and metadata
  on the allowed host. Return `{"ok":true}` only on a match. Bound all network
  calls. Each command invocation has a 120-second timeout.

Example list response using last 28 days of metrics and revenue in JPY.

```json
[{
  "id":"guide", "url":"https://example.org/city/", "revision":"v42",
  "updated":"2025-01-01", "title":"City guide",
  "newTitle":"City guide with a walking map",
  "impressions":1200, "clicks":8, "views":90, "revenue":12
}]
```

Priority is the gap to 2% CTR times (revenue + 5) / (views + 100).
Provide a positive numeric score instead to use another currency or strategy.
Highest eligible score wins. Skip updates in the last 35 days and previously
attempted IDs or URLs for 90 days. No eligible candidate means no write.

### Measurement and recovery

Use both Google properties in the scheduled report setup above, or provide
a source reading url, start, end and timeZone and returning daily counts
as `{"series":{"clicks":{},"impressions":{},"views":{}}}`. Fill each object
with ISO dates and nonnegative numbers. Explicit zero means measured zero.
Omit unknown dates. Google uses site-wide coverage as a proxy for filtered
zero rows. For stricter coverage use your own source. Add known tracking
disruptions to breaks as ISO dates.

- Require 300 impressions, one click and six views in the weekday-matched
  28-day baseline. Day 10 checks seven days. Day 31 checks 28 days.
  Incomplete data or a tracking break prevents rollback.
- Roll back only if impressions retain at least 70%, clicks and views both
  fall by at least half and CTR falls. Repeat the check on a later calendar
  day over the same windows. Stop after day 45. These are heuristics.
- Keep one private persistent stateDir per site on a single host. Set paused
  to true to stop new experiments while still monitoring existing ones.
  Disable cron to stop all writes. Monitor exit codes and dated JSON journals.
  The original title, revisions, comparison windows and results stay there.
- After a crash, check the process before removing a stale .daily.lock.
  A publishing or restoring journal indicates an uncertain write. Check
  CMS history and the public page manually. The runner never blindly replays
  that write. A verifying journal retries visibility checks. Review conflict
  and check-restore manually. Keep journals to preserve cooldowns.
