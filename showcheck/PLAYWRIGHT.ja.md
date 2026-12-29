# コピーしたものは、相手にどう届く？

[English](PLAYWRIGHT.md) · [ShowCheck](README.ja.md) · MIT · Node.js 22.12以降

演奏会の一覧で「丘のホール」を選び、リンクをコピーして友達に送った。自分で開き直すと会場は合っている。ところが、友達の画面には**全会場**が出てしまう。会場の指定がURLから抜けても、自分のブラウザには前の選択が残っていた。

## まず手元で試す

```sh
git clone --depth 1 https://github.com/attrip/attrip-core.git
cd attrip-core/showcheck
npm ci --ignore-scripts
./node_modules/.bin/playwright install --no-shell chromium
npm run example:browser
```

[Honoのサンプル](https://github.com/attrip/attrip-core/blob/main/showcheck/examples/concert.mjs)が手元で動きます。最初はコピー内容と相手の画面の会場名に、それぞれ `mismatch` が出ます。URLに `?hall=hill` が入ると `{ copy: [], recipient: [] }` になり、両方の検査に通ります。[ほかの失敗例](https://github.com/attrip/attrip-core/blob/main/showcheck/test/interactions.browser.mjs)も試すには `npm run test:browser` を実行します。

自分のプロジェクトに入れる場合は、[GitHubからShowCheckを導入](README.ja.md#自分のプロジェクトに入れる)し、開発用の依存関係に `playwright` を追加してください。0.3.0以降の `/playwright` から使えます。画像検査とオフライン版は引き続き単独で使えます。

新しいプロジェクトでpnpm 11を使う場合は、次の2行で検証済みの組み合わせを導入できます。

```sh
pnpm add -D 'github:attrip/attrip-core#09d526e34b1b86a31a568654b1acdbda18f95099&path:/showcheck' playwright@1.62.1
pnpm exec playwright install --no-shell chromium
```

## どのボタンが、どの文章をコピーしたか

同じ名前のボタンが3つあるとき、最初と最後が合っていても真ん中のボタンが隣の文章をコピーすることがあります。確認済みの原稿を表示順に並べて、1件ずつ試します。

```js
import assert from 'node:assert/strict'
import { checkCopyButton, installTestClipboard } from '@attrip/showcheck/playwright'

// 新しいテスト専用ページと、自分で管理するテスト用URLを用意します。
await installTestClipboard(page)
await page.goto(guideURL)
const buttons = page.getByRole('button', { name: 'コピー', exact: true })
const snippets = ['一つ目', '二つ目\n  字下げ', '三つ目']
assert.equal(await buttons.count(), snippets.length)
for (const [i, text] of snippets.entries()) {
  assert.deepEqual(await checkCopyButton(buttons.nth(i), text), [], `${i + 1}番目のボタン`)
}
```

標準ではボタンにフォーカスを当ててEnterを押し、操作位置が残るか調べます。次にTabで「続き」へ進む画面なら、第3引数に `{ next: page.getByRole('link', { name: '続き' }) }` を渡します。MacのWebKitではOption＋Tabを使います。クリックは `{ via: 'click' }`、タッチ操作が有効なページでは `{ via: 'tap' }` も選べます。この2つはフォーカスの検査を省きます。

| 検出結果 | 確認すること |
| --- | --- |
| `mismatch` | 文字そのものが違います。ボタンが参照している段落を確認します。 |
| `edge-whitespace` | 先頭か末尾の空白だけが違います。最後に改行が付いていないか確認します。 |
| `whitespace` | 文中の空白にも差があります。字下げや段落の区切りを見直します。 |
| `no-write` / `multiple-writes` | 時間内に書き込みがなかったか、検査中に複数回書き込まれました。 |
| `lost` / `wrong-next` | フォーカスが外れたか、Tabで別の場所に移りました。 |

空白の違いも不一致として報告します。`{ denyWriteText: true }` を渡すと `navigator.clipboard.writeText` の拒否を再現できます。`document.execCommand('copy')` に切り替える実装では、その時点で選択された文字列を調べます。対象はプレーンテキストです。OSの権限画面、独自のcopyイベント、書式付きデータ、別のアプリで実際に貼り付けた結果は別途確認してください。

ページのスクリプトより先に `installTestClipboard` を呼びます。検査用クリップボードはページを閉じるまで有効です。別の書き込みが発生しない状態で、1件ずつ実行してください。操作の間と、その直後の最初の書き込みまでを観測します。操作後に待つ時間は `timeoutMs` で指定でき、初期値は1000ミリ秒です。Playwright自体の操作待ち時間は別です。時間切れの後も処理が残る場合は、新しいページで次を試してください。使い終えたテスト用ページは閉じてください。

### 改行の差を直すには

画面上の段落を丸ごと選択すると、最後に改行が付くことがあります。[`writeText`](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) に渡す文字列を、一時的な読み取り専用の入力欄に入れて選択する方法を [copyPlainTextの例](https://github.com/attrip/attrip-core/blob/main/showcheck/examples/copy-plain-text.mjs) にまとめました。操作後にフォーカスを戻します。読者がコピーボタンを押したときだけ呼び、失敗したら手動でコピーできるようにしてください。代替処理で使っている [execCommandは非推奨](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand)です。従来の処理が不要なサイトでは、通常のコピーに失敗した時点で手動の案内を出せます。

## 相手が初めて開いたときに何が見えるか

```js
import assert from 'node:assert/strict'
import { checkSharedLink } from '@attrip/showcheck/playwright'

// 検査対象のURLと、表示されるはずの内容を別々に用意します。
const issues = await checkSharedLink(browser, {
  open: page => page.goto(sharedURL),
  expected: { hall: '丘のホール', day: '土曜日' },
  viewport: { width: 844, height: 390 }
})
assert.deepEqual(issues, [])
```

実行するたびに、保存データが空の[独立したブラウザ環境](https://playwright.dev/docs/browser-contexts)を作ります。Service Workerを無効にし、検査後に環境を閉じます。`open` では信頼できる検査先だけを開き、渡されたページの `goto` の返り値を返します。ブラウザの対応範囲で `locale`、`hasTouch`、`isMobile` も指定できます。

標準では `expected` のキーを `getByTestId` に渡します。既存のHTMLに合わせるときは、次のような `locate` をオプションに加えます。この中で表示が整うまで待ったり、共有した体験を始めるボタンを押したりできます。

```js
async function locate(page) {
  await page.getByRole('heading', { name: '公演一覧' }).waitFor()
  return { hall: page.locator('#venue'), day: page.locator('#date') }
}
```

各項目について、受け取った側のページに要素が1つあり、Playwrightで表示状態と判定され、`innerText` が一致するか確認します。該当なしは `missing`、複数は `ambiguous`、非表示は `hidden`、文字の違いは `mismatch`、HTTP応答が2xx以外なら `http-status` です。文字の見切れや重なりは画面でも確認してください。

結果には項目名、問題の種類、必要に応じてHTTPステータスが入ります。ブラウザのエラーやトレース、自作の処理には検査データが含まれることがあるので、架空の入力を使ってください。設定やページ移動のエラーは例外として扱います。

関連する事例に[コピー後に操作位置が飛ぶ報告](https://github.com/executablebooks/sphinx-copybutton/issues/230)と[初めてリンクを開いたときに絞り込みが消える報告](https://github.com/opensearch-project/OpenSearch-Dashboards/issues/7677)があります。
