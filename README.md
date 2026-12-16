# attrip-core
Check editorial metadata before publishing AI-assisted drafts.

下書きの未入力項目と人による確認の有無を調べます。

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

Open an issue with a minimal fictional input and expected output. For a pull request, add a test that reproduces the problem and run the tests above.

架空の入力と期待する結果を Issue に書いてください。修正時は再現テストを追加し、上のコマンドで確認してください。

[MIT](LICENSE)
