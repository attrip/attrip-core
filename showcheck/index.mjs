import { parse } from 'parse5'

function attr(tag, key) {
  return tag.attrs.find(item => item.name === key)?.value
}

function location(tag) {
  const { startLine: line, startCol: column } = tag.sourceCodeLocation
  return { line, column }
}

function imageURL(value) {
  if (typeof value !== 'string' && !(value instanceof URL)) return
  const source = String(value).trim()
  // URL also accepts inputs like "https:example.org" and silently removes embedded newlines.
  if (!/^https?:\/\/[^/]/i.test(source) || /[\s\\]/.test(source)) return
  try {
    const url = new URL(source)
    if (!url.username && !url.password) return url.href
  } catch {
    // Diagnostics must not expose input URLs or signed query strings.
  }
}

function twitterName(tag) {
  return attr(tag, 'name') ?? attr(tag, 'property')
}

function shareTags(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const root = doc.childNodes.find(node => node.tagName === 'html')
  const head = root.childNodes.find(node => node.tagName === 'head')
  const tags = head.childNodes.filter(node => node.tagName === 'meta')
  const [og, nextOG] = tags.filter(tag => ['og:image', 'og:image:url'].includes(attr(tag, 'property')))
  const [x, duplicate] = tags.filter(tag => twitterName(tag) === 'twitter:image')
  return { tags, og, nextOG, x, duplicate }
}

function normalizeText(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ') : ''
}

function altPolicy(alt) {
  if (alt === true) return {}
  const og = normalizeText(typeof alt === 'string' ? alt : alt?.og)
  const twitter = normalizeText(typeof alt === 'string' ? alt : alt?.twitter)
  if (!og || !twitter) throw new TypeError('Expected alt to be true or non-empty reviewed text for both images')
  return { og, twitter }
}

function checkDescription(field, [tag, duplicate], expected) {
  if (!tag) return [{ field, issue: 'missing' }]
  const problems = []
  const text = normalizeText(attr(tag, 'content'))
  if (!text) problems.push({ field, issue: 'empty', ...location(tag) })
  else if (expected && text !== expected) problems.push({ field, issue: 'mismatch', ...location(tag) })
  if (duplicate) problems.push({ field, issue: 'duplicate', ...location(duplicate) })
  return problems
}

export async function checkShareImages(input, expected) {
  const alt = expected && Object.hasOwn(expected, 'alt') ? altPolicy(expected.alt) : null
  const reference = alt ? expected.url : expected
  let target = imageURL(reference)
  if (reference !== undefined && !target) throw new TypeError('Expected an absolute HTTP(S) image URL')
  let html = input
  if (typeof input !== 'string') {
    if (typeof input?.status !== 'number' || typeof input.clone !== 'function') {
      throw new TypeError('Expected an HTML string or Response')
    }
    if (input.status !== 200) return [{ field: 'response', issue: 'http-status', status: input.status }]
    const type = input.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (type !== 'text/html') return [{ field: 'response', issue: 'not-html' }]
    html = await input.clone().text()
  }

  const { tags, og, nextOG, x, duplicate } = shareTags(html)
  const problems = []
  for (const [field, tag] of [['og:image', og], ['twitter:image', x]]) {
    if (!tag) {
      problems.push({ field, issue: 'missing' })
      continue
    }
    const url = imageURL(attr(tag, 'content'))
    if (!url) problems.push({ field, issue: 'invalid-url', ...location(tag) })
    else if (target && url !== target) problems.push({ field, issue: 'mismatch', ...location(tag) })
    if (field === 'og:image') target ??= url
  }
  if (duplicate) problems.push({ field: 'twitter:image', issue: 'duplicate', ...location(duplicate) })
  if (alt && og) {
    // An OG structured property belongs to the preceding image, never the next one.
    const group = tags.slice(tags.indexOf(og) + 1, nextOG ? tags.indexOf(nextOG) : undefined)
    const descriptions = group.filter(tag => attr(tag, 'property') === 'og:image:alt')
    problems.push(...checkDescription('og:image:alt', descriptions, alt.og))
  }
  if (alt && x) {
    const descriptions = tags.filter(tag => twitterName(tag) === 'twitter:image:alt')
    problems.push(...checkDescription('twitter:image:alt', descriptions, alt.twitter))
  }
  return problems
}
