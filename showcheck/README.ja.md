# ShowCheck

「画像を差し替えたのに、Xだけひとつ前の画像だった」。公開前のHTMLやWebアプリのレスポンスで、この見落としを検出します。

[English](README.md) · MIT · JavaScript / TypeScript · コマンドはNode.js 22.12以降で動作

pnpm 11があれば、次の1行で検査できます。`dist/index.html` を手元のHTMLファイルに置き換えてください。

```sh
pnpm --package='github:attrip/attrip-core#path:/showcheck' dlx showcheck dist/index.html
```

JavaScriptのテストからも同じ検査ができます。

```js
import { checkShareImages } from '@attrip/showcheck'

const html = `<head>
  <meta property="og:image" content="https://example.org/poster.jpg?v=2">
  <meta name="twitter:image" content="https://example.org/poster.jpg?v=1">
</head>`

console.log(await checkShareImages(html))
// [{ field: 'twitter:image', issue: 'mismatch', line: 3, column: 3 }]
```

この例では3行目のX用タグに古い版が残っています。**両方が同じ古い画像を指す場合**は、ビルドで生成した画像URLを第2引数に渡すと検出できます。

## ブラウザで試す

```sh
git clone --depth 1 https://github.com/attrip/attrip-core.git
cd attrip-core/showcheck
npm ci --ignore-scripts
npm test
npm run demo
```

生成された `ShowCheck.html` を開きます。「両方古い」を選び、「正しい画像URL」を空欄にしてから、もう一度「両方古い」を押してください。比較に使うURLの有無で結果が変わります。行番号を押すと該当のタグを選択できます。

デモはHTMLファイル1枚で動きます。貼り付けた内容の送信や画像の取得は行いません。

## 自分のプロジェクトに入れる

pnpm 11では[GitHubのサブディレクトリ](https://pnpm.io/package-sources)を直接指定できます。導入した版を固定するには `pnpm-lock.yaml` もコミットします。

```sh
pnpm add -D 'github:attrip/attrip-core#path:/showcheck'
```

npmを使う場合は、上の手順で取得した `attrip-core` がプロジェクトの隣にある状態で、自分のプロジェクトのルートから次を実行します。

```sh
npm pack ../attrip-core/showcheck
npm install --save-dev ./attrip-showcheck-0.1.0.tgz
```

再インストールできるように、生成された `.tgz` もプロジェクトに保管してください。ライブラリが直接使う実行時の依存パッケージは [parse5](https://parse5.js.org/) だけです。

### Honoで公開前に検査する

[Honoのテスト](https://hono.dev/docs/guides/testing)なら、サーバーを立ち上げずに `app.request()` の返り値をそのまま渡せます。

```js
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { checkShareImages } from '@attrip/showcheck'

const app = new Hono()
app.get('/event', c => c.html(`<head>
  <meta property="og:image" content="https://example.org/poster.jpg?v=2">
  <meta name="twitter:image" content="https://example.org/poster.jpg?v=2">
</head>`))

const expected = 'https://example.org/poster.jpg?v=2'
const response = await app.request('/event')
assert.deepEqual(await checkShareImages(response, expected), [])
```

片方の `v=2` を `v=1` に変えると失敗します。別のフレームワークでも `fetch()` などのResponseを渡せます。

### ビルド済みのHTMLを検査する

```sh
./node_modules/.bin/showcheck dist/index.html 'https://example.org/poster.jpg?v=2'
cat dist/index.html | ./node_modules/.bin/showcheck
```

`showcheck [ファイル名|-] [正しい画像URL]` は、UTF-8のファイルか標準入力を読み、結果をJSON配列で返します。終了コードは合格が0、問題ありが1、引数や読み込みのエラーが2です。

## 検査の範囲

`checkShareImages(input: string | Response, expected?: string | URL)` は `Promise<ShareImageIssue[]>` を返します。合格なら空配列です。

- ResponseはHTTP 200かつ `text/html` が対象です。未読のResponseを複製して全文を読みます。読み取りに失敗した場合や第2引数のURLが不正な場合は例外になります。
- HTMLを解析した結果、head直下にあるmetaタグを調べます。[Open Graphの優先順](https://ogp.me/#array)に沿って、`og:image` と `og:image:url` のうち最初のタグを採用します。Xは `name` または `property` に `twitter:image` と明記したタグが1つ必要です。
- 認証情報を含まないHTTPまたはHTTPSの絶対URLが対象です。HTMLの文字参照を復元し、Web標準のURLで正規化します。クエリの順番や `?v=2`、フラグメントの違いも検出します。
- 第2引数を省略すると、先頭のOGP画像を基準にXと照合します。画像の中身、読み込みの成否、SNSのキャッシュ、JavaScriptで後から書き換えた結果は検査対象外です。

| 判定 | 確認すること |
| --- | --- |
| `http-status`、`not-html` | ページの応答コードとContent-Type |
| `missing` | head内のタグの有無 |
| `invalid-url` | 画像の絶対URLとcontent属性 |
| `mismatch` | 指定した画像URLまたは先頭のOGP画像との差 |
| `duplicate` | X用タグを複数出力する設定やテンプレート |

結果には対象の項目名と、タグがある場合は先頭を1とした行番号・列番号が入ります。画像URLは結果に含めません。不具合の報告には架空のURLを使い、問題を再現できる短いHTMLと期待した結果を添えてください。
