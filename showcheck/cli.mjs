#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { checkShareImages } from './index.mjs'

const usage = 'Usage: showcheck [file|-] [expected-image-url]'
const [file = '-', expected, extra] = process.argv.slice(2)

if ((file === '--help' || file === '-h') && expected === undefined) {
  console.log(usage)
  console.log('Read UTF-8 HTML from a file or stdin. Print issues as JSON.')
  console.log('Exit codes: 0 passed, 1 issues found, 2 invalid input or usage.')
} else if (extra !== undefined || (file === '-' ? process.stdin.isTTY : file.startsWith('-'))) {
  console.error(usage)
  process.exitCode = 2
} else {
  try {
    const html = readFileSync(file === '-' ? 0 : file, 'utf8')
    const issues = await checkShareImages(html, expected)
    console.log(JSON.stringify(issues, null, 2))
    if (issues.length) process.exitCode = 1
  } catch {
    console.error('Could not check input. Supply readable HTML and an optional absolute HTTP(S) image URL.')
    process.exitCode = 2
  }
}
