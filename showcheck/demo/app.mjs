import { checkShareImages } from '@attrip/showcheck'

const copy = {
  ja: {
    title: 'シェア画像、そろってる？',
    intro: 'HTMLを貼ると、Open GraphとXの画像URLや代替テキストを確認できます。',
    oldAlt: '説明だけ古い', checkDescriptions: '画像の説明（代替テキスト）も確認する',
    reviewed: '確認済みの説明（任意）',
    descriptionHint: '空欄なら、両方に空でない説明があるかだけ確認します。',
    current: '夏の演奏会の会場は丘のホール', previous: '夏の演奏会の会場は川のホール',
    printed: 'ポスターの会場', described: '代替テキストの会場',
    newVenue: '丘のホール', oldVenue: '川のホール', fix: '見本の説明を直す', undo: '修正前に戻す',
    needText: '説明が空です', wrongText: '確認済みの説明と違います',
    altMatch: '画像URLと説明が一致', hasAlt: '画像URLが一致・説明あり',
    readBack: '説明の内容が、今の画像に合っているか確かめてください。',
    event: '古い説明が残ると、画像の説明を頼りにする人には変更前の会場が伝わってしまいます。',
    reviewMatch: '確認済みの説明と一致', present: '説明あり',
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
    intro: 'Paste HTML to check Open Graph and X image URLs and alternative text.',
    oldAlt: 'Stale description', checkDescriptions: 'Check image descriptions (alt text)',
    reviewed: 'Reviewed description (optional)',
    descriptionHint: 'Leave blank to require a non-empty description for each image.',
    current: 'Summer concert at Hill Hall', previous: 'Summer concert at River Hall',
    printed: 'Venue on the poster', described: 'Venue in the alt text',
    newVenue: 'Hill Hall', oldVenue: 'River Hall', fix: 'Fix the sample text', undo: 'Undo the sample fix',
    needText: 'Empty description', wrongText: 'Differs from the reviewed description',
    altMatch: 'URLs and descriptions match', hasAlt: 'URLs match, descriptions present',
    readBack: 'Read the descriptions and check that they still describe the image.',
    event: 'Someone relying on the description could go to the wrong venue.',
    reviewMatch: 'Matches the reviewed description', present: 'Description present',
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
const withAlt = $('#alt-on')
const description = $('#description')
const samples = document.querySelectorAll('[data-sample]')
const sampleImage = 'https://e.test/a.jpg'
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
  if ($('#summary').textContent !== heading) $('#summary').textContent = heading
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
    jump.setAttribute('aria-label', field + ' ' + copy[lang].locate(issue.line, issue.column))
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
  const alt = withAlt.checked && (description.value.trim() || true)
  $('#review').hidden = !withAlt.checked
  if (!source.value.trim()) return show('idle', '…', t.idle, t.empty)
  let issues
  try {
    issues = await checkShareImages(source.value, alt ? { url, alt } : url)
  } catch (error) {
    if (!(error instanceof TypeError) || !url) throw error
    return show('invalid', '!', t.invalid, t.invalidHint)
  }
  if (!issues.length) {
    const heading = !alt ? t.pass : alt === true ? t.hasAlt : t.altMatch
    const note = alt === true ? t.readBack : url ? t.limit : t.baseline
    show('pass', '✓', heading, note)
    for (const field of ['og:image', 'twitter:image']) row(field, url ? t.same : t.equal)
    if (alt) {
      for (const field of ['og:image:alt', 'twitter:image:alt']) row(field, alt === true ? t.present : t.reviewMatch)
    }
    return
  }
  const sample = $('[data-sample="alt"][aria-pressed="true"]')
  const advice = issues.some(i => i.line) ? t.jump : t.add
  show('fail', '!', t.count(issues.length), sample ? t.event + ' ' + advice : advice)
  for (const issue of issues) {
    let message = issue.issue === 'empty' ? t.needText : t[issue.issue]
    if (issue.issue === 'mismatch') {
      message = issue.field.endsWith(':alt') ? t.wrongText : url ? t.mismatch : t.differs
    }
    row(issue.field, message, issue)
  }
}

function setLanguage(value) {
  lang = value
  document.documentElement.lang = lang
  $('#language').textContent = lang === 'ja' ? 'English' : '日本語'
  for (const item of document.querySelectorAll('[data-text]')) item.textContent = copy[lang][item.dataset.text]
}

function inspect(sample, fixed = false) {
  for (const button of samples) button.setAttribute('aria-pressed', String(button.dataset.sample === sample))
  $('#story').hidden = sample !== 'alt'
  if (sample) {
    const t = copy[lang]
    const current = sampleImage + '?v=2'
    const previous = sampleImage + '?v=1'
    expected.value = current
    withAlt.checked = sample === 'alt'
    description.value = sample === 'alt' ? t.current : ''
    const sampleText = fixed ? t.current : t.previous
    $('#story').dataset.fixed = String(fixed)
    $('#spoken-venue').textContent = fixed ? t.newVenue : t.oldVenue
    $('#repair').textContent = fixed ? t.undo : t.fix
    source.value = sample === 'alt' ? `<head>
  <meta property="og:image" content="${current}">
  <meta property="og:image:alt" content="${sampleText}">
  <meta name="twitter:image" content="${current}">
  <meta name="twitter:image:alt" content="${sampleText}">
</head>` : `<head>
  <meta property="og:image" content="${sample === 'both' ? previous : current}">
  <meta name="twitter:image" content="${sample === 'match' ? current : previous}">
</head>`
  }
  check()
}

$('#repair').onclick = () => inspect('alt', $('#story').dataset.fixed !== 'true')
$('#language').onclick = () => {
  setLanguage(lang === 'ja' ? 'en' : 'ja')
  if (!$('#story').hidden) inspect('alt', $('#story').dataset.fixed === 'true')
  else check()
}
$('#clear').onclick = () => {
  source.value = expected.value = description.value = ''
  source.focus()
  inspect()
}
for (const button of samples) button.onclick = () => inspect(button.dataset.sample)
source.oninput = () => {
  // A pasted page should never be compared to the fictional poster.
  if ($('[data-sample][aria-pressed="true"]') && !source.value.includes(sampleImage)) {
    expected.value = description.value = ''
  }
  inspect()
}
for (const field of [expected, withAlt, description]) field.oninput = () => inspect()
setLanguage(lang)
inspect(location.hash === '#x' ? 'x' : 'alt')
