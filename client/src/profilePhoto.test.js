import test from 'node:test'
import assert from 'node:assert/strict'
import { photoSize, shrinkProfilePhoto } from './profilePhoto.js'

test('big profile photos are fitted to 640, small ones stay as they are', async () => {
  assert.deepEqual(photoSize(3000, 4000), { width: 480, height: 640 })
  assert.deepEqual(photoSize(4000, 3000), { width: 640, height: 480 })
  assert.deepEqual(photoSize(300, 200), { width: 300, height: 200 })
  const small = { size: 5000, type: 'image/png' }
  assert.equal(await shrinkProfilePhoto(small), small)
})
