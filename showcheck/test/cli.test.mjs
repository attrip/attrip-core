import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url))
const cover = 'https://example.org/cover.png?v=2'
const page = `<meta property="og:image" content="${cover}">
<meta name="twitter:image" content="${cover}">`

function run(args, input = '') {
  return spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' })
}

test('a built HTML file can pass a CI step without a server', t => {
  const directory = mkdtempSync(join(tmpdir(), 'showcheck-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'my event.html')
  writeFileSync(file, page)
  const result = run([file, cover])
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(result.stdout), [])
  assert.equal(result.stderr, '')
})

test('piped input reports the line without leaking a signed URL', () => {
  const result = run([], page.replace('twitter:image" content="' + cover,
    'twitter:image" content="https://example.org/old?token=secret'))
  assert.equal(result.status, 1)
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(result.stdout), [
    { field: 'twitter:image', issue: 'mismatch', line: 2, column: 1 }
  ])
})

test('stdin can be compared with a release URL', () => {
  const result = run(['-', 'https://example.org/cover.png?v=3'], page)
  assert.equal(result.status, 1)
  const issues = JSON.parse(result.stdout)
  assert.deepEqual(issues.map(i => i.field), ['og:image', 'twitter:image'])
})

test('usage, invalid expectations and read errors are distinct from a failed check', () => {
  for (const args of [['--bad'], ['-', cover, 'extra'], ['-', 'secret'], ['does-not-exist/secret.html']]) {
    const result = run(args, page)
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr)
    assert.doesNotMatch(result.stderr, /secret/)
  }
})

test('help explains the two optional arguments', () => {
  const result = run(['--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /showcheck.*file.*-.*expected/i)
})

test('the opt-in alt check reports missing descriptions on piped HTML', () => {
  const result = run(['--alt', '-'], page)
  assert.equal(result.status, 1)
  assert.deepEqual(JSON.parse(result.stdout), [
    { field: 'og:image:alt', issue: 'missing' },
    { field: 'twitter:image:alt', issue: 'missing' }
  ])
})

test('compare with an editor’s text file without printing private descriptions', t => {
  const directory = mkdtempSync(join(tmpdir(), 'showcheck-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'description.txt')
  writeFileSync(file, 'Evening concert at Hill Hall\n')
  const html = page + '\n<meta property="og:image:alt" content="Evening concert at Hill Hall">' +
    '\n<meta name="twitter:image:alt" content="Previous private venue">'
  const args = ['--alt-file', file, '-', cover]
  const result = run(args, html)
  assert.equal(result.status, 1)
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(result.stdout), [
    { field: 'twitter:image:alt', issue: 'mismatch', line: 4, column: 1 }
  ])
  const fixed = run(args, html.replace('Previous private venue', 'Evening concert at Hill Hall'))
  assert.equal(fixed.status, 0)
  assert.deepEqual(JSON.parse(fixed.stdout), [])
  writeFileSync(file, '\n')
  assert.equal(run(args, html).status, 2)
  assert.equal(run(['--alt', ...args], html).status, 2)
})
