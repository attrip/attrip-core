// Optional Node runner. Supply your own trusted site inventory and Playwright.
import { readFile, writeFile, rename } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { discoverWorks, ga4Views, checkPageView } from './index.mjs'

export async function runMonitor(browser, config, state = {}) {
  const { site, origins = [], keys = [], candidates, measurementId, waitMs = 3000 } = config
  const allowed = new Set([site, ...origins].map(url => new URL(url).origin))
  const { works, added, review } = await discoverWorks({
    site, origins, keys, candidates, previous: state.works
  })
  const results = []
  const date = new Date().toISOString().slice(0, 10)
  for (const work of works) {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const views = []
    let complete = false
    try {
      await page.routeWebSocket('**/*', socket => socket.close())
      await page.route('**/*', route => {
        const req = route.request()
        const u = new URL(req.url())
        if (u.pathname === '/g/collect') {
          views.push(...ga4Views(u.href, req.postData()))
          return route.fulfill({ status: 204 })
        }
        if (req.method() === 'GET' && (allowed.has(u.origin) ||
            (u.origin === 'https://www.googletagmanager.com' && req.resourceType() === 'script')))
          return route.continue()
        return route.abort()
      })
      const response = await page.goto(work.url, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForTimeout(waitMs)
      complete = response?.ok() && !page.isClosed()
    } catch {
      // Navigation errors cannot establish whether a page sent zero views.
    } finally {
      await page.close()
    }
    results.push(checkPageView({ work, date, views, complete, keys, measurementId,
      previous: state.results?.find(item => item.id === work.id) }))
  }
  return { works, added, review, results }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, output] = process.argv
  if (!input || !output || pathToFileURL(input).href === pathToFileURL(output).href)
    throw new Error('Usage: node monitor-site.mjs inventory.json state.json')
  const config = JSON.parse(await readFile(input, 'utf8'))
  let state
  try { state = JSON.parse(await readFile(output, 'utf8')) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const next = await runMonitor(browser, config, state)
    const alerts = next.results.filter(r => r.alert)
    const temp = output + '.' + process.pid + '.tmp'
    await writeFile(temp, JSON.stringify(next, null, 2), { flag: 'wx', mode: 0o600 })
    await rename(temp, output)
    console.log(JSON.stringify({ added: next.added, review: next.review, alerts }))
    if (next.review.length || next.results.some(r => r.status !== 'not-reproduced')) process.exitCode = 2
  } finally { await browser.close() }
}
