import test from 'node:test'
import assert from 'node:assert/strict'
import { DRAFT, LEGAL_PARTS, UPDATED, partFrom, splitOpen } from './data/legalText.js'

test('the rules page has its three parts, and an unknown one opens the rules', () => {
  assert.deepEqual(LEGAL_PARTS.map((part) => part.id), ['rules', 'disclaimer', 'privacy'])
  assert.equal(partFrom('privacy').label, 'Privacy')
  assert.equal(partFrom('nothing').id, 'rules')
  assert.equal(partFrom(null).id, 'rules')
  for (const { sections } of LEGAL_PARTS) {
    assert.ok(sections.length)
    for (const { title, text, links = [] } of sections) assert.ok(title && text.length && text.flat().every((line) => typeof line === 'string' && line) && links.every(({ label, href }) => label && /^(https:\/\/|tel:\+\d+$)/.test(href)))
  }
})

test('open points always carry the draft note, and the final text its date', () => {
  const open = LEGAL_PARTS.some(({ sections }) => sections.some(({ text }) => text.flat().some((line) => line.includes('['))))
  if (open) assert.equal(DRAFT, true)
  assert.equal(Boolean(UPDATED), !DRAFT)
})

test('what is still open is told apart from the rest', () => {
  assert.deepEqual(splitOpen('At least [age] years.'), ['At least ', '[age]', ' years.'])
  assert.deepEqual(splitOpen('[All of it]'), ['[All of it]'])
  assert.deepEqual(splitOpen('Plain.'), ['Plain.'])
})
