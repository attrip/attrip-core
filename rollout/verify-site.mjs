// Keep this adapter and its trusted inventory outside the release directory.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const inventory = JSON.parse(await readFile(process.argv[2], 'utf8'))
const moduleURL = name => pathToFileURL(resolve(process.env.SB_RELEASE, name))
const { runMonitor } = await import(moduleURL('monitor-site.mjs'))
const { discoverWorks } = await import(moduleURL('monitor.mjs'))
const targets = JSON.parse(process.env.SB_TARGETS)
const all = JSON.parse(process.env.SB_ALL_TARGETS ?? process.env.SB_TARGETS)
const { works, review } = await discoverWorks(inventory)
const ids = new Set(works.map(w => w.id))
if (review.length || ids.size !== all.length || all.some(id => !ids.has(id)))
  throw new Error('Unresolved or changed inventory')

const checks = []
let browser
try {
  browser = await chromium.launch({ channel: 'chromium' })
  for (const id of targets) {
    const candidates = inventory.candidates.filter(item => item.id === id)
    const report = await runMonitor(browser, { ...inventory, candidates })
    const [result] = report.results
    if (report.review.length || report.results.length !== 1 || result.id !== id)
      throw new Error('Invalid monitor result')
    if (result.reason !== 'incomplete')
      checks.push({ id, pass: result.status === 'not-reproduced' })
  }
} catch (error) {
  // Preserve completed observations across launch failures and disconnects.
  if (browser?.isConnected()) throw error
  console.error('Browser unavailable, returning partial checks')
} finally {
  if (browser?.isConnected()) await browser.close()
}
console.log(JSON.stringify({ revision: process.env.SB_REVISION, checks }))
