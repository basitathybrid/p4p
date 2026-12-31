const test = require('node:test');
const assert = require('node:assert/strict');
const { decide, nextHappyHour, lastHappyHour, readSettings, DEFAULTS } = require('./promos');

const first = (over = {}, run = {}) => ({ id: 1, kind: 'first_players', from: '2027-01-05 20:00:00', to: null, versions: [{ at: '2027-01-05 20:00:00', ...DEFAULTS.first_players, players: 3, ...over }], ...run });
const happy = (over = {}, run = {}) => ({ id: 2, kind: 'happy_hour', from: '2027-01-01 00:00:00', to: null, versions: [{ at: '2027-01-01 00:00:00', ...DEFAULTS.happy_hour, ...over }], ...run });
const dep = (id, phone, sent, time, status = 'Completed') => ({ id, phone, sent, at: time.length > 8 ? time : `2027-01-05 ${time}`, status });
const go = (runs, deposits, awards = [], settledUntil = '2027-01-09 00:00:00', blocked = undefined) => decide({ runs, deposits, awards, settledUntil, blocked });
const short = ({ won }) => won.map((w) => `${w.phone}:${w.place}:${w.points}:${w.status}`);
const why = ({ missed }) => missed.map((m) => `${m.deposit.id}:${m.reason}`);
const given = (transactionId, phone, place, extra = {}) => ({ transactionId, phone, place, status: 'given', kind: 'first_players', runId: 1, day: '2027-01-05', ...extra });

test('the first players are decided by the time PayFe has, and a player takes one place', () => {
  const result = go([first()], [
    dep('a', 'ana', 100, '20:00:05'), dep('b', 'ben', 50, '20:00:09'), dep('c', 'ana', 200, '20:01:30'),
    dep('d', 'cara', 150, '20:02:11'), dep('e', 'dan', 100, '20:02:12'), dep('f', 'eva', 100, '20:03:00'),
  ]);
  assert.deepEqual(short(result), ['ana:1:1000:given', 'cara:2:1000:given', 'dan:3:1000:given']);
  assert.deepEqual(why(result), ['b:too_small', 'c:had_it', 'f:full']);
});

test('once, twice or every deposit', () => {
  const list = [dep('a', 'ana', 100, '20:00:05'), dep('b', 'ana', 100, '20:01:00'), dep('c', 'ana', 100, '20:02:00')];
  for (const [times, wins] of [[1, 1], [2, 2], [0, 3]]) {
    const result = go([first({ times, players: 1 })], list);
    assert.equal(result.won.length, wins);
    assert.ok(result.won.every((w) => w.place === 1));
  }
});

test('the minimum deposit counts to the cent, and refunded or unfinished deposits do not count', () => {
  const result = go([first({ players: 10 })], [
    dep('a', 'a', 99.99, '20:01:00'), dep('b', 'b', 100, '20:02:00'), dep('c', 'c', 100, '20:03:00', 'Refunded'), dep('d', 'd', 100, '20:04:00', 'Pending'), dep('e', 'e', 5000, '20:05:00'),
  ]);
  assert.deepEqual(short(result), ['b:1:1000:given', 'e:2:1000:given']);
  assert.deepEqual(why(result), ['a:too_small', 'c:refunded', 'd:not_completed']);
});

test('only deposits made while the promo was on count', () => {
  const result = go([first({}, { to: '2027-01-05 21:00:00' })], [dep('a', 'a', 100, '19:59:59'), dep('b', 'b', 100, '20:00:00'), dep('c', 'c', 100, '20:59:59'), dep('d', 'd', 100, '21:00:00')]);
  assert.deepEqual(result.won.map((w) => w.transactionId), ['b', 'c']);
});

test('new deposits are being checked first, and an earlier one that arrives in time goes ahead', () => {
  const late = [dep('b', 'ben', 100, '20:05:00'), dep('c', 'cara', 100, '20:06:00')];
  assert.deepEqual(short(go([first({ players: 1 })], late, [], '2027-01-05 20:00:00')), ['ben:1:1000:checking']);
  const all = [dep('a', 'ana', 100, '20:04:00'), ...late];
  assert.deepEqual(short(go([first({ players: 1 })], all, [], '2027-01-05 20:04:30')), ['ana:1:1000:given']);
});

