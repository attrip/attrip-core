type ImageField = 'og:image' | 'twitter:image'
type AltField = 'og:image:alt' | 'twitter:image:alt'

/** One-based position of the opening '<' of a meta tag in the supplied HTML. */
type TagLocation = { line: number; column: number }

export type ShareImageIssue =
  | { field: 'response'; issue: 'http-status'; status: number }
  | { field: 'response'; issue: 'not-html' }
  | { field: ImageField; issue: 'missing' }
  | ({ field: ImageField; issue: 'invalid-url' | 'mismatch' } & TagLocation)
  | ({ field: 'twitter:image'; issue: 'duplicate' } & TagLocation)

export type ShareImageOptions = {
  /** Optional reference URL for both images. */
  url?: string | URL
  /** Require explicit descriptions, or compare against reviewed plain text. */
  alt: true | string | { og: string; twitter: string }
}

export type ShareImageAltIssue =
  | { field: AltField; issue: 'missing' }
  | ({ field: AltField; issue: 'empty' | 'duplicate' | 'mismatch' } & TagLocation)

/** Also check the descriptions attached to the primary OG and X images. */
export declare function checkShareImages(
  input: string | Response,
  expected: ShareImageOptions
): Promise<(ShareImageIssue | ShareImageAltIssue)[]>

/**
 * Check explicit OG and X image URLs. Supply a trusted release URL to
 * detect matching but outdated tags. Returns [] when all checks pass.
 * Reads a clone of an unconsumed HTML response. Does not fetch images.
 */
export declare function checkShareImages(
  input: string | Response,
  expected?: string | URL
): Promise<ShareImageIssue[]>
