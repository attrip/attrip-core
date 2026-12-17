function webURL(value) {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

// Return stable field names so editors can localize their own messages.
export function review(draft = {}) {
  const missing = []
  for (const field of ['title', 'body', 'category']) {
    if (typeof draft[field] !== 'string' || !draft[field].trim()) missing.push(field)
  }
  if (/^(未分類|uncategorized)$/i.test(String(draft.category).trim())) missing.push('category')
  for (const field of ['cover', 'illustration']) {
    if (!webURL(draft[field])) missing.push(field)
  }
  if (draft.reviewed !== true) missing.push('reviewed')
  return missing
}

// ShowCheck compares one observed image with the policy for its placement.
// Use stable asset IDs across sizes. Only mark a known generic image as fallback.
export function showCheck({ id, surface, allowedIds, imageId, fallback = false, loaded, visible }) {
  const issues = []
  const known = Array.isArray(allowedIds) &&
    allowedIds.every(value => typeof value === 'string' && value.trim())
  if (!known) issues.push('review')
  if (typeof imageId !== 'string' || !imageId.trim()) {
    issues.push('missing')
  } else {
    if (known && fallback && allowedIds.length) issues.push('missing')
    if (known && !fallback && !allowedIds.includes(imageId)) issues.push('not-allowed')
    if (loaded === false) issues.push('load-error')
    if (visible === false) issues.push('hidden')
    if (![loaded, visible].every(value => typeof value === 'boolean')) issues.push('unchecked')
  }
  return { id, surface, issues }
}

export { checkCard, syncCard } from './card.mjs'
export { stillBroken, checkFirstAccess } from './stillbroken.mjs'
export { discoverWorks, ga4Views, checkPageView } from './monitor.mjs'

// One approved photo and its attribution per placement. Keep the approval
// record independent of the DOM, including when the same image is reused.
export function checkPhotoCredit({ id, surface, expected, observed = {} } = {}) {
  const text = value => typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ') : ''
  const actual = observed ?? {}
  if (expected === null) {
    const stale = actual.count > 0 || ['imageId', 'credit', 'source', 'photoLink', 'digest'].some(k => actual[k]) ||
      actual.loaded || actual.visible || actual.creditVisible
    return { id, surface, issues: stale ? ['unexpected-photo'] : actual.count === 0 ? [] : ['unchecked'] }
  }
  if (!text(expected?.imageId) || !text(expected?.credit) ||
      ['source', 'photoLink', 'digest'].some(k => k in expected && !text(expected[k]))) {
    return { id, surface, issues: ['review'] }
  }
  const result = showCheck({
    id, surface, allowedIds: [expected.imageId], imageId: actual.imageId,
    loaded: actual.loaded, visible: actual.visible
  })
  const { issues } = result
  if (actual.count !== undefined && actual.count !== 1) issues.push('count')
  if (!text(actual.credit)) issues.push('credit-missing')
  else if (text(actual.credit) !== text(expected.credit)) issues.push('credit-mismatch')
  if (actual.creditVisible === false) issues.push('credit-hidden')
  else if (actual.creditVisible !== true && !issues.includes('unchecked')) issues.push('unchecked')
  for (const [key, issue] of [['source', 'source'], ['photoLink', 'photo-link'], ['digest', 'bytes']]) {
    if (key in expected && actual[key] !== expected[key]) issues.push(issue)
  }
  return result
}
