const test = require('node:test');
const assert = require('node:assert/strict');
const { PhoneNumberInstance } = require('twilio/lib/rest/lookups/v2/phoneNumber');
const { readLineType } = require('./services/twilioService');
const { serviceName } = require('./internetNumbers');

// Through Twilio's own library, so that its names for the fields are the real ones.
const answer = (line) => readLineType(new PhoneNumberInstance({}, { line_type_intelligence: line }).lineTypeIntelligence);

test("Twilio's answer about a number, as its library gives it", () => {
  assert.deepEqual(answer({ type: 'nonFixedVoip', carrier_name: 'Google (Grand Central) BWI - Bandwidth.com - SVR', error_code: null }), { type: 'nonFixedVoip', carrier: 'Google (Grand Central) BWI - Bandwidth.com - SVR' });
  assert.deepEqual(answer({ type: null, carrier_name: null, error_code: 60600 }), { type: 'unknown', carrier: null });
  assert.throws(() => answer({ type: null, carrier_name: null, error_code: 60008 }), { code: 60008 });
  assert.throws(() => answer(null), { code: 'NO_ANSWER' });
});

test('services by the names people know', () => {
  assert.equal(serviceName('Google (Grand Central) BWI - Bandwidth.com - SVR'), 'Google Voice');
  assert.equal(serviceName('TextNow - Neutral Tandem - SVR'), 'TextNow');
  assert.equal(serviceName('Enflick - Bandwidth.com - SVR'), 'TextNow');
  assert.equal(serviceName('Peerless Network'), 'Internet number (Peerless Network)');
  assert.equal(serviceName(null), 'Internet number');
});
