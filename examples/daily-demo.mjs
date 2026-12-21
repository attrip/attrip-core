// Run from the repository root. Only a temporary JSON file is edited.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {daily} from '../diditwork-daily.mjs'
import {shift} from '../diditwork.mjs'

const dir=mkdtempSync(tmpdir()+'/diditwork-')
const file=dir+'/post'
writeFileSync(file,JSON.stringify({title:'City guide',revision:'1',url:'https://example.org/city/'}))
function adapter({op,title,expectedRevision}) {
  const post=JSON.parse(readFileSync(file))
  if (op==='list') return [{...post,id:'1',updated:'2025-01-01',score:10,newTitle:'City guide with a walking map'}]
  if (op==='read') return post
  if (op==='visible') return {ok:post.title===title}
  if (op==='replace') {
    if (expectedRevision!==post.revision) return {conflict:true}
    post.title=title
    post.revision=String(Number(post.revision)+1)
    writeFileSync(file,JSON.stringify(post))
    return {revision:post.revision}
  }
}
const date='2026-03-01'
function source({start,end}) {
  const clicks={},impressions={},views={}
  for(let day=start;day<=end;day=shift(day,1)) {
    impressions[day]=100
    clicks[day]=day<date?4:1
    views[day]=day<date?10:3
  }
  return {series:{clicks,impressions,views}}
}
try {
  for (const offset of [0,10,31,32]) {
    const today=shift(date,offset)
    const result=daily({stateDir:dir+'/jobs',paused:offset>0},{today,live:true,adapter,source})
    console.log(today,result.at(-1).status,JSON.parse(readFileSync(file)).title)
  }
} finally { rmSync(dir,{recursive:true,force:true}) }
