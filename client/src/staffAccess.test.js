import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { STAFF_AREAS, accessChange, isUsualAccess, mayOpenPage, mayUse, toggleArea, worksHere } from './staffAccess.js'
import { staffPath, tokenRole } from './staffRole.js'

test('the page and the server use the same area names, in the same order', () => {
  const { AREAS, NEEDS, USUAL } = createRequire(import.meta.url)('../../server/staffAccess.js')
  assert.deepEqual(STAFF_AREAS.map((area) => area.id), AREAS)
  assert.deepEqual(Object.fromEntries(STAFF_AREAS.filter((area) => area.needs).map((area) => [area.id, area.needs])), NEEDS)
  assert.equal(isUsualAccess(USUAL), true)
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

test('a master’s work opens only when it was ticked', () => {
  for (const { paths } of STAFF_AREAS.filter((area) => area.work)) for (const path of paths) assert.equal(worksHere(null, path), false, path)
  assert.equal(mayOpenPage(null, '/basic-user/game-credit'), false)
  assert.equal(mayOpenPage(null, '/basic-user/game-credit-configuration'), true)
  assert.equal(mayOpenPage(['credit_requests'], '/basic-user/game-credit?tab=requests'), true)
  assert.equal(mayOpenPage(['community'], '/basic-user/community/12'), true)
  assert.equal(mayOpenPage(['phone_changes'], '/basic-user/approvals'), true)
  assert.equal(worksHere(['tiers'], '/basic-user/tiers'), false)
  assert.equal(worksHere(['tiers', 'change_tiers'], '/basic-user/tiers'), true)
})

test('boxes that need another one move together, also over two steps', () => {
  assert.deepEqual(toggleArea([], 'manage_players'), ['players', 'edit_players', 'manage_players'])
  assert.deepEqual(toggleArea(['players', 'edit_players', 'manage_players', 'chat'], 'players'), ['chat'])
})

test('a shared page uses the sign-in and the links of whoever has it open', () => {
  assert.equal(tokenRole('supervisor', '/basic-user/promos'), 'basic')
  assert.equal(tokenRole('supervisor', '/supervisor/promos'), 'supervisor')
  assert.equal(tokenRole('customer', '/basic-user/promos'), 'customer')
  assert.equal(staffPath('/supervisor/cashback?tab=settings', '/basic-user/tiers'), '/basic-user/cashback?tab=settings')
  assert.equal(staffPath('/supervisor/cashback', '/supervisor/tiers'), '/supervisor/cashback')
})

test('the Audit Log says what was given and taken away, in words', () => {
  assert.deepEqual(accessChange('players, chat', 'players, credit_requests'), [{ name: 'Given', value: 'Game Credit Requests' }, { name: 'Taken away', value: 'Support Chat' }])
})
