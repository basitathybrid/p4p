const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanCode, nextStep, readSettings, stageOf } = require('./referrals');

const settings = { enabled: true, requireId: false, minDeposit: 20, inviterReward: 5, friendReward: 5, monthlyLimit: 3, regularDeposits: 3 };

test('codes are tidied, and anything else is refused', () => {
  assert.equal(cleanCode(' abc-2345 '), 'ABC2345');
  assert.equal(cleanCode('ABC234'), '');
  assert.equal(cleanCode({ a: 1 }), '');
});

test('a referral asks for approval once the friend has deposited enough, and never pays by itself', () => {
  const row = { status: 'waiting', qualified: false, deposited: 19.99, minDepositUsed: 0, bothApproved: true, inviterDeposits: 3, paidThisMonth: 0 };
  assert.equal(nextStep(row, settings, true), 'none');
  assert.equal(nextStep({ ...row, deposited: 20 }, settings, true), 'qualify');
  assert.equal(nextStep({ ...row, deposited: 20 }, settings, false), 'none');
  assert.equal(nextStep({ ...row, deposited: 20, bothApproved: false }, settings, true), 'none');
  assert.equal(nextStep({ ...row, deposited: 50, qualified: true }, settings, true), 'none');
  assert.equal(nextStep({ ...row, deposited: 5, qualified: true }, settings, true), 'unqualify');
  assert.equal(nextStep({ ...row, deposited: 50, status: 'blocked' }, settings, true), 'none');
});

test('supervisors are only asked when the inviter is a regular player with room left this month', () => {
  const row = { status: 'waiting', qualified: false, deposited: 20, minDepositUsed: 0, bothApproved: true, inviterDeposits: 3, paidThisMonth: 2 };
  assert.equal(nextStep(row, settings, true), 'qualify');
  assert.equal(nextStep({ ...row, inviterDeposits: 2 }, settings, true), 'none');
  assert.equal(nextStep({ ...row, inviterDeposits: 0 }, { ...settings, regularDeposits: 0 }, true), 'qualify');
  assert.equal(nextStep({ ...row, paidThisMonth: 3 }, settings, true), 'none');
  // Already asked: a quiet spell afterwards does not withdraw it.
  assert.equal(nextStep({ ...row, qualified: true, inviterDeposits: 0 }, settings, true), 'none');
});

test('a room can ask for the friend to verify their ID first', () => {
  const strict = { ...settings, requireId: true };
  const row = { status: 'waiting', qualified: false, friendVerified: false, deposited: 60, minDepositUsed: 0, bothApproved: true, inviterDeposits: 3, paidThisMonth: 0 };
  assert.equal(nextStep(row, strict, true), 'none');
  assert.equal(nextStep({ ...row, friendVerified: true }, strict, true), 'qualify');
  assert.equal(nextStep(row, settings, true), 'qualify');
  // Paid earlier, before the ID was asked for: it stays paid.
  assert.equal(nextStep({ ...row, status: 'rewarded', minDepositUsed: 20 }, strict, true), 'none');
  const seen = { status: 'waiting', friend_status: 'approved', deposited: 60, qualified_at_utc: null, inviter_deposits: 5, friend_verified: 0 };
  assert.equal(stageOf(seen, strict), 'needs_id');
  assert.equal(stageOf({ ...seen, friend_verified: 1 }, strict), 'review');
  assert.equal(stageOf({ ...seen, friend_verified: 1, deposited: 49 }, { ...strict, minDeposit: 50 }), 'approved');
  assert.match(readSettings({ ...settings, requireId: undefined }).error, /verify their ID/);
});

test('a refund takes a reward back, but raising the minimum later does not', () => {
  const row = { status: 'rewarded', qualified: true, deposited: 20, minDepositUsed: 20, bothApproved: true };
  assert.equal(nextStep(row, { ...settings, minDeposit: 100 }, true), 'none');
  assert.equal(nextStep({ ...row, deposited: 0 }, settings, false), 'take_back');
});

test('stages follow the friend, the approval and the monthly limit', () => {
  const row = { status: 'waiting', friend_status: 'pending_review', deposited: 0, qualified_at_utc: null, inviter_deposits: 5 };
  assert.equal(stageOf(row, settings), 'signed_up');
  assert.equal(stageOf({ ...row, friend_status: 'approved' }, settings), 'approved');
  assert.equal(stageOf({ ...row, friend_status: 'approved', deposited: 25 }, settings), 'review');
  assert.equal(stageOf({ ...row, friend_status: 'approved', deposited: 25 }, settings, { paidThisMonth: 3 }), 'next_month');
  assert.equal(stageOf({ ...row, friend_status: 'approved', deposited: 25, inviter_deposits: 1 }, settings), 'not_regular');
  assert.equal(stageOf({ ...row, status: 'rewarded' }, settings), 'rewarded');
});

test('settings must be sensible whole numbers', () => {
  assert.deepEqual(readSettings(settings), { settings });
  assert.match(readSettings({ ...settings, minDeposit: 0 }).error, /minimum deposit/i);
  assert.match(readSettings({ ...settings, monthlyLimit: 2.5 }).error, /monthly limit/i);
  assert.match(readSettings({ ...settings, enabled: 'yes' }).error, /on or off/);
  assert.match(readSettings({ ...settings, inviterReward: 0, friendReward: 0 }).error, /Give a reward/);
});
