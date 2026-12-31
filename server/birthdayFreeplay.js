const express = require('express');
const db = require('./db');
const { shownTierSql } = require('./tierWelcome');
const { requireCustomerAuth, requireSupervisorAuth, requireStaffViewAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { validateFile } = require('./supportChat');
const { requestRoomId } = require('./gameRooms');
const { ID_MISSING_SQL, LOCKED_TEXT, bonusStatus, dayText, LIMIT_TEXT, loadRefusal, money: dollars, staffRefusal } = require('./bonusRules');
const { featureOnSql } = require('./roomFeatures');
const { mustVerifyAgain } = require('./birthdayAgain');
const { createIdChecks, webhook: diditWebhook } = require('./birthdayIdCheck');

// Birthdays are decided in US Eastern time for everyone.
const TIME_ZONE = 'America/New_York';
const MAX_ID_BYTES = 10 * 1024 * 1024;
const ID_FILE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const UNREVIEWED_ID_DAYS = 30;
const MIN_AGE = 18;

// Only United States government IDs are accepted.
const US_ID_TYPES = {
  drivers_license: { label: "US driver's license", needsState: true },
  state_id: { label: 'US state ID card', needsState: true },
  passport: { label: 'US passport', needsState: false },
  passport_card: { label: 'US passport card', needsState: false },
  military_id: { label: 'US military ID', needsState: false },
  permanent_resident_card: { label: 'US permanent resident card (green card)', needsState: false },
};

const US_STATES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI',
  'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR', 'GU', 'VI', 'AS', 'MP',
]);

const REJECT_REASONS = {
  name_mismatch: "The name on the ID doesn't match the name on your account.",
  dob_mismatch: "The date of birth on the ID doesn't match the one you entered.",
  unreadable: 'The photo is blurry, too dark or cut off. Please upload a clear photo of the whole ID.',
  expired: 'The ID has expired. Please upload a current ID.',
  not_us_id: 'Only United States government-issued IDs are accepted.',
  wrong_document: "This doesn't look like a government-issued ID.",
  already_used: 'This ID is already used by another account in this game room. Each player can have one account.',
};

const router = express.Router();

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

// ---------- Dates (US Eastern) ----------

function easternToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const get = (type) => Number(parts.find((part) => part.type === type).value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function toIsoDate({ year, month, day }) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
}

function dateFromDb(value) {
  if (!value) return null;
  if (value instanceof Date) return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() };
  return parseIsoDate(String(value).slice(0, 10));
}

// An ID that could not be read has no birth date.
const dayOrNull = (value) => (value ? toIsoDate(dateFromDb(value)) : null);

// The day the player gets freeplay in a given year. Feb 29 birthdays get Feb 28 in other years.
function birthdayInYear(dob, year) {
  if (dob.month === 2 && dob.day === 29 && !isLeapYear(year)) return { year, month: 2, day: 28 };
  return { year, month: dob.month, day: dob.day };
}

function compareDates(a, b) {
  return toIsoDate(a).localeCompare(toIsoDate(b));
}

