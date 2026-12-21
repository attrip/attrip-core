# DidItWork

Compare a Git change against daily counts from GA4 or other sources.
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
