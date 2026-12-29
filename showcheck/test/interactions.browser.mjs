import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium, webkit } from 'playwright'
import { checkCopyButton, checkSharedLink, installTestClipboard } from '@attrip/showcheck/playwright'

const useWebKit = process.env.SHOWCHECK_BROWSER === 'webkit'
let browser
before(async () => {
  browser = useWebKit ? await webkit.launch() : await chromium.launch({ channel: 'chromium' })
})
after(async () => browser?.close())

async function fixture(t, html, { install = true } = {}) {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  t.after(() => page.close())
  if (install) await installTestClipboard(page)
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta charset="utf-8">' + html
  }))
  await page.goto('https://example.test/guide')
  return page
}

test('a middle button says Copied but writes the previous example', async t => {
  const page = await fixture(t, `
    <button>Copy</button><button>Copy</button><button>Copy</button>
    <script>
      const copy = navigator.clipboard.writeText.bind(navigator.clipboard)
      document.querySelectorAll('button').forEach((button, i) => {
        button.onclick = async () => {
          await copy(['first', 'first', 'last'][i])
          button.textContent = 'Copied'
        }
      })
    </script>`)
  const buttons = page.locator('button')
  const tap = { via: 'tap' }
  assert.deepEqual(await checkCopyButton(buttons.nth(0), 'first', tap), [])
  assert.deepEqual(await checkCopyButton(buttons.nth(1), 'second', tap), [
    { field: 'clipboard', issue: 'mismatch' }
  ])
  assert.equal(await buttons.nth(1).innerText(), 'Copied')
  assert.deepEqual(await checkCopyButton(buttons.nth(2), 'last', tap), [])
})

test('compare multiline text exactly, including indentation, after a delayed write', async t => {
  const page = await fixture(t, `<button onclick="setTimeout(() => navigator.clipboard.writeText('昼\\n  🎵'), 25)">Copy</button>`)
  const button = page.getByRole('button')
  assert.deepEqual(await checkCopyButton(button, '昼\n  🎵'), [])
  assert.deepEqual(await checkCopyButton(button, '昼\n 🎵'), [{ field: 'clipboard', issue: 'whitespace' }])
})

test('distinguish extra trailing newlines from a changed paragraph break or missing text', async t => {
  const page = await fixture(t, `
    <button onclick="navigator.clipboard.writeText('Line one\\nLine two\\n')">Copy</button>`)
  const button = page.getByRole('button')
  for (const [expected, issue] of [
    ['Line one\nLine two', 'edge-whitespace'],
    ['Line one\n\nLine two', 'whitespace'],
    ['Line one\nLine three', 'mismatch']
  ]) {
    assert.deepEqual(await checkCopyButton(button, expected), [{ field: 'clipboard', issue }])
  }
})

test('legacy copy compares only the selected portion of a text control', async t => {
  const page = await fixture(t, `
    <textarea>Start Here End</textarea>
    <button onclick="const box = document.querySelector('textarea'); box.focus(); box.setSelectionRange(6,10); document.execCommand('copy')">Copy</button>`)
  const button = page.getByRole('button')
  assert.deepEqual(await checkCopyButton(button, 'Here', { via: 'click' }), [])
  assert.deepEqual(await checkCopyButton(button, 'Start Here End', { via: 'click' }), [
    { field: 'clipboard', issue: 'mismatch' }
  ])
})

test('a responsive page can lose the key detail only in landscape', async () => {
  const open = visit(`
    <style>@media (orientation: landscape) and (max-height: 500px) { p { display:none } }</style>
    <p data-testid="hall">Hill Hall</p>`)
  const expected = { hall: 'Hill Hall' }
  const portrait = { width: 390, height: 844 }
  const landscape = { width: 844, height: 390 }
  assert.deepEqual(await checkSharedLink(browser, { open, expected, viewport: portrait }), [])
  assert.deepEqual(await checkSharedLink(browser, { open, expected, viewport: landscape }), [
    { field: 'hall', issue: 'hidden' }
  ])
})

test('Enter keeps focus at the button and Tab can reach the intended link', async t => {
  const page = await fixture(t, `
    <button onclick="navigator.clipboard.writeText('A')">Copy</button>
    <a href="#next">Next</a><a href="#end">End</a>`)
  const button = page.getByRole('button')
  const next = page.getByText('Next')
  assert.deepEqual(await checkCopyButton(button, 'A', { next }), [])
  assert.equal(await next.evaluate(el => el === document.activeElement), true)
  assert.deepEqual(await checkCopyButton(button, 'A', { next: page.getByText('End') }), [
    { field: 'focus', issue: 'wrong-next' }
  ])
})

test('correct text still fails when focus is reset for a keyboard user', async t => {
  const page = await fixture(t, `<button onclick="navigator.clipboard.writeText('A');this.blur()">Copy</button>`)
  const button = page.getByRole('button')
  assert.deepEqual(await checkCopyButton(button, 'A'), [{ field: 'focus', issue: 'lost' }])
  assert.deepEqual(await checkCopyButton(button, 'A', { via: 'click' }), [])
})

test('simulate denied writeText and check the selected fallback text without native copy', async t => {
  const page = await fixture(t, `
    <p>Floor 2</p><button>Copy</button>
    <script>
      document.querySelector('button').onclick = async () => {
        try { await navigator.clipboard.writeText('Floor 1') }
        catch {
          const range = document.createRange()
          range.selectNodeContents(document.querySelector('p'))
          getSelection().removeAllRanges()
          getSelection().addRange(range)
          document.execCommand('copy')
          getSelection().removeAllRanges()
        }
      }
    </script>`)
  const button = page.getByRole('button')
  assert.deepEqual(await checkCopyButton(button, 'Floor 2', { denyWriteText: true }), [])
  assert.deepEqual(await checkCopyButton(button, 'Floor 1'), [])
})

