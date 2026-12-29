import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { checkShareImages } from '@attrip/showcheck'

const cover = 'https://example.org/event.jpg?v=2'
const old = 'https://example.org/event.jpg?v=1'
const og = url => `<meta property="og:image" content="${url}">`
const x = url => `<meta name="twitter:image" content="${url}">`

test('a stale X image in a Hono response points to the offending tag', async () => {
  const app = new Hono()
  app.get('/event', c => c.html(`<head>
  ${og(cover)}
  ${x(old)}
</head>`))

  const response = await app.request('/event')
  assert.deepEqual(await checkShareImages(response), [
    { field: 'twitter:image', issue: 'mismatch', line: 3, column: 3 }
  ])
})

test('aligned images pass in static HTML', async () => {
  assert.deepEqual(await checkShareImages(og(cover) + x(cover)), [])
})

test('a release URL catches two identical but outdated references', async () => {
  assert.deepEqual(await checkShareImages(og(old) + '\n' + x(old), cover), [
    { field: 'og:image', issue: 'mismatch', line: 1, column: 1 },
    { field: 'twitter:image', issue: 'mismatch', line: 2, column: 1 }
  ])
})

test('the first OG image wins even if a later image matches the release', async () => {
  const page = og(old) + og(cover) + x(cover)
  assert.deepEqual(await checkShareImages(page, new URL(cover)), [
    { field: 'og:image', issue: 'mismatch', line: 1, column: 1 }
  ])
  assert.deepEqual(await checkShareImages(og(cover) + og(old) + x(cover), cover), [])
})

test('missing tags stay missing when lookalikes occur outside the active head', async () => {
  const html = `<!doctype html><head>
    <script>const tag = '${og(cover)}'</script>
    <!-- ${og(cover)} -->
    <template>${x(cover)}</template>
    <title>${x(cover)}</title>
    <noscript>${og(cover)}</noscript>
  </head><body>${og(cover)}${x(cover)}</body>`
  assert.deepEqual(await checkShareImages(html), [
    { field: 'og:image', issue: 'missing' },
    { field: 'twitter:image', issue: 'missing' }
  ])
})

test('explicit tags are required even when a client could fall back to OG', async () => {
  assert.deepEqual(await checkShareImages(og(cover)), [
    { field: 'twitter:image', issue: 'missing' }
  ])
  assert.deepEqual(await checkShareImages(x(cover)), [
    { field: 'og:image', issue: 'missing' }
  ])
})

test('the og:image:url alias participates in first-image order', async () => {
  const page = `<META content='${old}' PROPERTY='og:image:url'>` + og(cover) + x(cover)
  assert.deepEqual(await checkShareImages(page, cover), [
    { field: 'og:image', issue: 'mismatch', line: 1, column: 1 }
  ])
})

test('a second X tag is ambiguous even when the first is current', async () => {
  const page = og(cover) + x(cover) + '\r\n  ' + x(old)
  assert.deepEqual(await checkShareImages(page), [
    { field: 'twitter:image', issue: 'duplicate', line: 2, column: 3 }
  ])
})

test('URL comparison decodes HTML once and preserves the version query', async () => {
  const release = 'https://example.org/cards/summer.jpg?v=2&lang=ja'
  const page = `<meta property="og:image" content=" https://EXAMPLE.ORG:443/cards/summer.jpg?v=2&amp;lang=ja ">
    <meta content='https://example.org/cards/summer.jpg?v=2&#38;lang=ja' name="twitter:image">`
  assert.deepEqual(await checkShareImages(page, release), [])
})

test('a CMS using property for X tags still reports outdated URLs', async () => {
  const html = og(cover) + '\n' + `<meta property="twitter:image" content="${old}">`
  assert.deepEqual(await checkShareImages(html), [
    { field: 'twitter:image', issue: 'mismatch', line: 2, column: 1 }
  ])
})

test('a missing content attribute and an empty tag are both invalid', async () => {
  assert.deepEqual(await checkShareImages('<meta property="og:image">\n' + x('  ')), [
    { field: 'og:image', issue: 'invalid-url', line: 1, column: 1 },
    { field: 'twitter:image', issue: 'invalid-url', line: 2, column: 1 }
  ])
})

test('two identical non-public URLs cannot pass by matching each other', async () => {
  for (const value of ['/cat.png', 'file:///cat.png', 'data:,cat', 'http://', 'https://a:b@example.org/cat']) {
    assert.deepEqual(await checkShareImages(og(value) + '\n' + x(value)), [
      { field: 'og:image', issue: 'invalid-url', line: 1, column: 1 },
      { field: 'twitter:image', issue: 'invalid-url', line: 2, column: 1 }
    ])
  }
})

test('invalid release URLs fail as caller errors without echoing private values', async () => {
  for (const expected of ['', null, false, 'https://guest:secret@example.org', 'invalid-secret']) {
    await assert.rejects(checkShareImages(og(cover) + x(cover), expected),
      error => error instanceof TypeError && !error.message.includes('secret'))
  }
})

test('an error page or partial response cannot pass on matching template tags', async () => {
  for (const status of [206, 301, 404, 503]) {
    const page = new Response(og(cover) + x(cover), { status, headers: { 'content-type': 'text/html' } })
    assert.deepEqual(await checkShareImages(page), [
      { field: 'response', issue: 'http-status', status }
    ])
    assert.equal(page.bodyUsed, false)
  }
})

test('a non-HTML response containing the right tags fails before parsing', async () => {
  for (const type of ['text/plain', 'application/json', 'text/htmlish', '']) {
    const page = new Response(og(cover) + x(cover), { headers: { 'content-type': type } })
    assert.deepEqual(await checkShareImages(page), [
      { field: 'response', issue: 'not-html' }
    ])
    assert.equal(page.bodyUsed, false)
  }
})

test('a successful check leaves the response readable for other assertions', async () => {
  const html = og(cover) + x(cover)
  const page = new Response(html, { headers: { 'content-type': 'Text/HTML ; charset=utf-8' } })
  assert.deepEqual(await checkShareImages(page, cover), [])
  assert.equal(await page.text(), html)
})

test('malformed image URLs must not silently match after URL parser repairs', async () => {
  for (const value of ['https:example.org/cat', 'https:///example.org/cat',
    'https://example.org/a\nb.jpg', 'https://example.org/a b.jpg', 'https://example.org\\cat']) {
    assert.deepEqual(await checkShareImages(og(value) + x(cover), cover), [
      { field: 'og:image', issue: 'invalid-url', line: 1, column: 1 }
    ])
    await assert.rejects(checkShareImages('', value), TypeError)
  }
})

test('a URL object as the first argument is a caller error, never a network request', async () => {
  await assert.rejects(checkShareImages(new URL('https://example.org')), /HTML string or Response/)
})
