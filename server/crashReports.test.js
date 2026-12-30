const test = require('node:test');
const assert = require('node:assert/strict');
const { crashLine, mayWrite, MOST_AN_HOUR } = require('./crashReports');

test('a report is one line without anything personal', () => {
  const line = crashLine({ kind: 'crash', page: '/customer?phone=12025550161', at: '2026-12-31T10:00:00.000Z', build: '/assets/index-ab12.js', text: 'TypeError: x\nfake line 12025550161 (202) 555-0161 sam@example.test eyJhbGciOi.abc.def at App (index-ab12.js:10:200)' }, 'iPhone');
  assert.ok(!line.includes('\n'));
  assert.doesNotMatch(line, /5550161|555-0161|sam@|eyJ/);
  assert.match(line, /^app crash: crash \| \/customer \| 2026-12-31T10:00:00\.000Z \| .*iPhone \| TypeError: x fake line .*index-ab12\.js:10:200/);
});

test('only our own reports, never too long', () => {
  assert.equal(crashLine(null), null);
  assert.equal(crashLine({ kind: 'other' }), null);
  assert.ok(crashLine({ kind: 'slow', text: 'a'.repeat(5000), page: {} }, 'b'.repeat(5000)).length < 1400);
});

test('a limited number an hour', () => {
  const now = 5e12;
  for (let i = 0; i < MOST_AN_HOUR; i += 1) assert.equal(mayWrite(now), true);
  assert.equal(mayWrite(now), false);
  assert.equal(mayWrite(now + 3600000), true);
});
