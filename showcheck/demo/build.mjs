import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild-wasm'
import { zipSync } from 'fflate'

const root = new URL('../', import.meta.url)
const read = path => readFile(new URL(path, root), 'utf8')
const { outputFiles } = await build({
  entryPoints: [new URL('demo/app.mjs', root).href],
  // Resolve explicit ESM imports without scanning directories above the checkout.
  plugins: [{
    name: 'local-esm',
    setup(api) {
      api.onResolve({ filter: /.*/ }, ({ path, importer }) => ({
        path: path.startsWith('.') ? new URL(path, importer).href : import.meta.resolve(path),
        namespace: 'esm'
      }))
      api.onLoad({ filter: /.*/, namespace: 'esm' }, async ({ path }) => ({ contents: await read(path) }))
    }
  }],
  bundle: true,
  write: false,
  minify: true,
  platform: 'browser',
  format: 'iife'
})

const licenses = await Promise.all([
  read('LICENSE'), read('node_modules/parse5/LICENSE'), read('node_modules/entities/LICENSE')
])
const html = (await read('demo/page.html'))
  .replace('/* styles */', await read('demo/style.css'))
  .replace('/* bundle */', () => outputFiles[0].text)
const page = new TextEncoder().encode(html + '\n<!--\n' + licenses.join('\n') + '\n-->\n')
await writeFile(new URL('ShowCheck.html', root), page)
// Editors can download a single file without Node. A fixed date makes the ZIP reproducible.
const zip = zipSync({ 'ShowCheck.html': page }, { mtime: new Date(2000, 0, 1) })
await writeFile(new URL('ShowCheck.zip', root), zip)
console.log('Open ShowCheck.html in a browser. No server required.')