function nextBirthday(dob, today = easternToday()) {
  let candidate = birthdayInYear(dob, today.year);
  if (compareDates(candidate, today) < 0) candidate = birthdayInYear(dob, today.year + 1);
  const days = Math.round((Date.UTC(candidate.year, candidate.month - 1, candidate.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86400000);
  return { date: toIsoDate(candidate), daysUntil: days };
}

function ageOn(dob, today) {
  let age = today.year - dob.year;
  if (today.month < dob.month || (today.month === dob.month && today.day < dob.day)) age -= 1;
  return age;
}

function validateDob(value) {
  const dob = parseIsoDate(value);
  if (!dob) return { error: 'Enter a valid date of birth.' };
  const today = easternToday();
  if (compareDates(dob, today) > 0) return { error: 'Date of birth cannot be in the future.' };
  const age = ageOn(dob, today);
  if (age > 120) return { error: 'Enter a valid date of birth.' };
  if (age < MIN_AGE) return { error: `You must be at least ${MIN_AGE} years old.` };
  return { dob };
}

// ---------- Daily birthday requests ----------

async function createTodaysBirthdayRequests() {
  const today = easternToday();
  const todayIso = toIsoDate(today);
  const matchFeb29 = today.month === 2 && today.day === 28 && !isLeapYear(today.year);
  const [birthdays] = await db.query(
    `SELECT b.customer_phone, b.date_of_birth, a.name, a.game_room_id FROM customer_birthdays b
     JOIN applications a ON a.phone = b.customer_phone AND a.game_room_id = b.game_room_id
     WHERE ((MONTH(b.date_of_birth) = ? AND DAY(b.date_of_birth) = ?)
        OR (? AND MONTH(b.date_of_birth) = 2 AND DAY(b.date_of_birth) = 29))
       AND ${featureOnSql('a.game_room_id', 'birthday_freeplay')}`,
    [today.month, today.day, matchFeb29],
  );

  // Each game room gives its own birthday freeplay, so each room's supervisors hear only
  // about their own players.
  const createdByRoom = new Map();
  for (const row of birthdays) {
    const [result] = await db.query(
      `INSERT IGNORE INTO birthday_freeplay_grants (customer_phone, grant_year, birthday_date, game_room_id)
       VALUES (?, ?, ?, ?)`,
      [row.customer_phone, today.year, todayIso, row.game_room_id],
    );
    if (!result.affectedRows) continue;
    createdByRoom.set(row.game_room_id, (createdByRoom.get(row.game_room_id) || 0) + 1);
    const firstName = String(row.name || '').trim().split(/\s+/)[0] || 'there';
    const bonus = await bonusStatus(db, row.customer_phone, row.game_room_id);
    await createNotification({
      gameRoomId: row.game_room_id,
      recipientRole: 'customer',
      recipientId: row.customer_phone,
      title: `Happy birthday, ${firstName}! 🎉`,
      message: !bonus.unlocked ? `Have a great day! ${LOCKED_TEXT}` : bonus.leftPoints === 0 ? `Have a great day! ${LIMIT_TEXT}`
        : 'Your birthday freeplay is on its way. It will be added to your game account today.',
      type: 'success',
      eventKey: `birthday-freeplay:${row.customer_phone}:${today.year}`,
      actionUrl: '/customer/birthday',
      metadata: { kind: 'birthday_freeplay', year: today.year },
    });
  }

  let total = 0;
  for (const [gameRoomId, created] of createdByRoom) {
    total += created;
    await notifySupervisors({
      gameRoomId,
      title: 'Birthday freeplay to give',
      message: `${created} ${created === 1 ? 'player has a' : 'players have a'} birthday today. Add their freeplay and mark it as given.`,
      eventKey: `birthday-freeplay-day:${todayIso}:${Date.now()}`,
      actionUrl: '/supervisor/birthday-freeplay',
      metadata: { kind: 'birthday_freeplay_day', date: todayIso, actionLabel: 'Open Birthday Freeplay' },
    });
  }
  return total;
}

// ID photos that nobody reviewed in time are deleted, and the player is asked to upload again.
async function expireUnreviewedIds() {
  const [rows] = await db.query(
    `SELECT id, customer_phone FROM birthday_verifications
     WHERE status = 'pending' AND submitted_at < DATE_SUB(NOW(), INTERVAL ? DAY)`,
    [UNREVIEWED_ID_DAYS],
  );
  for (const row of rows) {
    await db.query(
      `UPDATE birthday_verifications SET status = 'rejected', reject_reason = ?, image_data = NULL, reviewed_at = NOW(), reviewed_by = 'System'
       WHERE id = ? AND status = 'pending'`,
      ['Your ID was not reviewed in time and has been deleted. Please upload it again.', row.id],
    );
  }
}

async function runBirthdayJobs() {
  try {
    await createTodaysBirthdayRequests();
    await expireUnreviewedIds();
    await idChecks.runJobs();
  } catch (error) {
    console.error('birthday freeplay job failed:', error);
  }
}

function startBirthdayJobs() {
  runBirthdayJobs();
  // Every 10 minutes, so requests appear shortly after midnight Eastern.
  const timer = setInterval(runBirthdayJobs, 10 * 60 * 1000);
  timer.unref();
}

// ---------- Players ----------

// A player's birthday freeplay in one game room: each room checks the ID and gives its own.
async function playerStatus(phone, gameRoomId) {
  const [[birthday]] = await db.query(
    'SELECT date_of_birth, verified_at FROM customer_birthdays WHERE customer_phone = ? AND game_room_id = ?',
    [phone, gameRoomId],
  );
  if (birthday) {
    const dob = dateFromDb(birthday.date_of_birth);
    const today = easternToday();
    const [[grant]] = await db.query(
      'SELECT status, birthday_date, amount FROM birthday_freeplay_grants WHERE customer_phone = ? AND game_room_id = ? AND grant_year = ?',
      [phone, gameRoomId, today.year],
    );
    return {
      status: 'verified',
      dateOfBirth: toIsoDate(dob),
      verifiedAt: birthday.verified_at,
      nextBirthday: nextBirthday(dob, today),
      isBirthdayToday: compareDates(birthdayInYear(dob, today.year), today) === 0,
      thisYear: grant
        ? { status: grant.status, amount: grant.status === 'given' && grant.amount != null ? Number(grant.amount) : null }
        : null,
    };
  }

  const [[latest]] = await db.query(
    `SELECT status, date_of_birth, id_type, reject_reason, submitted_at FROM birthday_verifications
     WHERE customer_phone = ? AND game_room_id = ? ORDER BY id DESC LIMIT 1`,
    [phone, gameRoomId],
  );
  if (!latest) return { status: 'none' };
  return {
    status: latest.status === 'pending' ? 'pending' : 'rejected',
    dateOfBirth: dayOrNull(latest.date_of_birth),
    idType: latest.id_type,
    idTypeLabel: US_ID_TYPES[latest.id_type]?.label || latest.id_type,
    submittedAt: latest.submitted_at,
    rejectReason: latest.status === 'rejected' ? latest.reject_reason : null,
  };
}

// ---------- A decision, by a supervisor or by the ID check ----------

async function saveVerified(conn, row, actor) {
  const name = String(actor.name || actor.username || 'Supervisor').slice(0, 255);
  const [[member]] = await conn.query(`SELECT ${ID_MISSING_SQL('a')} AS held, ${featureOnSql('a.game_room_id', 'birthday_freeplay')} AS freeplay FROM applications a WHERE a.phone = ? AND a.game_room_id = ?`, [row.customer_phone, row.game_room_id]);
  await conn.query(
    `INSERT INTO customer_birthdays (customer_phone, date_of_birth, verified_by, verification_id, game_room_id)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE date_of_birth = VALUES(date_of_birth), verified_by = VALUES(verified_by),
       verification_id = VALUES(verification_id), verified_at = NOW()`,
    [row.customer_phone, row.date_of_birth, name, row.id, row.game_room_id],
  );
  await writeAuditLog(actor, 'birthday_id_approved', 'customer', row.customer_phone, { verificationId: row.id }, conn);
  await createNotification({
    connection: conn,
    gameRoomId: row.game_room_id,
    recipientRole: 'customer',
    recipientId: row.customer_phone,
    title: 'Birthday verified 🎂',
    message: `Your birthday is verified${Number(member?.held) ? ' and your free rewards are unlocked' : ''}.${Number(member?.freeplay ?? 1) ? ' Your freeplay will be added automatically on your birthday every year.' : ''}`,
    type: 'success',
    eventKey: `birthday-verified:${row.id}`,
    actionUrl: '/customer/birthday',
    metadata: { kind: 'birthday_verified' },
  });
}

async function tellRejected(conn, row, actor, reasonText, reason = 'id_check') {
  await writeAuditLog(actor, 'birthday_id_rejected', 'customer', row.customer_phone, { verificationId: row.id, reason }, conn);
  await createNotification({
    connection: conn,
    gameRoomId: row.game_room_id,
    recipientRole: 'customer',
    recipientId: row.customer_phone,
    title: "We couldn't verify your ID",
    message: reasonText === REJECT_REASONS.already_used ? `${reasonText} If this is not right, message us in the chat.` : `${reasonText} You can try again on the Birthday Rewards page.`,
    type: 'warning',
    eventKey: `birthday-rejected:${row.id}`,
    actionUrl: '/customer/birthday',
    metadata: { kind: 'birthday_rejected' },
  });
}

const idChecks = createIdChecks({
  judging: () => ({ validateDob, rejectReasons: REJECT_REASONS, today: toIsoDate(easternToday()) }),
  toIsoDate, playerStatus, saveVerified, tellRejected, 
  afterVerified: () => { createTodaysBirthdayRequests().catch((error) => console.error('birthday freeplay job failed:', error)); },
});
router.use('/me/id-check', idChecks.router);

router.get('/options', (req, res) => {
  res.json({
    success: true,
    idTypes: Object.entries(US_ID_TYPES).map(([value, type]) => ({ value, label: type.label, needsState: type.needsState })),
    states: [...US_STATES],
    rejectReasons: Object.entries(REJECT_REASONS).map(([value, text]) => ({ value, text })),
  });
});

// Asked on the home page, to show "Please verify your birthday again" or not.
router.get('/me/again', requireCustomerAuth, async (req, res) => {
  try {
    return res.json({ success: true, again: await mustVerifyAgain(req.customerPhone, requestRoomId(req)) });
  } catch (error) {
    console.error('look up birthday to verify again failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your birthday freeplay.' });
  }
});

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const [[account]] = await db.query('SELECT name FROM applications WHERE phone = ? AND game_room_id = ?', [req.customerPhone, gameRoomId]);
    return res.json({ success: true, name: account?.name || '', ...(await playerStatus(req.customerPhone, gameRoomId)), idCheck: await idChecks.describe(req.customerPhone, gameRoomId) });
  } catch (error) {
    console.error('load birthday status failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your birthday freeplay.' });
  }
});

