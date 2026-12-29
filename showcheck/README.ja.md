# ShowCheck

演奏会の会場が変わりました。新しいポスターを載せても、画像の説明に前の会場が残っていたら、説明を頼りにする人はどこへ向かうでしょうか。

**[ブラウザ版をダウンロード（ZIP）](https://github.com/attrip/attrip-core/raw/refs/heads/main/showcheck/ShowCheck.zip)**。展開して `ShowCheck.html` を開き、「見本の説明を直す」を押してみてください。会場名がそろえば成功です。インストールは不要です。

自分のページで試すには、ページのソースをHTML欄に貼り、画像URLと説明の欄を自分の内容に置き換えます。貼り付けたHTMLはブラウザの中でだけ検査します。サイトに変更は加えません。

[English](README.md) · MIT · JavaScript / TypeScript · コマンドはNode.js 22.12以降で動作

**[コピーした内容と共有相手の画面をPlaywrightで検査する](PLAYWRIGHT.ja.md)**。「コピー済み」と出たのに隣の例文が入る。会場を選んでリンクを送ったのに、相手には全会場が表示される。こうした問題を手元で試せるHonoのサンプルがあります。

## 共有画像と説明を確認する

画像を差し替えた後も以前の説明が残る事例は、[Jetpackの公開報告](https://github.com/Automattic/jetpack/issues/56545)にもあります。ShowCheckはOpen GraphとXの共有画像を対象に、編集者が確認した説明と配信前後のHTMLを照合します。

| 目的 | JavaScriptの第2引数 | コマンドのオプション |
| --- | --- | --- |
| 画像URLだけを照合する | 省略、または正しい画像URL | オプションなし |
| 両方に説明があるか確認する | `{ alt: true }` | `--alt` |
| 説明を確認済みの文章と比べる | `{ url, alt: '夏の演奏会の会場は丘のホール' }` | `--alt-file poster.txt` |

pnpm 11があれば、次の1行で説明の有無を検査できます。古いキャッシュの影響を避けるため、例ではShowCheck 0.3.0を指定しています。`dist/index.html` を手元のHTMLファイルに置き換えてください。

```sh
pnpm --package='github:attrip/attrip-core#09d526e34b1b86a31a568654b1acdbda18f95099&path:/showcheck' dlx showcheck --alt dist/index.html
```

説明が両方にあっても、内容が古いことがあります。画像を見て正しい説明をUTF-8の `poster.txt` に書き、`--alt` を `--alt-file poster.txt` に替えて試してください。媒体ごとに文章を変える場合は、JavaScriptで `{ alt: { og: '丘のホールで夏の演奏会', twitter: '夏の演奏会は丘のホールで開催' } }` を渡せます。

画像そのものの解釈、本文の `<img alt>`、SNSや読み上げソフトの挙動は検査対象外です。X専用タグの欠落は、そのサービスで説明が読まれないことを意味しません。

## 画像URLの検査

```sh
pnpm --package='github:attrip/attrip-core#09d526e34b1b86a31a568654b1acdbda18f95099&path:/showcheck' dlx showcheck dist/index.html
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

## ブラウザ版をソースから作る

```sh
git clone --depth 1 https://github.com/attrip/attrip-core.git
cd attrip-core/showcheck
npm ci --ignore-scripts
npm test
npm run demo
```

生成された `ShowCheck.html` を開きます。「両方古い」を選び、「正しい画像URL」を空欄にしてから、もう一度「両方古い」を押してください。比較に使うURLの有無で結果が変わります。行番号を押すと該当のタグを選択できます。

デモはHTMLファイル1枚で動きます。画像を取得しません。配布する `ShowCheck.zip` には同じHTMLが入ります。GitHub Actionsで再生成したZIPと一致するかを検査します。

## 自分のプロジェクトに入れる

pnpm 11では[GitHubのサブディレクトリ](https://pnpm.io/package-sources)を直接指定できます。導入した版を固定するには `pnpm-lock.yaml` もコミットします。

```sh
pnpm add -D 'github:attrip/attrip-core#09d526e34b1b86a31a568654b1acdbda18f95099&path:/showcheck'
```

npmを使う場合は、上の手順で取得した `attrip-core` がプロジェクトの隣にある状態で、自分のプロジェクトのルートから次を実行します。

```sh
npm pack ../attrip-core/showcheck
npm install --save-dev ./attrip-showcheck-0.3.0.tgz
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

`showcheck [--alt | --alt-file 説明ファイル] [ファイル名|-] [正しい画像URL]` は、UTF-8のファイルか標準入力を読み、結果をJSON配列で返します。終了コードは合格が0、問題ありが1、引数や読み込みのエラーが2です。

## 検査の範囲

`checkShareImages(input, expected?)` は結果の配列をPromiseで返します。`input` はHTML文字列またはResponse、`expected` はURL文字列、URLオブジェクトまたは `ShareImageOptions` です。合格なら空配列です。

- ResponseはHTTP 200かつ `text/html` が対象です。未読のResponseを複製して全文を読みます。読み取りに失敗した場合や第2引数のURLが不正な場合は例外になります。
- HTMLを解析した結果、head直下にあるmetaタグを調べます。[Open Graphの優先順](https://ogp.me/#array)に沿って、`og:image` と `og:image:url` のうち最初のタグを採用します。Xは `name` または `property` に `twitter:image` と明記したタグが1つ必要です。
- 認証情報を含まないHTTPまたはHTTPSの絶対URLが対象です。HTMLの文字参照を復元し、Web標準のURLで正規化します。クエリの順番や `?v=2`、フラグメントの違いも検出します。
- 第2引数を省略すると、先頭のOGP画像を基準にXと照合します。画像の中身、読み込みの成否、SNSのキャッシュ、JavaScriptで後から書き換えた結果は検査対象外です。

| 判定 | 確認すること |
| --- | --- |
| `http-status`、`not-html` | ページの応答コードとContent-Type |
| `missing` | head内のタグの有無 |
| `empty` | 説明が空か、空白だけになっていないか |
| `invalid-url` | 画像の絶対URLとcontent属性 |
| `mismatch` | 画像URLまたは確認済みの説明との差 |
| `duplicate` | X用の画像や同じ画像の説明を複数出力する設定 |

説明の検査では、先頭のOGP画像に続く `og:image:alt` と、`twitter:image:alt` を確認します。次のOGP画像の説明は流用しません。HTMLの文字参照を復元し、UnicodeのNFC正規化と前後・連続する空白の整理をして照合します。

結果には対象の項目名と、タグがある場合は先頭を1とした行番号・列番号が入ります。画像URLや説明文は結果に含めません。不具合の報告には架空のURLを使い、問題を再現できる短いHTMLと期待した結果を添えてください。
