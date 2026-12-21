import { compare, ga4Daily, shift } from './diditwork.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, existsSync, writeFileSync, readFileSync, renameSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

export function googleSeries(raw) {
  const series = {}
  if (raw.gaCoverage) {
    const coverage = ga4Daily(raw.gaCoverage, 'screenPageViews')
    for (const key of raw.link ? ['ga','link'] : ['ga']) {
      for (const field of ['screenPageViews','sessions']) {
        const counts = ga4Daily(raw[key], field)
        series[key + '.' + field] = Object.fromEntries(Object.keys(coverage)
          .filter(day => coverage[day] > 0).map(day => [day, counts[day] ?? 0]))
      }
    }
  }
  if (raw.coverage) {
    const days = (raw.coverage.rows ?? []).filter(r => r.impressions > 0).map(r => r.keys[0])
    for (const key of raw.keyword ? ['article','keyword'] : ['article']) {
      if (!raw[key] || raw[key].error) throw Error('Missing search report')
      for (const field of ['clicks','impressions']) {
        const counts = Object.fromEntries(days.map(day => [day, 0]))
        for (const row of raw[key].rows ?? []) {
          if (Object.hasOwn(counts, row.keys[0])) counts[row.keys[0]] = row[field]
        }
        series[key + '.' + field] = counts
      }
    }
  }
  return series
}

function command(argv, data) {
  if (!Array.isArray(argv) || !argv.length) throw Error('Expected command array')
  return execFileSync(argv[0], argv.slice(1), {input: data, encoding:'utf8',
    timeout:90000, maxBuffer: 8388608, stdio:['pipe','pipe','pipe']})
}

function email({to, sender = ['/usr/sbin/sendmail','-i','-t']}, {key, body}) {
  if (!/^[a-z0-9._+-]+@[a-z0-9.-]+$/i.test(to)) throw Error('Invalid recipient')
  command(sender, ['To: ' + to, 'Subject: DidItWork ' + key,
    'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64','',Buffer.from(body).toString('base64').match(/.{1,76}/g).join('\n'),''].join('\n'))
}

export function run(config, {today, dry = false, load = request =>
  JSON.parse(command(config.source, JSON.stringify(request))), send = email} = {}) {
  const {id, published: date, url, days = 28, delay = 4, lag = 3, breaks = [],
    timeZone = 'UTC', stateDir} = config
  today ??= new Intl.DateTimeFormat('sv-SE', {timeZone}).format(new Date())
  shift(today, 0)
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(id) ||
      !/^https?:$/.test(new URL(url).protocol) || !stateDir ||
      ![days, delay, lag].every(n => Number.isInteger(n) && n >= 1 && n <= 365) ||
      delay < lag || lag > days) throw Error('Invalid schedule')
  if (today < shift(date, days)) return {status:'waiting'}
  const final = today >= shift(date, days + delay)
  const dir = resolve(stateDir, id + '-' + date)
  const sent = phase => existsSync(dir + '/' + phase + '.json')
  if (!dry && (sent('final') || (!final && sent('preview')))) return {status:'sent'}
  function deliver(phase, body, results) {
    const report = {key:[id,date,phase].join('-'), today, body:url + '\n' + body, results}
    if (!dry && !sent(phase)) {
      mkdirSync(dir, {recursive:true, mode:0o700})
      const file = dir + '/' + phase + '.json'
      writeFileSync(file + '.tmp', JSON.stringify(report), {mode:0o600})
      send(config, report)
      renameSync(file + '.tmp', file)
    }
    return report
  }
  let results
  try {
    const end = [shift(today,-lag), shift(date,days)].sort()[0]
    const start = compare({date,days,daily:{}}).before[0]
    const raw = load({url,start,end,timeZone,keyword:config.keyword,related:config.related})
    const entries = Object.entries(raw.series ?? googleSeries(raw))
    if (!entries.length) throw Error('No metrics')
    for (let n = days; n > 0; n--) {
      if (shift(date,n) > end) continue
      const rows = entries.map(([name,daily]) => [name, compare({date,days:n,daily,breaks})])
      if (rows.every(([,r]) => !r.missing.length)) {
        results = Object.fromEntries(rows)
        break
      }
      if (final) break
    }
    if (!results) throw Error('Incomplete windows')
  } catch (error) {
    if (final && !sent('delayed')) deliver('delayed','Data unavailable or incomplete. Retrying on the next run.')
    throw error
  }
  const {before,after} = Object.values(results)[0]
  const span = a => a[0] + ' .. ' + a.at(-1)
  const lines = [final ? 'Final' : 'Preview', span(before) + ' vs ' + span(after),
    'Observed changes only. Other factors may explain the difference.']
  for (const [name,r] of Object.entries(results)) {
    lines.push(name + '  ' + r.baseline + ' -> ' + r.observed + '  ' +
      (r.percent == null ? r.status : r.percent.toFixed(1) + '%'))
  }
  return deliver(final ? 'final' : 'preview', lines.join('\n'), results)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , file, flag, today] = process.argv
    if (flag !== undefined && flag !== '--dry-run') throw Error('Invalid flag')
    const result = run(JSON.parse(readFileSync(file,'utf8')), {dry:!!flag,today})
    console.log(flag ? result : result.status ?? result.key)
  } catch {
    console.error('DidItWork failed. Check configuration, source coverage, state and mail transport.')
    process.exitCode = 1
  }
}