// Once the ID check is on, it is the only way: photos are no longer taken here.
router.post('/me/verification', requireCustomerAuth,
  (req, res, next) => (idChecks.isOn()
    ? res.status(403).json({ success: false, code: 'USE_ID_CHECK', message: 'We now check IDs with Didit. Open Birthday Rewards again and tap Verify my birthday.' })
    : next()),
  express.raw({ type: () => true, limit: MAX_ID_BYTES }),
  async (req, res) => {
    try {
      const phone = req.customerPhone;
      const locked = loadRefusal(await bonusStatus(db, phone, requestRoomId(req)));
      if (locked) return res.status(403).json({ success: false, ...locked });
      const { dob, error: dobError } = validateDob(req.query.dob);
      if (dobError) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: dobError });

      const idType = String(req.query.idType || '');
      const idInfo = US_ID_TYPES[idType];
      if (!idInfo) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose a United States ID type.' });
      const idState = idInfo.needsState ? String(req.query.idState || '').toUpperCase() : null;
      if (idInfo.needsState && !US_STATES.has(idState)) {
        return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose the US state that issued your ID.' });
      }

      const type = String(req.header('content-type') || '').toLowerCase().split(';')[0];
      if (!ID_FILE_TYPES.has(type)) {
        return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Upload a JPG, PNG, WebP or PDF file.' });
      }
      const fileError = validateFile(type, req.body);
      if (fileError) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: fileError });

      const gameRoomId = requestRoomId(req);
      const [[account]] = await db.query('SELECT name, status FROM applications WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
      if (!account) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Account not found.' });
      if (account.status !== 'approved') {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Your account must be approved first.' });
      }

      const [[verified]] = await db.query(
        'SELECT 1 AS yes FROM customer_birthdays WHERE customer_phone = ? AND game_room_id = ?',
        [phone, gameRoomId],
      );
      if (verified) return res.status(409).json({ success: false, code: 'ALREADY_VERIFIED', message: 'Your birthday is already verified.' });
      const [[pending]] = await db.query(
        "SELECT 1 AS yes FROM birthday_verifications WHERE customer_phone = ? AND game_room_id = ? AND status = 'pending'",
        [phone, gameRoomId],
      );
      if (pending) return res.status(409).json({ success: false, code: 'ALREADY_PENDING', message: 'Your ID is already being checked.' });

      await db.query(
        `INSERT INTO birthday_verifications (customer_phone, date_of_birth, id_type, id_state, image_type, image_data, game_room_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [phone, toIsoDate(dob), idType, idState, type, req.body, gameRoomId],
      );
      await notifySupervisors({
        gameRoomId,
        title: 'New ID to verify',
        message: `${account.name} uploaded an ID for Birthday Freeplay.`,
        eventKey: `birthday-id:${phone}:${Date.now()}`,
        actionUrl: '/supervisor/id-verifications',
        metadata: { kind: 'birthday_id', phone, actionLabel: 'Open ID Verifications' },
      });
      return res.status(201).json({ success: true, ...(await playerStatus(phone, gameRoomId)) });
    } catch (error) {
      console.error('submit birthday verification failed:', error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to upload your ID.' });
    }
  },
);

// ---------- Supervisors ----------

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function supervisorName(req) {
  return String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
}

router.get('/verifications', requireStaffViewAuth, async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const [rows] = await db.query(
      `SELECT v.id, v.customer_phone, v.date_of_birth, v.id_type, v.id_state, v.image_type, v.status, v.reject_reason,
              v.submitted_at, v.reviewed_at, v.reviewed_by, v.image_data IS NOT NULL AS has_image, v.checked_with, v.id_name, v.check_note,
              a.name, a.player_id, ${shownTierSql('u')} AS tier
       FROM birthday_verifications v
       JOIN applications a ON a.phone = v.customer_phone AND a.game_room_id = v.game_room_id
       LEFT JOIN customer_usage u ON u.phone = v.customer_phone AND u.game_room_id = v.game_room_id
       WHERE v.game_room_id = ? AND v.status = ?
       ORDER BY ${status === 'pending' ? 'v.submitted_at ASC' : 'v.reviewed_at DESC'}
       LIMIT 200`,
      [requestRoomId(req), status],
    );
    return res.json({
      success: true,
      verifications: rows.map((row) => ({
        id: Number(row.id),
        phone: row.customer_phone,
        name: row.name,
        playerId: row.player_id == null ? null : String(row.player_id),
        tier: row.tier,
        dateOfBirth: dayOrNull(row.date_of_birth),
        checkedWith: row.checked_with,
        // What is on the ID is only for who checks IDs.
        ...(req.user.role === 'supervisor' || req.staffAccess?.includes('check_ids') ? { idName: row.id_name, checkNote: row.check_note } : {}),
        idType: row.id_type,
        idTypeLabel: US_ID_TYPES[row.id_type]?.label || row.id_type,
        idState: row.id_state,
        imageType: row.image_type,
        hasImage: Boolean(Number(row.has_image)),
        status: row.status,
        rejectReason: row.reject_reason,
        submittedAt: row.submitted_at,
        reviewedAt: row.reviewed_at,
        reviewedBy: row.reviewed_by,
      })),
    });
  } catch (error) {
    console.error('load birthday verifications failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load ID verifications.' });
  }
});

router.get('/verifications/:id/image', requireSupervisorAuth, async (req, res) => {
  try {
    const id = positiveId(req.params.id);
    const [[row]] = await db.query(
      "SELECT image_type, image_data FROM birthday_verifications WHERE id = ? AND game_room_id = ? AND status = 'pending' AND image_data IS NOT NULL",
      [id, requestRoomId(req)],
    );
    if (!row) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This ID photo is no longer available.' });
    res.set({ 'Content-Type': row.image_type, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
    return res.send(row.image_data);
  } catch (error) {
    console.error('load birthday id image failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the ID photo.' });
  }
});

async function loadPendingVerification(conn, id, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT v.id, v.customer_phone, v.date_of_birth, v.game_room_id, a.name FROM birthday_verifications v
     JOIN applications a ON a.phone = v.customer_phone AND a.game_room_id = v.game_room_id
     WHERE v.id = ? AND v.game_room_id = ? AND v.status = 'pending' FOR UPDATE`,
    [id, gameRoomId],
  );
  return row || null;
}

