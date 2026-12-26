import test from 'node:test'
import assert from 'node:assert/strict'
import { LEGAL_PARTS, SAMPLE, UPDATED, partFrom } from './data/legalText.js'

test('the rules page has its three parts, and an unknown one opens the rules', () => {
  assert.deepEqual(LEGAL_PARTS.map((part) => part.id), ['rules', 'disclaimer', 'privacy'])
  assert.equal(partFrom('privacy').label, 'Privacy')
  assert.equal(partFrom('nothing').id, 'rules')
  assert.equal(partFrom(null).id, 'rules')
  for (const { sections } of LEGAL_PARTS) {
    assert.ok(sections.length)
    for (const { title, text } of sections) assert.ok(title && text.length && text.every(Boolean))
  }
})

test('sample text always carries its note, and the final text its date', () => {
  const hasSample = LEGAL_PARTS.some(({ sections }) => sections.some(({ text }) => text.some((line) => /^sample text/i.test(line))))
  assert.equal(SAMPLE, hasSample)
  assert.equal(Boolean(UPDATED), !SAMPLE)
})
