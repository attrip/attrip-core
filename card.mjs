function names(values, label) {
  if (!Array.isArray(values) || !values.length ||
      new Set(values).size !== values.length ||
      !Array.from(values).every(v => typeof v === 'string' && v.trim())) {
    throw new TypeError('Expected unique non-empty ' + label)
  }
  return [...values]
}

async function digest(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new TypeError('Expected non-empty bytes')
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

async function fingerprint(sources, recipe) {
  const ids = names(sources.map(source => source.id), 'source IDs')
  const hashes = await Promise.all(sources.map(source => digest(source.bytes)))
  return digest(new TextEncoder().encode(JSON.stringify([recipe, ids, hashes])))
}

// Observe the actual file served at each placement, even on an unchanged release.
export async function checkCard({ cardHash, surfaces, observe }) {
  if (typeof cardHash !== 'string' || !/^[a-f0-9]{64}$/.test(cardHash)) {
    throw new TypeError('Expected SHA-256')
  }
  const issues = []
  for (const surface of names(surfaces, 'surfaces')) {
    const bytes = await observe(surface)
    if (bytes == null) issues.push({ surface, issue: 'missing' })
    else if (await digest(bytes) !== cardHash) issues.push({ surface, issue: 'stale' })
  }
  return issues
}

// Keep the previous manifest until every placement passes verification.
export async function syncCard({ recipe, surfaces, previous, read, render, publish, observe }) {
  names([recipe], 'recipe')
  const targets = names(surfaces, 'surfaces')
  if (typeof observe !== 'function') throw new TypeError('Expected observe')
  const sources = await read()
  const inputHash = await fingerprint(sources, recipe)
  const changed = inputHash !== previous?.inputHash
  let cardHash = previous?.cardHash
  let repairs = []
  if (!changed) {
    repairs = await checkCard({ cardHash, surfaces: targets, observe })
    if (!repairs.length) return { status: 'unchanged', manifest: { inputHash, cardHash } }
  }
  const bytes = await render(sources)
  cardHash = await digest(bytes)
  if (await fingerprint(await read(), recipe) !== inputHash) {
    throw new Error('Sources changed during rendering')
  }
  await publish({ bytes, cardHash, inputHash, surfaces: [...targets] })
  const issues = await checkCard({ cardHash, surfaces: targets, observe })
  if (issues.length) throw Object.assign(new Error('Card verification failed'), { issues })
  return { status: changed ? 'updated' : 'repaired', manifest: { inputHash, cardHash }, repairs }
}
