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

function shareTags(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const root = doc.childNodes.find(node => node.tagName === 'html')
  const head = root.childNodes.find(node => node.tagName === 'head')
  const tags = head.childNodes.filter(node => node.tagName === 'meta')
  const og = tags.find(tag => ['og:image', 'og:image:url'].includes(attr(tag, 'property')))
  const [x, duplicate] = tags.filter(tag => (attr(tag, 'name') ?? attr(tag, 'property')) === 'twitter:image')
  return { og, x, duplicate }
}

export async function checkShareImages(input, expected) {
  let target = imageURL(expected)
  if (expected !== undefined && !target) throw new TypeError('Expected an absolute HTTP(S) image URL')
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

  const { og, x, duplicate } = shareTags(html)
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
  return problems
}
