import { discoverWorks, ga4Views, checkPageView } from './index.mjs'

const { works, added } = await discoverWorks({
  site: 'https://example.org',
  candidates: [{ id: 'garden', url: '/garden/', published: true }]
})
const hit = ga4Views('https://www.google-analytics.com/g/collect?tid=G-DEMO&en=page_view&dl=https%3A%2F%2Fexample.org%2Fgarden%2F')
console.log('New works', added)
let previous
for (const views of [[], hit.concat(hit), hit.concat(hit), hit]) {
  previous = checkPageView({ work: works[0], measurementId: 'G-DEMO', complete: true,
    date: '2026-05-01', views, previous })
  console.log(previous.reason, previous.alert)
}
