import { stillBroken } from './stillbroken.mjs'

function web(value, base) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a URL')
  const u = new URL(value, base)
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
    throw new TypeError('Expected a public web URL')
  return u
}

// Only retain query keys that actually identify different published works.
function identity(u, keys) {
  const params = new URLSearchParams()
  for (const key of new Set(keys))
    for (const value of u.searchParams.getAll(key)) params.append(key, value)
  params.sort()
  u.hash = ''
  u.search = params.toString()
  return u.href
}

export async function discoverWorks({ site, previous = [], candidates, origins = [], keys = [], resolve = (url, item) => item.expected ?? url }) {
  const allowed = new Set([site, ...origins].map(value => web(value).origin))
  function normalize(value, base = site) {
    const url = web(value, base)
    if (!allowed.has(url.origin)) throw new Error('Unexpected origin')
    return identity(url, keys)
  }
  const works = previous.map(w => ({ ...w, url: normalize(w.url), expected: normalize(w.expected ?? w.url) }))
  const ids = new Set(works.map(w => w.id))
  const targets = new Set(works.map(w => w.expected))
  if (ids.size !== works.length || targets.size !== works.length || works.some(w => !w.id))
    throw new Error('Ambiguous previous inventory')
  const added = [], review = []
  for (const candidate of candidates) {
    if (candidate.published !== true) continue
    const { id } = candidate
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('Expected a stable id')
    try {
      const url = normalize(candidate.url)
      if (ids.has(id)) {
        if (works.find(w => w.id === id).url !== url) review.push({ id, reason: 'changed-url' })
        continue
      }
      const expected = normalize(await resolve(url, candidate), url)
      if (targets.has(expected)) continue
      works.push({ id, url, expected })
      added.push(id)
      ids.add(id)
      targets.add(expected)
    } catch {
      review.push({ id, reason: 'unresolved' })
    }
  }
  return { works, added, review }
}

// One request may contain multiple newline-delimited GA4 events.
export function ga4Views(url, body = '') {
  const u = web(url)
  if (u.pathname !== '/g/collect' || !/(^|\.)google-analytics\.com$/.test(u.hostname)) return []
  const common = u.searchParams
  const lines = (body || '').split(/\r?\n/).filter(Boolean)
  return (lines.length ? lines : ['']).flatMap(line => {
    const row = new URLSearchParams(line)
    const get = name => row.get(name) ?? common.get(name)
    return get('en') === 'page_view' ? [{ measurementId: get('tid'), location: get('dl') }] : []
  })
}

export function checkPageView({ work, measurementId, date, views, complete, previous, keys = [] }) {
  if (!measurementId || !Array.isArray(views)) throw new TypeError('Expected destination and views')
  const expected = identity(web(work.expected ?? work.url), keys)
  const hits = views.filter(v => v.measurementId === measurementId)
  let reason = 'ok'
  if (complete !== true) reason = 'incomplete'
  else if (!hits.length) reason = views.length ? 'wrong-destination' : 'missing'
  else if (hits.length > 1) reason = 'duplicate'
  else {
    try {
      if (identity(web(hits[0].location), keys) !== expected) reason = 'wrong-location'
    } catch { reason = 'wrong-location' }
  }
  const pass = reason === 'incomplete' ? null : reason === 'ok'
  const result = stillBroken({ id: work.id, paths: [expected], reported: date, previous: previous?.status,
    checks: [{ surface: 'GA4 page_view', date, pass }] })
  const lastFailure = pass === null ? previous?.lastFailure : pass ? null : reason
  const alert = pass === null ? (previous?.reason === reason ? null : 'review')
    : pass ? (previous?.lastFailure ? 'recovered' : null)
      : previous?.lastFailure === reason ? null : 'failure'
  return { ...result, count: hits.length, reason, lastFailure: lastFailure ?? null, alert }
}