router.post('/verifications/:id/approve', requireSupervisorAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const id = positiveId(req.params.id);
  const { usId, nameMatches, dobMatches } = req.body || {};
  if (!id) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid verification.' });
  if (usId !== true || nameMatches !== true || dobMatches !== true) {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Confirm it is a valid US government ID and that the name and date of birth match before approving.',
    });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const row = await loadPendingVerification(conn, id, requestRoomId(req));
    if (!row) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'ALREADY_REVIEWED', message: 'This ID has already been reviewed.' });
    }
    // The ID photo is deleted as soon as it has been checked.
    await conn.query(
      "UPDATE birthday_verifications SET status = 'approved', image_data = NULL, reviewed_at = NOW(), reviewed_by = ? WHERE id = ?",
      [supervisorName(req), id],
    );
    await saveVerified(conn, row, req.user);
    await conn.commit();
    runBirthdayJobs();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('approve birthday verification failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to approve this ID.' });
  } finally {
    conn.release();
  }
});

router.post('/verifications/:id/reject', requireSupervisorAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const id = positiveId(req.params.id);
  const reasonText = REJECT_REASONS[req.body?.reason];
  if (!id || !reasonText) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose a reason for rejecting.' });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const row = await loadPendingVerification(conn, id, requestRoomId(req));
    if (!row) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'ALREADY_REVIEWED', message: 'This ID has already been reviewed.' });
    }
    const name = supervisorName(req);
    await conn.query(
      "UPDATE birthday_verifications SET status = 'rejected', reject_reason = ?, image_data = NULL, reviewed_at = NOW(), reviewed_by = ? WHERE id = ?",
      [reasonText, name, id],
    );
    await tellRejected(conn, row, req.user, reasonText, req.body.reason);
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('reject birthday verification failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to reject this ID.' });
  } finally {
    conn.release();
  }
});

