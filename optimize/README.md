# Build-time asset optimization

MIT · Node.js 22.12+ · Optional package. The rest of attrip-core does not need these dependencies.

Run `cd optimize && pnpm install --frozen-lockfile && pnpm test` in a checkout.
Use this module in your own build step. Only pass trusted local inputs you may transform.

```js
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { optimizeAsset, checkTransferBudget } from './index.mjs'

await mkdir('public/generated', { recursive: true })
for (const [path, options] of [
  ['poster.png', { type: 'image', width: 640, quality: 82 }],
  ['menu.js', { type: 'script' }]
]) {
  const result = await optimizeAsset(await readFile(path), options)
  if (!result.changed) continue
  await writeFile('public/generated/' + result.filename, result.bytes)
  console.log(path, '/generated/' + result.filename)
}

// Example measurements from equivalent browser runs, in bytes.
console.log(checkTransferBudget(5000000, 900000, 0.8).passed) // true
```

画像は表示幅と画面の解像度に合わせて指定し、元の大きさを上限にWebP化します。
JPEG・PNG・WebPの静止画を対象に、アニメーションや回転情報付き画像は原則そのまま返します。
出力が元より小さいときだけ、ハッシュを含む新しいファイル名を返します。
元ファイルは保持し、対象の表示箇所だけ参照を差し替えてください。メタデータは保持しないので、必要なクレジットを別途表示してください。

Minification uses esbuild on individual UTF-8 JavaScript files. Keep relative imports, integrity hashes,
license notices, load order and CSP in mind when relocating scripts. Apply defer only after testing dependencies.
Measure total transfer in a fresh browser context with the same viewport, connection and interaction sequence.
The budget helper compares measured totals; it cannot detect missing content. Check layout, behavior and credits separately.
