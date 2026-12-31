import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { STAFF_SECTIONS, inSections, readSections } from './staffSections.js'
import roles from './data/roles.js'

const named = (labels) => labels.map((label) => ({ label }))
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const supervisorTiles = read('./components/ui/SupervisorMobileHome.jsx').split('export const BASIC_HOME_TILES')[0]
const tileLabels = [...supervisorTiles.matchAll(/\{ label: '([^']+)'/g)].map((found) => found[1])

test('every tile and menu item has its own section, and none is lost or shown twice', () => {
  const known = STAFF_SECTIONS.flatMap((section) => section.tools)
  assert.equal(new Set(known).size, known.length)
  const menu = roles.supervisor.sidebar.map((label) => (label === 'Dashboard' ? 'Home' : label))
  assert.ok(tileLabels.length > 25)
  for (const labels of [tileLabels, menu]) {
    assert.deepEqual(labels.filter((label) => !known.includes(label)), [])
    assert.deepEqual(inSections(named(labels)).flatMap((section) => section.items.map((item) => item.label)).sort(), [...labels].sort())
  }
})

test('the tools stand from A to Z inside their section', () => {
  for (const section of inSections(named(tileLabels))) {
    const labels = section.items.map((item) => item.label)
    assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)))
  }
})

test('a section with nothing in it is left out, and an unknown tool still shows', () => {
  assert.deepEqual(inSections(named(['Home', 'Something New'])).map((section) => section.id), ['overview', 'team'])
})

test('what was saved on the device can be broken without harm', () => {
  const stored = (value) => ({ getItem: () => value })
  assert.deepEqual(readSections(stored(null)), {})
  assert.deepEqual(readSections(stored('{no')), {})
  assert.deepEqual(readSections(stored('{"money":true}')), { money: true })
})
