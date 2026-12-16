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