router.get('/freeplay', requireStaffViewAuth, async (req, res) => {
  try {
    await createTodaysBirthdayRequests();
    const given = req.query.tab === 'given';
    const [rows] = await db.query(
      `SELECT g.id, g.customer_phone, g.grant_year, g.birthday_date, g.status, g.amount, g.given_at, g.given_by, g.tier_at_given,
              a.name, a.player_id, b.date_of_birth, ${shownTierSql('u')} AS tier
       FROM birthday_freeplay_grants g
       JOIN applications a ON a.phone = g.customer_phone AND a.game_room_id = g.game_room_id
       LEFT JOIN customer_birthdays b ON b.customer_phone = g.customer_phone AND b.game_room_id = g.game_room_id
       LEFT JOIN customer_usage u ON u.phone = g.customer_phone AND u.game_room_id = g.game_room_id
       WHERE g.game_room_id = ? AND g.status = ?
       ORDER BY ${given ? 'g.given_at DESC' : 'g.birthday_date ASC, a.name ASC'}
       LIMIT 300`,
      [requestRoomId(req), given ? 'given' : 'pending'],
    );
    const today = easternToday();
    // Whether each player may get it now, and how much of a Bronze player's $25 is left.
    const bonuses = new Map();
    if (!given) for (const row of rows) bonuses.set(row.customer_phone, await bonusStatus(db, row.customer_phone, requestRoomId(req)));
    return res.json({
      success: true,
      today: toIsoDate(today),
      grants: rows.map((row) => {
        const dob = dateFromDb(row.date_of_birth);
        const birthday = dateFromDb(row.birthday_date);
        return {
          id: Number(row.id),
          phone: row.customer_phone,
          name: row.name,
          playerId: row.player_id == null ? null : String(row.player_id),
          tier: row.tier,
          bonus: bonuses.get(row.customer_phone) || null,
          year: row.grant_year,
          birthdayDate: toIsoDate(birthday),
          turning: dob ? row.grant_year - dob.year : null,
          isToday: compareDates(birthday, today) === 0,
          status: row.status,
          amount: row.amount == null ? null : Number(row.amount),
          givenTier: row.tier_at_given || null,
          givenAt: row.given_at,
          givenBy: row.given_by,
        };
      }),
    });
  } catch (error) {
    console.error('load birthday freeplay failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load birthday freeplay.' });
  }
});

