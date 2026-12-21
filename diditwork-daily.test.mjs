import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {daily} from './diditwork-daily.mjs'
import {shift} from './diditwork.mjs'
const date='2026-03-01'
function setup(t) {
  const root=mkdtempSync(tmpdir()+'/daily-')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const config={stateDir:root+'/jobs'}
  const post={id:'test',title:'Before',revision:'v1',url:'https://example.org/',updated:'2024-01-01'}
  const flags={}
  let writes=0
  function adapter({op,title,expectedRevision}) {
    if(op==='list') return [1,2].map(score=>({...post,score,newTitle:'After '+score}))
    if(op==='read') return post
    if(op==='visible') return {ok:!flags.hidden&&post.title===title}
    assert.equal(op,'replace')
    if(flags.race||expectedRevision!==post.revision)return {conflict:true}
    writes++
    post.title=title
    post.revision+='x'
    if(flags.crash)throw Error('lost response')
    return post
  }
  function source({start,end}) {
    const clicks={},views={},impressions={}
    for(let k=start;k<=end;k=shift(k,1)){
      clicks[k]=k<date?5:1
      views[k]=k<date||flags.stable?10:2
      impressions[k]=flags.low?1:100
    }
    if(flags.gap)delete views[end]
    return {series:{clicks,views,impressions}}
  }
  const run=(n,live=true)=>daily(config,{live,today:shift(date,n),adapter,source}).at(-1)?.status
  return {config,post,flags,run,count:()=>writes}
}
test('preview, ranked publish, one per day, two separate decline dates, restore',t=>{
  const {config,post,run,count}=setup(t)
  assert.equal(run(0,false),'dry-run')
  assert.ok(!existsSync(config.stateDir))
  run(0)
  assert.equal(post.title,'After 2')
  run(0)
  assert.equal(count(),1)
  config.paused=true
  assert.equal(run(10),'preview')
  assert.equal(run(31),'decline')
  assert.equal(run(31),'decline')
  assert.equal(run(32),'restored')
  assert.equal(post.title,'Before')
  run(33)
  assert.equal(count(),2)
  assert.ok(JSON.parse(readFileSync(config.stateDir+'/'+date+'.json')).preview)
})
for(const kind of ['stable','gap','edit','race','expired']){
  test('preserve current version on '+kind,t=>{
    const {config,post,run,count,flags}=setup(t)
    run(0)
    config.paused=true
    run(31)
    flags[kind]=true
    if(kind==='edit')post.revision='human'
    assert.equal(run(kind==='expired'?46:32),{stable:'kept',gap:'pending',edit:'conflict',race:'conflict',expired:'expired'}[kind])
    assert.equal(count(),1)
  })
}
test('ambiguous publication never repeats the write',t=>{
  const {flags,run,count}=setup(t)
  flags.crash=true
  assert.throws(()=>run(0))
  run(0)
  assert.equal(count(),1)
})
test('weak baseline and failed visibility checks',t=>{
  const {config,flags,run,count}=setup(t)
  flags.low=true
  assert.equal(run(0),'no-candidate')
  flags.low=false
  flags.hidden=true
  assert.throws(()=>run(0))
  config.paused=true
  flags.hidden=false
  assert.equal(run(1),'watching')
  assert.equal(count(),1)
})
import {priority} from './diditwork-daily.mjs'
test('estimate headroom without treating missing revenue as zero',()=>{
  const page={impressions:1000,views:100,clicks:10}
  assert.equal(priority(page),0)
  assert.equal(priority({...page,revenue:5}),.5)
  assert.equal(priority({...page,revenue:5,clicks:20}),0)
})
