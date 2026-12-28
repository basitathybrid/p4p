const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET ||= 'social-links-test-secret';
const { readLinks } = require('./socialLinks');

test('Names and links are both understood', () => {
  assert.deepEqual(readLinks({ facebook: ' Rosa Diaz ', instagram: '@rosa.plays', telegram: 'https://t.me/rosa_plays' }).links, { facebook: 'Rosa Diaz', instagram: 'rosa.plays', telegram: 'rosa_plays' });
  assert.deepEqual(readLinks({ facebook: 'https://www.facebook.com/rosa', instagram: 'https://www.instagram.com/rosa.plays/?hl=en', telegram: '' }).links, { facebook: 'https://www.facebook.com/rosa', instagram: 'rosa.plays', telegram: '' });
  assert.deepEqual(readLinks({}).links, { facebook: '', instagram: '', telegram: '' });
});

test('Other addresses and code are refused', () => {
  assert.equal(readLinks({ facebook: 'https://evil.com/facebook.com/' }).field, 'facebook');
  assert.equal(readLinks({ facebook: '<img src=x>' }).field, 'facebook');
  assert.equal(readLinks({ instagram: 'rosa plays' }).field, 'instagram');
  assert.equal(readLinks({ telegram: 'javascript:alert(1)' }).field, 'telegram');
  assert.equal(readLinks({ telegram: { a: 1 } }).field, 'telegram');
});
