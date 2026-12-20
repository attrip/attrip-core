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

import { discoverWorks, ga4Views, checkPageView } from './index.mjs'

const site = 'https://example.org'
const work = { id: 'a', url: site + '/a/', published: true }
const target = 'G-DEMO'
const hit = { location: work.url, measurementId: target }
const probeView = (views, previous, complete = true) => checkPageView({
  date: '2026-05-01', work, measurementId: target, views, previous, complete
})

test('a published snapshot adds once and retains absent items', async () => {
  const candidates = [work, { ...work, id: 'old', url: '/old/' },
    { id: 'draft', url: '/draft/' }, { ...work, id: 'offsite', url: 'https://example.net' }]
  const first = await discoverWorks({ site, candidates, resolve: () => '/a/' })
  assert.deepEqual(first.added, ['a'])
  assert.deepEqual(first.review, [{ id: 'offsite', reason: 'unresolved' }])
  const again = await discoverWorks({ site, previous: first.works, candidates: [work] })
  assert.deepEqual(again.added, [])
  assert.deepEqual((await discoverWorks({ site, previous: first.works, candidates: [] })).works, first.works)
})

test('allowlisted modes stay distinct, tracking parameters and fragments disappear', async () => {
  const candidates = ['x','y'].map(id => ({ id, published: true, url: '/a/?ref=secret&mode=' + id + '#section' }))
  const r = await discoverWorks({ site, candidates, keys: ['mode'] })
  assert.deepEqual(r.works.map(w => w.expected), [site+'/a/?mode=x',site+'/a/?mode=y'])
  const bad = await discoverWorks({ site, candidates: [work], resolve: () => 'https://example.net/' })
  assert.equal(bad.works.length, 0)
  assert.equal(bad.review.length, 1)
})

test('GET and batched POST count only GA4 page views', () => {
  const url = 'https://region1.google-analytics.com/g/collect?tid=G-DEMO&dl=' + encodeURIComponent(work.url)
  assert.deepEqual(ga4Views(url + '&en=page_view'), [hit])
  assert.deepEqual(ga4Views(url, 'en=page_view\nen=scroll\nen=page_view'), [hit,hit])
  assert.deepEqual(ga4Views('https://notgoogle-analytics.com/g/collect?en=page_view'), [])
})

test('alerts distinguish duplicate sends, wrong destination, mismatch and missing', () => {
  const other = { ...hit, measurementId: 'G-OTHER' }
  assert.equal(probeView([hit,other]).reason,'ok')
  assert.equal(probeView([other]).reason,'wrong-destination')
  assert.equal(probeView([{...hit,location:site}]).reason,'wrong-location')
  assert.equal(probeView([]).reason,'missing')
  const twice = probeView([hit,hit],probeView([hit]))
  assert.equal(twice.reason,'duplicate')
  assert.equal(twice.possibleRegression,true)
  assert.equal(twice.alert,'failure')
  assert.equal(probeView([hit,hit],twice).alert,null)
  const uncertain = probeView([],twice,false)
  assert.equal(uncertain.status,'review')
  assert.equal(probeView([hit],uncertain).alert,'recovered')
  assert.equal(probeView([hit],probeView([hit])).alert,null)
})

test('redirects require an allowed origin and URL changes require review', async () => {
  const entry = { ...work, expected: 'https://works.example.org/landing/' }
  const opts = { site, origins: ['https://works.example.org'], candidates: [entry] }
  const { works } = await discoverWorks(opts)
  assert.equal(works[0].expected, entry.expected)
  const next = await discoverWorks({ ...opts, previous: works, candidates: [{ ...entry, url: '/new/' }] })
  assert.deepEqual(next.review, [{ id: 'a', reason: 'changed-url' }])
  assert.equal(next.works[0].url,work.url)
})

import { checkPhotoCredit } from './index.mjs'

const exhibit = { imageId: 'hall-1', credit: '© Léa Park', source: 'https://example.org/photos/1', photoLink: '/hall', digest: 'abc' }
const seen = { ...exhibit, count: 1, loaded: true, visible: true, creditVisible: true }
const inspectCredit = patch => checkPhotoCredit({ id: 'hall', surface: 'news', expected: exhibit, observed: { ...seen, ...patch } }).issues

