const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, draw, readSettings } = require('./dailySpin');

const form = { enabled: true, ...DEFAULTS };
const withPrize = (index, prize) => ({ ...form, prizes: form.prizes.map((old, i) => (i === index ? { ...old, ...prize } : old)) });

test('only sensible settings are accepted', () => {
  assert.deepEqual(readSettings(form), { enabled: true, rules: DEFAULTS });
  for (const bad of [
    {}, { ...form, enabled: 1 }, { ...form, dailyPoints: 0 }, { ...form, dailyPoints: '1000' }, { ...form, dailyPoints: 99 },
    { ...form, prizes: form.prizes.slice(1) }, withPrize(0, { points: 0 }), withPrize(0, { points: 1.5 }), withPrize(0, { chance: 0 }), withPrize(0, { chance: 29 }),
  ]) assert.ok(readSettings(bad).error, JSON.stringify(bad));
});

test('each prize comes up as often as its chance says', () => {
  const won = Array(8).fill(0);
  for (let ticket = 0; ticket < 100; ticket += 1) won[draw(DEFAULTS, 1000, () => ticket)] += 1;
  assert.deepEqual(won, DEFAULTS.prizes.map((prize) => prize.chance));
});

test('a prize that no longer fits is never drawn', () => {
  for (const left of [5, 14, 49, 99]) {
    for (let i = 0; i < 300; i += 1) assert.ok(DEFAULTS.prizes[draw(DEFAULTS, left)].points <= left);
  }
  assert.equal(draw(DEFAULTS, 4), null);
  assert.equal(draw(DEFAULTS, -10), null);
});
