# ShowCheck

Catch a stale X image before you ship. Check an HTML string or a Fetch Response against the image URL from your build.

[日本語](README.ja.md) · MIT · ESM + TypeScript declarations · Node.js 22.12+ for the CLI

Check a built page in one command with pnpm 11. Replace `dist/index.html` with your HTML file.

```sh
pnpm --package='github:attrip/attrip-core#path:/showcheck' dlx showcheck dist/index.html
```

In JavaScript, a stale X image points to the exact tag.

```js
import { checkShareImages } from '@attrip/showcheck'

const html = `<head>
  <meta property="og:image" content="https://example.org/poster.jpg?v=2">
  <meta name="twitter:image" content="https://example.org/poster.jpg?v=1">
</head>`

console.log(await checkShareImages(html))
// [{ field: 'twitter:image', issue: 'mismatch', line: 3, column: 3 }]
```

**Both tags can be wrong together.** Pass a trusted URL as the second argument to catch that case. Use your release manifest as the source of truth.

## Try the offline demo

```sh
git clone --depth 1 https://github.com/attrip/attrip-core.git
cd attrip-core/showcheck
npm ci --ignore-scripts
npm test
npm run demo
```

Open `ShowCheck.html` in a browser. Choose **Both stale**, clear the expected URL, then put it back. Select a line number to jump to the tag. The standalone file works offline and keeps pasted HTML in your browser.

## Use it in another project

With pnpm 11, install the [GitHub subdirectory](https://pnpm.io/package-sources) and commit your lockfile to keep the selected revision.

```sh
pnpm add -D 'github:attrip/attrip-core#path:/showcheck'
```

With npm, use a checkout of this repository. From your application's root, with `attrip-core` next to it, run

```sh
npm pack ../attrip-core/showcheck
npm install --save-dev ./attrip-showcheck-0.1.0.tgz
```

Keep the tarball with your project for repeatable installs. The package is distributed here on GitHub. Its only direct runtime dependency is [parse5](https://parse5.js.org/).

### Test a route

A complete [Hono test](https://hono.dev/docs/guides/testing) using the app's in-memory response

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

You can also pass a response from `fetch()` or the UTF-8 source of a generated HTML file. The library itself makes no requests. Hono is only used in examples and tests.

### Test a static build

```sh
./node_modules/.bin/showcheck dist/index.html 'https://example.org/poster.jpg?v=2'
cat dist/index.html | ./node_modules/.bin/showcheck
```

`showcheck [file|-] [expected-image-url]` reads a local file or stdin and prints a JSON array. Exit codes are 0 for a pass, 1 for findings and 2 for usage or input errors. A URL in the first position is treated as a file path.

## What counts as a match?

`checkShareImages(input: string | Response, expected?: string | URL)` returns a promise of `ShareImageIssue[]`. An empty array means the policy passed.

- A Response must have status 200 and media type `text/html`. The checker reads a clone in full, leaving the original readable. Use a fresh response and a finite page. Body read errors and invalid expected URLs reject the promise.
- Only direct meta tags in the parsed HTML head count. The [first Open Graph image](https://ogp.me/#array) wins, including the `og:image:url` alias. A second OG image is allowed. An explicit `twitter:image` is required, using `name` or `property`.
- Both tags must use absolute HTTP(S) URLs without credentials. HTML entities are decoded and URLs normalized with the Web URL API. Query parameters, their order and fragments count. Without an expected URL, the first OG tag supplies the reference. If it is invalid, the check reports it and never substitutes a later tag.
- This is a strict URL check for sites that intend to share one image. Image bytes, loading, social caches, JavaScript changes and platform-specific fallback behavior are outside its scope.

| Issue | Where to look |
| --- | --- |
| `http-status`, `not-html` | Check the route and its response headers first. |
| `missing` | Add the named tag to the head. |
| `invalid-url` | Check the tag's content and the site's absolute asset base. |
| `mismatch` | Compare the tag with the expected URL or the first OG image. |
| `duplicate` | Remove the second X image tag or fix the template emitting it. |

Diagnostics identify the field and, when a tag exists, its one-based line and column. They omit image URLs. If you report a bug, please include a small fictional HTML example and the result you expected.
