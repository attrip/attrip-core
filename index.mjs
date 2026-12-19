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

// The trusted card comes from the comment's parent record, never the displayed link.
export function checkCommentCard({ id, surface, expected, observed } = {}) {
  const text = value => typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ') : ''
  const issues = []
  const result = { id, surface, issues }
  const ids = expected?.allowedIds
  if (!text(expected?.body) || !webURL(expected?.target) || !webURL(expected?.discussion) ||
      (ids !== null && (!Array.isArray(ids) || !ids.length || !ids.every(value => text(value)))) ||
      ['date', 'title', 'badge', 'digest'].some(k => k in expected && !text(expected[k])) ||
      (ids === null && expected.digest !== undefined)) {
    issues.push('review')
    return result
  }
  if (!observed) {
    issues.push('row-missing')
    return result
  }
  if (text(observed.body) !== text(expected.body) ||
      (expected.date !== undefined && observed.date !== expected.date)) issues.push('comment')
  if (expected.title !== undefined && text(observed.title) !== text(expected.title)) issues.push('title')
  if (observed.visible !== true) issues.push(observed.visible === false ? 'hidden-row' : 'unchecked')
  if (observed.target !== expected.target) issues.push('target')
  if (observed.discussion !== expected.discussion) issues.push('discussion')
  if (ids === null) {
    if (observed.count !== 0 || observed.imageId || observed.loaded || observed.imageVisible ||
        (expected.badge !== undefined && text(observed.badge) !== text(expected.badge))) {
      issues.push('unexpected-thumbnail')
    }
  } else {
    const image = showCheck({ id, surface, allowedIds: ids, imageId: observed.imageId,
      loaded: observed.loaded, visible: observed.imageVisible })
    for (const issue of image.issues) if (!issues.includes(issue)) issues.push(issue)
    if (observed.count !== 1) issues.push('count')
    if (expected.digest !== undefined && observed.digest !== expected.digest) issues.push('image-bytes')
  }
  if ((ids !== null || observed.thumbnailLink !== undefined) &&
      observed.thumbnailLink !== expected.target) issues.push('thumbnail-link')
  return result
}
