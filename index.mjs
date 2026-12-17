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
