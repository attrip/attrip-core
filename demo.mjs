import { review, showCheck } from './index.mjs'

const draft = {
  title: 'Night sky', body: 'Look east.', category: 'Science',
  cover: 'https://example.org/cover.jpg',
  illustration: 'https://example.org/sky.jpg', reviewed: false
}
console.log(review(draft)) // ['reviewed']

const venue = { id: 'hall', surface: 'list', allowedIds: ['photo-1'] }
console.log(showCheck({ ...venue, imageId: null })) // missing
console.log(showCheck({ ...venue, imageId: 'photo-1', loaded: true, visible: true })) // []