test('a silent button cannot pass on a previous copy and duplicate writes are flagged', async t => {
  const page = await fixture(t, `
    <button onclick="navigator.clipboard.writeText('A'); navigator.clipboard.writeText('A')">Twice</button>
    <button>Silent</button>`)
  assert.deepEqual(await checkCopyButton(page.getByText('Twice'), 'A'), [
    { field: 'clipboard', issue: 'multiple-writes' }
  ])
  assert.deepEqual(await checkCopyButton(page.getByText('Silent'), 'A', { timeoutMs: 50 }), [
    { field: 'clipboard', issue: 'no-write' }
  ])
})

test('without a test clipboard, refuse before activating the page', async t => {
  const page = await fixture(t, '<button onclick="this.remove()">Copy</button>', { install: false })
  await assert.rejects(checkCopyButton(page.getByRole('button'), 'x'), /installTestClipboard/)
  assert.equal(await page.getByRole('button').count(), 1)
})

test('the plain-text recipe preserves paragraph breaks and focus on both paths', async t => {
  const page = await fixture(t, '<button>Copy</button><a href="#more">More</a><output></output>')
  const source = await readFile(new URL('../examples/copy-plain-text.mjs', import.meta.url), 'utf8')
  await page.addScriptTag({ type: 'module', content: source + `
    document.querySelector('button').onclick = async () => {
      const ok = await copyPlainText('First\\n\\n  第二段落 🌕')
      document.querySelector('output').textContent = ok ? 'Copied' : 'Try manually'
    }
  ` })
  const button = page.getByRole('button')
  for (const denyWriteText of [false, true]) {
    assert.deepEqual(await checkCopyButton(button, 'First\n\n  第二段落 🌕', {
      denyWriteText, next: page.getByRole('link')
    }), [])
    assert.equal(await page.locator('output').innerText(), 'Copied')
    assert.equal(await page.locator('textarea').count(), 0)
  }
  // Block the legacy command as well. The page must offer a manual path.
  await page.evaluate(() => { document.execCommand = () => { throw new Error('blocked') } })
  assert.deepEqual(await checkCopyButton(button, 'First', { denyWriteText: true, timeoutMs: 60 }), [
    { field: 'clipboard', issue: 'no-write' }
  ])
  assert.equal(await page.locator('output').innerText(), 'Try manually')
  assert.equal(await page.locator('textarea').count(), 0)
})

const program = `
  <p data-testid="day">Saturday</p>
  <p data-testid="hall"></p>
  <script>
    const hall = new URLSearchParams(location.search).get('hall')
    if (hall) localStorage.hall = hall
    document.querySelector('[data-testid=hall]').innerText = localStorage.hall || 'All halls'
  </script>`
const choices = { day: 'Saturday', hall: 'Hill Hall' }

function visit(html, url = 'https://example.test/program', status = 200) {
  return async page => {
    await page.route('**/*', route => route.fulfill({ status, contentType: 'text/html', body: html }))
    return page.goto(url)
  }
}

test('a sender’s saved filter cannot mask a broken link on a recipient’s first visit', async t => {
  const sender = await fixture(t, program)
  const good = 'https://example.test/program?hall=Hill%20Hall'
  const bad = 'https://example.test/program?ticket=private'
  await sender.goto(good)
  await sender.goto(bad)
  assert.equal(await sender.getByTestId('hall').innerText(), 'Hill Hall')
  const contexts = browser.contexts().length
  assert.deepEqual(await checkSharedLink(browser, { open: visit(program, good), expected: choices }), [])
  assert.deepEqual(await checkSharedLink(browser, { open: visit(program, bad), expected: choices }), [
    { field: 'hall', issue: 'mismatch' }
  ])
  assert.equal(browser.contexts().length, contexts)
  assert.equal(await sender.getByTestId('hall').innerText(), 'Hill Hall')
})

test('inspect what the recipient sees, including hidden and ambiguous fields', async () => {
  const issues = await checkSharedLink(browser, {
    open: visit('<p id="day" hidden>Saturday</p><b>Hill Hall</b><b>Hill Hall</b>'),
    expected: { ...choices, price: 'Free' },
    locate: page => ({ day: page.locator('#day'), hall: page.locator('b'), price: page.locator('small') })
  })
  assert.deepEqual(issues, [
    { field: 'day', issue: 'hidden' },
    { field: 'hall', issue: 'ambiguous' },
    { field: 'price', issue: 'missing' }
  ])
})

test('a status error cannot pass even if the error page still shows the requested choice', async () => {
  const open = visit(program, 'https://example.test/program?hall=Hill%20Hall', 404)
  assert.deepEqual(await checkSharedLink(browser, { open, expected: choices }), [
    { field: 'response', issue: 'http-status', status: 404 }
  ])
})

test('close the temporary context when a check throws and refuse empty expectations', async () => {
  const contexts = browser.contexts().length
  await assert.rejects(checkSharedLink(browser, {
    open: visit(program), expected: choices, locate() { throw new Error('render failed') }
  }), /render failed/)
  assert.equal(browser.contexts().length, contexts)
  await assert.rejects(checkSharedLink(browser, { open: visit(program), expected: {} }), /expected/)
})

test('reject observations from the original tab even if the text is right', async t => {
  const sender = await fixture(t, program)
  const locate = () => ({ day: sender.getByTestId('day') })
  await assert.rejects(checkSharedLink(browser, {
    open: visit(''), expected: { day: 'Saturday' }, locate
  }), /recipient/)
})
