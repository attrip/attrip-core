import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, revision } from './diditwork.mjs'
const sample = {date:'2025-01-01', days:2, daily:{
  '2024-12-26':3,'2024-12-27':1,'2025-01-01':500,'2025-01-02':0,'2025-01-03':5}}
test('match weekdays and exclude release day', () => {
  assert.equal(compare(sample).percent,25)
  assert.equal(compare({...sample, days:7}).before.at(-1),'2024-12-25')
})
test('missing differs from zero', () => {
  assert.equal(compare({...sample,days:3}).observed,null)
  assert.equal(compare({...sample,daily:{...sample.daily,'2024-12-26':0,'2024-12-27':0}}).status,'no-baseline')
})
test('tracking breaks block percent', () => {
  assert.equal(compare({...sample,breaks:[sample.date]}).percent,null)
})
test('reject bad keys and values', () => {
  assert.throws(()=>revision('.', '--help'))
  assert.throws(()=>compare({...sample,date:'2025-02-30'}))
  assert.throws(()=>compare({...sample,daily:{...sample.daily,'2024-12-26':-1}}))
})

import { ga4Daily } from './diditwork.mjs'
const response = {dimensionHeaders:[{name:'pagePath'},{name:'date'}],
  metricHeaders:[{name:'screenPageViews'}], rowCount:2,
  rows:['/a','/b'].map(path => ({dimensionValues:[{value:path},{value:'20250102'}],
    metricValues:[{value:'3'}]}))}
test('aggregate GA4 daily counts by selected path', () => {
  assert.deepEqual(ga4Daily(response,'screenPageViews',['/b']),{'2025-01-02':3})
  assert.deepEqual(ga4Daily(response,'screenPageViews'),{'2025-01-02':6})
})
test('reject truncated and thresholded reports', () => {
  assert.throws(()=>ga4Daily({...response,rowCount:3},'screenPageViews'))
  assert.throws(()=>ga4Daily({...response,metadata:{subjectToThresholding:true}},'screenPageViews'))
})