test('photo and credit are paired, even after a venue changes', () => {
  assert.deepEqual(inspectCredit({ credit: ' ©  Le\u0301a\nPark ' }), [])
  assert.deepEqual(inspectCredit({ credit: '© Other' }), ['credit-mismatch'])
  assert.deepEqual(inspectCredit({ imageId: 'hall-2' }), ['not-allowed'])
  assert.deepEqual(inspectCredit({ source: '', photoLink: '/other', digest: 'def' }), ['source', 'photo-link', 'bytes'])
})
test('missing, hidden, duplicated and unmeasured content cannot pass', () => {
  for (const [patch, code] of [
    [{ credit: ' ' }, 'credit-missing'], [{ creditVisible: false }, 'credit-hidden'],
    [{ creditVisible: undefined }, 'unchecked'], [{ visible: false }, 'hidden'],
    [{ count: 2 }, 'count'], [{ loaded: false }, 'load-error'], [{ imageId: '' }, 'missing']
  ]) assert.ok(inspectCredit(patch).includes(code))
})
test('no photo is separate from unknown approval and unknown observation', () => {
  for (const expected of [undefined, {}, { ...exhibit, credit: '' }, { ...exhibit, source: null }])
    assert.deepEqual(checkPhotoCredit({ expected, observed: seen }).issues, ['review'])
  const empty = observed => checkPhotoCredit({ expected: null, observed }).issues
  assert.deepEqual(empty({ count: 0 }), [])
  assert.deepEqual(empty({}), ['unchecked'])
  assert.deepEqual(empty(seen), ['unexpected-photo'])
  assert.deepEqual(empty({ count: 0, credit: 'Old' }), ['unexpected-photo'])
})

import { checkCommentCard } from './index.mjs'

const reviewCard = {
  body: 'Loved the encore!', title: 'Hall A', date: '2026-01-01',
  target: 'https://example.org/a/', discussion: 'https://example.org/a/#reply-7',
  allowedIds: ['a.jpg', 'a.webp'], digest: 'abc'
}
const rendered = {
  body: 'Loved the encore!', title: 'Hall A', date: '2026-01-01',
  target: reviewCard.target, thumbnailLink: reviewCard.target, discussion: reviewCard.discussion,
  imageId: 'a.webp', count: 1, visible: true, imageVisible: true, loaded: true, digest: 'abc'
}
function compareReview(patch, expected = reviewCard) {
  return checkCommentCard({id: '7', surface: 'feed', expected, observed: {...rendered,...patch}})
}

test('comment excerpts accept whitespace and approved image variants without logging content', () => {
  assert.deepEqual(compareReview({body: 'Loved  the\nencore!'}), {id:'7',surface:'feed',issues:[]})
  assert.deepEqual(compareReview({imageId:'a.jpg'}).issues, [])
})
test('moving both thumbnail and links to a different parent still fails', () => {
  const target = 'https://example.org/b/'
  const issues = compareReview({imageId:'b.jpg',target,thumbnailLink:target,discussion:target+'#reply-7'}).issues
  assert.deepEqual(new Set(issues),new Set(['not-allowed','target','thumbnail-link','discussion']))
})
test('comment identity, image integrity and individual destinations are checked separately', () => {
  for (const [patch, issue] of [
    [{body:'Other'},'comment'], [{date:'yesterday'},'comment'], [{title:'Hall B'},'title'],
    [{discussion:reviewCard.target+'#reply-8'},'discussion'], [{thumbnailLink:''},'thumbnail-link'],
    [{target:''},'target'], [{count:2},'count'], [{loaded:false},'load-error'],
    [{imageVisible:false},'hidden'], [{visible:false},'hidden-row'], [{digest:'old'},'image-bytes'],
    [{imageId:''},'missing'], [{visible:undefined},'unchecked']
  ]) assert.deepEqual(compareReview(patch).issues,[issue])
})
test('an absent row, missing policy and intentional text-only card are distinct', () => {
  assert.deepEqual(checkCommentCard({expected:reviewCard}).issues,['row-missing'])
  for (const allowedIds of [undefined,[],['']])
    assert.deepEqual(compareReview({}, {...reviewCard,allowedIds}).issues,['review'])
  const expected={body:reviewCard.body, target:reviewCard.target, discussion:reviewCard.discussion, allowedIds:null,badge:'Venue'}
  const plain={count:0,imageId:'',loaded:false,imageVisible:false,badge:'Venue'}
  assert.deepEqual(compareReview(plain,expected).issues,[])
  assert.deepEqual(compareReview({...plain,imageId:'old.jpg'},expected).issues,['unexpected-thumbnail'])
  assert.deepEqual(compareReview({...plain,badge:'Article'},expected).issues,['unexpected-thumbnail'])
})

import { recordPhotoGrant, checkPhotoGrant, publishAndCheckPhotos } from './index.mjs'

