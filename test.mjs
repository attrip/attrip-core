import test from 'node:test'
import assert from 'node:assert/strict'
import { review, showCheck } from './index.mjs'

test('require human review', () => {
  assert.ok(review({ reviewed: 'true' }).includes('reviewed'))
})

test('catch default category and invalid URL', () => {
  const fields = review({ category: '未分類', cover: 'file:///x' })
  assert.ok(fields.includes('category') && fields.includes('cover'))
})

test('allow complete metadata', () => {
  assert.deepEqual(review({ title: 'A', body: 'B', category: 'C', cover: 'https://example.org/a', illustration: 'https://example.org/b', reviewed: true }), [])
})

const card = {
  id: 'hall', surface: 'directory', allowedIds: ['photo'],
  imageId: 'photo', loaded: true, visible: true
}
const check = changes => showCheck({ ...card, ...changes }).issues

test('missing image or generic fallback cannot replace a selected photo', () => {
  assert.deepEqual(check({ imageId: null }), ['missing'])
  assert.deepEqual(check({ fallback: true, imageId: 'generic' }), ['missing'])
})
test('a generic image is valid for a detail-only venue', () => {
  assert.deepEqual(check({ allowedIds: [], fallback: true, imageId: 'generic' }), [])
})
test('detect an image outside its allowed surface even when hidden', () => {
  assert.deepEqual(check({ allowedIds: [], visible: false }), ['not-allowed', 'hidden'])
})
test('distinguish failed loads from unfinished checks', () => {
  assert.deepEqual(check({ loaded: false }), ['load-error'])
  assert.deepEqual(check({ loaded: null }), ['unchecked'])
})
test('unknown policy needs review, never implicit permission', () => {
  assert.deepEqual(check({ allowedIds: null }), ['review'])
  assert.deepEqual(check({ allowedIds: undefined, imageId: '' }), ['review', 'missing'])
})
test('match by stable photo ID and preserve context', () => {
  assert.deepEqual(showCheck({ ...card, src: '/photo-320.webp' }),
    { id: 'hall', surface: 'directory', issues: [] })
})

import { syncCard, checkCard } from './index.mjs'

function fixture() {
  const files = new Map()
  const sources = ['a', 'b'].map(id => ({ id, bytes: Buffer.from(id) }))
  const options = {
    recipe: 'v1', surfaces: ['home', 'list', 'share'],
    read: () => sources,
    render: items => Buffer.concat(items.map(item => item.bytes)),
    publish: ({ surfaces, bytes }) => surfaces.forEach(s => files.set(s, bytes)),
    observe: s => files.get(s)
  }
  return { files, sources, options }
}

test('skip unchanged input, rebuild on replacement, reorder, rename and layout change', async () => {
  const { options, sources } = fixture()
  const first = await syncCard(options)
  options.previous = first.manifest
  const fail = () => assert.fail('unexpected write')
  assert.equal((await syncCard({ ...options, render: fail, publish: fail })).status, 'unchanged')
  for (const edit of [
    () => sources[0].bytes.fill(42), () => sources.reverse(),
    () => { sources[0].id = 'new' }, () => { options.recipe = 'v2' }
  ]) {
    edit()
    const result = await syncCard(options)
    assert.equal(result.status, 'updated')
    assert.notEqual(result.manifest.inputHash, options.previous.inputHash)
    options.previous = result.manifest
  }
})

test('repair drift and verify every surface after publication', async () => {
  const { options, files } = fixture()
  options.previous = (await syncCard(options)).manifest
  files.delete('home')
  files.set('share', Buffer.from('old'))
  const expected = [{ surface: 'home', issue: 'missing' }, { surface: 'share', issue: 'stale' }]
  assert.deepEqual(await checkCard({ ...options, ...options.previous }), expected)
  await assert.rejects(syncCard({ ...options, publish() {} }), { issues: expected })
  assert.deepEqual((await syncCard(options)).repairs, expected)
  assert.equal((await syncCard(options)).status, 'unchanged')
})

