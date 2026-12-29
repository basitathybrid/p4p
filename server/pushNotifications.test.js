const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET ||= 'push-test-secret';
const { isQuiet, messageFor, promoMessage } = require('./pushNotifications');
const { DEFAULTS } = require('./promos');

test('Quiet from 10 PM to 9 AM Eastern', () => {
  assert.ok(isQuiet(new Date('2026-12-29T03:30:00Z'))); // 10:30 PM
  assert.ok(isQuiet(new Date('2026-12-29T13:59:00Z'))); // 8:59 AM
  assert.ok(!isQuiet(new Date('2026-12-29T14:00:00Z')));
  assert.ok(!isQuiet(new Date('2026-12-29T02:59:00Z'))); // 9:59 PM
});

test('Nothing private is sent, and only our own pages open', () => {
  const account = messageFor([{ id: 5, eventKey: 'game-account:9:completed', title: 'Your game account is ready 🎮', message: 'Your password is hunter2', actionUrl: '/customer/game-logins' }]);
  assert.deepEqual(account, { title: 'Your game account is ready 🎮', body: 'Tap to see it in Play4Perks.', url: '/customer/game-logins', tag: 'n-5' });
  assert.equal(messageFor([{ id: 6, eventKey: 'cashback:1', title: 'a', message: 'b', actionUrl: 'https://evil.com' }]).url, '/customer');
  assert.equal(messageFor([{ id: 6, eventKey: 'cashback:1', title: 'a', message: 'b', actionUrl: '/customer.evil.com' }]).url, '/customer');
});

test('Several notices become one message, with the room for players in more than one', () => {
  const notice = (id) => ({ id, eventKey: 'cashback:1', title: `T${id}`, message: 'm', actionUrl: '/customer/cashback' });
  assert.deepEqual(messageFor([notice(1), notice(2)], 'Room A'), { title: '2 new updates for you', body: 'T1 · T2 (Room A)', url: '/customer', tag: 'n-1' });
});

test('The words for promos', () => {
  assert.deepEqual(promoMessage('first_players', DEFAULTS.first_players), { title: 'First players bonus 🎉', body: 'The first 300 players: deposit $100 or more and get 1,000 points.' });
  const monday = { ...DEFAULTS.happy_hour, fromHour: 13, toHour: 14, days: [1], title: 'Monday Madness' };
  assert.deepEqual(promoMessage('happy_hour', monday), { title: 'Monday Madness 🎉', body: 'Monday, 1 PM to 2 PM ET: deposit $50 or more and get 3,000 points.' });
  assert.equal(promoMessage('login_bonus', DEFAULTS.login_bonus).body, 'The first 50 players who log in get 500 points.');
  assert.equal(promoMessage('happy_hour', monday, { live: true }).body, 'Until 2 PM ET: deposit $50 or more and get 3,000 points.');
});
