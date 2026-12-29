// Runs inside a disposable test document. Keep only comparison results for
// the current action. Never read from or write to a native clipboard.
function testClipboard() {
  const key = Symbol.for('showcheck.clipboard')
  if (window[key]) return
  let active

  function difference(actual, expected) {
    if (actual === expected) return null
    if (actual.trim() === expected.trim()) return 'edge-whitespace'
    if (actual.replace(/\s/g, '') === expected.replace(/\s/g, '')) return 'whitespace'
    return 'mismatch'
  }

  function write(text) {
    if (!active) return
    active.count++
    active.issue ??= difference(String(text), active.expected)
    active.notify()
  }

  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      async writeText(text) {
        if (active?.deny) throw new DOMException('Test denial', 'NotAllowedError')
        write(text)
      }
    }
  })

  const original = document.execCommand
  document.execCommand = function (command, ...args) {
    if (String(command).toLowerCase() !== 'copy') return original.call(this, command, ...args)
    const el = document.activeElement
    const selected = el?.selectionStart != null
      ? el.value.slice(el.selectionStart, el.selectionEnd)
      : String(getSelection())
    if (!selected) return false
    write(selected)
    return true
  }

  window[key] = (button, { expected, deny }) => {
    if (active) throw new Error('Run one copy check at a time per document')
    const state = { expected, deny, count: 0, issue: null }
    const written = new Promise(resolve => { state.notify = resolve })
    active = state
    return {
      async result(timeout) {
        let timer
        const limit = new Promise(resolve => { timer = setTimeout(resolve, timeout) })
        await Promise.race([written, limit])
        clearTimeout(timer)
        return { count: state.count, issue: state.issue, focused: button.matches(':focus') }
      },
      end() { active = undefined }
    }
  }
}

export async function installTestClipboard(page) {
  await page.addInitScript(testClipboard)
  await page.evaluate(testClipboard)
}

export async function checkCopyButton(button, expected, options = {}) {
  const { via = 'keyboard', next, denyWriteText = false, timeoutMs = 1000 } = options
  if (typeof expected !== 'string') throw new TypeError('Expected copy text must be a string')
  if (!['keyboard', 'tap', 'click'].includes(via)) throw new TypeError('Unknown input method')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) {
    throw new RangeError('Set a positive timeout in milliseconds')
  }
  if (next && (via !== 'keyboard' || next.page() !== button.page())) {
    throw new TypeError('Use next with a keyboard and a locator on the same page')
  }
  const action = await button.evaluateHandle((element, settings) => {
    const start = window[Symbol.for('showcheck.clipboard')]
    if (!start) throw new Error('Call installTestClipboard(page) before loading the test page')
    return start(element, settings)
  }, { expected, deny: denyWriteText })
  try {
    if (via === 'keyboard') await button.press('Enter')
    else if (via === 'tap') await button.tap()
    else await button.click()

    const { count, issue, focused } = await action.evaluate((a, ms) => a.result(ms), timeoutMs)
    const issues = []
    if (!count) issues.push({ field: 'clipboard', issue: 'no-write' })
    if (count > 1) issues.push({ field: 'clipboard', issue: 'multiple-writes' })
    if (issue) issues.push({ field: 'clipboard', issue })
    if (via === 'keyboard' && !focused) issues.push({ field: 'focus', issue: 'lost' })
    else if (next) {
      const page = button.page()
      const webkit = page.context().browser()?.browserType().name() === 'webkit'
      await page.keyboard.press(webkit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
      if (!await next.evaluateAll(elements => elements.length === 1 && elements[0].matches(':focus'))) {
        issues.push({ field: 'focus', issue: 'wrong-next' })
      }
    }
    return issues
  } finally {
    await action.evaluate(a => a.end()).catch(() => {})
    await action.dispose()
  }
}

// Only the caller opens a trusted URL. No sender cookies or saved choices
// should be needed to reproduce the state promised by a shared link.
export async function checkSharedLink(browser, options) {
  const { open, expected, locate, viewport, locale, hasTouch, isMobile } = options
  const fields = Object.entries(expected ?? {})
  if (!fields.length || typeof expected !== 'object' || Array.isArray(expected) ||
    fields.some(([name, value]) => !name || typeof value !== 'string')) {
    throw new TypeError('Supply expected as a nonempty map of field names to visible strings')
  }
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] }, serviceWorkers: 'block',
    viewport, locale, hasTouch, isMobile
  })
  try {
    const page = await context.newPage()
    const response = await open(page)
    if (response?.frame() !== page.mainFrame() || !response.request().isNavigationRequest()) {
      throw new TypeError('Return the recipient’s page.goto() response from open')
    }
    if (!response.ok()) return [{ field: 'response', issue: 'http-status', status: response.status() }]

    const locators = locate && await locate(page)
    const issues = []
    for (const [field, text] of fields) {
      const element = locate ? locators?.[field] : page.getByTestId(field)
      if (element?.page?.() !== page) throw new TypeError('Use a recipient page locator for every field')
      const count = await element.count()
      if (!count) issues.push({ field, issue: 'missing' })
      else if (count > 1) issues.push({ field, issue: 'ambiguous' })
      else if (!await element.isVisible()) issues.push({ field, issue: 'hidden' })
      else if (await element.innerText() !== text) issues.push({ field, issue: 'mismatch' })
    }
    return issues
  } finally {
    await context.close()
  }
}