test('what was given stays given when an earlier deposit arrives too late', () => {
  const result = go([first({ players: 1 })], [dep('a', 'ana', 100, '20:01:00'), dep('b', 'ben', 100, '20:05:00')], [given('b', 'ben', 1)]);
  assert.deepEqual(short(result), []);
  assert.deepEqual(why(result), ['a:full']);
});

test('a refunded place goes to the next in line', () => {
  const result = go([first({ players: 2 })], [dep('a', 'ana', 100, '20:01:00', 'Refunded'), dep('b', 'ben', 100, '20:02:00'), dep('c', 'cara', 100, '20:03:00'), dep('d', 'dan', 100, '20:04:00')],
    [given('a', 'ana', 1, { status: 'lost', place: null }), given('b', 'ben', 2)]);
  assert.deepEqual(short(result), ['cara:1:1000:given']);
});

test('a removed player frees the place and does not get it again', () => {
  const result = go([first({ players: 1 })], [dep('a', 'ana', 100, '20:01:00'), dep('b', 'ana', 100, '20:02:00'), dep('c', 'cara', 100, '20:03:00')], [given('a', 'ana', null, { status: 'removed' })]);
  assert.deepEqual(short(result), ['cara:1:1000:given']);
  assert.deepEqual(why(result), ['b:removed']);
});

test('changed rules count from the moment they were saved; more places count at once', () => {
  const run = first({ players: 1 });
  run.versions.push({ ...run.versions[0], at: '2027-01-05 20:10:00', players: 3, points: 2000, minDeposit: 50 });
  assert.deepEqual(short(go([run], [dep('a', 'a', 100, '20:01:00'), dep('b', 'b', 60, '20:02:00'), dep('c', 'c', 60, '20:11:00')])), ['a:1:1000:given', 'c:2:2000:given']);
});

test('approval: points wait for a supervisor', () => {
  assert.deepEqual(short(go([first({ approval: true })], [dep('a', 'a', 100, '20:01:00')])), ['a:1:1000:waiting']);
});

test('happy hour: from its first second until just before its end, once a day', () => {
  const result = go([happy()], [
    dep('a', 'a', 50, '19:59:59'), dep('b', 'b', 50, '20:00:00'), dep('c', 'c', 50, '20:59:59'), dep('d', 'd', 50, '21:00:00'), dep('e', 'b', 50, '20:30:00'),
    dep('f', 'b', 50, '2027-01-06 20:30:00'),
  ].sort((x, y) => (x.at < y.at ? -1 : 1)));
  assert.deepEqual(result.won.map((w) => w.transactionId), ['b', 'c', 'f']);
  assert.deepEqual(why(result), ['a:outside_hours', 'e:had_it', 'd:outside_hours']);
});

test('happy hour: chosen days, last day, midnight and a limit of players', () => {
  // January 5, 2027 is a Tuesday.
  const at = (day, time) => dep(`${day}${time}`, 'a', 50, `2027-01-0${day} ${time}`);
  assert.deepEqual(go([happy({ days: [2], toHour: 24 })], [at(4, '20:10:00'), at(5, '23:59:59'), at(6, '00:00:00')]).won.map((w) => w.day), ['2027-01-05']);
  assert.deepEqual(go([happy({ lastDay: '2027-01-05' })], [at(5, '20:10:00'), at(6, '20:10:00')]).won.length, 1);
  assert.deepEqual(why(go([happy({ players: 1 })], [dep('a', 'a', 50, '20:01:00'), dep('b', 'b', 50, '20:02:00')])), ['b:full']);
});

test('switching the happy hour off and on does not give it twice on one day', () => {
  const result = go([happy({}, { id: 3 })], [dep('b', 'ana', 50, '20:40:00')], [given('a', 'ana', 1, { kind: 'happy_hour', runId: 2 })]);
  assert.deepEqual(short(result), []);
});