router.post('/freeplay/:id/give', requireSupervisorAuth, express.json({ limit: '1kb' }), async (req, res) => {
  try {
    const id = positiveId(req.params.id);
    const amount = Number(req.body?.amount);
    if (!id) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid request.' });
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000 || Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter the freeplay amount you added (for example 10 or 10.50).' });
    }
    // Marking it given saves the amount and the player's tier at that moment, tells the
    // player how much was added, and records it in the audit log, all together or not at all.
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[grant]] = await conn.query(
        `SELECT g.customer_phone, g.grant_year, g.status, a.name, ${shownTierSql('u')} AS tier
         FROM birthday_freeplay_grants g
         JOIN applications a ON a.phone = g.customer_phone AND a.game_room_id = g.game_room_id
         LEFT JOIN customer_usage u ON u.phone = g.customer_phone AND u.game_room_id = g.game_room_id
         WHERE g.id = ? AND g.game_room_id = ? FOR UPDATE`,
        [id, requestRoomId(req)],
      );
      if (!grant) {
        await conn.rollback();
        return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Request not found.' });
      }
      if (grant.status !== 'pending') {
        await conn.rollback();
        return res.status(409).json({ success: false, code: 'ALREADY_GIVEN', message: 'This freeplay has already been marked as given.' });
      }
      const bonus = await bonusStatus(conn, grant.customer_phone, requestRoomId(req));
      const problem = staffRefusal(bonus, grant.name) || (bonus.left !== null && amount > bonus.left
        ? { code: 'BONUS_LIMIT', message: `${grant.name} is Bronze and can get ${dollars(bonus.left)} more${bonus.resetsOn ? ` until ${dayText(bonus.resetsOn)}` : ''}.` } : null);
      if (problem) {
        await conn.rollback();
        return res.status(409).json({ success: false, ...problem });
      }
      await conn.query(
        "UPDATE birthday_freeplay_grants SET status = 'given', amount = ?, tier_at_given = ?, given_at = NOW(), given_by = ? WHERE id = ?",
        [amount, grant.tier, supervisorName(req), id],
      );
      const money = amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
      await createNotification({
        connection: conn,
        gameRoomId: requestRoomId(req),
        recipientRole: 'customer',
        recipientId: grant.customer_phone,
        title: `🎁 ${money} birthday freeplay added`,
        message: `Your ${money} birthday freeplay has been added to your game account. Enjoy your game!`,
        type: 'success',
        eventKey: `birthday-freeplay-given:${grant.customer_phone}:${grant.grant_year}`,
        actionUrl: '/customer/birthday',
        metadata: { kind: 'birthday_freeplay_given', year: grant.grant_year, amount },
      });
      await writeAuditLog(req.user, 'birthday_freeplay_given', 'customer', grant.customer_phone, {
        player: grant.name, year: grant.grant_year, tier: grant.tier, amount,
      }, conn);
      await conn.commit();
      return res.json({ success: true, amount, tier: grant.tier });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('give birthday freeplay failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update this request.' });
  }
});

