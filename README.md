# attrip-core
Review editorial metadata and keep shared images in sync across pages.

下書きの確認と、一覧・トップ・SNSで使う画像の更新漏れをチェックします。

[ShowCheck for HTML](showcheck/README.md) catches outdated share images and descriptions. [ブラウザ版をダウンロード](https://github.com/attrip/attrip-core/raw/refs/heads/main/showcheck/ShowCheck.zip) · [使い方](showcheck/README.ja.md)

[ShowCheck for Playwright](showcheck/PLAYWRIGHT.md) checks what a Copy button writes and what a first-time visitor sees. [コピーした内容と共有相手の画面を試す](showcheck/PLAYWRIGHT.ja.md)

[DidItWork](DIDITWORK.md) compares Git changes with weekday-matched GA4 counts. Gitの変更前後を同じ曜日で比較できます。[28日後の自動測定とメール通知](DIDITWORK.md#scheduled-reports)と[毎日のタイトル改善・自動復元](DIDITWORK.md#daily-title-experiments)にも対応しています。

## What guides us / 開発の原点

Start with a person and a task. A concert poster changes venues, but its image description still sends people to the old hall. Reproduce the mistake, help the editor catch it and check what a reader receives.

使っていて違和感を覚えたら、誰がどこで困るのかを考えます。たとえば演奏会のポスターで会場を変更しても、画像の説明には前の会場が残ることがあります。編集者がその間違いに気づけるようにし、読者に届く情報まで確かめます。

**Example / 例えば**

“The draft looked ready, but nobody had reviewed it.” A filled-in form can still need a human check. A newsletter editor can use the same reminder.

「下書きは完成して見えたけど、まだ誰も読んでいなかった」。項目が全部埋まっていても、人の確認が済んだかを別に確かめます。ニュースレターの編集にも使えます。

## Try it / 試す

Core examples · Node.js 22+ · No dependencies · 以下の基本例は追加パッケージ不要

```sh
git clone https://github.com/attrip/attrip-core.git
cd attrip-core
node demo.mjs
node card-demo.mjs
node --test test.mjs
```

```js
import { review } from './index.mjs'

const draft = {
  title: 'Night sky', body: 'Look east.', category: 'Science',
  cover: 'https://example.org/cover.jpg',
  illustration: 'https://example.org/sky.jpg', reviewed: false
}
console.log(review(draft)) // ['reviewed']
```

Returns fields requiring attention. Checks URL syntax only. The reviewed flag is supplied by the caller. This library cannot establish approval, verify facts or publish.

## ShowCheck

For share tags in raw HTML, see [`checkShareImages`](showcheck/README.md). [HTMLやResponseからOGPとXを直接検査する](showcheck/README.ja.md)

Compare the image shown on a card with the assets allowed there. Pass one observation per item, placement and viewport. The caller supplies the rules and browser measurements. ShowCheck never fetches or republishes an image.

一覧で使える画像と実際の表示を1件ずつ照合します。掲載条件は呼び出し側で指定します。画像の取得や転載は行いません。

```js
import { showCheck } from './index.mjs'

const result = showCheck({
  id: 'hall', surface: 'directory@390',
  allowedIds: ['hall-photo'], imageId: 'generic', fallback: true,
  loaded: true, visible: true
})
console.log(result.issues) // ['missing']
```

Use the same ID for different sizes of a photo. An empty list permits only a known generic fallback. Omit the list when permissions are unknown. Set `loaded` after decoding and `visible` after checking the layout. Multiple issues can apply.

同じ写真の縮小版には同じIDを使います。`allowedIds: []` は共通画像のみ可、未指定は要確認です。`fallback: true` は共通画像と確認した場合だけ指定します。読み込みと表示状態はブラウザで確認して渡します。

| Issue | Meaning / 判定 |
| --- | --- |
| missing | No image or fallback replacing a required photo / 画像なし・専用画像の欠落 |
| not-allowed | ID outside the supplied list / 指定された候補と不一致 |
| load-error | Image failed to load / 読み込み失敗 |
| hidden | Not displayed / 非表示 |
| review | Unknown policy / 掲載条件を要確認 |
| unchecked | Incomplete observations / 読み込み・表示の確認未完了 |

### ShowCheck photo credits / 写真とクレジットの照合

Use one trusted record per item and placement. Compare it with what a visitor sees.
For example, the venue photo changed but the previous photographer is still credited.

```js
import { checkPhotoCredit } from './index.mjs'

const result = checkPhotoCredit({
  id: 'concert-hall', surface: 'news@390',
  expected: { imageId: 'stage', credit: '© A. Lee', source: 'https://example.org/photos/stage' },
  observed: {
    imageId: 'stage', credit: '© J. Park', source: 'https://example.org/photos/stage',
    loaded: true, visible: true, creditVisible: true, count: 1
  }
})
console.log(result.issues) // ['credit-mismatch']
```

Select `expected` from the approved catalog using the item ID. Measure `observed` independently.
Supply `source` (attribution URL), `photoLink` (click destination) and `digest` (file hash)
on both sides to enforce exact matches. Use digests only for identical renditions.
Credit comparisons normalize Unicode NFC and whitespace, preserving case and punctuation.
For a text-only item use `expected: null` and report `observed.count` explicitly.
Missing approval returns `review`. The function does not fetch assets or establish permission.

施設や商品ごとに、掲載を許可された写真IDとクレジットを台帳から取得し、ブラウザで確認した表示と照合します。
出典、写真のリンク先、同じサイズ・形式の画像のハッシュも任意で比較できます。
写真なしを指定した場合は表示枚数が0で、古い写真やクレジットが残っていないことを確認します。
掲載許可は事前に確認してください。

Additional issues include `credit-missing`, `credit-mismatch`, `credit-hidden`, `source`,
`photo-link`, `bytes`, `count` and `unexpected-photo`. Supply the measured count to detect duplicates.

### ShowCheck photo permissions / 写真ごとの掲載許諾と公開後の検査

A museum may allow a photo on a Spanish exhibit page and a French map.
That does not imply permission on the Spanish map. Record each allowed
language and placement **as a pair**. Give every replacement asset a new ID.

スペイン語の展示ページとフランス語の地図で使える写真でも、スペイン語の地図で使えるとは限りません。
写真ごとに言語と掲載面を組にして記録します。画像を差し替えるときは新しい画像IDを使います。

The following example runs in memory. Replace the two callbacks with your
deployment job and browser observations. Run it from the repository root.

```js
import { recordPhotoGrant, publishAndCheckPhotos, checkPublishedPhotos } from './index.mjs'

const photo = { id: 'museum', imageId: 'fossil-v1' }
const history = recordPhotoGrant([], {
  ...photo, revision: 1, evidenceId: 'private-reply-1', decision: 'allow',
  people: 'none', resize: true, translate: false,
  credit: 'A. Lee', source: 'https://example.org/collection/7',
  placements: [
    { language: 'es', surface: 'exhibit' },
    { language: 'fr', surface: 'map' }
  ]
})
const slots = [
  { ...photo, language: 'es', surface: 'exhibit', present: true, resized: true, translated: false },
  { ...photo, language: 'es', surface: 'map', present: false }
]

// A fake site for this example only. Keep actual observations independent.
const site = new Map()
async function publish() {
  site.set('es/exhibit', {
    count: 1, imageId: 'fossil-v1', credit: 'A. Lee',
    source: 'https://example.org/collection/7',
    loaded: true, visible: true, creditVisible: true
  })
}
async function observe({ language, surface }) {
  return site.get(language + '/' + surface) ?? { count: 0 }
}
const result = await publishAndCheckPhotos({ history, slots, publish, observe })
console.log(result.ok) // true
site.set('es/map', site.get('es/exhibit'))
const audit = await checkPublishedPhotos({ history, slots, observe })
console.log(audit.checks[1].issues) // ['unexpected-photo']
```

- **Private history**. Store the returned array privately and atomically. Serialize writes.
  Each revision replaces the previous scope for the same item and photo. Start at 1,
  increment by one and use a distinct evidence ID. Use `hold` for uncertainty or
  `deny` for withdrawal, with `placements: []`. For removal use `present: false`.
  `people` is `none`, `clear` or `unknown`. Unknown consent blocks publication.
- **Preflight**. `checkPhotoGrant(history, slot)` returns an issues array on the result.
  Only supply reviewed decisions. Free-text `conditions` are private notes and are
  not interpreted. Resolve any extra restrictions before setting `allow`.
  The library does not read email, manage storage or infer consent.
- **Deployment**. Include every relevant location, even where this photo must be absent.
  One forbidden request blocks the batch. The publish callback must finish when the
  release is live and throw or return false on failure. The observer checks each
  supplied slot. Throw on a failed page load. Return `count: 0` only after checking
  that this photo is absent. For multiple photos, count matches for each ID.
  Optionally set `digest` on the grant and `photoLink` on the slot to verify both.
- **Operations**. Fail the job or alert on exceptions or `!result.ok`.
  `published` indicates that deployment completed during this call. A failed
  live check does not roll back a deployment. Schedule `checkPublishedPhotos`
  with the latest history to repeat the checks without publishing.

返信の根拠は非公開で保存し、変更・撤回は次の版として追加します。条件が不明なら
`hold` にします。公開前の判定で問題があれば公開処理は走りません。
公開後の検査は指定した場所だけが対象です。非掲載の場所も指定し、取得失敗と
写真なしを区別してください。通知や切り戻しは呼び出し側で行います。

### ShowCheck comment cards / コメントとサムネイルの照合

Build one expected card from a comment and its parent item in your CMS. Independently
read the displayed card from a browser. This example catches a review whose thumbnail
and link were both copied from another venue.

```js
import { checkCommentCard } from './index.mjs'

const result = checkCommentCard({
  id: 'review-7', surface: 'latest@390',
  expected: {
    body: 'Loved the encore!', allowedIds: ['hall-a.jpg', 'hall-a.webp'],
    target: 'https://example.org/a/', discussion: 'https://example.org/a/#reply-7'
  },
  observed: {
    body: 'Loved the encore!', visible: true,
    imageId: 'hall-b.jpg', count: 1, loaded: true, imageVisible: true,
    thumbnailLink: 'https://example.org/b/', target: 'https://example.org/a/',
    discussion: 'https://example.org/a/#reply-7'
  }
})
console.log(result.issues) // ['not-allowed', 'thumbnail-link']
```

- Use the actual excerpt for each surface. NFC and whitespace are normalized. Add
  `date` and `title` on both sides to distinguish similar entries. For identical excerpts,
  also match the row by a stable comment ID or a unique discussion URL.
- Pass absolute URLs including query strings and anchors. The thumbnail and title
  should open `target`; the comment should open `discussion`. Resolve redirects or
  verify HTTP responses separately if needed. The function performs no I/O.
- For file integrity, pass `digest` on both sides for the same rendition.
  Set `allowedIds: null` for an intentional text-only entry with `count: 0`.
  Optionally supply its `badge` text on both sides. Unknown policy returns `review`.
- Iterate over expected rows, leaving `observed` undefined for a missing row.
  Check total row counts separately. Results contain only `id`, `surface` and
  `issues`; use opaque IDs to keep personal data out of logs.

コメントの親記事や商品を台帳から引き、実際に表示された本文・画像・リンク先と比較します。
記事一覧とトップで抜粋の長さが異なる場合は、それぞれに合わせて期待値を作ります。
画像とリンクが一緒に入れ替わっても検出できるよう、画面のリンク先を期待値の取得元に使わないでください。
定期実行、ブラウザ操作、通知はサイト側で設定します。

### ShowCheck card sync / 集合絵の自動更新

A character got a new face, but the gallery still showed the old one. The same problem appears when a podcast changes its guest photos. Use one recipe per work and run `syncCard` from your release hook.

キャラの顔を変えたのに集合絵だけ古い。番組のゲスト写真や作品集でも起きる問題です。作品ごとに素材・レイアウト・掲載先を決め、公開処理から呼び出します。

Run [node card-demo.mjs](card-demo.mjs) locally. Open the printed SVG paths to compare the two covers. The demo writes only to a temporary directory.

`node card-demo.mjs` で架空の惑星を3つ並べます。出力先のSVGを開くと中央の惑星が変わります。初回生成 → 変更なし → 同名素材の更新 → トップだけ古い状態からの修復を手元で試せます。

```js
import { syncCard } from './index.mjs'

// Supply your own storage, renderer and publishing functions.
const result = await syncCard({
  recipe: 'episode-7/grid-v1',
  surfaces: ['directory', 'home', 'og:image', 'twitter:image'],
  previous: await loadManifest(),
  read: readOrderedPhotos,
  render: composeJPEG,
  publish: updateAllReferences,
  observe: readServedImage
})
await saveManifest(result.manifest)
```

| Adapter | Contract / 役割 |
| --- | --- |
| read() | Return an ordered array of `{ id, bytes }` with unique string IDs. 素材を表示順に毎回読み直す |
| render(sources) | Return the composite bytes. タイトルやレイアウトを変えたら recipe も変える |
| publish({ bytes, cardHash, inputHash, surfaces }) | Store the image under a versioned URL and update all references together. 画像のSHA-256をURLに使い、各掲載先をまとめて更新する |
| observe(surface) | Read back bytes from the actual placement, or return null if absent. 公開先の参照をたどり実際の画像を返す。取得エラーは例外にする |

Use non-empty Uint8Array or Buffer values for bytes. All adapters may be async. SHA-256 covers the ordered IDs, file contents and recipe. Identical inputs still trigger a check of every surface. For a read-only audit use `await checkCard({ cardHash, surfaces, observe })` from index.mjs. It returns an array of missing or stale placements. Use identical files across placements or a separate manifest per rendition.

公開直前に素材を再取得し、生成中に変わった場合は中止します。素材が同じでも全掲載先を照合します。バイト単位で比較するため、別サイズや再圧縮版には別の記録を使います。参照先のメタタグと実際の画像を照合でき、SNS側のキャッシュは対象外です。

Only persist the returned manifest after success. Verification failures throw with `error.issues`. The host controls scheduling, access rights, atomic publication, conflict checks at write time and rollback. Keep credentials and unpublished assets outside this repository.

成功時のみ作品ごとに manifest を保存します。公開後の不一致は例外の `issues` に掲載先と理由が入ります。実行のタイミング、書き込み時の競合対策、公開権限、復旧処理は各サイトで設定します。

## Next / 次の課題

Map a WordPress draft to the input fields / WordPressの下書き項目と対応づける

## Contributing / 参加方法

Tell us what you tried, what happened, and what you expected. A plain-language issue is welcome. Use fictional data. For a pull request, add a test that reproduces the problem and run the tests above.

「何をしたら、どうなった。本当はこうなってほしい」と普段の言葉で Issue に書いてください。解決策は思いつかなくても大丈夫です。例には架空のデータを使ってください。修正時は再現テストを追加し、上のコマンドで確認してください。

[MIT](LICENSE)

## StillBroken

Combine issue dates, relevant Git history and live checks. No network calls.
過去の指摘と関連する変更を並べ、実際に再現できたかを掲載面ごとに判定します。

Run from the repository root with Node.js 22+.

```sh
node --input-type=module <<'JS'
import { stillBroken } from './index.mjs'
console.log(stillBroken({
  id: 'banner', reported: '2026-02-03', paths: ['feed.html'],
  history: [{sha:'abc123',date:'2026-02-04',paths:['feed.html']}],
  checks: [{surface:'mobile', date:'2026-02-05', pass:false}]
}).status) // reproduced
JS
```

Provide one latest observation per expected surface, including unavailable
checks with null pass. Use one time zone, exact file paths and YYYY-MM-DD.
Mark initial imports with baseline:true. A failure wins over incomplete
coverage. Missing evidence returns review. All passing returns not-reproduced
for the tested scope only. Supply previous:'not-reproduced' for a comparable
prior run to flag possible regressions. Commit dates alone never prove a fix.

### Check first access with StillBroken

Compare a recorded publication day with the earliest positive page view
in a GA4 Data API report. Run locally on a report filtered to one hostname.
The function makes no network requests and needs no credentials.

```js
import { checkFirstAccess } from './index.mjs'
const report = {
  dimensionHeaders: [{name:'date'}, {name:'pagePath'}],
  metricHeaders: [{name:'screenPageViews'}],
  rows: [{
    dimensionValues: [{value:'20260502'}, {value:'/old/'}],
    metricValues: [{value:'3'}]
  }]
}
const result = checkFirstAccess({
  id: 'demo', paths: ['/demo/', '/old/'], published: '2026-05-03',
  start: '2026-05-01', end: '2026-05-10', checked: '2026-05-11', report
})
console.log(result.status, result.reason, result.first)
// reproduced earlier 2026-05-02
```

Request daily rows in the property's calendar timezone. Set start and end to
the included range. Combine all pages of a single report before checking.
Use `report.incomplete = true` for known collection gaps. Use
`pagePathPlusQueryString` for distinct modes and optionally pass
`ignoreParams: ['lang']`. Only include aliases that identify the same work.
Keep raw reports private, since URLs can contain sensitive query values.

An earlier view flags a discrepancy for investigation. A same-day match
passes within the observed range. Missing evidence, later traffic and a
window starting on or after publication require review. A view can reflect
testing, an older work at the same URL or a tracking change. Verify release
records before editing any date. Use `first` as the earliest observed day
within the supplied rows.

## StillBroken · Discover published works and check GA4 / 新作とGA4の監視

公開済みの作品一覧を毎回読み込むと、前回の監視対象を残したまま新作を追加できます。
1ページの初回表示中に対象の測定IDへ送られる `page_view` を数えます。
実際の閲覧者がゼロだった日も検査できます。GA4の管理画面への到着確認は別途行ってください。

Try the offline example with `node monitor-demo.mjs`. The library needs no browser
dependency. For a live check of a site you operate, export a **trusted** JSON
snapshot from your CMS or build process to `inventory.json`. Replace both the
example origin and the measurement ID.

```json
{
  "site": "https://example.org",
  "measurementId": "G-DEMO",
  "keys": ["mode"],
  "candidates": [
    { "id": "garden", "url": "/garden/", "published": true },
    { "id": "quiz", "url": "/quiz/?mode=easy", "published": true },
    { "id": "draft", "url": "/draft/", "published": false }
  ]
}
```

Run from a local checkout. Keep both JSON files outside the public web root.
The optional runner needs a recent Playwright with WebSocket routing.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node monitor-site.mjs inventory.json state.json
```

毎日、静的サイトのビルド結果やCMSから一覧を生成して上記のコマンドを実行します。
`state.json` は次回も使います。標準出力の `added` が新作、`review` が登録の要確認、
`alerts` が通知の候補です。メールなどへの送信は利用側で設定してください。

- `discoverWorks` accepts stable IDs and explicitly published entries. It keeps
  previous items if the feed shrinks. To retire an item intentionally, remove
  it from both state arrays and the source. Changed URLs under an existing ID
  require review. Use `expected` for a redirect destination, `origins` for
  additional trusted origins, and `keys` for query parameters identifying
  distinct works. Only the normalized target is used for deduplication.
  Library callers may pass an async `resolve(url, candidate)` to look up
  canonical targets. Restrict any requests and redirects to your own sites.
- `ga4Views(url, body)` parses standard Google Analytics `/g/collect` query
  strings and newline-delimited event bodies. `checkPageView` expects views
  from a single fresh navigation. Supply `complete: true` only after observation.
  Zero events means `missing`, multiple views to the selected ID mean
  `duplicate`. Other outcomes include `wrong-destination`, `wrong-location`,
  and `incomplete`. An interrupted check preserves the last failure.
- The runner intercepts analytics requests before delivery. It permits GETs
  to the configured origins and Google Tag Manager scripts, blocks other
  requests, and waits `waitMs` (default 3000) after DOM readiness. Adapt it
  for consent flows, delayed tags, external dependencies, client-side route
  changes or first-party collection. Use an isolated test environment.
  Avoid secrets in URLs and IDs. Keep raw requests private.
- Run one job at a time. Exit 0 means clear, 2 means unresolved issues,
  and 1 means execution failure. Forward alert transitions to your own
  notifier. Persistent identical failures remain visible in the exit code.
  `failure` signals a new or changed failure, `review` an incomplete check,
  and `recovered` a passing check following a failure.

## [StillBroken rollout](rollout/README.md)

Poll a trusted GitHub branch, verify every configured target with the candidate,
and switch releases atomically. If the activation check fails, restore the previous link.

GitHubの更新を検出し、候補版で全作品を検査します。全件合格したときだけ
配信先を切り替え、反映直後の確認に失敗した場合は直前の版に戻します。
[未検査分の再試行と失敗・復旧通知](rollout/README.md)も設定できます。
[メール到達検査](rollout/README.md#verify-inbox-delivery)では、失敗・復旧のテストメールを送り、受信箱で件名と通知IDを照合します。
[専用受信箱での日次検査](rollout/README.md#daily-delivery-checks)では、猶予時間後にも届いていないメールだけをまとめて管理者に知らせます。
[未着の模擬テスト](rollout/README.md#administrator-delivery-drill)では、管理者宛ての警告が実際に受信箱に届いたかを確認できます。
[管理者のGmailで受信確認する方法](rollout/README.md#gmail-receipts-without-an-app-password)では、既存のGmail連携またはOAuthを使えます。Googleのアプリパスワードは不要です。

```sh
python3 -B rollout/test_gmail.py
python3 -B rollout/test_drill.py
python3 -B rollout/test_daily_delivery.py
python3 -B rollout/test_delivery.py
python3 -B rollout/test_rollout.py
```

## Asset optimization / 画像とJavaScriptの軽量化

[Optional build helpers](./optimize/) for WebP thumbnails, JavaScript minification and transfer budgets.
