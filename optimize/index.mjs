import sharp from 'sharp'
import { transform } from 'esbuild'
import { createHash } from 'node:crypto'

/** Trusted build inputs only. The caller controls placement, rights and URLs. */
export async function optimizeAsset(input, { type, width, quality = 82, target = 'es2020' } = {}) {
  if (!Buffer.isBuffer(input) || !input.length) throw new TypeError('Expected a nonempty Buffer')
  let candidate, extension
  if (type === 'image') {
    if (!Number.isSafeInteger(width) || width < 1) throw new RangeError('Expected a positive pixel width')
    const image = sharp(input)
    const meta = await image.metadata()
    if (!['jpeg','png','webp'].includes(meta.format) || meta.pages > 1 || meta.orientation > 1)
      return { changed: false, bytes: input }
    candidate = await image.resize({width, withoutEnlargement:true}).webp({quality, effort:5}).toBuffer()
    extension = 'webp'
  } else if (type === 'script') {
    const result = await transform(input.toString('utf8'), {minify:true, legalComments:'inline', target})
    candidate = Buffer.from(result.code)
    extension = 'js'
  } else throw new TypeError('Unsupported asset type')
  if (candidate.length >= input.length) return { changed:false, bytes:input }
  const hash = createHash('sha256').update(candidate).digest('hex')
  return { changed:true, bytes:candidate, filename:hash.slice(0,24)+'.'+extension }
}

export function checkTransferBudget(before, after, goal = 0.8) {
  if (![before,after].every(Number.isSafeInteger) || before <= 0 || after < 0 ||
      !Number.isFinite(goal) || goal < 0 || goal > 1) throw new RangeError('Invalid byte counts or goal')
  const reduction = (before - after) / before
  return { reduction, passed: reduction >= goal }
}