test('a deposit that fits both promos gets the bigger one only, and uses no place in the other', () => {
  const runs = [first({ players: 1 }), happy()];
  const result = go(runs, [dep('a', 'ana', 100, '20:10:00'), dep('b', 'ana', 100, '21:10:00')]);
  assert.deepEqual(result.won.map((w) => `${w.transactionId}:${w.kind}:${w.points}`), ['a:happy_hour:3000', 'b:first_players:1000']);
  assert.ok(why(result).includes('a:other_promo'));
  assert.equal(go([first({ points: 3000 }), happy()], [dep('a', 'ana', 100, '20:10:00')]).won[0].kind, 'first_players');
  // One already paid by either promo is never decided again.
  assert.deepEqual(go(runs, [dep('a', 'ana', 100, '20:10:00')], [given('a', 'ana', 1, { kind: 'happy_hour', runId: 2, day: '2027-01-05' })]).won, []);
});

test('the countdown to the next happy hour, in Eastern time', () => {
  const rules = { ...DEFAULTS.happy_hour };
  assert.deepEqual(nextHappyHour(rules, new Date('2027-01-06T00:30:00Z')), { live: false, startsAt: '2027-01-05T20:00:00-05:00', endsAt: '2027-01-05T21:00:00-05:00' });
  assert.equal(nextHappyHour(rules, new Date('2027-01-06T01:30:00Z')).live, true);
  assert.equal(nextHappyHour(rules, new Date('2027-01-06T02:00:00Z')).startsAt, '2027-01-06T20:00:00-05:00');
  assert.equal(nextHappyHour({ ...rules, days: [2] }, new Date('2027-01-06T02:00:00Z')).startsAt, '2027-01-12T20:00:00-05:00');
  assert.equal(nextHappyHour({ ...rules, lastDay: '2027-01-05' }, new Date('2027-01-06T02:00:00Z')), null);
  assert.equal(nextHappyHour({ ...rules, fromHour: 23, toHour: 24 }, new Date('2027-07-01T03:30:00Z')).endsAt, '2027-07-01T00:00:00-04:00');
});

test('the end of the very last happy hour', () => {
  const rules = { ...DEFAULTS.happy_hour };
  assert.equal(lastHappyHour(rules), null, 'without a last day it never ends');
  assert.deepEqual(lastHappyHour({ ...rules, lastDay: '2027-01-05' }), { day: '2027-01-05', end: '2027-01-05 21:00:00' });
  // The last day is a Tuesday, but only Sundays are happy; and an hour that runs to midnight.
  assert.deepEqual(lastHappyHour({ ...rules, lastDay: '2027-01-05', days: [0], toHour: 24 }), { day: '2027-01-03', end: '2027-01-04 00:00:00' });
});

test('settings are checked', () => {
  const f = { enabled: true, ...DEFAULTS.first_players };
  const h = { enabled: true, ...DEFAULTS.happy_hour };
  assert.equal(readSettings('first_players', f).error, undefined);
  assert.deepEqual(readSettings('happy_hour', h).rules, DEFAULTS.happy_hour);
  for (const bad of [{ players: 0 }, { points: 0 }, { points: 1.5 }, { minDeposit: '100' }, { times: 3 }, { approval: 'yes' }, { enabled: 1 }]) assert.ok(readSettings('first_players', { ...f, ...bad }).error, JSON.stringify(bad));
  for (const bad of [{ toHour: 20 }, { fromHour: 24 }, { days: [] }, { days: [9] }, { lastDay: '2027-02-30' }, { players: -1 }]) assert.ok(readSettings('happy_hour', { ...h, ...bad }).error, JSON.stringify(bad));
  assert.ok(readSettings('happy_hour', { ...h, lastDay: '2027-01-04' }, '2027-01-05').error);
  assert.equal(readSettings('happy_hour', { ...h, enabled: false, lastDay: '2027-01-04' }, '2027-01-05').error, undefined);
});

