import { existsSync, mkdirSync, readFileSync, renameSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { compare, shift } from './diditwork.mjs'
import { googleSeries } from './diditwork-server.mjs'

export function evaluate(raw, date, days, breaks = []) {
  if (!raw.series) {
    if (!raw.article?.rows?.length || !raw.ga?.rows?.length ||
        [raw.ga,raw.gaCoverage].some(r => r?.metadata?.samplingMetadatas?.length))
      throw Error('Missing or sampled report')
  }
  const s = raw.series ?? googleSeries(raw)
  const [clicks, impressions, views] = [s.clicks ?? s['article.clicks'],
    s.impressions ?? s['article.impressions'], s.views ?? s['ga.screenPageViews']]
    .map(daily => compare({date, days, daily, breaks}))
  const complete = [clicks, impressions, views].every(r => !r.missing.length && !r.changes.length)
  const eligible = impressions.baseline >= 300 && clicks.baseline >= 1 && views.baseline >= 6
  const worse = complete && eligible && days === 28 &&
    impressions.observed >= impressions.baseline * .7 &&
    clicks.observed <= clicks.baseline * .5 && views.observed <= views.baseline * .5 &&
    clicks.observed * impressions.baseline < clicks.baseline * impressions.observed
  return {clicks, impressions, views, complete, eligible, worse}
}

// Rank estimated click headroom using smoothed revenue per view.
export function priority({impressions,clicks,views,revenue}) {
  if (![impressions,clicks,views,revenue].every(v=>Number.isFinite(v)&&v>=0)) return 0
  return Math.max(0,impressions*.02-clicks)*(revenue+5)/(views+100)
}

const read = file => JSON.parse(readFileSync(file,'utf8'))
function command(argv, payload) {
  if (!Array.isArray(argv) || !argv.length) throw Error('Expected command array')
  return JSON.parse(execFileSync(argv[0],argv.slice(1),{input:JSON.stringify(payload),
    encoding:'utf8',timeout:120000,maxBuffer:8388608,stdio:['pipe','pipe','pipe']}))
}
const validTitle = t => typeof t === 'string' && !!t.trim() && t.length <= 200 && !/[<>\x00-\x1f]/.test(t)
const validRevision = r => typeof r === 'string' && !!r.trim()

// Adapters are synchronous. Only an explicit live run can call replace.
export function daily(config, {live=false, today, adapter, source} = {}) {
  const {stateDir,timeZone='UTC',paused=false,breaks=[]} = config
  const root = resolve(stateDir)
  today ??= new Intl.DateTimeFormat('sv-SE',{timeZone}).format(new Date())
  shift(today,0)
  const call = (op,args={}) => (adapter ?? (x => command(config.adapter,x)))({op,today,...args})
  const load = source ?? (x => command(config.source,x))
  const events = []
  const path = day => resolve(root,day+'.json')
  function save(job) {
    const file = path(job.date)
    writeFileSync(file+'.tmp',JSON.stringify(job),{mode:0o600})
    renameSync(file+'.tmp',file)
    events.push({date:job.date,id:job.id,status:job.status})
  }
  function measure(job,n,end) {
    const start = compare({date:job.date,days:n,daily:{}}).before[0]
    return evaluate(load({url:job.url,start,end,timeZone}),job.date,n,breaks)
  }
  function watch(job) {
    const {date,id,url,revision,newTitle,title} = job
    if (!['watching','preview','pending','decline','verifying'].includes(job.status)) return
    const finish = status => { job.status=status; save(job) }
    if (today > shift(date,45)) return finish('expired')
    const current = call('read',{id})
    if (current.revision !== revision || current.title !== newTitle || current.url !== url)
      return finish('conflict')
    if (job.status === 'verifying') {
      if (call('visible',{id,url,title:newTitle}).ok !== true) throw Error('Verify again')
      return finish('watching')
    }
    const days = today >= shift(date,31) ? 28 : 7
    if (today < shift(date,10) || (days===7 && job.preview)) return
    const result = measure(job,days,shift(date,days))
    job.checked=today
    job.result=result
    if (!result.complete) {
      delete job.decline
      return finish('pending')
    }
    if (days===7) {
      job.preview=result
      return finish('preview')
    }
    if (!result.worse) return finish('kept')
    if (!job.decline || job.decline.date >= today) {
      job.decline={date:today,result}
      return finish('decline')
    }
    // A crash or ambiguous response during a write requires manual reconciliation.
    finish('restoring')
    const restored=call('replace',{id,url,expectedRevision:revision,title})
    if (restored.conflict) return finish('conflict')
    if (!validRevision(restored.revision) || restored.revision===revision) throw Error('Check restore')
    job.restoredRevision=restored.revision
    finish(call('visible',{id,url,title}).ok===true?'restored':'check-restore')
  }
  function run() {
    const jobs=(existsSync(root)?readdirSync(root):[]).filter(f=>/^\d{4}-\d\d-\d\d\.json$/.test(f))
      .map(f=>read(resolve(root,f)))
    if (live) for (const job of jobs) {
      try { watch(job) }
      catch { events.push({id:job.id,date:job.date,status:'error'}) }
    }
    if (paused || existsSync(path(today))) return events
    const recent = jobs.filter(j=>j.date>shift(today,-90))
    const candidates=call('list')
    for (const item of candidates) item.score ??= priority(item)
    candidates.sort((a,b)=>b.score-a.score)
    for (const item of candidates) {
      const {id,title,newTitle,revision,url,updated,score}=item
      if (typeof id!=='string'||!id||!Number.isFinite(score)||score<=0||!validRevision(revision)||
          !validTitle(title)||!validTitle(newTitle)||title.trim()===newTitle.trim()||
          !/^https?:\/\//.test(url)||!updated||shift(updated,0)>=shift(today,-35)||
          recent.some(j=>j.id===id||j.url===url)) continue
      const job={date:today,id,url,title,newTitle,score,originalRevision:revision,status:'publishing'}
      const current=call('read',{id})
      if (current.title!==title || current.revision!==revision || current.url!==url) continue
      const baseline=measure(job,28,shift(today,-3))
      if (!baseline.eligible || baseline.clicks.changes.length) continue
      if (!live) return [{...job,status:'dry-run',baseline}]
      job.baseline=baseline
      save(job)
      const out=call('replace',{id,url,expectedRevision:revision,title:newTitle})
      if (out.conflict) job.status='conflict'
      else {
        if (!validRevision(out.revision)||out.revision===revision) throw Error('Check publication')
        job.revision=out.revision
        job.status='verifying'
        save(job)
        if (call('visible',{id,url,title:newTitle}).ok===true) job.status='watching'
        else throw Error('Verify publication')
      }
      save(job)
      return events
    }
    return [...events,{status:'no-candidate'}]
  }
  if (!live) return run()
  mkdirSync(root,{recursive:true,mode:0o700})
  const lock=resolve(root,'.daily.lock')
  writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
  try { return run() } finally { unlinkSync(lock) }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [file,flag,...more]=process.argv.slice(2)
    if (more.length || ![undefined,'--dry-run','--live'].includes(flag)) throw Error('Arguments')
    const result=daily(read(file),{live:flag==='--live'})
    console.log(JSON.stringify(result))
    if (result.some(e=>['error','check-restore'].includes(e.status))) process.exitCode=1
  } catch {
    console.error('DidItWork daily failed. Check adapters, lock and journal before retrying.')
    process.exitCode=1
  }
}
