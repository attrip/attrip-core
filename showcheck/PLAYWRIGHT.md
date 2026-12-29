# Did the other person get the right thing?

[日本語](PLAYWRIGHT.ja.md) · [ShowCheck](README.md) · MIT · Node.js 22.12+

Someone picks Hill Hall, copies a link and sends it to a friend. It looks fine when they open it again. The friend sees **all halls**. The sender's browser remembered a filter that the link left out.

## Reproduce it in a minute

```sh
git clone --depth 1 https://github.com/attrip/attrip-core.git
cd attrip-core/showcheck
npm ci --ignore-scripts
./node_modules/.bin/playwright install --no-shell chromium
npm run example:browser
```

The [Hono example](https://github.com/attrip/attrip-core/blob/main/showcheck/examples/concert.mjs) runs in memory. First you'll see a clipboard mismatch and a hall mismatch. Adding `?hall=hill` gives `{ copy: [], recipient: [] }`. Run `npm run test:browser` for the [full set of cases](https://github.com/attrip/attrip-core/blob/main/showcheck/test/interactions.browser.mjs).

In another project, [install ShowCheck from GitHub](README.md#use-it-in-another-project) and add `playwright` as a dev dependency. Use the `/playwright` export from version 0.3.0 or later. The HTML checks and offline ZIP work independently.

To try the tested pair with pnpm 11 in a new project, run

```sh
pnpm add -D 'github:attrip/attrip-core#09d526e34b1b86a31a568654b1acdbda18f95099&path:/showcheck' playwright@1.62.1
pnpm exec playwright install --no-shell chromium
```

## Check each button

A docs page has three snippets with identical Copy buttons. Check the middle one too. Read the expected strings from a reviewed fixture in display order.

```js
import assert from 'node:assert/strict'
import { checkCopyButton, installTestClipboard } from '@attrip/showcheck/playwright'

// Use a new disposable page and a trusted test URL.
await installTestClipboard(page)
await page.goto(guideURL)
const buttons = page.getByRole('button', { name: 'Copy', exact: true })
const snippets = ['First', 'Second\n  indented', 'Last']
assert.equal(await buttons.count(), snippets.length)
for (const [i, text] of snippets.entries()) {
  assert.deepEqual(await checkCopyButton(buttons.nth(i), text), [], `button ${i + 1}`)
}
```

The default action focuses the button and presses Enter. It checks that focus stays there. Pass `{ next: page.getByRole('link', { name: 'Continue' }) }` to also test the next Tab stop. Use the next actual control in the page's tab order. The helper uses Option+Tab on macOS WebKit. Use `{ via: 'click' }` or `{ via: 'tap' }` on a touch-enabled page to skip keyboard checks.

| Finding | What to inspect |
| --- | --- |
| `mismatch` | The handler wrote different characters. Check the button's target. |
| `edge-whitespace` | Leading or trailing whitespace changed. Check for a final newline. |
| `whitespace` | Spacing inside the text changed. Inspect indentation and paragraph breaks. |
| `no-write` / `multiple-writes` | No write arrived within the deadline, or multiple writes arrived during the action. |
| `lost` / `wrong-next` | The button lost focus, or Tab went elsewhere. |

All differences fail exact comparison. Set `{ denyWriteText: true }` to simulate a rejected `navigator.clipboard.writeText` call. The test clipboard also reads the selected text for a simple `document.execCommand('copy')` fallback. It models plain text only. Native permission dialogs, custom copy events, rich data and pasting into another app require separate testing.

Install before the app runs. The stub lasts for the life of the page. Run one check at a time in a quiet document. It observes writes through the action and waits up to `timeoutMs` (default 1000) for a first write afterwards. Playwright's own action timeout is separate. Use a new page if a timed-out handler could write later. Close the test page afterwards.

### If paragraph breaks change

Select the same plain string you give to [`writeText`](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText). Selecting a rendered block can introduce a trailing newline. The [copyPlainText recipe](https://github.com/attrip/attrip-core/blob/main/showcheck/examples/copy-plain-text.mjs) uses a temporary read-only text control and restores focus. Only call it from a user's Copy action. Show a manual option if it returns false. The fallback uses the [deprecated selection command](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand) for sites that already rely on it. You can omit it and offer manual copying on failure.

## Check the first visit

```js
import assert from 'node:assert/strict'
import { checkSharedLink } from '@attrip/showcheck/playwright'

// Use your own trusted test link and an independent expectation.
const issues = await checkSharedLink(browser, {
  open: page => page.goto(sharedURL),
  expected: { hall: 'Hill Hall', day: 'Saturday' },
  viewport: { width: 844, height: 390 }
})
assert.deepEqual(issues, [])
```

Each call creates a [fresh context](https://playwright.dev/docs/browser-contexts) with empty storage and service workers blocked, and closes it on exit. Your `open` function controls the destination and must return the main navigation response. Use only trusted test pages. You can also specify `locale`, `hasTouch` and `isMobile` where the browser supports them.

By default each key names a `getByTestId` locator. To check your own markup, add a function like this to the options. Use this step to wait for rendering or to start the shared activity.

```js
async function locate(page) {
  await page.getByRole('heading', { name: 'Program' }).waitFor()
  return { hall: page.locator('#venue'), day: page.locator('#date') }
}
```

Each locator must belong to the recipient page and match one visible element. ShowCheck compares its `innerText` exactly. Possible issues are `missing`, `ambiguous`, `hidden`, `mismatch` and `http-status` for a non-2xx response. Playwright visibility alone cannot establish that text fits or is unobstructed. Review screenshots for layout.

Findings contain the field, issue and optional status. Browser errors, traces and your own callbacks can still include test data. Use fictional inputs. Setup and navigation errors reject the promise.

Related reports from other projects describe [lost focus after copying](https://github.com/executablebooks/sphinx-copybutton/issues/230) and [filters lost on the first visit](https://github.com/opensearch-project/OpenSearch-Dashboards/issues/7677).
