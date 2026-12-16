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
