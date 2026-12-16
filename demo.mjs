import { review } from './index.mjs'

const draft = {
  title: 'Night sky', body: 'Look east.', category: 'Science',
  cover: 'https://example.org/cover.jpg',
  illustration: 'https://example.org/sky.jpg', reviewed: false
}
console.log(review(draft)) // ['reviewed']
