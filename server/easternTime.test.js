const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { easternDateString, toEasternWallTime, easternIso } = require('./easternTime');

test('today is the Eastern date, not the server date', () => {
  // 02:30 UTC on Dec 6 is still 9:30 PM on Dec 5 in New York.
  assert.equal(easternDateString(new Date('2026-12-06T02:30:00Z')), '2026-12-05');
  assert.equal(easternDateString(new Date('2026-12-06T05:00:00Z')), '2026-12-06');
  // Summer (EDT, UTC-4).
  assert.equal(easternDateString(new Date('2026-07-04T03:59:00Z')), '2026-07-03');
  assert.equal(easternDateString(new Date('2026-07-04T04:00:00Z')), '2026-07-04');
});

test('P3M times without a zone are kept as written; zoned times become Eastern', () => {
  assert.equal(toEasternWallTime('2026-12-05 20:30:00'), '2026-12-05 20:30:00');
  assert.equal(toEasternWallTime('12/05/2026 8:30 PM'), '2026-12-05 20:30:00');
  assert.equal(toEasternWallTime('2026-12-06T01:30:00Z'), '2026-12-05 20:30:00');
  assert.equal(toEasternWallTime('2026-07-04T12:00:00-04:00'), '2026-07-04 12:00:00');
  assert.equal(toEasternWallTime('2026-09-27'), '2026-09-27 00:00:00');
  assert.equal(toEasternWallTime('2026-02-30 10:00'), null);
  assert.equal(toEasternWallTime(''), null);
  assert.equal(toEasternWallTime('not a date'), null);
});

test('stored times go out with the right Eastern offset', () => {
  assert.equal(easternIso('2026-12-05 20:30:00'), '2026-12-05T20:30:00-05:00');
  assert.equal(easternIso('2026-07-04 12:00'), '2026-07-04T12:00:00-04:00');
  assert.equal(easternIso(new Date(2026, 11, 5, 20, 30, 0)), '2026-12-05T20:30:00-05:00');
  assert.equal(new Date(easternIso('2026-12-05 20:30:00')).toISOString(), '2026-12-06T01:30:00.000Z');
  assert.equal(easternIso(null), null);
});

// The same checks again with the process pretending to run in another time zone.
for (const zone of ['UTC', 'Asia/Karachi', 'America/Los_Angeles']) {
  test(`same results when the server runs on ${zone}`, { skip: process.env.EASTERN_TIME_CHILD === '1' }, () => {
    const result = spawnSync(process.execPath, ['--test', __filename], {
      env: { ...process.env, TZ: zone, EASTERN_TIME_CHILD: '1' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}

const { missionDayOfWallTime, missionDayString, missionDayBounds } = require('./easternTime');

test('a mission day runs 5 AM to 5 AM Eastern', () => {
  assert.equal(missionDayOfWallTime('2026-12-01 05:00:00'), '2026-12-01');
  assert.equal(missionDayOfWallTime('2026-12-01 23:10:40'), '2026-12-01');
  assert.equal(missionDayOfWallTime('2026-12-02 01:30:00'), '2026-12-01');
  assert.equal(missionDayOfWallTime('2026-12-02 04:59:59'), '2026-12-01');
  assert.equal(missionDayOfWallTime('2026-12-02 05:00:00'), '2026-12-02');
  assert.equal(missionDayOfWallTime('2027-01-01 03:00:00'), '2026-12-31');
  assert.deepEqual(missionDayBounds('2026-12-31'), ['2026-12-31 05:00:00', '2027-01-01 05:00:00']);
  // 4:59 AM Eastern on Dec 2 is 09:59 UTC; 5:00 AM is 10:00 UTC (summer: 09:00 UTC).
  assert.equal(missionDayString(new Date('2026-12-02T09:59:00Z')), '2026-12-01');
  assert.equal(missionDayString(new Date('2026-12-02T10:00:00Z')), '2026-12-02');
  assert.equal(missionDayString(new Date('2026-07-02T09:00:00Z')), '2026-07-02');
});

test('the "EST" label in P3M files means New York clock time, summer included', () => {
  assert.equal(toEasternWallTime('2026-11-23 05:09:39 EST'), '2026-11-23 05:09:39');
  assert.equal(toEasternWallTime('2026-07-23 05:09:39 EST'), '2026-07-23 05:09:39');
  assert.equal(toEasternWallTime('2026-07-23 05:09:39 EDT'), '2026-07-23 05:09:39');
});