test('reject incomplete configuration and concurrent edits before publishing', async () => {
  const { options, files, sources } = fixture()
  await assert.rejects(syncCard({ ...options, surfaces: [] }), /surfaces/)
  await assert.rejects(syncCard({ ...options, read: () => [] }), /source IDs/)
  await assert.rejects(syncCard({ ...options, read: () => [sources[0], sources[0]] }), /source IDs/)
  await assert.rejects(syncCard({ ...options, render: () => Buffer.alloc(0) }), /bytes/)
  await assert.rejects(syncCard({ ...options, render: () => {
    sources.reverse()
    return Buffer.from('card')
  } }), /changed during rendering/)
  assert.equal(files.size, 0)
})

import { stillBroken } from './stillbroken.mjs'
const issue = { id: 'banner', reported: '2026-02-03', paths: ['feed.html'],
  history: ['before','today','later','seed','other'].map((sha,i)=>({
    sha, date: ['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-05'][i],
    baseline: sha==='seed', paths: [sha==='other'?'x':'feed.html']
  })) }
const sampleProbe = { date: '2026-02-06', surface: 'mobile' }
test('a later commit cannot clear a live failure', () => {
  const r = stillBroken({...issue, previous:'not-reproduced',
    checks:[{...sampleProbe,pass:false},{...sampleProbe,surface:'desktop'}]})
  assert.equal(r.status,'reproduced')
  assert.deepEqual(r.later,['later'])
  assert.deepEqual(r.sameDay,['today'])
  assert.deepEqual(r.unknown,['desktop'])
  assert.ok(r.possibleRegression)
})
test('missing, stale and inconclusive observations need review', () => {
  for (const checks of [[],[sampleProbe],[{...sampleProbe,pass:'false'}],[{...sampleProbe,date:'2026-01-01',pass:true}]])
    assert.equal(stillBroken({...issue,checks}).status,'review')
  assert.throws(()=>stillBroken({...issue,reported:'2026-02-31',checks:[]}))
})
test('all observed surfaces passed', () => {
  assert.equal(stillBroken({...issue,checks:[{...sampleProbe,pass:true}]}).status,'not-reproduced')
})

import { checkFirstAccess } from './index.mjs'

const gaRow = (path, date, views = '1') => ({
  dimensionValues: [{value:path}, {value:date}], metricValues: [{value:views}]
})
const audit = (rows, config = {}, extra = {}) => checkFirstAccess({
  id:'sample', paths:['/demo/', '/old/'], published:'2026-05-03',
  start:'2026-05-01', end:'2026-05-10', checked:'2026-05-11',
  report:{ dimensionHeaders:[{name:'pagePath'}, {name:'date'}],
    metricHeaders:[{name:'screenPageViews'}], rows, ...extra }, ...config
})

test('earliest positive GA4 view across exact paths in the window', () => {
  const r = audit([gaRow('/demo/', '20260505'), gaRow('/demo/help/', '20260501'),
    gaRow('/old/', '20260502'), gaRow('/demo/', '20260501', '0'), gaRow('/demo/', '20260430')])
  assert.deepEqual([r.first,r.matchedPath,r.status],['2026-05-02','/old/','reproduced'])
})
test('gaps, missing dates, partial exports and window edges need review', () => {
  const rows = [gaRow('/demo/', '20260503')]
  assert.equal(audit(rows).status,'not-reproduced')
  for (const r of [audit([]),audit(rows,{published:null}),audit(rows,{}, {rowCount:2}),
    audit(rows,{start:'2026-05-03'}),audit(rows,{published:'2026-05-02'})])
    assert.equal(r.status,'review')
  assert.throws(()=>audit([gaRow('/demo/', '20260230')]))
})
test('keep variants separate and ignore only selected query parameters', () => {
  const config = {paths:['/toy/?mode=run'],ignoreParams:['lang']}
  assert.throws(()=>audit([],config))
  const r = audit([gaRow('/toy/?mode=jump','20260502'),gaRow('/toy/?lang=en&mode=run','20260503')],
    config,{dimensionHeaders:[{name:'pagePathPlusQueryString'},{name:'date'}]})
  assert.equal(r.reason,'same-day')
})

test('missing coverage stays unknown but observed earlier traffic is evidence', () => {
  assert.equal(audit([], {}, {incomplete:true}).reason,'incomplete')
  assert.equal(audit([gaRow('/demo/', '20260502')], {}, {rowCount:12}).status,'reproduced')
  assert.throws(() => audit([], {start:'2026-05-12'}))
  assert.throws(() => audit([], {}, {metricHeaders:[]}))
})
