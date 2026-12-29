// Call only from a user's Copy action. Keep the original text available
// for manual selection when this returns false.
export async function copyPlainText(text) {
  if (typeof text !== 'string' || !text.length) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Optional compatibility path for sites that still support selection copy.
    const previous = document.activeElement
    const box = document.createElement('textarea')
    box.readOnly = true
    box.tabIndex = -1
    box.value = text
    box.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;font-size:16px'
    const container = previous?.closest('dialog[open]') ?? document.body
    container.append(box)
    try {
      box.focus({ preventScroll: true })
      box.select()
      return document.activeElement === box && document.execCommand('copy')
    } catch {
      return false
    } finally {
      box.remove()
      previous?.focus?.({ preventScroll: true })
    }
  }
}
