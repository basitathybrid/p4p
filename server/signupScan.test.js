const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET ||= 'signup-scan-test-secret';
const { passMark, isFreshMark, readScan, tooMany } = require('./signupScan');

test('the mark on a Perk Pass is good for 10 to 15 minutes, for that code only', () => {
  const now = Date.UTC(2026, 11, 29, 12, 0, 0);
  const mark = passMark('ABCD234', now);
  assert.match(mark, /^[\w-]{8}$/);
  for (const minutes of [0, 4, 9, 14]) assert.equal(isFreshMark('ABCD234', mark, now + minutes * 60_000), true, `${minutes} minutes`);
  assert.equal(isFreshMark('ABCD234', mark, now + 15 * 60_000), false);
  assert.equal(isFreshMark('ABCD234', mark, now - 60_000), false, 'not before it was made');
  assert.equal(isFreshMark('ABCD235', mark, now), false);
  for (const bad of ['', null, undefined, 'x', `${mark}x`, 'éééééééé']) assert.equal(isFreshMark('ABCD234', bad, now), false);
});

test('only our own links are read from a scan', () => {
  assert.deepEqual(readScan('https://app.play4perks.com/signup?room=6326749&ref=ABCD234&t=abcd_-12'), { code: 'ABCD234', mark: 'abcd_-12' });
  assert.deepEqual(readScan(' https://app.play4perks.com/signup?room=6326749&pass=abcd234 \n'), { code: 'ABCD234', mark: '' });
  assert.deepEqual(readScan('https://app.play4perks.com/r/6326749'), { roomCode: '6326749' });
  assert.deepEqual(readScan('https://app.play4perks.com/signup?room=6326749'), { roomCode: '6326749' });
  for (const other of ['', null, 'ABCD234', 'hello', 'javascript:alert(1)', 'https://example.com/', 'https://example.com/signup', 'https://example.com/signup?ref=1', `https://example.com/signup?ref=ABCD234&x=${'y'.repeat(500)}`]) {
    assert.equal(readScan(other), null, String(other).slice(0, 40));
  }
});

test('40 scans a minute for each supervisor', () => {
  const now = Date.now();
  for (let scan = 0; scan < 40; scan += 1) assert.equal(tooMany('test-a', now), false);
  assert.equal(tooMany('test-a', now), true);
  assert.equal(tooMany('test-b', now), false);
  assert.equal(tooMany('test-a', now + 61_000), false);
});
