import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

test('every screen size named in index.html has its two launch pictures, of exactly that size', () => {
  const sizes = html.match(/indexOf\(' ' \+ wide/) && html.match(/\(' ([\dx ]+) '\)/)[1].split(' ')
  assert.ok(sizes.length > 20)
  const folder = new URL('../public/launch/', import.meta.url)
  assert.equal(readdirSync(folder).length, sizes.length * 2)
  for (const size of sizes) for (const name of [size, size.split('x').reverse().join('x')]) {
    const png = readFileSync(new URL(`${name}.png`, folder))
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, name)
  }
})

test('the page is dark before any stylesheet, and no stylesheet stands in the head', () => {
  const head = html.slice(0, html.indexOf('</head>'))
  assert.match(head, /<style>html \{ background: #12051f; \}<\/style>/)
  assert.doesNotMatch(head, /rel="stylesheet"/)
})
