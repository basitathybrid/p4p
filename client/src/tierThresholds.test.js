import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanThresholdInput, thresholdText, thresholdsForSave, thresholdsForEditing } from './tierThresholds.js'

test('an emptied box stays empty and typing after it has no leading zero', () => {
  assert.equal(cleanThresholdInput(''), '')
  assert.equal(cleanThresholdInput('07800'), '7800')
  assert.equal(cleanThresholdInput('06000'), '6000')
  assert.equal(cleanThresholdInput('0'), '0')
})

test('only digits and one decimal point with two decimals are kept', () => {
  assert.equal(cleanThresholdInput('5,000'), '5000')
  assert.equal(cleanThresholdInput('12.345'), '12.34')
  assert.equal(cleanThresholdInput('1.2.3'), '1.23')
  assert.equal(cleanThresholdInput('.5'), '0.5')
})

test('server amounts like "500.00" show without trailing zeros', () => {
  assert.equal(thresholdText('500.00'), '500')
  assert.equal(thresholdText('9000.50'), '9000.5')
  assert.deepEqual(thresholdsForEditing([{ name: 'Silver', minimum: '500.00' }]), [{ name: 'Silver', minimum: '500' }])
})

test('saving needs every amount, in increasing order', () => {
  const tiers = (a, b, c, d) => [{ name: 'Bronze', minimum: a }, { name: 'Silver', minimum: b }, { name: 'Gold', minimum: c }, { name: 'Diamond', minimum: d }]
  assert.deepEqual(thresholdsForSave(tiers('0', '5000', '10000', '15000')).thresholds.map((t) => t.minimum), [0, 5000, 10000, 15000])
  assert.equal(thresholdsForSave(tiers('0', '', '10000', '15000')).error, 'Enter a minimum amount for Silver.')
  assert.equal(thresholdsForSave(tiers('5000', '500', '9000', '10000')).error, 'Silver must be more than Bronze (5,000).')
})
