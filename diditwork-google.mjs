import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const {url,start,end,keyword,related} = JSON.parse(readFileSync(0,'utf8'))
const {property,site,tokenCommand} = JSON.parse(readFileSync(process.argv[2],'utf8'))
const token = execFileSync(tokenCommand[0], tokenCommand.slice(1),
  {encoding:'utf8',timeout:15000}).trim()
async function query(endpoint, body) {
  const response = await fetch(endpoint, {method:'POST', redirect:'error',
    headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(10000)})
  if (!response.ok) throw Error('Google report failed ' + response.status)
  return response.json()
}
const raw = {}
if (property) {
  if (!/^\d+$/.test(property)) throw Error('Expected numeric GA4 property')
  const exact = (fieldName,value) => ({filter:{fieldName,
    stringFilter:{matchType:'EXACT',value,caseSensitive:true}}})
  const ga = (...filters) => query('https://analyticsdata.googleapis.com/v1beta/properties/' +
    property + ':runReport', {dateRanges:[{startDate:start,endDate:end}],
    metrics:[{name:'screenPageViews'},{name:'sessions'}], dimensions:[{name:'date'}],
    dimensionFilter:{andGroup:{expressions:[exact('hostName',new URL(url).hostname),...filters]}}})
  raw.gaCoverage = await ga()
  raw.ga = await ga(exact('pagePath',new URL(url).pathname))
  if (related) {
    if (new URL(related).origin !== new URL(url).origin) throw Error('Expected same origin')
    raw.link = await ga(exact('pagePath',new URL(related).pathname),exact('pageReferrer',url))
  }
}
if (site) {
  const search = (...filters) => query('https://www.googleapis.com/webmasters/v3/sites/' +
    encodeURIComponent(site) + '/searchAnalytics/query', {startDate:start,endDate:end,
    dimensions:['date'],dataState:'final',rowLimit:1000,
    dimensionFilterGroups:filters.length ? [{filters}] : []})
  const page = {dimension:'page',operator:'equals',expression:url}
  raw.coverage = await search()
  raw.article = await search(page)
  if (keyword) raw.keyword = await search(page,{dimension:'query',operator:'equals',expression:keyword})
}
console.log(JSON.stringify(raw))
