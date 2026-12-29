import { checkShareImages } from '@attrip/showcheck'

const copy = {
  ja: {
    title: 'シェア画像、そろってる？',
    intro: 'ページのHTMLを貼ると、Open GraphとXの画像URLをその場で照合します。',
    examples: '例を試す', oldX: 'Xだけ古い', oldBoth: '両方古い', aligned: '一致',
    clear: 'クリア', reference: '正しい画像URL（任意）',
    hint: '空欄にすると、先頭のOGP画像とXを比較します。',
    privacy: '検査はこのブラウザ内で完結します。HTMLの送信や画像の取得はありません。',
    count: n => `${n}件の問題`, pass: '画像URLが一致', invalid: '比較するURLを確認',
    invalidHint: 'http:// または https:// から始まる画像URLを入力してください。',
    idle: 'HTMLを貼ってください', empty: '上の例でも試せます。',
    missing: 'タグがありません', 'invalid-url': '画像URLが無効です',
    mismatch: '指定のURLと違います', differs: '先頭のOGP画像と違います',
    duplicate: 'タグが重複しています',
    locate: (line, column) => `${line}行 ${column}列`,
    jump: '行番号を押すと該当のタグに移動します。',
    add: '不足しているタグをhead内に追加してください。',
    same: '指定したURLと一致', equal: '2つのタグが一致',
    baseline: '両方が古い場合は、正しい画像URLを入力して確かめてください。',
    limit: '画像の中身やSNSのキャッシュは検査対象外です。'
  },
  en: {
    title: 'Do your share images match?',
    intro: 'Paste HTML to compare the Open Graph and X image URLs on this page.',
    examples: 'Try a sample', oldX: 'Stale X', oldBoth: 'Both stale', aligned: 'Match',
    clear: 'Clear', reference: 'Expected image URL (optional)',
    hint: 'Leave blank to compare X with the first Open Graph image.',
    privacy: 'Checked in your browser. No HTML is sent and no images are fetched.',
    count: n => `${n} issue${n === 1 ? '' : 's'} found`, pass: 'Image URLs match', invalid: 'Check the expected URL',
    invalidHint: 'Enter an image URL starting with http:// or https://.',
    idle: 'Paste some HTML', empty: 'Or try one of the samples above.',
    missing: 'Missing tag', 'invalid-url': 'Invalid image URL',
    mismatch: 'Differs from the expected URL', differs: 'Differs from the first OG image',
    duplicate: 'Duplicate tag', locate: (line, column) => `Line ${line}, col ${column}`,
    jump: 'Select a line number to jump to the tag.',
    add: 'Add the missing tags to the document head.',
    same: 'Matches the expected URL', equal: 'The two tags agree',
    baseline: 'Both tags could be stale. Supply the expected URL to check.',
    limit: 'Image contents and social network caches are outside this check.'
  }
}

const $ = selector => document.querySelector(selector)
const source = $('#source')
const expected = $('#expected')
const samples = document.querySelectorAll('[data-sample]')
let lang = navigator.language.startsWith('ja') ? 'ja' : 'en'

function selectTag({ line, column }) {
  const lines = source.value.split('\n')
  const offset = lines.slice(0, line - 1).reduce((sum, row) => sum + row.length + 1, 0) + column - 1
  const end = source.value.indexOf('>', offset)
  source.focus()
  source.setSelectionRange(offset, end < 0 ? source.value.length : end + 1)
}

function show(state, icon, heading, note) {
  $('#report').dataset.state = state
  $('#icon').textContent = icon
  $('#summary').textContent = heading
  $('#note').textContent = note
  $('#results').replaceChildren()
  expected.setAttribute('aria-invalid', String(state === 'invalid'))
}

function row(field, message, issue) {
  const item = document.createElement('div')
  const tag = document.createElement('code')
  tag.textContent = field
  item.append(tag)
  if (issue?.line) {
    const jump = document.createElement('button')
    jump.textContent = copy[lang].locate(issue.line, issue.column) + ' ↗'
    jump.onclick = () => selectTag(issue)
    item.append(jump)
  }
  const info = document.createElement('p')
  info.textContent = message
  item.append(info)
  $('#results').append(item)
}

async function check() {
  const t = copy[lang]
  const url = expected.value.trim() || undefined
  if (!source.value.trim()) return show('idle', '…', t.idle, t.empty)
  let issues
  try {
    issues = await checkShareImages(source.value, url)
  } catch (error) {
    if (!(error instanceof TypeError) || !url) throw error
    return show('invalid', '!', t.invalid, t.invalidHint)
  }
  if (!issues.length) {
    show('pass', '✓', t.pass, url ? t.limit : t.baseline)
    for (const field of ['og:image', 'twitter:image']) row(field, url ? t.same : t.equal)
    return
  }
  show('fail', '!', t.count(issues.length), issues.some(i => i.line) ? t.jump : t.add)
  for (const issue of issues) {
    row(issue.field, issue.issue === 'mismatch' && !url ? t.differs : t[issue.issue], issue)
  }
}

function setLanguage(value) {
  lang = value
  document.documentElement.lang = lang
  $('#language').textContent = lang === 'ja' ? 'English' : '日本語'
  for (const item of document.querySelectorAll('[data-text]')) item.textContent = copy[lang][item.dataset.text]
}

function inspect(sample) {
  for (const button of samples) button.setAttribute('aria-pressed', String(button.dataset.sample === sample))
  if (sample) {
    const current = 'https://e.test/a.jpg?v=2'
    const previous = 'https://e.test/a.jpg?v=1'
    expected.value = current
    source.value = `<head>
  <meta property="og:image" content="${sample === 'both' ? previous : current}">
  <meta name="twitter:image" content="${sample === 'match' ? current : previous}">
</head>`
  }
  check()
}

$('#language').onclick = () => {
  setLanguage(lang === 'ja' ? 'en' : 'ja')
  check()
}
$('#clear').onclick = () => {
  source.value = expected.value = ''
  source.focus()
  inspect()
}
for (const button of samples) button.onclick = () => inspect(button.dataset.sample)
for (const field of [source, expected]) field.oninput = () => inspect()
setLanguage(lang)
inspect('x')
