// A local gallery with three illustrated tiles. No network or external assets.
import { syncCard } from './index.mjs'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = await mkdtemp(join(tmpdir(), 'showcheck-'))
const colors = ['#2563eb', '#f97316', '#166534']
const gallery = {
  recipe: 'orbits-v1',
  surfaces: ['gallery', 'home', 'share'],
  read: () => colors.map((color, i) => ({
    id: 'planet-' + i,
    bytes: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="630">
      <circle cx="200" cy="315" r="165" fill="${color}"/>
      <ellipse cx="200" cy="315" rx="190" ry="46" transform="rotate(-30 200 315)"
        fill="none" stroke="#fff" stroke-width="8"/></svg>`)
  })),
  render: sources => {
    const width = 1200 / sources.length
    const tiles = sources.map(({ bytes }, i) =>
      `<image x="${i * width}" width="${width}" height="630" href="data:image/svg+xml;base64,${bytes.toString('base64')}"/>`)
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
      <rect width="100%" height="100%" fill="#101527"/>${tiles.join('')}</svg>`)
  },
  async publish({ bytes, surfaces, cardHash }) {
    const file = cardHash + '.svg'
    await writeFile(join(folder, file), bytes)
    for (const surface of surfaces) await writeFile(join(folder, surface), file)
  },
  async observe(surface) {
    const file = await readFile(join(folder, surface), 'utf8')
    return readFile(join(folder, file))
  }
}

async function release() {
  const { status, manifest } = await syncCard(gallery)
  gallery.previous = manifest
  console.log(status, join(folder, manifest.cardHash + '.svg'))
}
await release()
await release()
colors[1] = '#ea4899'
await release()
await writeFile(join(folder, 'home'), 'old.svg')
await writeFile(join(folder, 'old.svg'), 'stale')
await release()
