const twilio = require('twilio');

function createTwilioClient() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;

  if (!accountSid || !authToken) {
    return null;
  }

  return twilio(accountSid, authToken);
}

function toE164Phone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';

  // Ensure the US country code is present so Twilio receives a valid E.164 number
  const withCountryCode = digits.length === 10 ? `1${digits}` : digits;
  return `+${withCountryCode}`;
}

function createVerifyService() {
  const client = createTwilioClient();
  const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;

  if (!client || !serviceSid) {
    return null;
  }

  return client.verify.v2.services(serviceSid);
}

async function startOtpVerification(phone) {
  const service = createVerifyService();
  const toNumber = toE164Phone(phone);

  if (!service) {
    throw new Error('Twilio Verify is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_VERIFY_SERVICE_SID.');
  }

  try {
    const verification = await service.verifications.create({ to: toNumber, channel: 'sms' });
    return { ok: true, mode: 'twilio-verify', sid: verification.sid, status: verification.status, to: toNumber };
  } catch (error) {
    // Twilio rejects numbers that aren't valid, real phone numbers (e.g. unassigned area codes)
    if (Number(error.code) === 60200) {
      const invalidPhoneError = new Error('Enter a valid phone number that can receive SMS.');
      invalidPhoneError.code = 'INVALID_PHONE';
      throw invalidPhoneError;
    }

    throw error;
  }
}

async function checkOtpVerification(phone, otpCode) {
  const service = createVerifyService();
  const toNumber = toE164Phone(phone);

  if (!service) {
    throw new Error('Twilio Verify is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_VERIFY_SERVICE_SID.');
  }

  let verificationCheck;

  try {
    verificationCheck = await service.verificationChecks.create({
      to: toNumber,
      code: String(otpCode || ''),
    });
  } catch (error) {
    if ([60200, 60202, 60203].includes(Number(error.code))) {
      return { ok: false, status: 'denied', to: toNumber };
    }

    throw error;
  }

  return {
    ok: verificationCheck.status === 'approved',
    status: verificationCheck.status,
    to: toNumber,
  };
}

const LOOKUP_MS = 6000;

// Numbers Twilio will never know more about: not in use, or not covered.
const NOTHING_KNOWN = [60600, 60601];

function readLineType(line) {
  const problem = Number(line?.errorCode || 0);
  // Any other fault at Twilio is no answer, and is asked again.
  if (!line || (problem && !NOTHING_KNOWN.includes(problem))) throw Object.assign(new Error('Look-up failed.'), { code: problem || 'NO_ANSWER' });
  return { type: line.type || 'unknown', carrier: line.carrierName || null };
}

// What kind of number this is: { type, carrier }, in Twilio's words ('mobile', 'nonFixedVoip', ...).
// Each question costs money, so ask through internetNumbers.js, which remembers the answers.
async function lookUpLineType(phone) {
  const client = createTwilioClient();
  if (!client) throw Object.assign(new Error('Twilio is not configured.'), { code: 'NOT_CONFIGURED' });
  let timer;
  const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('No answer.'), { code: 'TIMEOUT' })), LOOKUP_MS); });
  try {
    const found = await Promise.race([client.lookups.v2.phoneNumbers(toE164Phone(phone)).fetch({ fields: 'line_type_intelligence' }), late]);
    return readLineType(found.lineTypeIntelligence);
  } finally {
    clearTimeout(timer);
  }
}

async function sendReviewDecisionSms(phone, decision) {
  const client = createTwilioClient();
  const toNumber = toE164Phone(phone);
  const body = decision === 'approved'
    ? 'Your P4P application has been approved. You can now access your approved profile benefits.'
    : 'Your P4P application was not approved. You may update your details and submit the application again.';

  if (!client || !process.env.TWILIO_PHONE_NUMBER) {
    console.log(`[mock-sms] Review decision for ${toNumber}: ${decision}`);
    return { ok: true, mode: 'mock', to: toNumber };
  }

  const message = await client.messages.create({
    body,
    from: process.env.TWILIO_PHONE_NUMBER,
    to: toNumber,
  });

  return { ok: true, mode: 'twilio', sid: message.sid, to: toNumber };
}

module.exports = {
  createTwilioClient,
  toE164Phone,
  startOtpVerification,
  checkOtpVerification,
  sendReviewDecisionSms,
  lookUpLineType,
  readLineType,
};