router.get('/birthdays', requireStaffViewAuth, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT b.customer_phone, b.date_of_birth, b.verified_at, b.verified_by, b.updated_at, b.updated_by, a.name, a.player_id,
              ${shownTierSql('u')} AS tier
       FROM customer_birthdays b JOIN applications a ON a.phone = b.customer_phone AND a.game_room_id = b.game_room_id
       LEFT JOIN customer_usage u ON u.phone = b.customer_phone AND u.game_room_id = b.game_room_id
       WHERE a.game_room_id = ?
       ORDER BY MONTH(b.date_of_birth), DAY(b.date_of_birth), a.name`,
      [requestRoomId(req)],
    );
    const today = easternToday();
    return res.json({
      success: true,
      birthdays: rows.map((row) => {
        const dob = dateFromDb(row.date_of_birth);
        return {
          phone: row.customer_phone,
          name: row.name,
          playerId: row.player_id == null ? null : String(row.player_id),
          tier: row.tier,
          dateOfBirth: toIsoDate(dob),
          nextBirthday: nextBirthday(dob, today),
          verifiedAt: row.verified_at,
          verifiedBy: row.verified_by,
          updatedAt: row.updated_at,
          updatedBy: row.updated_by,
        };
      }),
    });
  } catch (error) {
    console.error('load verified birthdays failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load verified birthdays.' });
  }
});

// Only supervisors can change a verified birth date.
router.put('/birthdays/:phone', requireSupervisorAuth, express.json({ limit: '1kb' }), async (req, res) => {
  try {
    const phone = String(req.params.phone || '');
    const { dob, error } = validateDob(req.body?.dateOfBirth);
    if (error) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: error });
    const gameRoomId = requestRoomId(req);
    const [[current]] = await db.query(
      'SELECT date_of_birth FROM customer_birthdays WHERE customer_phone = ? AND game_room_id = ?',
      [phone, gameRoomId],
    );
    if (!current) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This player has no verified birthday.' });
    await db.query(
      'UPDATE customer_birthdays SET date_of_birth = ?, updated_at = NOW(), updated_by = ? WHERE customer_phone = ? AND game_room_id = ?',
      [toIsoDate(dob), supervisorName(req), phone, gameRoomId],
    );
    await writeAuditLog(req.user, 'birthday_date_changed', 'customer', phone, {
      from: toIsoDate(dateFromDb(current.date_of_birth)),
      to: toIsoDate(dob),
    });
    runBirthdayJobs();
    return res.json({ success: true });
  } catch (error) {
    console.error('change birthday failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the birth date.' });
  }
});

router.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, code: 'TOO_LARGE', message: 'The file must be 10 MB or smaller.' });
  }
  return next(error);
});

module.exports = {
  router,
  startBirthdayJobs,
  createTodaysBirthdayRequests,
  birthdayInYear,
  nextBirthday,
  validateDob,
  easternToday,
  diditWebhook: diditWebhook(idChecks.settle),
};
