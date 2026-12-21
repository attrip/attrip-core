import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, readFileSync, existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {run, googleSeries} from './diditwork-server.mjs'
import {shift} from './diditwork.mjs'

function setup(t) {
  const stateDir = mkdtempSync(tmpdir() + '/diditwork-')
  t.after(() => rmSync(stateDir,{recursive:true,force:true}))
  const config = {stateDir,id:'demo',published:'2026-01-01',url:'https://example.org/story/'}
  const views = {}
  for (let i=-34;i<=28;i++) views[shift(config.published,i)] = i>0 ? 2 : 1
  const mail = []
  const check = (n,opts={}) => run(config,{today:shift(config.published,n),
    load:()=>({series:{views}}),send:(_,r)=>mail.push(r.key),...opts})
  return {config,check,views,mail}
}
test('matched preview, final, repeated cron and dry run',t=>{
  const {check,mail}=setup(t)
  assert.equal(check(27).status,'waiting')
  assert.equal(check(28,{dry:true}).results.views.after.length,25)
  assert.equal(mail.length,0)
  assert.equal(check(28).results.views.percent,100)
  assert.equal(check(29).status,'sent')
  assert.equal(check(32).results.views.observed,56)
  assert.equal(check(33).status,'sent')
  assert.deepEqual(mail,['demo-2026-01-01-preview','demo-2026-01-01-final'])
})
test('missing day delays final once, mail failure retries',t=>{
  const {check,views,mail}=setup(t)
  delete views['2026-01-29']
  for (const day of [32,33]) assert.throws(()=>check(day),/Incomplete/)
  assert.deepEqual(mail,['demo-2026-01-01-delayed'])
  views['2026-01-29']=0
  assert.throws(()=>check(34,{send:()=>{throw Error('offline')}}),/offline/)
  assert.equal(check(35).results.views.observed,54)
})
test('command adapter and MIME envelope with a local sink',t=>{
  const {config,views}=setup(t)
  const file=config.stateDir+'/message'
  config.to='test@example.org'
  config.sender=[process.execPath,'-e',"const fs=require('fs');fs.writeFileSync(process.argv[1],fs.readFileSync(0))",file]
  config.source=[process.execPath,'-e','console.log(process.argv[1])',JSON.stringify({series:{views}})]
  run(config,{today:'2026-02-02',dry:true})
  assert.ok(!existsSync(file))
  run(config,{today:'2026-02-02'})
  const message=readFileSync(file,'utf8')
  assert.match(message,/To: test@example.org\nSubject: DidItWork demo-2026-01-01-final/)
  assert.match(Buffer.from(message.split('\n\n')[1],'base64').toString(),/28 -> 56/)
})
test('only infer zeros on covered days',()=>{
  const raw={coverage:{rows:[{keys:['2026-01-01'],impressions:2}]},article:{}}
  assert.deepEqual(googleSeries(raw)['article.clicks'],{'2026-01-01':0})
  assert.throws(()=>googleSeries({...raw,article:{error:{}}}))
})
