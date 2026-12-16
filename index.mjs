function webURL(value) {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

// Return stable field names so editors can localize their own messages.
export function review(draft = {}) {
  const missing = []
  for (const field of ['title', 'body', 'category']) {
    if (typeof draft[field] !== 'string' || !draft[field].trim()) missing.push(field)
  }
  if (/^(未分類|uncategorized)$/i.test(String(draft.category).trim())) missing.push('category')
  for (const field of ['cover', 'illustration']) {
    if (!webURL(draft[field])) missing.push(field)
  }
  if (draft.reviewed !== true) missing.push('reviewed')
  return missing
}
