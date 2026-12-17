// Dates are local calendar days in one agreed time zone. A commit on the
// same day as a report has unknown ordering and stays separate.
function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) {
    throw new TypeError('Expected YYYY-MM-DD')
  }
  return value
}

export function stillBroken({ id, reported, paths, history = [], checks, previous }) {
  if (!id || !Array.isArray(paths) || !paths.length || !Array.isArray(checks))
    throw new TypeError('Expected an id, paths and checks')
  day(reported)
  const later = new Set(), sameDay = new Set()
  for (const change of history) {
    if (change.baseline || !paths.some(path => change.paths.includes(path))) continue
    const date = day(change.date)
    if (date < reported) continue
    if (!change.sha) throw new TypeError('Missing commit id')
    ;(date === reported ? sameDay : later).add(change.sha)
  }
  const failed = [], unknown = []
  for (const check of checks) {
    if (!check.surface) throw new TypeError('Missing check surface')
    if (!check.date || day(check.date) < reported || typeof check.pass !== 'boolean')
      unknown.push(check.surface)
    else if (!check.pass) failed.push(check.surface)
  }
  const status = failed.length ? 'reproduced'
    : unknown.length || !checks.length ? 'review' : 'not-reproduced'
  return { id, status, failed, unknown, later: [...later], sameDay: [...sameDay],
    possibleRegression: previous === 'not-reproduced' && failed.length > 0 }
}

// Supply GA4 Data API rows scoped to one hostname. Keep the property timezone.
export function checkFirstAccess({ id, published, paths, report, start, end, checked, ignoreParams = [] }) {
  if (day(start) > day(end) || day(end) > day(checked)) throw new RangeError('Invalid reporting window')
  if (published != null) day(published)
  if (!Array.isArray(paths) || !paths.length) throw new TypeError("Expected site paths")
  const dims = report.dimensionHeaders.map(h => h.name)
  const dateIndex = dims.indexOf('date')
  const pathIndex = dims.includes('pagePathPlusQueryString')
    ? dims.indexOf('pagePathPlusQueryString') : dims.indexOf('pagePath')
  const viewsIndex = report.metricHeaders.findIndex(h => h.name === 'screenPageViews')
  if ([dateIndex, pathIndex, viewsIndex].includes(-1)) throw new TypeError('Expected date, page path and screenPageViews')
  function key(path) {
    if (typeof path !== 'string' || !/^\/(?!\/)/.test(path)) throw new TypeError('Expected a site path')
    const [base, query] = path.split(/\?(.*)/s)
    const params = new URLSearchParams(query)
    for (const name of ignoreParams) params.delete(name)
    params.sort()
    return base + (params.toString() ? '?' + params : '')
  }
  const wanted = new Set(paths.map(key))
  if (report.rowCount != null && (!Number.isInteger(report.rowCount) || report.rowCount < 0))
    throw new TypeError('Invalid row count')
  if (dims[pathIndex] === 'pagePath' && [...wanted].some(p => p.includes('?')))
    throw new TypeError('Query-specific pages require pagePathPlusQueryString')
  const rows = report.rows ?? []
  if (!Array.isArray(rows)) throw new TypeError('Expected GA4 rows')
  const incomplete = !!report.incomplete || report.rowCount > rows.length || !!report.metadata?.samplingMetadatas?.length ||
    !!report.metadata?.subjectToThresholding || !!report.metadata?.dataLossFromOtherRow
  let first = null, matchedPath = null
  for (const {dimensionValues, metricValues} of rows) {
    const path = dimensionValues[pathIndex].value
    if (path === '(not set)' || path === '(other)' || !wanted.has(key(path))) continue
    const raw = dimensionValues[dateIndex].value
    const date = day(raw.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'))
    const views = metricValues[viewsIndex].value
    if (!/^\d+$/.test(views)) throw new TypeError('Invalid view count')
    if (date < start || date > end || !Number(views)) continue
    if (!first || date < first) { first = date; matchedPath = path }
  }
  const reason = !published ? 'missing-date' : !first ? (incomplete ? 'incomplete' : 'no-views')
    : first < published ? 'earlier' : incomplete ? 'incomplete'
    : published <= start ? 'window-start' : first === published ? 'same-day' : 'later'
  const pass = reason === 'earlier' ? false : reason === 'same-day' ? true : null
  const result = stillBroken({ id, paths, reported: checked,
    checks: [{ surface: 'GA4', date: checked, pass }] })
  return { ...result, published, first, matchedPath, reason, incomplete, start, end }
}
