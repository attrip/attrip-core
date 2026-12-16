# attrip-core
Check editorial metadata before publishing AI-assisted drafts.

下書きの未入力項目と人による確認の有無を調べます。

## What guides us / 開発の原点

We start with something that felt wrong in use. We reproduce it, look for another person who might hit the same problem, and test the smallest change that helps both.

自分で使って「ここが変だな」と感じたら、まずその場面を再現します。同じことで困りそうな人を探し、両方に役立つ小さな改善を試します。

**Example / 例えば**

“The draft looked ready, but nobody had reviewed it.” A filled-in form can still need a human check. A newsletter editor can use the same reminder.

「下書きは完成して見えたけど、まだ誰も読んでいなかった」。項目が全部埋まっていても、人の確認が済んだかを別に確かめます。ニュースレターの編集にも使えます。

## Try it / 試す

Node.js 22+ · No dependencies · 追加パッケージ不要

```sh
git clone https://github.com/attrip/attrip-core.git
cd attrip-core
node demo.mjs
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

## Next / 次の課題

Map a WordPress draft to the input fields / WordPressの下書き項目と対応づける

## Contributing / 参加方法

Tell us what you tried, what happened, and what you expected. A plain-language issue is welcome. Use fictional data. For a pull request, add a test that reproduces the problem and run the tests above.

「何をしたら、どうなった。本当はこうなってほしい」と普段の言葉で Issue に書いてください。解決策は思いつかなくても大丈夫です。例には架空のデータを使ってください。修正時は再現テストを追加し、上のコマンドで確認してください。

[MIT](LICENSE)
