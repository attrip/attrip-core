// Run with npm run example:browser. All requests stay in this fixture.
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { chromium } from 'playwright'
import { checkCopyButton, checkSharedLink, installTestClipboard } from '@attrip/showcheck/playwright'

const app = new Hono()
const program = 'https://concert.example/program'
const promised = program + '?hall=hill'
const expected = { hall: 'Hill Hall' }

app.get('/program', c => c.html(`<!doctype html>
  <h1>Saturday concert</h1>
  <p data-testid="hall">${c.req.query('hall') === 'hill' ? 'Hill Hall' : 'All halls'}</p>`))

async function check(browser, link) {
  const sender = await browser.newPage()
  try {
    await installTestClipboard(sender)
    await sender.setContent(`
      <h1>Saturday concert at Hill Hall</h1>
      <a href="${link}">View program</a>
      <button onclick="navigator.clipboard.writeText(document.querySelector('a').href)">Copy</button>`)

    const copy = await checkCopyButton(sender.getByRole('button'), promised)
    // Only open a trusted fixture URL. The test clipboard never returns its contents.
    const recipient = await checkSharedLink(browser, {
      expected,
      open: async page => {
        await page.route('**/*', async route => {
          const response = await app.request(route.request().url())
          await route.fulfill({ status: response.status, contentType: 'text/html', body: await response.text() })
        })
        return page.goto(link)
      }
    })
    return { copy, recipient }
  } finally {
    await sender.close()
  }
}

const browser = await chromium.launch({ channel: 'chromium' })
try {
  const broken = await check(browser, program)
  console.log('Missing hall filter', broken)
  assert.deepEqual(broken, {
    copy: [{ field: 'clipboard', issue: 'mismatch' }],
    recipient: [{ field: 'hall', issue: 'mismatch' }]
  })

  const fixed = await check(browser, promised)
  console.log('Filter included', fixed)
  assert.deepEqual(fixed, { copy: [], recipient: [] })
} finally {
  await browser.close()
}
