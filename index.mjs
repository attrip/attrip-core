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

const nonblank = value => typeof value === 'string' && value.trim().length > 0
const samePhoto = (a, b) => a.id === b.id && a.imageId === b.imageId
const validPlacement = p => nonblank(p?.language) && nonblank(p?.surface)
const samePlacement = (a, b) => a.language === b.language && a.surface === b.surface

// One complete replacement per revision. The history belongs in private storage.
function validGrant(g) {
  return nonblank(g?.id) && nonblank(g.imageId) && nonblank(g.evidenceId) &&
    Number.isSafeInteger(g.revision) && g.revision > 0 &&
    ['allow', 'hold', 'deny'].includes(g.decision) &&
    ['clear', 'none', 'unknown'].includes(g.people) &&
    typeof g.resize === 'boolean' && typeof g.translate === 'boolean' &&
    (g.conditions === undefined || typeof g.conditions === 'string') &&
    (g.decision !== 'allow' || (nonblank(g.credit) && nonblank(g.source) &&
      (g.digest === undefined || nonblank(g.digest)))) &&
    Array.isArray(g.placements) && (g.decision !== 'allow' || g.placements.length > 0) &&
    Array.from(g.placements).every((p, i) => validPlacement(p) &&
      !g.placements.slice(0, i).some(q => samePlacement(p, q)))
}

function latestGrant(history, photo) {
  if (!Array.isArray(history)) throw new TypeError('Invalid photo history')
  let latest
  for (const grant of history) {
    if (!validGrant(grant)) throw new TypeError('Invalid photo grant')
    if (!samePhoto(grant, photo)) continue
    if (grant.revision !== (latest?.revision ?? 0) + 1) throw new Error('Invalid revision sequence')
    latest = grant
  }
  return latest
}

export function recordPhotoGrant(history, grant) {
  if (!validGrant(grant)) throw new TypeError('Invalid photo grant')
  const latest = latestGrant(history, grant)
  if (grant.revision !== (latest?.revision ?? 0) + 1) throw new Error('Stale or skipped revision')
  if (history.some(g => samePhoto(g, grant) && g.evidenceId === grant.evidenceId)) {
    throw new Error('Repeated evidence')
  }
  return [...history, structuredClone(grant)]
}

// Each slot describes this specific photo. Absence must be observed explicitly.
function photoPlan(history, slot) {
  const { id, imageId, language, surface, present, resized, translated } = slot ?? {}
  if (!nonblank(id) || !nonblank(imageId) || !validPlacement(slot) || typeof present !== 'boolean') {
    throw new TypeError('Invalid photo slot')
  }
  const result = { id, imageId, language, surface, issues: [] }
  if (!present) return { result, expected: null }
  const grant = latestGrant(history, slot)
  const issues = result.issues
  if (!grant) issues.push('unregistered')
  else if (grant.decision !== 'allow') issues.push(grant.decision)
  else {
    if (grant.people === 'unknown') issues.push('consent')
    if (!grant.placements.some(p => samePlacement(p, slot))) issues.push('scope')
    if (typeof resized !== 'boolean' || typeof translated !== 'boolean') issues.push('review')
    if (resized && !grant.resize) issues.push('resize')
    if (translated && !grant.translate) issues.push('translation')
  }
  if (issues.length) return { result }
  const expected = { imageId, credit: grant.credit, source: grant.source }
  if (grant.digest !== undefined) expected.digest = grant.digest
  if (slot.photoLink !== undefined) {
    if (!nonblank(slot.photoLink)) throw new TypeError('Invalid photo link')
    expected.photoLink = slot.photoLink
  }
  return { result, expected }
}

export function checkPhotoGrant(history, slot) {
  return photoPlan(history, slot).result
}

// The caller supplies the deployment and live browser adapters. Never pass
// evidence IDs or private notes to either adapter or to the public report.
export async function publishAndCheckPhotos(options) {
  if (typeof options?.publish !== 'function') throw new TypeError('Provide publish')
  return runPhotoChecks(options)
}

export async function checkPublishedPhotos({ history, slots, observe }) {
  return runPhotoChecks({ history, slots, observe })
}

async function runPhotoChecks({ history, slots, publish, observe }) {
  if (!Array.isArray(slots) || !slots.length ||
      typeof observe !== 'function') {
    throw new TypeError('Provide slots and observe')
  }
  const batch = Array.from(slots, slot => {
    const { id, imageId, surface, language, present, resized, translated, photoLink } = slot
    return { id, imageId, surface, language, present, resized, translated, photoLink }
  })
  if (batch.some((a, i) => batch.slice(0, i).some(b => samePhoto(a, b) && samePlacement(a, b)))) {
    throw new TypeError('Duplicate photo slot')
  }
  const plans = Array.from(batch, slot => photoPlan(history, slot))
  const checks = plans.map(p => p.result)
  if (publish && checks.some(c => c.issues.length)) return { ok: false, published: false, checks }
  if (publish && await publish(structuredClone(batch)) === false) throw new Error('Publication failed')
  for (const [i, { result, expected }] of plans.entries()) {
    try {
      const observed = await observe(batch[i])
      result.issues.push(...checkPhotoCredit({ ...result, expected: expected ?? null, observed }).issues)
      if (observed?.count === undefined && !result.issues.includes('unchecked')) result.issues.push('unchecked')
    } catch {
      result.issues.push('observation-failed')
    }
  }
  return { ok: checks.every(c => !c.issues.length), published: !!publish, checks }
}
