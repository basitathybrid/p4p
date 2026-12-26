import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./touch.css', import.meta.url), 'utf8')
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

test('on touch screens every box has writing of at least 16px, so an iPhone does not zoom in', () => {
  assert.match(css, /@media \(hover: none\) and \(pointer: coarse\)/)
  assert.match(css, /select,\s*textarea \{\s*font-size: 16px !important;/)
  for (const [, size] of css.matchAll(/font-size: (\d+)px !important/g)) assert.ok(Number(size) >= 16)
  assert.match(readFileSync(new URL('./main.jsx', import.meta.url), 'utf8'), /import '\.\/touch\.css'/)
})

test('players can still zoom with two fingers', () => {
  assert.doesNotMatch(page, /user-scalable|maximum-scale/)
})
