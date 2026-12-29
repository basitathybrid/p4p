import assert from 'node:assert/strict'
import test from 'node:test'
import { isDue, setupPlan, shownMark } from './setupRules.js'

const install = (changes) => ({ known: true, way: null, added: false, computer: false, onPhone: false, ...changes })
const push = (changes) => ({ known: true, way: 'ask', on: false, ...changes })
const plan = (a, b) => { const { home, bell, show } = setupPlan(install(a), push(b)); return [home, bell, show] }

test('it is shown until both are done', () => {
  assert.deepEqual(plan({ way: 'android-chrome' }), ['todo', 'todo', true])
  assert.deepEqual(plan({ added: true }), ['done', 'todo', true])
  assert.deepEqual(plan({ way: 'prompt' }, { on: true }), ['todo', 'done', true])
  assert.deepEqual(plan({ added: true }, { on: true }), ['done', 'done', false])
  assert.deepEqual(plan({ added: true }, { way: 'blocked' }), ['done', 'blocked', true])
})

test('an iPhone: first the Home Screen, then notifications from there', () => {
  assert.deepEqual(plan({ way: 'ios' }, { way: 'install' }), ['todo', 'later', true])
  // Added already, but opened in Safari: nothing can be done here.
  assert.deepEqual(plan({ added: true }, { way: 'install' }), ['done', 'icon', false])
  assert.deepEqual(plan({ added: true }, { way: 'update' }), ['done', null, false])
})

test('not before both are known, and not on a computer when it is on the phone', () => {
  assert.equal(setupPlan(install({ known: false, way: 'ios' }), push()).show, false)
  assert.equal(setupPlan(install({ way: 'ios' }), push({ known: false })).show, false)
  assert.deepEqual(plan({ computer: true }), [null, 'todo', true])
  assert.deepEqual(plan({ computer: true, way: 'prompt', onPhone: true }), ['todo', 'todo', false])
  assert.deepEqual(plan({ computer: true }, { way: null }), [null, null, false])
})

test('asked again with a new sign-in, a newly opened app, or after four hours', () => {
  const mark = shownMark('token-of-ann', 1000)
  assert.equal(isDue(null, 'token-of-ann', 1000), true)
  assert.equal(isDue(mark, 'token-of-ann', 60000), false)
  assert.equal(isDue(mark, 'token-of-ben', 60000), true)
  assert.equal(isDue(mark, 'token-of-ann', 1000 + 4 * 3600000), true)
})
