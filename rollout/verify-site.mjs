// Keep this adapter and its trusted inventory outside the release directory.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const inventory = JSON.parse(await readFile(process.argv[2], 'utf8'))
const { runMonitor } = await import(pathToFileURL(resolve(process.env.SB_RELEASE, 'monitor-site.mjs')))
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const { results, review } = await runMonitor(browser, inventory)
  if (review.length) throw new Error('Unresolved inventory entries')
  const checks = results.map(r => ({ id: r.id, pass: r.status === 'not-reproduced' }))
  console.log(JSON.stringify({ revision: process.env.SB_REVISION, checks }))
} finally {
  await browser.close()
}
