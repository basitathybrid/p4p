const test = require('node:test');
const assert = require('node:assert/strict');
const { lock, unlock } = require('./gameLoginVault');

test('a game password is locked for its own request only', () => {
  const before = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'vault-test';
  try {
    const locked = lock('Pä$s 1', 7);
    assert.equal(locked.includes('Pä$s'), false);
    assert.notDeepEqual(locked, lock('Pä$s 1', 7));
    assert.equal(unlock(locked, 7), 'Pä$s 1');
    assert.equal(unlock(locked, 8), null);
    assert.equal(unlock(Buffer.from('short'), 7), null);
    process.env.JWT_SECRET = 'another';
    assert.equal(unlock(locked, 7), null);
  } finally {
    if (before === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = before;
  }
});
