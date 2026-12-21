// Compare additive daily metrics in equal, weekday-matched windows.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function shift(date, days) {
  const d = new Date(date + 'T00:00:00Z')
  if (d.toISOString().slice(0, 10) !== date) throw Error('Invalid date')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function revision(repo, sha) {
  if (!/^[a-f0-9]{7,64}$/i.test(sha)) throw Error('Expected commit hash')
  const [commit, timestamp] = execFileSync('git', ['-C', repo, 'show', '-s',
    '--format=%H %cI', sha + '^{commit}'], {encoding:'utf8'}).trim().split(' ')
  return {commit, date: timestamp.slice(0, 10)}
}

export function compare({date, days = 7, daily, breaks = []}) {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw Error('Invalid days')
  const lag = 7 * Math.ceil((days + 1) / 7)
  const after = Array.from({length: days}, (_, i) => shift(date, i + 1))
  const before = after.map(day => shift(day, -lag))
  const missing = [...before, ...after].filter(day => daily[day] == null)
  const changes = breaks.filter(day => shift(day, 0) >= before[0] && day <= after.at(-1))
  function total(window) {
    let sum = 0
    for (const day of window) {
      if (daily[day] == null) return null
      if (!Number.isFinite(daily[day]) || daily[day] < 0) throw Error('Invalid daily count')
      sum += daily[day]
    }
    return sum
  }
  const baseline = total(before), observed = total(after)
  const status = changes.length ? 'measurement-change' : missing.length ? 'incomplete'
    : baseline === 0 ? 'no-baseline' : 'descriptive'
  return {date, before, after, baseline, observed, missing, changes, status,
    percent: status === 'descriptive' ? 100 * (observed - baseline) / baseline : null}
}

// Accept a complete GA4 Data API runReport response for an additive metric.
export function ga4Daily(response, metric, paths) {
  const {dimensionHeaders, metricHeaders, rows = [], rowCount = 0} = response
  const date = dimensionHeaders.findIndex(h => h.name === 'date')
  const path = dimensionHeaders.findIndex(h => h.name === 'pagePath')
  const value = metricHeaders.findIndex(h => h.name === metric)
  if (date < 0 || value < 0 || (paths && (path < 0 || !Array.isArray(paths)))) {
    throw Error('Missing or invalid GA4 fields')
  }
  if (rowCount !== rows.length || response.metadata?.dataLossFromOtherRow ||
      response.metadata?.subjectToThresholding) throw Error('Incomplete GA4 report')
  const daily = {}
  for (const row of rows) {
    if (paths && !paths.includes(row.dimensionValues[path].value)) continue
    const raw = row.dimensionValues[date].value
    if (!/^\d{8}$/.test(raw)) throw Error('Invalid GA4 date')
    const day = shift(raw.slice(0,4) + '-' + raw.slice(4,6) + '-' + raw.slice(6), 0)
    const amount = row.metricValues[value].value
    if (!/^\d+(\.\d+)?$/.test(amount)) throw Error('Invalid GA4 metric')
    daily[day] = (daily[day] ?? 0) + Number(amount)
  }
  return daily
}

export function report({repo, series, changes}) {
  return changes.map(({sha, published, metric, days, breaks, label}) => {
    const git = revision(repo, sha)
    const source = series[metric]
    const daily = source.ga4 ? ga4Daily(JSON.parse(readFileSync(source.ga4, 'utf8')),
      source.field, source.paths) : source
    return {label, metric, commit:git.commit, commitDate:git.date,
      ...compare({date:published ?? git.date, daily, days, breaks})}
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(report(JSON.parse(readFileSync(process.argv[2], 'utf8'))), null, 2))
}