const grant = {
  id: 'hall', imageId: 'stage-v1', revision: 1, evidenceId: 'private-record',
  decision: 'allow', people: 'none', resize: true, translate: false,
  credit: 'A. Lee', source: 'https://example.org/stage', digest: 'v1',
  placements: [{ language: 'es', surface: 'detail' }, { language: 'fr', surface: 'map' }]
}
const slot = { id: 'hall', imageId: 'stage-v1', language: 'es', surface: 'detail',
  present: true, resized: true, translated: false }
const history = recordPhotoGrant([], grant)
const livePhoto = { imageId: slot.imageId, count: 1, credit: grant.credit, source: grant.source,
  loaded: true, visible: true, creditVisible: true, digest: 'v1' }

test('photo permissions bind exact pairs, identity and operations', () => {
  const problems = changes => checkPhotoGrant(history, { ...slot, ...changes }).issues
  assert.deepEqual(problems({}), [])
  assert.deepEqual(problems({ language: 'fr' }), ['scope'])
  assert.deepEqual(problems({ surface: 'map' }), ['scope'])
  assert.deepEqual(problems({ translated: true }), ['translation'])
  assert.deepEqual(problems({ resized: undefined }), ['review'])
  assert.deepEqual(problems({ imageId: 'stage-v2' }), ['unregistered'])
  assert.deepEqual(problems({ id: 'another' }), ['unregistered'])
  for (const [change, issue] of [[{ resize: false }, 'resize'], [{ people: 'unknown' }, 'consent'],
    [{ decision: 'hold' }, 'hold']]) {
    assert.deepEqual(checkPhotoGrant(recordPhotoGrant([], { ...grant, ...change }), slot).issues, [issue])
  }
})

test('replacement revokes previous scope and rejects stale evidence', () => {
  const revoke = { ...grant, evidenceId: 'withdrawal', decision: 'deny', revision: 2, placements: [] }
  const next = recordPhotoGrant(history, revoke)
  revoke.decision = 'allow'
  assert.deepEqual(checkPhotoGrant(next, slot).issues, ['deny'])
  assert.deepEqual(checkPhotoGrant(history, slot).issues, [])
  assert.throws(() => recordPhotoGrant(next, grant), /revision/)
  assert.throws(() => recordPhotoGrant(history, { ...grant, revision: 2 }), /evidence/)
  assert.throws(() => recordPhotoGrant([], { ...grant, placements: [] }), /Invalid/)
  assert.throws(() => checkPhotoGrant([...history, ...history], slot), /sequence/)
})

test('one forbidden placement blocks the entire release', async () => {
  const report = await publishAndCheckPhotos({ history, slots: [slot, { ...slot, language: 'fr' }],
    publish: assert.fail, observe: assert.fail })
  assert.equal(report.published, false)
  assert.equal(report.ok, false)
  assert.deepEqual(report.checks[1].issues, ['scope'])
})

test('publish once then verify live photos and intentional absence without leaking evidence', async () => {
  const absent = { ...slot, language: 'fr', present: false }
  const slots = [{ ...slot, evidenceId: grant.evidenceId }, absent]
  let runs = 0
  const publish = inputs => {
    assert.ok(!JSON.stringify(inputs).includes(grant.evidenceId))
    runs++
  }
  const report = await publishAndCheckPhotos({ history, slots, publish, observe: input => {
    assert.equal(runs, 1)
    return input.present ? livePhoto : { count: 0 }
  } })
  assert.equal(report.ok, true)
  assert.ok(!JSON.stringify(report).includes(grant.evidenceId))
  const bad = await publishAndCheckPhotos({ history, slots, publish,
    observe: () => ({ ...livePhoto, credit: 'Wrong', digest: 'old' }) })
  assert.deepEqual(bad.checks.map(x => x.issues), [['credit-mismatch', 'bytes'], ['unexpected-photo']])
  assert.equal(bad.ok, false)
  assert.equal(bad.published, true)
  const failed = await publishAndCheckPhotos({ history, slots, publish, observe: input => {
    if (input.present) throw Error('private-record')
    return {}
  } })
  assert.deepEqual(failed.checks.map(x => x.issues), [['observation-failed'], ['unchecked']])
  await assert.rejects(publishAndCheckPhotos({ history, slots, publish: () => false, observe: assert.fail }))
  await assert.rejects(publishAndCheckPhotos({ history, slots: [slot, slot], publish, observe: assert.fail }))
})

import { checkPublishedPhotos } from './index.mjs'

test('read-only audit catches unregistered photos even on a live site', async () => {
  const report = await checkPublishedPhotos({ history: [], slots: [slot], observe: () => livePhoto })
  assert.equal(report.published, false)
  assert.deepEqual(report.checks[0].issues, ['unregistered', 'unexpected-photo'])
})
