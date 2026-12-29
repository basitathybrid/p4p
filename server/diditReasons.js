// Why Didit was not sure, in plain words for a supervisor. The codes are Didit's warnings
// (docs.didit.me, "warnings" pages); they say nothing about who the player is.

// Said of the location alone, these are no sign of fraud: it was not shared, or not exact.
// Everything else about the location (a fake position, far from the connection) stays a doubt.
const HARMLESS_LOCATION = new Set(['PERMISSION_DENIED', 'RESTRICTED', 'UNAVAILABLE', 'TIMEOUT', 'SKIPPED', 'UNSUPPORTED_CLIENT', 'LOW_ACCURACY', 'ACCURACY_UNDETERMINED', 'STALE_FIX', 'APPROXIMATE_ONLY'].map((code) => `LOCATION_${code}`));

// The first line that fits is used, and each sentence is said once.
const SENTENCES = [
  [/^LOCATION_(PERMISSION_DENIED|SKIPPED|RESTRICTED)$/, 'The player did not share their location.'],
  [/^LOCATION_(UNAVAILABLE|TIMEOUT|UNSUPPORTED_CLIENT|LOW_ACCURACY|ACCURACY_UNDETERMINED|STALE_FIX|APPROXIMATE_ONLY)$/, 'The exact location could not be read.'],
  [/^LOCATION_(IP_DISTANCE|DOCUMENT_DISTANCE|CONSECUTIVE)/, 'The location does not fit the internet connection or the address.'],
  [/^LOCATION_/, 'The location may not be real.'],
  [/BLOCKLIST/, 'Didit has this person, ID or device on a block list.'],
  [/DUPLICATED_(FACE|USER)/, 'The same face was used before with other details.'],
  [/^(LOW|HIGH)_FACE_LUMINANCE$/, 'The selfie is too dark or too bright.'],
  [/^(LOW_FACE_QUALITY|MULTIPLE_FACES_DETECTED|NO_FACE_DETECTED|NO_FACE_IN_SELFIE|SELFIE_MATCH_NOT_COMPUTED|FACE_MATCH_NOT_COMPUTED|NO_REFERENCE_IMAGE|FACE_MATCH_MAX_ATTEMPTS_EXCEEDED)$/, 'The selfie is not clear enough to compare.'],
  [/FACE_MATCH_SIMILARITY$/, 'The selfie may not be the person on the ID.'],
  [/^(LOW_LIVENESS_SCORE|LIVENESS_|FACE_MATCHES_LIVENESS_ATTACK|VIRTUAL_CAMERA|FRAME_INJECTION|EXTERNAL_CAPTURE|SCREEN_CAPTURE_DURING)/, 'The selfie may not be of a live person.'],
  [/^(SCREEN_CAPTURE_DETECTED|PRINTED_COPY_DETECTED|FRONT_CAMERA_CAPTURED_DOCUMENT|DOCUMENT_LIVENESS_NOT_COMPUTED)$/, 'The ID may be a photo of a screen or a paper copy.'],
  [/^(PORTRAIT_MANIPULATION|SPECIMEN|PUBLIC_DOCUMENT|INJECTION_ATTACK|BARCODE_SIGNATURE_INVALID)/, 'The ID may be changed or not real.'],
  [/OCCLUSION|NOT_FULLY_VISIBLE/, 'Part of the ID is covered or cut off.'],
  [/^(IMAGE_|DOCUMENT_BACK_SIDE|FRONT_SIDE_UPLOADED|COULD_NOT_|DOCUMENT_HAS_NO_PORTRAIT|PORTRAIT_IMAGE)|_NOT_DETECTED$|^INVALID_DATE$/, 'Parts of the ID could not be read.'],
  [/INCONSISTENT|MISMATCH|_NOT_SAME$|DIFFERENT_FROM|VALIDATION_FAILED/, 'Details on the ID do not fit together.'],
  [/^DOCUMENT_EXPIRED$/, 'The ID has expired.'],
];
const SELFIE = /selfie|same face/;

// Each step of the check is a list in Didit's answer; "attempts" are earlier tries.
const stepsOf = (result) => Object.entries(result || {})
  .filter(([name, value]) => Array.isArray(value) && !name.endsWith('_attempts'))
  .flatMap(([name, value]) => value.filter((step) => step && typeof step === 'object' && 'status' in step).map((step) => ({ name, step })));

// The warnings that made it "not sure" (Didit marks notes that change nothing as information).
function doubtsOf(result) {
  return stepsOf(result).flatMap(({ name, step }) => (Array.isArray(step.warnings) ? step.warnings : [])
    .filter((warning) => warning?.log_type !== 'information')
    .map((warning) => ({ step: name, code: /^[A-Z][A-Z0-9_]{2,59}$/.test(warning?.risk) ? warning.risk : 'UNKNOWN_RISK' })));
}

const codesOf = (result) => [...new Set(doubtsOf(result).map(({ code }) => code))].join(' ').slice(0, 500);

function explain(result) {
  const said = new Set(doubtsOf(result).map(({ code }) => SENTENCES.find(([pattern]) => pattern.test(code))?.[1] || `Didit's note: ${code.toLowerCase().replace(/_/g, ' ')}.`));
  if (!said.size) return ['Didit was not sure about this check.'];
  // The selfie stays with Didit and is deleted there, so nobody here can compare it.
  return [...said, ...([...said].some((sentence) => SELFIE.test(sentence)) ? ['You cannot see the selfie here: reject it if you are unsure, and the player can try again.'] : [])];
}

// The ID, the selfie and the match between them are all approved, and the only doubt is a
// location that was not shared or not exact.
function onlyLocationMissing(result) {
  const steps = stepsOf(result);
  const doubts = doubtsOf(result);
  return result?.status === 'In Review'
    && ['id_verifications', 'liveness_checks', 'face_matches'].every((name) => steps.some((step) => step.name === name))
    && steps.every(({ name, step }) => step.status === 'Approved' || (name === 'geolocation_checks' && step.status === 'In Review'))
    && doubts.length > 0
    && doubts.every(({ step, code }) => step === 'geolocation_checks' && HARMLESS_LOCATION.has(code));
}

module.exports = { codesOf, explain, onlyLocationMissing };
