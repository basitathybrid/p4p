import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { STAFF_AREAS, mayOpenPage, mayUse, toggleArea } from './staffAccess.js'

test('the page and the server use the same area names, in the same order', () => {
  const { AREAS } = createRequire(import.meta.url)('../../server/staffAccess.js')
  assert.deepEqual(STAFF_AREAS.map((area) => area.id), AREAS)
})

test('only chosen pages open; Home and Settings always do', () => {
  assert.equal(mayOpenPage(null, '/basic-user/tiers'), true)
  assert.equal(mayOpenPage(['chat'], '/basic-user/tiers/'), false)
  assert.equal(mayOpenPage(['chat'], '/Basic-User/Chat?phone=1'), true)
  for (const page of ['/basic-user', '/basic-user/settings']) assert.equal(mayOpenPage(['chat'], page), true)
  assert.equal(mayUse(['players'], 'edit_players'), false)
  assert.equal(mayOpenPage(null, '/basic-user/approvals'), false, 'approving players is never given by itself')
  assert.equal(mayOpenPage(['approve_players'], '/basic-user/approvals'), true)
})

test('changing player details goes together with seeing players', () => {
  assert.deepEqual(toggleArea(['chat'], 'edit_players'), ['players', 'edit_players', 'chat'])
  assert.deepEqual(toggleArea(['players', 'edit_players', 'chat'], 'players'), ['chat'])
  assert.deepEqual(toggleArea(['players', 'edit_players'], 'edit_players'), ['players'])
})
