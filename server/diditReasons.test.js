const test = require('node:test');
const assert = require('node:assert/strict');
const { codesOf, explain, onlyLocationMissing } = require('./diditReasons');

const approved = [{ status: 'Approved', warnings: [] }];
const warn = (...risks) => risks.map((risk) => ({ risk, log_type: 'warning' }));
const check = (changes = {}) => ({ status: 'In Review', id_verifications: approved, liveness_checks: approved, face_matches: approved, ip_analyses: approved, geolocation_checks: [{ status: 'In Review', warnings: warn('LOCATION_PERMISSION_DENIED') }], ...changes });

test('Only a location that was not shared or not exact is let through', () => {
  assert.ok(onlyLocationMissing(check()));
  for (const code of ['LOCATION_UNAVAILABLE', 'LOCATION_TIMEOUT', 'LOCATION_LOW_ACCURACY', 'LOCATION_STALE_FIX']) assert.ok(onlyLocationMissing(check({ geolocation_checks: [{ status: 'In Review', warnings: warn(code) }] })), code);
  for (const code of ['LOCATION_MOCK_PROVIDER_DETECTED', 'LOCATION_IP_DISTANCE_MISMATCH', 'LOCATION_VPN_DETECTED', 'LOCATION_SOMETHING_NEW']) assert.ok(!onlyLocationMissing(check({ geolocation_checks: [{ status: 'In Review', warnings: warn('LOCATION_TIMEOUT', code) }] })), code);
  const notClean = {
    'a doubtful selfie': { face_matches: [{ status: 'In Review', warnings: warn('LOW_FACE_MATCH_SIMILARITY') }] },
    'a doubtful ID without a reason': { id_verifications: [{ status: 'In Review' }] },
    'an approved step with a warning': { ip_analyses: [{ status: 'Approved', warnings: warn('DEVICE_ROOTED_OR_JAILBROKEN') }] },
    'a second ID that is not finished': { id_verifications: [...approved, { status: 'Not Finished' }] },
    'an unknown step in doubt': { new_step: [{ status: 'In Review' }] },
    'no selfie': { liveness_checks: [] },
    'no face match': { face_matches: undefined },
    'a location without a reason': { geolocation_checks: [{ status: 'In Review' }] },
    'a declined location': { geolocation_checks: [{ status: 'Declined', warnings: warn('LOCATION_PERMISSION_DENIED') }] },
    declined: { status: 'Declined' },
  };
  for (const [name, changes] of Object.entries(notClean)) assert.ok(!onlyLocationMissing(check(changes)), name);
  assert.ok(onlyLocationMissing(check({ ip_analyses: [{ status: 'Approved', warnings: [{ risk: 'PRIVATE_NETWORK_DETECTED', log_type: 'information' }] }] })), 'a note that changes nothing');
  assert.ok(onlyLocationMissing(check({ geolocation_attempts: [{ status: 'Declined' }] })), 'an earlier try');
  assert.ok(!onlyLocationMissing(null));
});

test('A supervisor reads the reason in plain words', () => {
  assert.deepEqual(explain(check()), ['The player did not share their location.']);
  assert.deepEqual(explain(check({ id_verifications: [{ status: 'In Review', warnings: warn('PRINTED_COPY_DETECTED', 'SCREEN_CAPTURE_DETECTED') }], geolocation_checks: approved })), ['The ID may be a photo of a screen or a paper copy.']);
  assert.match(explain(check({ liveness_checks: [{ status: 'In Review', warnings: warn('LOW_FACE_LUMINANCE') }] })).join(' '), /too dark or too bright\. The player did not share their location\. You cannot see the selfie/);
  assert.deepEqual(explain({ status: 'In Review', id_verifications: [{ status: 'In Review', warnings: warn('BRAND_NEW_RISK') }] }), ["Didit's note: brand new risk."]);
  assert.deepEqual(explain({ status: 'In Review' }), ['Didit was not sure about this check.']);
  const said = (code) => explain({ x: [{ status: 'In Review', warnings: warn(code) }] })[0];
  assert.match(said('DUPLICATED_FACE_NAME_MISMATCH'), /same face/);
  assert.match(said('DATA_INCONSISTENT'), /do not fit together/);
  assert.match(said('POSSIBLE_FACE_IN_BLOCKLIST'), /block list/);
  assert.match(said('MRZ_NOT_DETECTED'), /could not be read/);
});

test('What is kept is codes only', () => {
  assert.equal(codesOf(check({ face_matches: [{ status: 'In Review', warnings: [{ risk: "LOW_FACE_MATCH_SIMILARITY'; Ann", log_type: 'warning', additional_data: { name: 'Ann Smith' } }] }] })), 'UNKNOWN_RISK LOCATION_PERMISSION_DENIED');
  assert.ok(!onlyLocationMissing(check({ ip_analyses: [{ status: 'Approved', warnings: [{ log_type: 'warning' }] }] })), 'a warning without a code');
  assert.equal(codesOf({}), '');
});
