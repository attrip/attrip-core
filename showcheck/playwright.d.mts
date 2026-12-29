import type { Browser, Locator, Page, Response } from 'playwright'

export type CopyButtonIssue =
  | { field: 'clipboard'; issue: 'no-write' | 'multiple-writes' | 'mismatch' | 'edge-whitespace' | 'whitespace' }
  | { field: 'focus'; issue: 'lost' | 'wrong-next' }

export type CopyButtonOptions = {
  /** Reject writeText to exercise a selection-based execCommand('copy') fallback. */
  denyWriteText?: boolean
  /** Milliseconds to wait for the first write after the action. Default 1000. */
  timeoutMs?: number
} & (
  | { via?: 'keyboard'; next?: Locator }
  | { via: 'click' | 'tap'; next?: never }
)

/** Install once on a disposable page before navigation. Lives until page.close(). */
export declare function installTestClipboard(page: Page): Promise<void>

/** Check one plain-text action. The default is Enter with a focus check. */
export declare function checkCopyButton(
  button: Locator,
  expected: string,
  options?: CopyButtonOptions
): Promise<CopyButtonIssue[]>

export type SharedLinkIssue<Field extends string = string> =
  | { field: 'response'; issue: 'http-status'; status: number }
  | { field: Field; issue: 'missing' | 'ambiguous' | 'hidden' | 'mismatch' }

export type SharedLinkOptions<Field extends string = string> = {
  /** Navigate the new page to a trusted URL and return the navigation response. */
  open(page: Page): Promise<Response | null>
  /** Visible innerText expected in each field. */
  expected: Record<Field, string>
  /** Defaults to page.getByTestId(field). Wait for async rendering here if needed. */
  locate?(page: Page): Record<Field, Locator> | Promise<Record<Field, Locator>>
  viewport?: { width: number; height: number }
  locale?: string
  hasTouch?: boolean
  isMobile?: boolean
}

/** Check a first visit in a new browser context. Close that context even on error. */
export declare function checkSharedLink<Field extends string>(
  browser: Browser,
  options: SharedLinkOptions<Field>
): Promise<SharedLinkIssue<Field>[]>
