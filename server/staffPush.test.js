const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET ||= 'push-test-secret';
const { kindOf, isQuietFor, readChoices, staffMessage } = require('./staffPush');

test('Only what needs a supervisor is sent', () => {
  const kinds = { 'signup:1:x': 'players', 'player-details:1:1:1': 'players', 'game-credit:new:4': 'claims', 'game-account:new:4': 'accounts', 'birthday-freeplay-day:2026-12-29:1': 'birthday', 'birthday-id:1:1': 'birthday', 'birthday-id-check:7': 'birthday', 'referral:3:approve:1': 'referrals', 'gameroom-request:new:2': 'gamerooms', 'feature-request:new:2': 'features', 'chat-help:new:3': 'help', 'chat-help:report:3': 'incidents', 'chat-help:explained:3': 'incidents', 'chat-help:explain:3': 'explain' };
  for (const [key, kind] of Object.entries(kinds)) assert.equal(kindOf(key), kind, key);
  for (const key of ['mission-settings:x', 'tier-welcome:started:1', 'game-credit:4:completed', 'promo-done:1', 'left:1:1:1', 'feature-request:2:answer:1', null]) assert.equal(kindOf(key), null, String(key));
});

test('A basic user’s chat messages open their own chat', () => {
  const chat = (tag) => ({ kind: 'chat', title: 'New chat message 💬', url: '/basic-user/chat', tag });
  assert.equal(staffMessage([chat('a')]).url, '/basic-user/chat');
  assert.equal(staffMessage([chat('a'), chat('b')]).url, '/basic-user/chat');
});

test('Quiet hours are in the supervisor’s own time', () => {
  const night = { quietFrom: 22, quietTo: 7, timeZone: 'America/New_York' };
  assert.ok(isQuietFor(night, new Date('2026-12-29T03:00:00Z'))); // 10 PM
  assert.ok(isQuietFor(night, new Date('2026-12-29T05:30:00Z'))); // 12:30 AM
  assert.ok(!isQuietFor(night, new Date('2026-12-29T12:00:00Z'))); // 7 AM
  assert.ok(isQuietFor({ ...night, timeZone: 'America/Los_Angeles' }, new Date('2026-12-29T12:00:00Z'))); // 4 AM there
  assert.ok(isQuietFor({ quietFrom: 9, quietTo: 17, timeZone: 'UTC' }, new Date('2026-12-29T09:00:00Z')));
  assert.ok(!isQuietFor({ quietFrom: 9, quietTo: 17, timeZone: 'UTC' }, new Date('2026-12-29T17:00:00Z')));
  assert.ok(!isQuietFor({ quietFrom: null, quietTo: null, timeZone: 'UTC' }, new Date()));
});

test('The choices from the form', () => {
  const good = { off: ['chat', 'players'], quiet: { from: 22, to: 7 }, timeZone: 'America/New_York' };
  assert.deepEqual(readChoices(good), { ...good, off: ['players', 'chat'] });
  assert.deepEqual(readChoices({ ...good, quiet: null }).quiet, null);
  for (const wrong of [{ off: ['x'] }, { off: 'chat' }, { quiet: { from: 7, to: 7 } }, { quiet: { from: 24, to: 7 } }, { quiet: undefined }, { timeZone: 'Mars/Base' }, { timeZone: undefined }]) assert.equal(readChoices({ ...good, ...wrong }), null, JSON.stringify(wrong));
  assert.equal(readChoices(), null);
});

test('No names or amounts in a message, and only staff pages open', () => {
  const claim = { kind: 'claims', title: 'New game credit request', message: 'Ann asked for $20', url: '/supervisor/game-credit?tab=requests', tag: 's-1' };
  assert.deepEqual(staffMessage([claim]), { title: 'New game credit request', body: 'Tap to open it in Play4Perks.', url: '/supervisor/game-credit?tab=requests', tag: 's-1' });
  assert.equal(staffMessage([{ ...claim, url: '/supervisor.evil.com' }]).url, '/supervisor');
  assert.equal(staffMessage([claim], 'Room B').body, 'Tap to open it in Play4Perks. (Room B)');
  const player = { kind: 'players', title: 'New player sign-up', url: '/supervisor/approvals', tag: 's-2' };
  assert.deepEqual(staffMessage([claim, claim, player], 'Room B'), { title: '3 new things for you', body: '1 new player · 2 claims (Room B)', url: '/supervisor', tag: 's-1' });
  assert.equal(staffMessage([claim, claim]).url, '/supervisor/game-credit?tab=requests');
});
