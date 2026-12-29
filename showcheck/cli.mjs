#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { checkShareImages } from './index.mjs'

const usage = 'Usage: showcheck [--alt | --alt-file text-file] [file|-] [expected-image-url]'

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      alt: { type: 'boolean' },
      'alt-file': { type: 'string' }
    },
    allowPositionals: true
  })
  if (values.help) {
    console.log(usage)
    console.log('Read UTF-8 HTML from a file or stdin. Print issues as JSON.')
    console.log('--alt requires explicit descriptions for both images.')
    console.log('--alt-file compares both descriptions with one reviewed UTF-8 text file.')
    console.log('Exit codes: 0 passed, 1 issues found, 2 invalid input or usage.')
    return
  }
  const [file = '-', url, extra] = positionals
  const textFile = values['alt-file']
  if (extra !== undefined || (file === '-' && process.stdin.isTTY) ||
      (values.alt && textFile !== undefined)) {
    console.error(usage)
    process.exitCode = 2
    return
  }
  const alt = textFile === undefined ? values.alt : readFileSync(textFile, 'utf8')
  const html = readFileSync(file === '-' ? 0 : file, 'utf8')
  const issues = await checkShareImages(html, alt === undefined ? url : { url, alt })
  console.log(JSON.stringify(issues, null, 2))
  if (issues.length) process.exitCode = 1
}

try {
  await main()
} catch {
  console.error(usage)
  console.error('Check file paths, the absolute HTTP(S) image URL and any reviewed text file.')
  process.exitCode = 2
}