test("the staff's own title: tidied, at most 60 characters, empty by default", () => {
  const body = { enabled: true, ...DEFAULTS.first_players };
  assert.equal(readSettings('first_players', body).rules.title, '');
  assert.equal(readSettings('first_players', { ...body, title: undefined }).rules.title, '');
  assert.equal(readSettings('first_players', { ...body, title: '  New   Year\n party 🎉 ' }).rules.title, 'New Year party 🎉');
  assert.equal(readSettings('first_players', { ...body, title: 'x'.repeat(60) }).error, undefined);
  assert.ok(readSettings('first_players', { ...body, title: 'x'.repeat(61) }).error);
  assert.ok(readSettings('first_players', { ...body, title: 5 }).error);
  // The same order as the saved settings, so saving without a change starts no new version.
  assert.deepEqual(Object.keys(readSettings('happy_hour', { enabled: true, ...DEFAULTS.happy_hour }).rules), Object.keys(DEFAULTS.happy_hour));
});

test('the login bonus needs only players and points: no deposit, once, by itself', () => {
  const { rules, error } = readSettings('login_bonus', { enabled: true, players: 25, points: 300, minDeposit: 80, times: 0, approval: true, title: '' });
  assert.equal(error, undefined);
  assert.deepEqual(rules, { players: 25, minDeposit: 0, points: 300, times: 1, approval: false, noLimit: false, title: '' });
  assert.deepEqual(Object.keys(rules), Object.keys(DEFAULTS.login_bonus));
  for (const wrong of [{ players: 0 }, { points: 0 }, { players: 1.5 }, { points: 1000001 }]) assert.ok(readSettings('login_bonus', { enabled: true, players: 25, points: 300, ...wrong }).error);
});

test('a promo that skips the $25 limit also counts for a Bronze player whose limit is reached, never for a locked one', () => {
  const deposits = [dep('a', 'ana', 50, '20:00:05')];
  const blockedBy = (reason, rules) => go([happy(rules)], deposits, [], '2027-01-05 21:00:00', new Map([['ana', reason]]));
  assert.deepEqual(short(blockedBy('limit', { noLimit: true })), ['ana:1:3000:given']);
  assert.deepEqual(why(blockedBy('limit', { noLimit: false })), ['a:limit']);
  for (const reason of ['locked', 'id']) assert.deepEqual(why(blockedBy(reason, { noLimit: true })), [`a:${reason}`]);
  // Rules saved before the setting: a happy hour counts for every tier, the first players bonus does not.
  assert.equal(readSettings('happy_hour', { enabled: false, ...DEFAULTS.happy_hour, noLimit: undefined }).rules.noLimit, true);
  assert.equal(readSettings('first_players', { enabled: false, ...DEFAULTS.first_players, noLimit: undefined }).rules.noLimit, false);
});

test('a happy hour without a player limit gives its points at once; where places can run out, deposits are checked first', () => {
  const justNow = '2027-01-05 20:00:00';
  const hour = [dep('a', 'ana', 50, '20:00:05'), dep('b', 'ben', 50, '20:59:59'), dep('c', 'cara', 50, '21:00:00'), dep('d', 'dan', 50, '20:30:00', 'Refunded'), dep('e', 'eva', 49, '20:31:00')];
  const result = go([happy()], hour, [], justNow);
  assert.deepEqual(short(result), ['ana:1:3000:given', 'ben:2:3000:given']);
  assert.deepEqual(why(result), ['c:outside_hours', 'd:refunded', 'e:too_small']);
  assert.deepEqual(short(go([happy({ approval: true })], hour.slice(0, 1), [], justNow)), ['ana:1:3000:waiting']);
  assert.deepEqual(short(go([happy({ players: 5 })], hour.slice(0, 1), [], justNow)), ['ana:1:3000:checking']);
  // Both on: the bigger promo decides whether it is checked first.
  const both = [dep('f', 'fay', 100, '20:10:00')];
  assert.deepEqual(short(go([first(), happy()], both, [], justNow)), ['fay:1:3000:given']);
  assert.deepEqual(short(go([first({ points: 5000 }), happy()], both, [], justNow)), ['fay:1:5000:checking']);
  // One that was sent earlier and arrives later still gets its points.
  const late = go([happy()], [dep('z', 'dan', 50, '20:00:01'), ...hour.slice(0, 1)], [given('a', 'ana', 1, { kind: 'happy_hour', runId: 2, day: '2027-01-05' })], justNow);
  assert.deepEqual(short(late), ['dan:2:3000:given']);
});
