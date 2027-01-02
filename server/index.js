const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const db = require('./db');
const { migrateDatabase } = require('./database/migrate');
const { startOtpVerification, checkOtpVerification, sendReviewDecisionSms } = require('./services/twilioService');
const { signCustomerToken, signSupervisorToken, signBasicUserToken, requireCustomerAuth, requireSupervisorAuth, requireBasicUserAuth, requireApproverAuth, requireStaffViewAuth, requireAuth } = require('./auth');
const { importTransactions } = require('./transactionService');
const { writeAuditLog } = require('./auditLog');
const { easternDateString, easternIso } = require('./easternTime');
const { COMPLETED_DEPOSIT_SQL, SHOWN_TRANSACTIONS_SQL, TYPES: TRANSACTION_TYPES, depositDays, transactionWhere } = require('./transactionFilters');
const { FROZEN_MESSAGE, requestRoomId, isPlayerInRoom, listMemberships, findRoomByCode, toRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { accountOf, accountsOf, keepClock } = require('./disableRule');
const disabledAccounts = require('./disabledAccounts');
const { BANNED_LOGIN, BANNED_SIGNUP, isBanned } = require('./bans');

// P3M times are stored as Eastern wall-clock time: send them with the Eastern offset.
function withEasternTimes(rows, ...fields) {
  return rows.map((row) => {
    const copy = { ...row };
    for (const field of fields) if (field in copy) copy[field] = easternIso(copy[field]);
    return copy;
  });
}
const {
  listNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
  createTierChangeNotification,
  notifyMissionChange,
} = require('./notificationService');
const {
  recordCustomerLogin,
  refreshCustomerMissionAwards,
  getMissionProgress,
} = require('./missionService');
const { TIER_RANK, getTierThresholds, validateThresholds } = require('./tierService');
const {
  MAX_PROFILE_IMAGE_BYTES,
  storeProfileImage,
  removeProfileImage,
  openProfileImage,
} = require('./services/profileImageStorage');
const { getSupervisorProfile, setSupervisorProfileImage } = require('./services/supervisorProfileService');
const { router: supportChatRouter, startChatRetention, playVideo } = require('./supportChat');
const { startChatStrikes } = require('./chatStrikes');
const supervisorStrikes = require('./supervisorStrikes');
const { memberApprovals } = require('./memberApprovals');
const { router: gameLoungeRouter, startPhotoCleaning } = require('./gameLounge');
const { router: birthdayRouter, startBirthdayJobs, diditWebhook } = require('./birthdayFreeplay');
const { router: gameCreditRouter, getPointsSummary } = require('./gameCredit');
const { homeScreenDevices, rememberHomeScreen } = require('./homeScreen');
const roomOwner = require('./roomOwner');
const { getHomeSummary } = require('./customerSummary');
const referrals = require('./referrals');
const promos = require('./promos');
const championship = require('./championship');
const dailySpin = require('./dailySpin');
const miniGames = require('./miniGames');
const pushNotifications = require('./pushNotifications');
const passkeys = require('./passkeys');
const { rewardMissions } = require('./commentRewards');
const { router: cashbackRouter } = require('./cashback');
const { CASHBACK_POINTS_SQL } = require('./cashbackService');
const { startTierDayJobs, recountPlayers, getPeriodLengths, lengthAt, getPeriodDays, validPeriodDays, setPeriodDays, MIN_DAYS, MAX_DAYS } = require('./tierPeriod');
const { router: homeBannersRouter } = require('./homeBanners');
const { router: gameOrderRouter } = require('./gameOrder');
const { router: roomLogoRouter, withLogos } = require('./roomLogo');
const { router: communityFeedRouter, startFeedCleanup } = require('./communityFeed');
const { clearDoneTasks } = require('./doneTasks');
const { router: roomFeaturesRouter, requireFeature, isFeatureOn, lockPlayerChat } = require('./roomFeatures');
const { router: payfeSyncRouter, startPayfeSync } = require('./payfeSync');
const { router: tierWelcomeRouter, shownTierSql, overrideAppliesSql, freeTierNow, seenTier, giveFreeDays, customerWelcomeStatus, plannedMonth, startWelcomeMonthJobs } = require('./tierWelcome');
const {
  createSignupSession,
  dropSignup,
  verifySignupOtp,
  checkSignupKey,
  renewSignup,
  normalizePhone,
  isValidUsPhone,
  getApplication,
  listApplications,
  updateApplication,
  decideApplication,
  pickLoginRoom,
  playsInFrozenRoom,
  leftEveryRoom,
  joinGameRoom,
  loginCustomer,
  updateCustomerPassword,
} = require('./signupService');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const { existsText } = require('./oneRoom');
const passwordReset = require('./passwordReset');
const signupProblems = require('./signupProblems');
const internetNumbers = require('./internetNumbers');
const monthlyBoard = require('./monthlyBoard');
const { diamondShowFor, markDiamondSeen, showAgain } = require('./diamondShow');
const phoneChange = require('./phoneChange');

const app = express();
const PORT = process.env.PORT || 5000;
const profileImageBodyParser = express.raw({ type: '*/*', limit: MAX_PROFILE_IMAGE_BYTES });

// Browsers may remember for a day that the website can call this API, instead of asking before every request.
app.use(cors({ maxAge: 86400 }));
const roomChanges = require('./roomChanges');
app.use(roomChanges.watchChanges);
app.use('/api/updates', roomChanges.router);
app.use('/api/crash-reports', require('./crashReports').router);
app.use('/api/features', roomFeaturesRouter);
app.use('/api/staff', require('./staff').router);
app.use('/api/customer/phone-change', phoneChange.playerRouter);
app.use('/api/phone-changes', phoneChange.staffRouter);
app.use('/api/payfe-sync', payfeSyncRouter);
app.get('/api/support-video/:token', playVideo);
app.use('/api/support', requireFeature('support_chat'), lockPlayerChat, supportChatRouter);
app.use('/api/supervisor-strikes', supervisorStrikes.router);
app.use('/api/lounge/games/group-chat', requireFeature('group_chat'));
// Reports, blocks and nicknames are shared by the lounge and the group chat.
app.use('/api/lounge', (req, res, next) => (/^\/games\/group-chat(\/|$)/.test(req.path) ? next() : (/^\/games\//.test(req.path) ? requireFeature('game_lounge') : requireFeature('game_lounge', 'group_chat'))(req, res, next)), gameLoungeRouter);
// Didit's results; before express.json, because the signature covers the exact bytes.
app.post('/api/didit/webhook', diditWebhook);
// The ID check stays open in every game room: new players need it for anything free (bonusRules.js).
const birthdayFeature = requireFeature('birthday_freeplay');
app.use('/api/birthday', (req, res, next) => (/^\/(me|options|verifications)(\/|$)/.test(req.path) ? next() : birthdayFeature(req, res, next)), birthdayRouter);
app.use('/api/game-credit', requireFeature('game_credit'), gameCreditRouter);
app.use('/api/signup-problems', signupProblems.router);
app.use('/api/internet-numbers', internetNumbers.router);
app.use('/api/game-accounts', requireFeature('game_accounts'), require('./gameAccounts').router);
app.use('/api/supervisor/tier-welcome', requireFeature('welcome_month'), tierWelcomeRouter);
// The code lookup is public and checks the code's own room, so it sits before the room's switch.
app.get('/api/referrals/code/:code', referrals.lookUpCode);
app.use('/api/referrals', requireFeature('referrals'), referrals.router);
app.use('/api/promos', requireFeature('promos'), promos.router);
app.use('/api/championship', requireFeature('promos'), championship.router);
app.use('/api/bonus', require('./bonusRules').router);
app.use('/api/promo-picture', require('./promoPicture').router);
app.use('/api/push', pushNotifications.router);
app.use('/api/leaderboard', requireFeature('leaderboard'), require('./leaderboard').router);
app.use('/api/spin', requireFeature('daily_spin'), dailySpin.router);
app.use('/api/mini-games', requireFeature('free_games'), miniGames.router);
app.use('/api/cashback', requireFeature('cashback'), cashbackRouter);
app.use('/api/banners', homeBannersRouter);
app.use('/api/games', gameOrderRouter);
app.use('/api/room-logo', roomLogoRouter);
app.use('/api/feed', requireFeature('community_feed'), communityFeedRouter);
// P3M files can be far bigger than the usual 100 KB limit. Only signed-in supervisors may send one.
app.use('/api/uploads/transactions', requireSupervisorAuth, express.text({ type: ['text/csv', 'application/csv'], limit: '10mb' }));
// Before express.json: its form carries a picture, so it has a larger limit of its own.
app.use('/api/gameroom-requests', require('./gameroomRequests').publicRouter);
app.use(express.json());
app.use(express.text({ type: ['text/csv', 'application/csv'] }));

function isSupervisorUser(req) {
  const role = String(req.header('x-user-role') || '').trim().toLowerCase();
  return role === 'supervisor' || role === 'payfe supervisor user' || req.user?.role === 'supervisor';
}

// Staff routes that name a player in the URL: the player must belong to the staff member's
// game room. Another room's player gets the same answer as a phone that does not exist.
async function requirePlayerInRoom(req, res, next) {
  if (!['supervisor', 'basic'].includes(req.user?.role)) return next();
  try {
    if (await isPlayerInRoom(normalizePhone(req.params.phone), requestRoomId(req))) return next();
    return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer profile not found.' });
  } catch (error) {
    console.error('game room check failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load customer profile.' });
  }
}

function requireSupervisor(req, res, next) {
  if (!isSupervisorUser(req)) {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN',
      message: 'Only PayFe Supervisor Users may perform review actions.',
    });
  }

  return next();
}

function formatDailyMission(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    missionType: row.mission_type,
    target: Number(row.target),
    reward: `${Number(row.reward_points)} points`,
    status: row.status,
    icon: row.icon,
    tone: row.tone,
    progress: 0,
  };
}

function validateDailyMissionPayload(payload = {}) {
  const title = String(payload.title || '').trim();
  const missionType = String(payload.missionType || '');
  const target = Number(payload.target);
  const rewardValue = payload.rewardPoints ?? payload.reward;
  const rewardPoints = Number(String(rewardValue ?? '').replace(/\s*points?$/i, '').trim());
  const status = String(payload.status || 'Active');

  if (!title || title.length > 255) {
    return { error: 'Mission name is required and must be 255 characters or fewer.' };
  }
  if (!['Transaction Count', 'Login Streak'].includes(missionType)) {
    return { error: 'Select a valid mission type.' };
  }
  if (!Number.isSafeInteger(target) || target < 1 || target > 2147483647) {
    return { error: 'Requirement must be a positive whole number.' };
  }
  if (rewardValue == null || String(rewardValue).trim() === '') {
    return { error: 'Reward points are required.' };
  }
  if (!Number.isSafeInteger(rewardPoints) || rewardPoints < 0 || rewardPoints > 2147483647) {
    return { error: 'Reward points must be a non-negative whole number.' };
  }
  if (!['Active', 'Inactive'].includes(status)) {
    return { error: 'Select a valid mission status.' };
  }

  return {
    value: {
      title,
      missionType,
      target,
      rewardPoints,
      status,
      description: missionType === 'Login Streak'
        ? `Log in for ${target} consecutive days`
        : `Complete ${target} transactions`,
    },
  };
}

const MISSION_REQUIREMENT_LOCKED_MESSAGE = 'A mission\'s type and requirement can\'t be changed after it is created. Create a new mission and turn this one off instead.';

async function changeMission(actor, operation) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await operation(conn);
    if (result?.change) await notifyMissionChange(conn, actor, result.mission, result.change);
    await conn.commit();
    return result?.mission || null;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function loginSupervisor(identifier, password) {
  const normalizedIdentifier = String(identifier || '').trim();

  if (!normalizedIdentifier || !password) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  const [rows] = await db.query(
    `SELECT id, full_name AS name, username, email, password_hash, role, game_room_id, is_platform_owner,
            (SELECT room.is_active FROM game_rooms room WHERE room.id = game_room_id) AS room_active
     FROM supervisors
     WHERE is_active = 1 AND (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?))
     LIMIT 1`,
    [normalizedIdentifier, normalizedIdentifier]
  );

  if (!rows[0]) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  const passwordMatches = await bcrypt.compare(String(password), rows[0].password_hash);

  if (!passwordMatches) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  if (rows[0].room_active === 0 && !Number(rows[0].is_platform_owner)) return { success: false, code: 'ROOM_FROZEN' };

  return {
    success: true,
    user: {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      username: rows[0].username,
      role: rows[0].role || 'supervisor',
      gameRoomId: rows[0].game_room_id,
    },
  };
}

async function loginBasicUser(identifier, password) {
  const normalizedIdentifier = String(identifier || '').trim();

  if (!normalizedIdentifier || !password) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  const [rows] = await db.query(
    `SELECT id, full_name AS name, username, email, password_hash, role, game_room_id,
            (SELECT room.is_active FROM game_rooms room WHERE room.id = game_room_id) AS room_active
     FROM basic_users
     WHERE is_active = 1 AND (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?))
     LIMIT 1`,
    [normalizedIdentifier, normalizedIdentifier]
  );

  if (!rows[0]) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  const passwordMatches = await bcrypt.compare(String(password), rows[0].password_hash);

  if (!passwordMatches) {
    return { success: false, code: 'INVALID_CREDENTIALS' };
  }

  if (rows[0].room_active === 0) return { success: false, code: 'ROOM_FROZEN' };

  return {
    success: true,
    user: {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      username: rows[0].username,
      role: rows[0].role || 'basic',
      gameRoomId: rows[0].game_room_id,
    },
  };
}

app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: 'Database connection failed', error: error.message });
  }
});

const MAX_SIGNUP_TEXTS = 4;
// Texts a phone number can get in half an hour by signing up, new codes included.
const signupTexts = passwordReset.createLimiter(MAX_SIGNUP_TEXTS);

const tooManyTexts = (res, retryAfterSeconds) => res.status(429).json({
  success: false,
  code: 'TOO_MANY_TRIES',
  retryAfterSeconds,
  message: `We have already texted this number several codes. Please try again in ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minutes.`,
});

app.post('/api/signup/request', async (req, res) => {
  try {
    const payload = req.body || {};

    if (payload.phone && !isValidUsPhone(payload.phone)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PHONE',
        message: 'Enter a valid US phone number.',
      });
    }

    const phone = normalizePhone(payload.phone);
    const playerId = payload.playerId == null ? '' : String(payload.playerId).trim();

    if (!payload.name || !phone || !payload.email) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Name, phone and email are required.' });
    }

    if (!/^[A-Za-z][A-Za-z '.-]*$/.test(String(payload.name).trim())) {
      return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Name must contain letters only.' });
    }

    if (playerId && !/^\d+$/.test(playerId)) {
      return res.status(400).json({ success: false, code: 'INVALID_PLAYER_ID', message: 'Player ID must be numeric.' });
    }

    const created = await createSignupSession({
      name: payload.name,
      phone,
      email: payload.email,
      password: payload.password,
      playerMobileId: payload.playerMobileId,
      requestAccount: payload.requestAccount === true,
      playerId: playerId || null,
      facebook: payload.facebook || '',
      instagram: payload.instagram || '',
      telegram: payload.telegram || '',
      roomCode: payload.roomCode,
      referralCode: payload.referralCode,
    }, { takeText: signupTexts.take });

    if (!created.success) {
      if (REFUSED[created.code]) signupProblems.noteRefused(payload, REFUSED[created.code]);
      if (created.code === 'TOO_MANY_TRIES') return tooManyTexts(res, created.retryAfterSeconds);
      const statusCode = ['PHONE_EXISTS', 'ACCOUNT_EXISTS', 'NUMBER_CHANGED'].includes(created.code) ? 409 : created.code === 'PHONE_BANNED' ? 403 : created.code === 'SIGNUP_LOCKED' ? 423 : 400;
      const message = created.code === 'INVALID_PASSWORD'
        ? 'Password must be at least 8 characters.'
        : created.code === 'INVALID_GAME_ROOM'
          ? 'We could not find that game room ID. Check the number with your game room.'
        : created.code === 'INVALID_REFERRAL_CODE'
          ? 'That referral code does not work for this game room. Check it, or leave it empty.'
        : created.code === 'PHONE_BANNED'
          ? BANNED_SIGNUP
        : created.code === 'NUMBER_CHANGED'
          ? 'This number was changed to a new one a short time ago. Log in with the new number.'
        : created.code === 'PHONE_EXISTS'
          ? 'This phone number is already registered.'
        : created.code === 'ACCOUNT_EXISTS'
          ? existsText(created.gameRoom.name)
          : created.code === 'SIGNUP_LOCKED'
            ? 'Signup is temporarily locked after too many incorrect OTP attempts.'
          : 'Unable to create signup request.';
      return res.status(statusCode).json({ ...created, message });
    }

    // Before the text: an internet number gets neither a code nor an account.
    const number = normalizePhone(phone);
    if (await internetNumbers.isInternetNumber(number)) {
      await dropSignup(number);
      signupProblems.noteRefused(payload, 'internet_number');
      return res.status(400).json({ success: false, code: 'INTERNET_NUMBER', message: internetNumbers.REFUSED_TEXT });
    }

    const verificationResult = await startOtpVerification(phone).catch((error) => {
      signupProblems.noteRefused(payload, 'text_failed');
      throw error;
    });

    return res.status(200).json({
      success: true,
      message: 'OTP sent to phone number.',
      phone,
      sms: verificationResult,
      expiresInMinutes: created.expiresInMinutes,
      sessionId: created.sessionId,
      signupKey: created.signupKey,
      gameRoom: created.gameRoom,
    });
  } catch (error) {
    if (error.code === 'INVALID_PHONE') {
      return res.status(400).json({ success: false, code: 'INVALID_PHONE', message: error.message });
    }

    if (Number(error.code) === 60203) return tooManyTexts(res, 10 * 60);

    console.error('signup request failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to create signup request.', error: error.message });
  }
});

// The answer when a code cannot be checked or sent for this sign-up.
function signupStopped(res, { code, retryAfterSeconds }) {
  if (code === 'LOCKED') {
    return res.status(423).json({ success: false, code, locked: true, retryAfterSeconds, message: 'Signup is temporarily locked after too many incorrect OTP attempts.' });
  }
  return res.status(410).json({ success: false, code: 'SIGNUP_OVER', message: 'This sign-up is no longer open. Please fill in the form again and we will text you a new code.' });
}

// Why a sign-up was turned away, for the supervisors' Sign Up Problems page. Mistakes in the form
// are left out: the person sees them at once. A locked sign-up is on the page anyway.
const REFUSED = { PHONE_EXISTS: 'has_account', ACCOUNT_EXISTS: 'has_account_elsewhere', TOO_MANY_TRIES: 'too_many_texts' };

// Another code for the sign-up on this device. The first one works for 10 minutes only.
app.post('/api/signup/resend', async (req, res) => {
  try {
    const { phone, signupKey } = req.body || {};
    const open = await checkSignupKey(phone, signupKey);
    if (!open.ok) return signupStopped(res, open);
    const text = signupTexts.take(open.phone);
    if (!text.ok) return tooManyTexts(res, text.retryAfterSeconds);
    await startOtpVerification(open.phone);
    await renewSignup(open.phone);
    return res.json({ success: true, message: 'We have texted you a new code.' });
  } catch (error) {
    if (Number(error.code) === 60203) return tooManyTexts(res, 10 * 60);
    console.error('signup resend failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'We could not send a code right now. Please try again in a minute.' });
  }
});

app.post('/api/signup/verify', async (req, res) => {
  try {
    const { phone, otpCode } = req.body || {};
    const signupKey = String(req.body?.signupKey || '');
    const open = await checkSignupKey(phone, signupKey);
    if (!open.ok) return signupStopped(res, open);

    let verificationResult;
    try {
      verificationResult = await checkOtpVerification(phone, otpCode);
    } catch (error) {
      // Twilio has no code waiting for this number: too old, or already used. Not a wrong guess.
      if (Number(error.status) !== 404) throw error;
      return res.status(400).json({ success: false, code: 'OTP_EXPIRED', message: 'This code has expired. Tap "Send a new code".' });
    }

    if (!verificationResult.ok) {
      const failedAttempt = await verifySignupOtp(phone, otpCode, false, signupKey);
      if (failedAttempt.locked) {
        return res.status(423).json(failedAttempt);
      }

      return res.status(400).json({
        success: false,
        code: 'OTP_INVALID',
        message: 'This code is wrong. Check the text message, or ask for a new code.',
      });
    }

    const result = await verifySignupOtp(phone, otpCode, true, signupKey);

    if (!result.success) return signupStopped(res, result);
    signupProblems.solved(phone);

    return res.status(200).json({
      success: true,
      message: 'OTP verified. Application is now pending review.',
      status: 'pending_review',
      phone: normalizePhone(phone),
      application: result.application,
    });
  } catch (error) {
    console.error('signup verification failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to verify OTP.', error: error.message });
  }
});

// What a player gets once we know it is them, by password or by passkey: { status, body }.
async function openCustomerSession(phone) {
  if (await isBanned(phone)) return { status: 403, body: { success: false, code: 'PHONE_BANNED', message: BANNED_LOGIN } };
  // One login, possibly several game rooms: open the room they used last.
  const choice = await pickLoginRoom(phone);
  if (!choice.gameRoomId) {
    if (await playsInFrozenRoom(phone)) return { status: 403, body: { success: false, code: 'ROOM_FROZEN', message: FROZEN_MESSAGE } };
    if (await leftEveryRoom(phone)) return { status: 403, body: { success: false, code: 'NO_GAME_ROOM', message: 'You have no game room right now. To play again, sign up with a game room ID.' } };
    return { status: 401, body: { success: false, code: 'INVALID_CREDENTIALS', message: 'Phone number or password is incorrect.' } };
  }
  // A disabled account earns nothing by signing in.
  if (!(await accountOf(phone, choice.gameRoomId)).disabled) await recordCustomerLogin(phone, choice.gameRoomId);
  await rememberCustomerRoom(phone, choice.gameRoomId);
  signupProblems.solved(phone);
  const application = await getApplication(phone, choice.gameRoomId);
  return {
    status: 200,
    body: {
      success: true,
      token: signCustomerToken(phone, choice.gameRoomId),
      role: 'customer',
      phone,
      status: application ? application.status : null,
      gameRoomId: choice.gameRoomId,
      gameRooms: choice.memberships,
      needsRoomChoice: choice.needsRoomChoice,
    },
  };
}

app.post('/api/auth/login', async (req, res) => {
  try {
    const { phone, email, username, identifier, password, portal } = req.body || {};
    const loginIdentifier = identifier || phone || username || email;

    const customerResult = await loginCustomer(loginIdentifier, password);

    if (customerResult.success) {
      const { status, body } = await openCustomerSession(customerResult.phone);
      return res.status(status).json(body);
    }

    if (customerResult.code === 'SIGNUP_LOCKED') {
      return res.status(423).json({
        ...customerResult,
        message: 'Signup is temporarily locked after too many incorrect OTP attempts.',
      });
    }

    const supervisorResult = await loginSupervisor(loginIdentifier, password);

    if (supervisorResult.success) {
      const token = signSupervisorToken(supervisorResult.user);

      return res.status(200).json({
        success: true,
        token,
        role: 'supervisor',
        user: supervisorResult.user,
      });
    }

    const basicUserResult = await loginBasicUser(loginIdentifier, password);

    if (basicUserResult.success) {
      const token = signBasicUserToken(basicUserResult.user);

      return res.status(200).json({
        success: true,
        token,
        role: 'basic',
        user: basicUserResult.user,
      });
    }

    if ([supervisorResult.code, basicUserResult.code].includes('ROOM_FROZEN')) {
      return res.status(403).json({ success: false, code: 'ROOM_FROZEN', message: FROZEN_MESSAGE });
    }

    if (customerResult.code === 'SIGNUP_UNFINISHED') {
      return res.status(409).json({
        success: false,
        code: 'SIGNUP_UNFINISHED',
        message: 'You did not finish signing up: the code from the text message was never entered. Please sign up again and we will text you a new code.',
      });
    }

    if (customerResult.code === 'NUMBER_CHANGED') {
      return res.status(409).json({ success: false, code: 'NUMBER_CHANGED', message: 'Your phone number was changed. Log in with your new number and the same password.' });
    }

    return res.status(401).json({
      success: false,
      code: 'INVALID_CREDENTIALS',
      message: portal === 'supervisor' || portal === 'basic'
        ? 'Username/email or password is incorrect.'
        : 'Phone number or password is incorrect.',
    });
  } catch (error) {
    console.error('login failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to log in.', error: error.message });
  }
});

app.use('/api/auth/forgot-password', passwordReset.router);
app.use('/api/auth/set-password', roomOwner.publicRouter);
app.use('/api/auth/passkey', passkeys.signInRouter(openCustomerSession));
app.use('/api/supervisor/game-rooms', roomOwner.router);
app.use('/api/supervisor/gameroom-requests', require('./gameroomRequests').router);
app.use('/api/supervisor/feature-requests', require('./featureRequests').router);
app.use('/api/supervisor/players', require('./playerRemoval').router, phoneChange.recordRouter, disabledAccounts.router);
app.use('/api/supervisor/scan', require('./signupScan').router);
app.use('/api/supervisor/manual-points', require('./manualPoints').router);
app.use('/api/supervisor/inactive-accounts', require('./inactiveAccounts').router);
app.use('/api/supervisor/room-assign', require('./roomAssign').router);
app.use('/api/supervisor/monthly-board', requireFeature('monthly_board'), monthlyBoard.router);
app.use('/api/monthly-board', requireFeature('monthly_board'), monthlyBoard.customerRouter);
app.use('/api/supervisor/messages', require('./masterMessages').router);
// The Analytics page. Not called that here: ad blockers stop addresses with that word.
app.use('/api/supervisor/room-numbers/mini-games', require('./miniGameNumbers').router);
app.use('/api/supervisor/room-numbers', require('./roomAnalytics').router);
app.use('/api/supervisor/push', require('./staffPush').router);
app.use('/api/basic/push', require('./staffPush').basicRouter);

app.get('/api/auth/session', requireAuth(), (req, res) => {
  if (!['customer', 'basic', 'supervisor'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }

  return res.status(200).json({ success: true, role: req.user.role, ...(req.isWaiting ? { waiting: true } : {}), ...(req.disabledAccount ? { disabled: true } : {}), ...(req.isMessengerOnly ? { messengerOnly: true } : {}), ...(req.staffAccess ? { access: req.staffAccess } : {}) });
});

// ---------- Game rooms for players ----------
// One login per phone, one membership per game room. The token names the room the player
// has open; switching rooms gives them a new token for the other room.

async function rememberCustomerRoom(phone, gameRoomId, { clearChoice = false } = {}) {
  await db.query(
    `UPDATE customers SET last_game_room_id = ?${clearChoice ? ', choose_room_on_login = 0' : ''} WHERE phone = ?`,
    [gameRoomId, phone],
  );
}

// Public: the name of the game room behind a room link or a typed game room ID, so the
// sign-up form can say which room the player is joining, and count down to its Welcome Month.
app.get('/api/game-rooms/:code', async (req, res) => {
  try {
    const room = await findRoomByCode(req.params.code);
    if (!room) return res.status(404).json({ success: false, code: 'INVALID_GAME_ROOM', message: 'We could not find that game room ID.' });
    return res.json({ success: true, gameRoom: { name: room.name, roomCode: room.roomCode, welcomePlanned: await plannedMonth(room.id), accountRequests: await isFeatureOn(room.id, 'game_accounts') } });
  } catch (error) {
    console.error('look up game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to look up the game room.' });
  }
});

app.use('/api/customer/game-rooms', require('./roomExit').router);
app.use('/api/customer/details', require('./playerDetails').router);
app.use('/api/customer/perk-pass', require('./perkPass').router);
app.use('/api/customer/social-links', require('./socialLinks').router);
app.use('/api/customer/passkeys', passkeys.router);

app.get('/api/customer/game-rooms', requireCustomerAuth, async (req, res) => {
  try {
    const gameRooms = await withLogos(await listMemberships(req.customerPhone));
    // Whether the gorilla opens the room (its picture jumps out of the logo).
    await Promise.all(gameRooms.map(async (room) => { room.gorilla = await isFeatureOn(room.gameRoomId, 'gorilla_show'); }));
    return res.json({ success: true, gameRoomId: requestRoomId(req), gameRooms });
  } catch (error) {
    console.error('list player game rooms failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your game rooms.' });
  }
});

app.post('/api/customer/game-rooms/:id/switch', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = toRoomId(req.params.id);
    const gameRooms = await listMemberships(req.customerPhone);
    const target = gameRooms.find((room) => room.gameRoomId === gameRoomId);
    if (!target || target.status === 'rejected') {
      return res.status(404).json({ success: false, code: 'NOT_A_MEMBER', message: 'You are not a member of this game room.' });
    }
    await rememberCustomerRoom(req.customerPhone, gameRoomId, { clearChoice: true });
    if (!(await accountOf(req.customerPhone, gameRoomId)).disabled) await recordCustomerLogin(req.customerPhone, gameRoomId);
    return res.json({
      success: true,
      token: signCustomerToken(req.customerPhone, gameRoomId),
      gameRoomId,
      status: target.status,
      gameRooms,
    });
  } catch (error) {
    console.error('switch game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to open this game room.' });
  }
});

app.post('/api/customer/game-rooms/join', requireCustomerAuth, async (req, res) => {
  try {
    const result = await joinGameRoom(req.customerPhone, req.body || {}, requestRoomId(req));
    if (!result.success) {
      const messages = {
        INVALID_GAME_ROOM: 'We could not find that game room ID. Check the number with your game room.',
        INVALID_PLAYER_MOBILE_ID: 'Your player mobile ID can be up to 64 characters.',
        INVALID_PLAYER_ID: 'Player ID must be numeric.',
        ALREADY_MEMBER: 'You are already a member of this game room.',
        ALREADY_PENDING: 'You already asked to join this game room. It is waiting for approval.',
        NUMBER_CHANGED: 'You already play in this game room with your new phone number. Log in with that number.',
        NOT_FOUND: 'Your account could not be found.',
        PHONE_BANNED: BANNED_LOGIN,
      };
      const statusCode = ['ALREADY_MEMBER', 'ALREADY_PENDING', 'NUMBER_CHANGED'].includes(result.code) ? 409 : result.code === 'NOT_FOUND' ? 404 : 400;
      return res.status(statusCode).json({ success: false, code: result.code, message: messages[result.code] || 'Unable to join this game room.' });
    }
    await writeAuditLog(
      { role: 'customer', name: 'Player (joined from the app)', gameRoomId: result.gameRoom.gameRoomId },
      'game_room_join_requested', 'customer', req.customerPhone, { gameRoom: result.gameRoom.name },
    );
    return res.status(201).json({ success: true, gameRoom: result.gameRoom, gameRooms: await withLogos(await listMemberships(req.customerPhone)) });
  } catch (error) {
    console.error('join game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to join this game room.' });
  }
});

function notificationRecipient(req) {
  return {
    role: req.user.role,
    id: req.user.role === 'customer' ? req.user.phone : req.user.id,
  };
}

app.get('/api/notifications', requireAuth(), async (req, res) => {
  try {
    const recipient = notificationRecipient(req);
    const limit = req.query.limit == null ? 30 : Number(req.query.limit);
    const unreadOnly = String(req.query.unreadOnly || '').toLowerCase() === 'true';
    // Never in the way of the bell itself.
    if (recipient.role === 'supervisor') await clearDoneTasks(recipient.id, requestRoomId(req)).catch((error) => console.error('clear finished alerts failed:', error));
    if (recipient.role === 'customer') await disabledAccounts.clearOldWarnings(recipient.id, requestRoomId(req)).catch((error) => console.error('clear old account warnings failed:', error));
    const notifications = await listNotifications(recipient.role, recipient.id, { limit, unreadOnly, gameRoomId: requestRoomId(req) });
    const unreadCount = await getUnreadCount(recipient.role, recipient.id, requestRoomId(req));
    return res.status(200).json({ success: true, notifications, unreadCount });
  } catch (error) {
    console.error('list notifications failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load notifications.' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth(), async (req, res) => {
  try {
    const notificationId = Number(req.params.id);
    if (!Number.isSafeInteger(notificationId) || notificationId < 1) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Notification ID must be a positive integer.' });
    }
    const recipient = notificationRecipient(req);
    const updated = await markNotificationRead(notificationId, recipient.role, recipient.id, requestRoomId(req));
    if (!updated) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Notification not found.' });
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('mark notification read failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update notification.' });
  }
});

app.post('/api/notifications/read-all', requireAuth(), async (req, res) => {
  try {
    const recipient = notificationRecipient(req);
    const updatedCount = await markAllNotificationsRead(recipient.role, recipient.id, requestRoomId(req));
    return res.status(200).json({ success: true, updatedCount });
  } catch (error) {
    console.error('mark all notifications read failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update notifications.' });
  }
});

app.post('/api/auth/change-password', requireAuth(), async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body || {};

    if (!oldPassword || !newPassword) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Current and new password are required.' });
    }

    if (String(newPassword).length < 8) {
      return res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: 'New password must be at least 8 characters.' });
    }

    if (req.user.role === 'supervisor') {
      const [rows] = await db.query('SELECT password_hash FROM supervisors WHERE id = ?', [req.user.id]);

      if (!rows[0] || !(await bcrypt.compare(String(oldPassword), rows[0].password_hash))) {
        return res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect.' });
      }

      const passwordHash = await bcrypt.hash(String(newPassword), 10);
      await db.query('UPDATE supervisors SET password_hash = ? WHERE id = ?', [passwordHash, req.user.id]);
      return res.status(200).json({ success: true, message: 'Password updated successfully.' });
    }

    if (req.user.role === 'basic') {
      const [rows] = await db.query('SELECT password_hash FROM basic_users WHERE id = ?', [req.user.id]);

      if (!rows[0] || !(await bcrypt.compare(String(oldPassword), rows[0].password_hash))) {
        return res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect.' });
      }

      const passwordHash = await bcrypt.hash(String(newPassword), 10);
      await db.query('UPDATE basic_users SET password_hash = ? WHERE id = ?', [passwordHash, req.user.id]);
      return res.status(200).json({ success: true, message: 'Password updated successfully.' });
    }

    const [rows] = await db.query('SELECT password_hash FROM customers WHERE phone = ?', [req.customerPhone]);

    if (!rows[0] || !(await bcrypt.compare(String(oldPassword), rows[0].password_hash))) {
      return res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect.' });
    }

    await updateCustomerPassword(req.customerPhone, newPassword);
    return res.status(200).json({ success: true, message: 'Password updated successfully.' });
  } catch (error) {
    console.error('change password failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change password.', error: error.message });
  }
});

app.get('/api/supervisor/profile', requireSupervisorAuth, async (req, res) => {
  try {
    const profile = await getSupervisorProfile(req.user.id);

    if (!profile) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Supervisor profile not found.' });
    }

    return res.status(200).json({
      success: true,
      profile: {
        ...profile,
        profileImageKey: undefined,
        profilePictureUrl: profile.profileImageKey ? '/api/supervisor/profile-picture' : null,
      },
    });
  } catch (error) {
    console.error('load supervisor profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load supervisor profile.', error: error.message });
  }
});

app.put('/api/supervisor/profile', requireSupervisorAuth, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!name || name.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter a valid name and email address.' });
  }

  try {
    const [existing] = await db.query(
      'SELECT id FROM supervisors WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1',
      [email, req.user.id],
    );
    if (existing.length) {
      return res.status(409).json({ success: false, code: 'EMAIL_IN_USE', message: 'That email address is already in use.' });
    }

    await db.query(
      'UPDATE supervisors SET full_name = ?, email = ? WHERE id = ? AND is_active = 1',
      [name, email, req.user.id],
    );
    // The feed keeps the author's name with each post and comment; show the new name there too.
    const feedName = name.slice(0, 120);
    await db.query("UPDATE feed_posts SET author_name = ? WHERE author_role = 'supervisor' AND author_id = ?", [feedName, String(req.user.id)]);
    await db.query("UPDATE feed_comments SET author_name = ? WHERE author_role = 'supervisor' AND author_id = ?", [feedName, String(req.user.id)]);
    const profile = await getSupervisorProfile(req.user.id);
    return res.status(200).json({ success: true, profile, token: signSupervisorToken({ ...profile, gameRoomId: requestRoomId(req) }) });
  } catch (error) {
    console.error('update supervisor profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update supervisor profile.' });
  }
});

// Staff can see the missions too (read only); adding and changing them stays supervisor-only.
app.get('/api/supervisor/missions', requireStaffViewAuth, requireFeature('daily_missions'), async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id, title, description, mission_type, target, reward_points, status, icon, tone
       FROM daily_missions WHERE game_room_id = ? AND deleted_at IS NULL ORDER BY created_at ASC, id ASC`,
      [requestRoomId(req)],
    );
    return res.status(200).json({ success: true, missions: rows.map(formatDailyMission) });
  } catch (error) {
    console.error('load supervisor daily missions failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load daily missions.' });
  }
});

app.post('/api/supervisor/missions', requireSupervisorAuth, requireMaster, requireFeature('daily_missions'), async (req, res) => {
  const validation = validateDailyMissionPayload(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: validation.error });
  }

  try {
    const { title, description, missionType, target, rewardPoints, status } = validation.value;
    const mission = await changeMission(req.user, async (conn) => {
      const [result] = await conn.query(
        `INSERT INTO daily_missions
           (title, description, mission_type, target, reward_points, status, created_by, game_room_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [title, description, missionType, target, rewardPoints, status, req.user.id, requestRoomId(req)],
      );
      const [rows] = await conn.query(
        `SELECT id, title, description, mission_type, target, reward_points, status, icon, tone
         FROM daily_missions WHERE id = ? LIMIT 1`,
        [result.insertId],
      );
      return { mission: formatDailyMission(rows[0]), change: 'created' };
    });
    return res.status(201).json({ success: true, mission });
  } catch (error) {
    console.error('create daily mission failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to create daily mission.' });
  }
});

app.put('/api/supervisor/missions/:id', requireSupervisorAuth, requireMaster, requireFeature('daily_missions'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Select a valid mission.' });
  }

  const validation = validateDailyMissionPayload(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: validation.error });
  }

  try {
    const { title, description, missionType, target, rewardPoints, status } = validation.value;
    const mission = await changeMission(req.user, async (conn) => {
      const [existing] = await conn.query(
        'SELECT id, title, description, mission_type, target, reward_points, status, icon, tone FROM daily_missions WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL FOR UPDATE',
        [id, requestRoomId(req)],
      );
      if (!existing[0]) return null;
      const previous = existing[0];
      // A mission keeps the requirement and type it was created with, so rewards customers earned
      // under it always match what the page shows. To change them, create a new mission.
      if (previous.mission_type !== missionType || Number(previous.target) !== target) {
        const error = new Error(MISSION_REQUIREMENT_LOCKED_MESSAGE);
        error.code = 'REQUIREMENT_LOCKED';
        throw error;
      }
      const changed = previous.title !== title || previous.description !== description
        || previous.mission_type !== missionType || Number(previous.target) !== target
        || Number(previous.reward_points) !== rewardPoints || previous.status !== status;
      await conn.query(
        `UPDATE daily_missions
         SET title = ?, description = ?, mission_type = ?, target = ?, reward_points = ?, status = ?
         WHERE id = ?`,
        [title, description, missionType, target, rewardPoints, status, id],
      );
      const [rows] = await conn.query(
        `SELECT id, title, description, mission_type, target, reward_points, status, icon, tone
         FROM daily_missions WHERE id = ? LIMIT 1`,
        [id],
      );
      return { mission: formatDailyMission(rows[0]), change: changed ? 'updated' : null };
    });
    if (!mission) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Daily mission not found.' });
    }
    return res.status(200).json({ success: true, mission });
  } catch (error) {
    if (error.code === 'REQUIREMENT_LOCKED') {
      return res.status(409).json({ success: false, code: 'REQUIREMENT_LOCKED', message: error.message });
    }
    console.error('update daily mission failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update daily mission.' });
  }
});

app.patch('/api/supervisor/missions/:id/status', requireSupervisorAuth, requireMaster, requireFeature('daily_missions'), async (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '');
  if (!Number.isSafeInteger(id) || id < 1 || !['Active', 'Inactive'].includes(status)) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Select a valid mission status.' });
  }

  try {
    const mission = await changeMission(req.user, async (conn) => {
      const [existing] = await conn.query(
        'SELECT id, status FROM daily_missions WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL FOR UPDATE', [id, requestRoomId(req)],
      );
      if (!existing[0]) return null;
      await conn.query('UPDATE daily_missions SET status = ? WHERE id = ?', [status, id]);
      const [rows] = await conn.query(
        `SELECT id, title, description, mission_type, target, reward_points, status, icon, tone
         FROM daily_missions WHERE id = ? LIMIT 1`,
        [id],
      );
      return { mission: formatDailyMission(rows[0]), change: existing[0].status !== status ? `status changed to ${status}` : null };
    });
    if (!mission) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Daily mission not found.' });
    }
    return res.status(200).json({ success: true, mission });
  } catch (error) {
    console.error('update daily mission status failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update daily mission status.' });
  }
});

// Deletes a daily mission. A mission no one has earned points from is removed for good;
// one that has paid points is hidden instead (from supervisors, players and the daily
// credit), so players' point history still shows where those points came from.
app.delete('/api/supervisor/missions/:id', requireSupervisorAuth, requireMaster, requireFeature('daily_missions'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Select a valid mission.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query(
      `SELECT id, title, description, mission_type, target, reward_points, status, icon, tone
       FROM daily_missions WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [id, requestRoomId(req)],
    );
    if (!existing[0]) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Daily mission not found.' });
    }
    const mission = formatDailyMission(existing[0]);
    const [[{ awards }]] = await conn.query(
      'SELECT COUNT(*) AS awards FROM customer_points_ledger WHERE mission_id = ?',
      [id],
    );
    const awardCount = Number(awards) || 0;
    if (awardCount === 0) {
      await conn.query('DELETE FROM daily_missions WHERE id = ?', [id]);
    } else {
      await conn.query(
        "UPDATE daily_missions SET deleted_at = NOW(), deleted_by = ?, status = 'Inactive' WHERE id = ?",
        [Number.isSafeInteger(Number(req.user.id)) ? Number(req.user.id) : null, id],
      );
    }
    await writeAuditLog(req.user, 'daily_mission_deleted', 'daily_mission', id, {
      title: existing[0].title,
      missionType: existing[0].mission_type,
      target: Number(existing[0].target),
      rewardPoints: Number(existing[0].reward_points),
      timesAwarded: awardCount,
      kept: awardCount > 0 ? 'hidden, kept for players\' point history' : 'removed',
    }, conn);
    await notifyMissionChange(conn, req.user, mission, 'deleted');
    await conn.commit();
    return res.status(200).json({ success: true, missionId: id, removed: awardCount === 0 });
  } catch (error) {
    await conn.rollback();
    console.error('delete daily mission failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to delete daily mission.' });
  } finally {
    conn.release();
  }
});

app.get('/api/basic/profile', requireBasicUserAuth, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, full_name AS name, username, email, role FROM basic_users WHERE id = ? AND is_active = 1 LIMIT 1',
      [req.user.id],
    );
    if (!rows[0]) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Basic user profile not found.' });
    }
    return res.status(200).json({ success: true, profile: rows[0] });
  } catch (error) {
    console.error('load basic user profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load basic user profile.' });
  }
});

app.put('/api/basic/profile', requireBasicUserAuth, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!name || name.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter a valid name and email address.' });
  }

  try {
    const [existing] = await db.query(
      'SELECT id FROM basic_users WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1',
      [email, req.user.id],
    );
    if (existing.length) {
      return res.status(409).json({ success: false, code: 'EMAIL_IN_USE', message: 'That email address is already in use.' });
    }

    const [result] = await db.query(
      'UPDATE basic_users SET full_name = ?, email = ? WHERE id = ? AND is_active = 1',
      [name, email, req.user.id],
    );
    if (!result.affectedRows) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Basic user profile not found.' });
    }

    const [rows] = await db.query(
      'SELECT id, full_name AS name, username, email, role FROM basic_users WHERE id = ? AND is_active = 1 LIMIT 1',
      [req.user.id],
    );
    return res.status(200).json({ success: true, profile: rows[0], token: signBasicUserToken({ ...rows[0], gameRoomId: requestRoomId(req) }) });
  } catch (error) {
    console.error('update basic user profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update basic user profile.' });
  }
});

app.get('/api/supervisor/profile-picture', requireSupervisorAuth, async (req, res, next) => {
  try {
    const profile = await getSupervisorProfile(req.user.id);

    if (!profile || !profile.profileImageKey) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Supervisor profile picture not found.' });
    }

    const image = await openProfileImage(profile.profileImageKey);
    if (!image) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Supervisor profile picture not found.' });
    }

    res.type(image.contentType);
    res.set('Cache-Control', 'private, max-age=300');
    return image.filePath ? res.sendFile(image.filePath) : res.send(Buffer.from(image.body));
  } catch (error) {
    return next(error);
  }
});

app.post('/api/supervisor/profile-picture', requireSupervisorAuth, profileImageBodyParser, async (req, res) => {
  let newImageKey;

  try {
    const supervisorId = req.user.id;
    const profile = await getSupervisorProfile(supervisorId);

    if (!profile) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Supervisor profile not found.' });
    }

    newImageKey = await storeProfileImage(supervisorId, req.headers['content-type'], req.body);
    const updated = await setSupervisorProfileImage(supervisorId, newImageKey);

    if (!updated) {
      const error = new Error('Supervisor profile not found.');
      error.code = 'NOT_FOUND';
      throw error;
    }

    if (profile.profileImageKey) {
      try {
        await removeProfileImage(profile.profileImageKey);
      } catch (error) {
        console.error('remove previous supervisor profile picture failed:', error);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Supervisor profile picture updated.',
      profilePictureUrl: '/api/supervisor/profile-picture',
    });
  } catch (error) {
    if (newImageKey) {
      try {
        await removeProfileImage(newImageKey);
      } catch (cleanupError) {
        console.error('remove failed supervisor profile picture upload failed:', cleanupError);
      }
    }

    const statusCode = {
      NOT_FOUND: 404,
      UNSUPPORTED_IMAGE_TYPE: 415,
      EMPTY_IMAGE: 400,
      IMAGE_TOO_LARGE: 413,
      INVALID_IMAGE_DATA: 400,
    }[error.code] || 500;
    const message = statusCode === 500 ? 'Unable to update supervisor profile picture.' : error.message;
    console.error('update supervisor profile picture failed:', error);
    return res.status(statusCode).json({ success: false, code: error.code || 'SERVER_ERROR', message });
  }
});

app.delete('/api/supervisor/profile-picture', requireSupervisorAuth, async (req, res) => {
  try {
    const supervisorId = req.user.id;
    const profile = await getSupervisorProfile(supervisorId);

    if (!profile) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Supervisor profile not found.' });
    }

    if (!profile.profileImageKey) {
      return res.status(200).json({ success: true, message: 'Supervisor profile picture removed.' });
    }

    const updated = await setSupervisorProfileImage(supervisorId, null);
    if (!updated) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Supervisor profile not found.' });
    }

    try {
      await removeProfileImage(profile.profileImageKey);
    } catch (error) {
      console.error('remove supervisor profile picture failed:', error);
    }

    return res.status(200).json({ success: true, message: 'Supervisor profile picture removed.' });
  } catch (error) {
    console.error('delete supervisor profile picture failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to remove supervisor profile picture.', error: error.message });
  }
});

function registerAccountProfilePictureRoutes(route, auth, table, accountType, getOwnerId) {
  const getImageKey = async (ownerId) => {
    const [rows] = await db.query(
      `SELECT profile_image_key FROM ${table} WHERE ${table === 'customers' ? 'phone' : 'id'} = ?${table === 'basic_users' ? ' AND is_active = 1' : ''} LIMIT 1`,
      [ownerId],
    );
    return rows[0];
  };

  app.get(route, auth, async (req, res, next) => {
    try {
      const account = await getImageKey(getOwnerId(req));
      if (!account?.profile_image_key) {
        return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Profile picture not found.' });
      }
      const image = await openProfileImage(account.profile_image_key);
      if (!image) {
        return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Profile picture not found.' });
      }
      res.type(image.contentType);
      res.set('Cache-Control', 'private, no-store');
      return image.filePath ? res.sendFile(image.filePath) : res.send(Buffer.from(image.body));
    } catch (error) {
      return next(error);
    }
  });

  app.post(route, auth, profileImageBodyParser, async (req, res) => {
    let newImageKey;
    try {
      const ownerId = getOwnerId(req);
      const account = await getImageKey(ownerId);
      if (!account) {
        return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Account not found.' });
      }
      newImageKey = await storeProfileImage(ownerId, req.headers['content-type'], req.body, accountType);
      const [result] = await db.query(
        `UPDATE ${table} SET profile_image_key = ? WHERE ${table === 'customers' ? 'phone' : 'id'} = ?${table === 'basic_users' ? ' AND is_active = 1' : ''}`,
        [newImageKey, ownerId],
      );
      if (!result.affectedRows) {
        const error = new Error('Account not found.');
        error.code = 'NOT_FOUND';
        throw error;
      }
      if (account.profile_image_key) {
        try {
          // While a player's game rooms decide about a new phone number, two logins share one picture.
          const [[shared]] = table === 'customers' ? await db.query('SELECT 1 AS found FROM customers WHERE profile_image_key = ? LIMIT 1', [account.profile_image_key]) : [[]];
          if (!shared) await removeProfileImage(account.profile_image_key);
        } catch (error) {
          console.error('remove previous profile picture failed:', error);
        }
      }
      return res.json({ success: true });
    } catch (error) {
      if (newImageKey) {
        try {
          await removeProfileImage(newImageKey);
        } catch (cleanupError) {
          console.error('remove failed profile picture upload failed:', cleanupError);
        }
      }
      const statusCode = {
        NOT_FOUND: 404,
        UNSUPPORTED_IMAGE_TYPE: 415,
        EMPTY_IMAGE: 400,
        IMAGE_TOO_LARGE: 413,
        INVALID_IMAGE_DATA: 400,
      }[error.code] || 500;
      if (statusCode === 500) console.error('update profile picture failed:', error);
      return res.status(statusCode).json({ success: false, code: error.code || 'SERVER_ERROR', message: statusCode === 500 ? 'Unable to update profile picture.' : error.message });
    }
  });
}

registerAccountProfilePictureRoutes('/api/customer/profile-picture', requireCustomerAuth, 'customers', 'customers', (req) => req.customerPhone);
registerAccountProfilePictureRoutes('/api/basic/profile-picture', requireBasicUserAuth, 'basic_users', 'basic_users', (req) => req.user.id);

app.get('/api/customer/profile', requireCustomerAuth, async (req, res) => {
  try {
    const profile = await getApplication(req.customerPhone, requestRoomId(req));
    if (!profile) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer profile not found.' });
    }

    return res.status(200).json({ success: true, profile });
  } catch (error) {
    console.error('load customer profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load customer profile.' });
  }
});

app.put('/api/customer/profile', requireCustomerAuth, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!name || name.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter a valid name and email address.' });
  }

  try {
    const existing = await getApplication(req.customerPhone, requestRoomId(req));
    if (!existing) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer profile not found.' });
    }

    // One person, one name and email: the change applies in every game room they belong to.
    await db.query(
      'UPDATE applications SET name = ?, email = ? WHERE phone = ?',
      [name, email, req.customerPhone],
    );
    return res.status(200).json({
      success: true,
      profile: { ...existing, name, email },
    });
  } catch (error) {
    console.error('update customer profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update customer profile.' });
  }
});

app.get('/api/customer/missions', requireCustomerAuth, requireFeature('daily_missions'), async (req, res) => {
  try {
    const activity = await refreshCustomerMissionAwards(req.customerPhone, requestRoomId(req));
    const [rows] = await db.query(
      `SELECT id, title, description, mission_type, target, reward_points, status, icon, tone
       FROM daily_missions WHERE game_room_id = ? AND status = 'Active' AND deleted_at IS NULL ORDER BY created_at ASC, id ASC`,
      [requestRoomId(req)],
    );
    const gameRoomId = requestRoomId(req);
    const [[completionRows], points, commentMissions] = await Promise.all([
      db.query(
        `SELECT mission_id
         FROM customer_points_ledger
         WHERE phone = ? AND game_room_id = ? AND activity_date = ?`,
        [req.customerPhone, requestRoomId(req), activity.today],
      ),
      getPointsSummary(req.customerPhone, requestRoomId(req)),
      isFeatureOn(gameRoomId, 'community_feed').then((on) => (on ? rewardMissions(req.customerPhone, gameRoomId) : [])),
    ]);
    const completedMissionIds = new Set(completionRows.map((row) => Number(row.mission_id)));
    return res.status(200).json({
      success: true,
      missions: rows.map((row) => {
        const mission = formatDailyMission(row);
        const completed = completedMissionIds.has(Number(row.id));
        const progress = getMissionProgress(row, activity);
        return {
          ...mission,
          progress: completed && row.mission_type === 'Login Streak'
            ? mission.target
            : Math.min(progress, mission.target),
          completed,
        };
      }).concat(commentMissions),
      loginStreak: activity.loginStreak,
      // For the streak card text: has the customer logged in during the current 5 AM to 5 AM day,
      // and have they ever logged in.
      loggedInToday: activity.loginDates.includes(activity.today),
      hasLoginHistory: activity.loginDates.length > 0,
      pointsBalance: points.available,
    });
  } catch (error) {
    console.error('load customer daily missions failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load daily missions.' });
  }
});

app.get('/api/customer/transactions', requireCustomerAuth, async (req, res) => {
  const requestedPage = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = 25;

  try {
    const [applications] = await db.query(
      'SELECT status FROM applications WHERE phone = ? AND game_room_id = ? LIMIT 1',
      [req.customerPhone, requestRoomId(req)],
    );
    if (!applications[0]) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Application not found.' });
    }

    let transactions = [];
    let total = 0;
    let pageCount = 1;
    let page = 1;
    if (applications[0].status === 'approved') {
      const [[{ total: transactionTotal }]] = await db.query(
        `SELECT COUNT(*) AS total FROM transactions WHERE phone = ? AND game_room_id = ? AND ${SHOWN_TRANSACTIONS_SQL}`,
        [req.customerPhone, requestRoomId(req)],
      );
      total = Number(transactionTotal) || 0;
      pageCount = Math.max(1, Math.ceil(total / pageSize));
      page = Math.min(requestedPage, pageCount);
      [transactions] = await db.query(
        `SELECT transaction_datetime, transaction_type, transaction_amount, transaction_amount_sats,
                transaction_status, transaction_system, gr_name, transaction_id
         FROM transactions WHERE phone = ? AND game_room_id = ? AND ${SHOWN_TRANSACTIONS_SQL} ORDER BY transaction_datetime DESC, transaction_id DESC
         LIMIT ? OFFSET ?`,
        [req.customerPhone, requestRoomId(req), pageSize, (page - 1) * pageSize],
      );
    }

    return res.status(200).json({
      success: true,
      status: applications[0].status,
      transactions: withEasternTimes(transactions, 'transaction_datetime'),
      pagination: { page, pageSize, pageCount, total },
    });
  } catch (error) {
    console.error('load customer transactions failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load transactions.' });
  }
});

app.get('/api/customer/session', requireCustomerAuth, async (req, res) => {
  try {
    const application = await getApplication(req.customerPhone, requestRoomId(req));

    if (!application) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Application not found.' });
    }
    // Still waiting for approval: only what the waiting page shows.
    if (application.status === 'pending_review') {
      return res.json({
        success: true,
        status: application.status,
        application,
        gameRoomId: requestRoomId(req),
        gameRooms: await withLogos(await listMemberships(req.customerPhone)),
        tierWelcome: await customerWelcomeStatus(req.customerPhone, requestRoomId(req)),
      });
    }

    // Disabled: only what the "I'm sorry" page shows.
    if (req.disabledAccount) {
      return res.json({
        success: true, status: application.status, disabled: true, lastLoadAt: req.disabledAccount.lastLoadAt, disabledAt: req.disabledAccount.disablesAt,
        application: { name: application.name }, gameRoomId: requestRoomId(req), gameRooms: await withLogos(await listMemberships(req.customerPhone)),
      });
    }

    await refreshCustomerMissionAwards(req.customerPhone, requestRoomId(req));
    const [usageRows] = await db.query(
      `SELECT lifetime_transaction_volume, period_volume, period_renew, DATE_FORMAT(period_from, '%Y-%m-%d %H:%i:%s') AS period_from, DATE_FORMAT(period_ends, '%Y-%m-%d') AS period_ends, transaction_count, last_activity_at,
              ${shownTierSql('')} AS reward_tier,
              reward_tier AS original_reward_tier,
              CASE WHEN ${overrideAppliesSql('')} THEN tier_override END AS tier_override, tier_override_up
       FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
      [req.customerPhone, requestRoomId(req)]
    );
    const [transactionRows] = await db.query(
      `SELECT transaction_datetime, transaction_type, transaction_amount, transaction_amount_sats,
              transaction_status, transaction_system, gr_name, transaction_id
       FROM transactions WHERE phone = ? AND game_room_id = ? AND ${SHOWN_TRANSACTIONS_SQL} ORDER BY transaction_datetime DESC LIMIT 10`,
      [req.customerPhone, requestRoomId(req)]
    );
    // Every transaction in the history the player sees; usage.transaction_count is completed ones only.
    const [[{ transactionTotal }]] = await db.query(
      `SELECT COUNT(*) AS transactionTotal FROM transactions WHERE phone = ? AND game_room_id = ? AND ${SHOWN_TRANSACTIONS_SQL}`,
      [req.customerPhone, requestRoomId(req)]
    );
    const [tierThresholds] = await db.query(
      'SELECT tier_name AS name, minimum_volume AS minimum FROM tier_thresholds WHERE game_room_id = ? ORDER BY minimum_volume ASC',
      [requestRoomId(req)],
    );
    // The four boxes on the home page, including the spendable points balance.
    const summary = await getHomeSummary(req.customerPhone, requestRoomId(req), db);
    const tierWelcome = await customerWelcomeStatus(req.customerPhone, requestRoomId(req));

    // How long the player's current period is, and how long their next one will be.
    const nextPeriodDays = await getPeriodDays(db, requestRoomId(req));
    const periodFrom = usageRows[0]?.period_from;
    const periodDays = periodFrom ? lengthAt(await getPeriodLengths(db, requestRoomId(req)), periodFrom) : nextPeriodDays;

    // Every game room this player belongs to, for the room name and the room switcher.
    const gameRooms = await listMemberships(req.customerPhone);
    const homeScreen = await homeScreenDevices(req.customerPhone);
    const shownTier = usageRows[0]?.reward_tier || (tierWelcome.active ? tierWelcome.tier : 'Bronze');
    const diamondShow = await diamondShowFor(req.customerPhone, requestRoomId(req), shownTier, { freeDays: tierWelcome.active ? tierWelcome.daysLeft : null, periodDays });

    return res.status(200).json({
      success: true,
      status: application.status,
      application,
      gameRoomId: requestRoomId(req),
      gameRooms,
      homeScreen: homeScreen.devices,
      homeScreenOpened: homeScreen.opened,
      // A free tier: when active, usage.reward_tier is that tier and earnedTier is the real one.
      tierWelcome,
      // Diamond for the first time: what the show says (diamondShow.js), otherwise null.
      diamondShow,
      // Last month's leaderboard, until they have seen it (monthlyBoard.js), otherwise null.
      monthlyBoard: await monthlyBoard.monthlyBoardFor(req.customerPhone, requestRoomId(req)),
      // Spendable points: earned, minus points held by pending game credit requests and used by completed ones.
      pointsBalance: summary.points,
      summary,
      usage: usageRows[0] ? withEasternTimes(usageRows, 'last_activity_at')[0] : {
        lifetime_transaction_volume: 0,
        period_volume: 0,
        period_renew: 0,
        period_ends: null,
        transaction_count: 0,
        last_activity_at: null,
        reward_tier: tierWelcome.active ? tierWelcome.tier : 'Bronze',
        original_reward_tier: 'Bronze',
        tier_override: null,
        tier_override_up: 0,
      },
      tierThresholds,
      periodDays,
      nextPeriodDays,
      transactions: withEasternTimes(transactionRows, 'transaction_datetime'),
      transactionTotal: Number(transactionTotal),
    });
  } catch (error) {
    console.error('load customer session failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load account status.', error: error.message });
  }
});

app.post('/api/customer/home-screen', requireCustomerAuth, rememberHomeScreen);
app.post('/api/customer/diamond-seen', requireCustomerAuth, markDiamondSeen);

app.get('/api/review/applications', requireSupervisorAuth, async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : undefined;
    const exportFormat = String(req.query.export || '').toLowerCase();
    if (exportFormat && (exportFormat !== 'xlsx' || status !== 'approved')) {
      return res.status(400).json({ success: false, code: 'INVALID_EXPORT_AUDIT', message: 'Only approved-customer Excel exports are supported.' });
    }
    const accounts = await accountsOf(requestRoomId(req));
    const applications = (await listApplications(status, requestRoomId(req)))
      .map((application) => (accounts.get(application.phone)?.disabled ? { ...application, disabled: true } : application));
    if (exportFormat) {
      await writeAuditLog(req.user, 'customer_data_exported', 'customer_dataset', null, {
        format: exportFormat,
        recordCount: applications.length,
        filterFields: ['status'],
      });
    }
    return res.status(200).json({ success: true, applications });
  } catch (error) {
    console.error('list applications failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load applications.', error: error.message });
  }
});

// The numbers at the top of the staff home: approved players in this game room, by tier.
app.get('/api/basic/summary', requireBasicUserAuth, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT a.phone, a.status, ${shownTierSql('u')} AS tier
         FROM applications a
         LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
        WHERE a.game_room_id = ?`,
      [requestRoomId(req)],
    );
    const accounts = await accountsOf(requestRoomId(req));
    const tiers = { Bronze: 0, Silver: 0, Gold: 0, Diamond: 0 };
    let approved = 0;
    let signups = 0;
    for (const row of rows) {
      signups += 1;
      // Disabled players have their own list, so they are in none of these numbers.
      if (row.status !== 'approved' || accounts.get(row.phone)?.disabled) continue;
      approved += 1;
      if (row.tier in tiers) tiers[row.tier] += 1;
    }
    const waiting = rows.filter((row) => row.status === 'pending_review').length;
    return res.status(200).json({ success: true, signups, approved, tiers, ...(req.staffAccess?.includes('approve_players') ? { waiting } : {}) });
  } catch (error) {
    console.error('load staff summary failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the numbers.' });
  }
});

// A player's completed transactions as their history shows them (u is customer_usage).
const completedCountSql = (u) => `(SELECT COUNT(*) FROM transactions done WHERE done.phone = ${u}.phone AND done.game_room_id = ${u}.game_room_id
  AND done.${SHOWN_TRANSACTIONS_SQL} AND LOWER(TRIM(done.transaction_status)) = 'completed')`;

app.get(['/api/basic/customers', '/api/supervisor/customers'], requireAuth(), async (req, res) => {
  if (!['basic', 'supervisor'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }

  try {
    const filters = req.query;
    // Only this staff member's game room.
    const where = ['a.game_room_id = ?'];
    const params = [requestRoomId(req)];
    const tiers = ['Bronze', 'Silver', 'Gold', 'Diamond'];
    const statuses = ['pending_review', 'approved', 'rejected', 'disabled'];
    const addRange = (minimumKey, maximumKey, expression, integer = false) => {
      const minimum = filters[minimumKey] === undefined || filters[minimumKey] === '' ? null : Number(filters[minimumKey]);
      const maximum = filters[maximumKey] === undefined || filters[maximumKey] === '' ? null : Number(filters[maximumKey]);
      if ([minimum, maximum].some((value) => value !== null && (!Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))))) {
        return false;
      }
      if (minimum !== null && maximum !== null && minimum > maximum) return false;
      if (minimum !== null) {
        where.push(`${expression} >= ?`);
        params.push(minimum);
      }
      if (maximum !== null) {
        where.push(`${expression} <= ?`);
        params.push(maximum);
      }
      return true;
    };
    const addDateRange = (fromKey, toKey, expression) => {
      const from = filters[fromKey] || '';
      const to = filters[toKey] || '';
      const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
        && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
        && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) return false;
      if (from) {
        where.push(`DATE(${expression}) >= ?`);
        params.push(from);
      }
      if (to) {
        where.push(`DATE(${expression}) <= ?`);
        params.push(to);
      }
      return true;
    };

    const search = String(filters.search || '').trim();
    if (search) {
      const phoneSearch = search.replace(/\D/g, '');
      where.push('(a.name LIKE ? OR a.phone LIKE ?)');
      params.push(`%${search}%`, `%${phoneSearch || search}%`);
    }
    if (filters.tier) {
      if (!tiers.includes(filters.tier)) return res.status(400).json({ success: false, message: 'Select a valid customer tier.' });
      where.push(`${shownTierSql('u')} = ?`);
      params.push(filters.tier);
    }
    if (filters.status) {
      if (!statuses.includes(filters.status)) return res.status(400).json({ success: false, message: 'Select a valid approval status.' });
      where.push('a.status = ?');
      params.push(filters.status === 'disabled' ? 'approved' : filters.status);
    }
    if (filters.transactionType) {
      if (!TRANSACTION_TYPES.includes(filters.transactionType)) return res.status(400).json({ success: false, message: 'Select a valid transaction type.' });
      where.push('EXISTS (SELECT 1 FROM transactions t WHERE t.phone = a.phone AND t.game_room_id = a.game_room_id AND t.transaction_type = ?)');
      params.push(filters.transactionType);
    }
    if (!addRange('minVolume', 'maxVolume', "COALESCE(u.lifetime_transaction_volume, 0)")
      || !addRange('minCount', 'maxCount', completedCountSql('u'), true)
      || !addDateRange('lastActivityFrom', 'lastActivityTo', 'u.last_activity_at')
      || !addDateRange('signupFrom', 'signupTo', 'a.submitted_at')) {
      return res.status(400).json({ success: false, message: 'Enter valid filter ranges.' });
    }

    const [found] = await db.query(
          `SELECT a.profile_id AS profileId, a.name, a.phone, a.email,
              a.player_mobile_id AS playerMobileId, a.player_id AS playerId,
            a.facebook, a.instagram, a.telegram, IF(a.left_at IS NULL, a.status, 'left') AS status,
            a.submitted_at AS submittedAt, a.reviewed_at AS reviewedAt,
            a.review_decision AS reviewDecision, a.review_reviewer AS reviewReviewer,
              ${shownTierSql('u')} AS rewardTier,
              COALESCE(u.reward_tier, 'Bronze') AS originalTier,
              COALESCE(u.lifetime_transaction_volume, 0) AS lifetimeVolume,
              COALESCE(u.period_volume, 0) AS periodVolume,
              ${completedCountSql('u')} AS transactionCount,
            u.last_activity_at AS lastActivityAt,
            COALESCE(u.send_total, 0) AS sendTotal,
            COALESCE(u.receive_total, 0) AS receiveTotal
       FROM applications a
       LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.name ASC`,
      params
    );
    // A disabled player is marked, and with a chosen status only in their own list.
    const accounts = await accountsOf(requestRoomId(req));
    const customers = found.map((customer) => {
      const account = customer.status === 'left' ? null : accounts.get(customer.phone);
      return { ...customer, disabled: Boolean(account?.disabled), disabledAt: account?.disabled ? account.disablesAt : null };
    }).filter((customer) => !filters.status || customer.disabled === (filters.status === 'disabled'));
    if (filters.export === 'csv') {
      await writeAuditLog(req.user, 'customer_data_exported', 'customer_dataset', null, {
        format: 'csv',
        recordCount: customers.length,
        filterFields: Object.keys(filters).filter((key) => key !== 'export'),
      });
    }
    return res.status(200).json({ success: true, customers: withEasternTimes(customers, 'lastActivityAt') });
  } catch (error) {
    console.error('load basic user customers failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load customers.' });
  }
});

app.get('/api/supervisor/audit-logs', requireSupervisorAuth, async (req, res) => {
  const requestedPage = Number.parseInt(req.query.page, 10) || 1;
  const pageSize = 50;

  try {
    const roomId = requestRoomId(req);
    const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM audit_logs WHERE game_room_id = ?', [roomId]);
    const pageCount = Math.max(1, Math.ceil(Number(total) / pageSize));
    const page = Math.min(Math.max(requestedPage, 1), pageCount);
    const offset = (page - 1) * pageSize;
    const [logs] = await db.query(
      `SELECT id, actor_id AS actorId, actor_name AS actorName, actor_role AS actorRole,
              action, target_type AS targetType, target_id AS targetId,
              details, created_at AS createdAt
       FROM audit_logs
       WHERE game_room_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      [roomId, pageSize, offset]
    );
    return res.status(200).json({ success: true, logs, pagination: { page, pageSize, pageCount, total: Number(total) } });
  } catch (error) {
    console.error('load audit logs failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load audit logs.' });
  }
});

app.get('/api/supervisor/transactions', requireSupervisorAuth, async (req, res) => {
  const requestedPage = Number.parseInt(req.query.page, 10) || 1;
  const pageSize = 50;
  const filter = transactionWhere(req.query, requestRoomId(req));
  if (filter.error) return res.status(400).json({ success: false, code: 'INVALID_FILTER', message: filter.error });
  try {
    const roomId = requestRoomId(req);
    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total
       FROM transactions t LEFT JOIN applications a ON a.phone = t.phone AND a.game_room_id = t.game_room_id
       WHERE ${filter.sql}`,
      filter.params,
    );
    const pageCount = Math.max(1, Math.ceil(Number(total) / pageSize));
    const page = Math.min(Math.max(requestedPage, 1), pageCount);
    const [transactions] = await db.query(
      `SELECT t.transaction_id AS transactionId, t.phone, a.name AS playerName,
              t.transaction_type AS type, t.transaction_amount AS amount,
              t.transaction_amount_sats AS amountSats, t.transaction_status AS status,
              t.transaction_system AS transactionSystem, t.gr_name AS grName,
              t.transaction_datetime AS transactionDate
       FROM transactions t LEFT JOIN applications a ON a.phone = t.phone AND a.game_room_id = t.game_room_id
       WHERE ${filter.sql}
       ORDER BY t.transaction_datetime DESC, t.transaction_id DESC
       LIMIT ? OFFSET ?`,
      [...filter.params, pageSize, (page - 1) * pageSize],
    );
    // The completed deposits of the chosen dates, or of today (US Eastern days). The other filters
    // only change the list.
    const today = easternDateString();
    const days = depositDays(req.query, today);
    const range = transactionWhere({ dateFrom: days.from, dateTo: days.to }, roomId);
    const [[sum]] = await db.query(
      `SELECT COUNT(*) AS deposits, COALESCE(SUM(t.transaction_amount), 0) AS amount FROM transactions t
       WHERE ${range.sql} AND ${COMPLETED_DEPOSIT_SQL}`,
      range.params,
    );
    return res.status(200).json({ success: true, transactions: withEasternTimes(transactions, 'transactionDate'), pagination: { page, pageSize, pageCount, total: Number(total) }, depositTotal: { ...days, isToday: days.from === today && days.to === today, deposits: Number(sum?.deposits || 0), amount: Number(sum?.amount || 0) } });
  } catch (error) {
    console.error('load supervisor transactions failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load transactions.' });
  }
});

app.get('/api/supervisor/tier-configuration', requireSupervisorAuth, async (req, res) => {
  try {
    const [tiers] = await db.query(
      'SELECT tier_name AS name, minimum_volume AS minimum FROM tier_thresholds WHERE game_room_id = ? ORDER BY minimum_volume ASC, tier_name ASC',
      [requestRoomId(req)],
    );
    return res.status(200).json({ success: true, tiers });
  } catch (error) {
    console.error('load supervisor tier configuration failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load tier configuration.' });
  }
});

app.get('/api/supervisor/customers/:phone/mission-rewards', requireSupervisorAuth, requirePlayerInRoom, async (req, res) => {
  const phone = normalizePhone(req.params.phone);
  const requestedPage = Number.parseInt(req.query.page, 10) || 1;
  const pageSize = 25;

  try {
    const roomId = requestRoomId(req);
    const [customers] = await db.query('SELECT phone FROM applications WHERE phone = ? AND game_room_id = ? LIMIT 1', [phone, roomId]);
    if (!customers[0]) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer profile not found.' });
    }

    const [[{ total }]] = await db.query(
      `SELECT (SELECT COUNT(*) FROM customer_points_ledger WHERE phone = ? AND game_room_id = ?)
            + (SELECT COUNT(*) FROM deposit_points WHERE phone = ? AND game_room_id = ? AND points > 0)
            + (SELECT COUNT(*) FROM promo_awards WHERE phone = ? AND game_room_id = ? AND status = 'given')
            + (SELECT COUNT(*) FROM daily_spins WHERE phone = ? AND game_room_id = ?)
            + (SELECT COUNT(*) FROM mini_game_runs WHERE phone = ? AND game_room_id = ? AND points > 0)
            + (SELECT COUNT(*) FROM feed_comment_awards WHERE phone = ? AND game_room_id = ? AND status = 'given')
            + (SELECT COUNT(*) FROM manual_points WHERE phone = ? AND game_room_id = ? AND status = 'given')
            + (SELECT COUNT(*) FROM moved_points WHERE phone = ? AND game_room_id = ? AND points > 0)
            + (SELECT COUNT(*) FROM (${CASHBACK_POINTS_SQL}) cashback) AS total`,
      Array(9).fill([phone, roomId]).flat(),
    );
    const pageCount = Math.max(1, Math.ceil(Number(total) / pageSize));
    const page = Math.min(Math.max(requestedPage, 1), pageCount);
    const [rewards] = await db.query(
      `SELECT CONCAT('mission-', ledger.id) AS id, ledger.points,
              DATE_FORMAT(ledger.activity_date, '%Y-%m-%d') AS activityDate,
              ledger.created_at AS awardedAt,
              COALESCE(ledger.mission_title, mission.title) AS missionTitle,
              ledger.mission_title IS NULL AS usesCurrentMissionTitle, NULL AS deposit, NULL AS promo
       FROM customer_points_ledger ledger
       JOIN daily_missions mission ON mission.id = ledger.mission_id
       WHERE ledger.phone = ? AND ledger.game_room_id = ?
       UNION ALL
       SELECT CONCAT('deposit-', transaction_id), points, DATE_FORMAT(deposited_at, '%Y-%m-%d'), created_at, NULL, 0, deposit, NULL
       FROM deposit_points WHERE phone = ? AND game_room_id = ? AND points > 0
       UNION ALL
       SELECT CONCAT('promo-', id), points, DATE_FORMAT(deposited_at, '%Y-%m-%d'), created_at, NULL, 0, deposit, kind
       FROM promo_awards WHERE phone = ? AND game_room_id = ? AND status = 'given'
       UNION ALL
       SELECT CONCAT('spin-', id), points, DATE_FORMAT(spin_day, '%Y-%m-%d'), created_at, NULL, 0, NULL, 'daily_spin'
       FROM daily_spins WHERE phone = ? AND game_room_id = ?
       UNION ALL
       SELECT CONCAT('game-', id), points, DATE_FORMAT(created_at, '%Y-%m-%d'), created_at, NULL, 0, NULL, CONCAT('mini_game:', game)
       FROM mini_game_runs WHERE phone = ? AND game_room_id = ? AND points > 0
       UNION ALL
       SELECT CONCAT('comment-', id), points, DATE_FORMAT(created_at, '%Y-%m-%d'), created_at, NULL, 0, NULL, 'comment_reward'
       FROM feed_comment_awards WHERE phone = ? AND game_room_id = ? AND status = 'given'
       UNION ALL
       SELECT CONCAT('hand-', id), points, DATE_FORMAT(created_at, '%Y-%m-%d'), created_at, NULL, 0, NULL, IF(request_key LIKE 'monthly:%', 'monthly_board', 'by_hand')
       FROM manual_points WHERE phone = ? AND game_room_id = ? AND status = 'given'
       UNION ALL
       SELECT CONCAT('moved-', id), points, DATE_FORMAT(created_at, '%Y-%m-%d'), created_at, NULL, 0, NULL, 'moved'
       FROM moved_points WHERE phone = ? AND game_room_id = ? AND points > 0
       UNION ALL
       SELECT CONCAT('cashback-', transaction_id), points, DATE_FORMAT(deposited_at, '%Y-%m-%d'), created_at, NULL, 0, deposit, 'cashback'
       FROM (${CASHBACK_POINTS_SQL}) cashback
       ORDER BY activityDate DESC, awardedAt DESC, id DESC
       LIMIT ? OFFSET ?`,
      [...Array(9).fill([phone, roomId]).flat(), pageSize, (page - 1) * pageSize],
    );
    return res.status(200).json({
      success: true,
      rewards: rewards.map((reward) => ({
        id: reward.id,
        points: Number(reward.points),
        activityDate: reward.activityDate,
        awardedAt: reward.awardedAt,
        description: reward.promo === 'daily_spin' ? 'Daily Spin' : reward.promo?.startsWith('mini_game:') ? `Won in ${miniGames.gameName(reward.promo.slice(10))}` : reward.promo === 'comment_reward' ? 'Reward for commenting on a post' : reward.promo === 'by_hand' ? 'Added by hand' : reward.promo === 'moved' ? 'Moved from their other game room' : reward.promo === 'monthly_board' ? 'Gift from the monthly leaderboard' : reward.promo === 'cashback' ? `Cashback on a deposit of $${Number(reward.deposit).toLocaleString('en-US')}` : reward.promo === 'login_bonus' ? promos.NAMES.login_bonus : reward.promo ? `${promos.NAMES[reward.promo]} on a deposit of $${Number(reward.deposit).toLocaleString('en-US')}` : reward.deposit == null ? `Daily Mission Reward - ${reward.missionTitle}` : `Points on a deposit of $${Number(reward.deposit).toLocaleString('en-US')}`,
        usesCurrentMissionTitle: Boolean(reward.usesCurrentMissionTitle),
      })),
      pagination: { page, pageSize, pageCount, total: Number(total) },
    });
  } catch (error) {
    console.error('load supervisor mission rewards failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load mission rewards.' });
  }
});

app.get('/api/internal/customers/:phone/profile', requireAuth(), requirePlayerInRoom, async (req, res) => {
  if (!['basic', 'supervisor'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }

  const phone = normalizePhone(req.params.phone);
  const requestedPage = Number.parseInt(req.query.page, 10) || 1;
  const pageSize = 25;

  try {
    const [applicationRows] = await db.query(
      `SELECT name, phone, email, player_mobile_id AS playerMobileId,
              player_id AS playerId, IF(left_at IS NULL, status, 'left') AS status
       FROM applications WHERE phone = ? AND game_room_id = ? LIMIT 1`,
      [phone, requestRoomId(req)]
    );
    const application = applicationRows[0];

    if (!application) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer profile not found.' });
    }

    const [usageRows] = await db.query(
      `SELECT ${shownTierSql('')} AS rewardTier,
              COALESCE(lifetime_transaction_volume, 0) AS lifetimeVolume,
              COALESCE(period_volume, 0) AS periodVolume,
              DATE_FORMAT(period_ends, '%Y-%m-%d') AS periodEnds,
              ${completedCountSql('customer_usage')} AS transactionCount,
              last_activity_at AS lastActivityAt,
              COALESCE(send_total, 0) AS sendTotal,
              COALESCE(receive_total, 0) AS receiveTotal
       FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
      [phone, requestRoomId(req)]
    );
    const usage = usageRows[0] || {
      rewardTier: 'Bronze', lifetimeVolume: 0, periodVolume: 0, periodEnds: null, transactionCount: 0, lastActivityAt: null,
      sendTotal: 0, receiveTotal: 0,
    };
    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM transactions WHERE phone = ? AND game_room_id = ? AND ${SHOWN_TRANSACTIONS_SQL}`,
      [phone, requestRoomId(req)]
    );
    const pageCount = Math.max(1, Math.ceil(Number(total) / pageSize));
    const page = Math.min(Math.max(requestedPage, 1), pageCount);
    const offset = (page - 1) * pageSize;
    const [transactions] = await db.query(
      `SELECT transaction_id AS transactionId, transaction_datetime AS transactionDate,
              transaction_type AS type, transaction_amount AS amount, transaction_amount_sats AS amountSats,
              transaction_status AS status, transaction_system AS transactionSystem, gr_name AS grName
       FROM transactions WHERE phone = ? AND game_room_id = ? AND ${SHOWN_TRANSACTIONS_SQL}
       ORDER BY transaction_datetime DESC, transaction_id DESC
       LIMIT ? OFFSET ?`,
      [phone, requestRoomId(req), pageSize, offset]
    );

    const eventKey = /^[a-zA-Z0-9-]{1,64}$/.test(String(req.query.viewId || '')) ? req.query.viewId : null;
    await writeAuditLog(req.user, 'customer_profile_viewed', 'customer', phone, { page }, db, eventKey);

    return res.status(200).json({
      success: true,
      application,
      usage: withEasternTimes([usage], 'lastActivityAt')[0],
      transactions: withEasternTimes(transactions, 'transactionDate'),
      pagination: { page, pageSize, pageCount, total: Number(total) },
    });
  } catch (error) {
    console.error('load internal customer profile failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load customer profile.' });
  }
});

// POST is accepted too because some reverse proxies block PATCH.
app.all('/api/internal/customers/:phone/status', (req, res, next) => (
  ['PATCH', 'POST'].includes(req.method) ? next() : res.status(405).json({ success: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' })
), requireAuth(), requirePlayerInRoom, async (req, res) => {
  if (!['basic', 'supervisor'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }

  const status = String(req.body?.status || '').toLowerCase();
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ success: false, code: 'INVALID_STATUS', message: 'Status must be approved or rejected.' });
  }

  const phone = normalizePhone(req.params.phone);
  try {
    const roomId = requestRoomId(req);
    const [rows] = await db.query('SELECT status, left_at FROM applications WHERE phone = ? AND game_room_id = ? LIMIT 1', [phone, roomId]);
    if (!rows[0]) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer profile not found.' });
    }
    if (rows[0].left_at) {
      return res.status(409).json({ success: false, code: 'PLAYER_LEFT', message: 'This player is not in your game room any more. They can ask to join again.' });
    }
    // A new player is approved or rejected on the approval page, by a supervisor or whom the room's master chose for it.
    if (req.user.role === 'basic' && rows[0].status === 'pending_review') {
      return res.status(403).json({ success: false, code: 'NO_ACCESS', message: 'This player is waiting for approval. Please ask your supervisor.' });
    }
    if (rows[0].status === status) {
      return res.status(200).json({ success: true, status });
    }

    await db.query(
      'UPDATE applications SET status = ?, reviewed_at = NOW(), review_decision = ?, review_reviewer = ? WHERE phone = ? AND game_room_id = ?',
      [status, status, req.user.name || req.user.username || 'PayFe Operations', phone, roomId]
    );
    // Deposits PayFe already saved for this player now count for rewards.
    if (status === 'approved') {
      if (rows[0].status === 'pending_review') await keepClock(db, phone, roomId);
      await giveFreeDays(db, roomId, { phone });
      await flagPlayerForPayfeRewards(db, phone, roomId);
    }
    await writeAuditLog(req.user, 'customer_status_changed', 'customer', phone, {
      previousStatus: rows[0].status,
      newStatus: status,
      reason: 'manual_status_change',
    });
    return res.status(200).json({ success: true, status });
  } catch (error) {
    console.error('update customer status failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update customer status.' });
  }
});

app.get('/api/tier-thresholds', requireAuth(), async (req, res) => {
  if (!['supervisor', 'basic'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }

  try {
    const conn = await db.getConnection();
    try {
      return res.status(200).json({ success: true, thresholds: await getTierThresholds(conn, requestRoomId(req)), periodDays: await getPeriodDays(conn, requestRoomId(req)) });
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('load tier thresholds failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load tier thresholds.' });
  }
});

// Only the master, and whom the master handed it to, changes the tier thresholds; other staff see them.
app.put('/api/tier-thresholds', requireAuth(), requireMaster, async (req, res) => {
  const thresholds = (req.body?.thresholds || []).map((tier) => ({ name: tier.name, minimum: Number(tier.minimum) }));
  if (!validateThresholds(thresholds) || thresholds.some((tier) => !Number.isFinite(tier.minimum) || tier.minimum < 0)) {
    return res.status(400).json({ success: false, code: 'INVALID_THRESHOLDS', message: 'Tier thresholds must contain Bronze, Silver, Gold and Diamond in increasing order.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const roomId = requestRoomId(req);
    for (const tier of thresholds) {
      await conn.query('UPDATE tier_thresholds SET minimum_volume = ? WHERE game_room_id = ? AND tier_name = ?', [tier.minimum, roomId, tier.name]);
    }
    // Only this room's players move: other rooms keep their own thresholds.
    const changes = await recountPlayers(conn, roomId, { thresholds: await getTierThresholds(conn, roomId) });
    for (const usage of changes) {
      const nextTier = usage.tier;
      if (usage.previousTier !== nextTier) {
        const free = await freeTierNow(conn, roomId, usage.phone);
        const [shownBefore, shownNow] = [usage.previousTier, nextTier].map((tier) => seenTier(tier, free, usage.override, usage.up));
        if (shownBefore !== shownNow) await createTierChangeNotification({
          connection: conn,
          phone: usage.phone,
          gameRoomId: roomId,
          previousTier: shownBefore,
          newTier: shownNow,
        });
        await writeAuditLog(req.user, 'customer_tier_changed', 'customer', usage.phone, {
          previousTier: usage.previousTier,
          newTier: nextTier,
          reason: 'threshold_update',
        }, conn);
      }
    }
    await writeAuditLog(req.user, 'tier_thresholds_updated', 'tier_configuration', null, { thresholds }, conn);
    await conn.commit();
    return res.status(200).json({ success: true, thresholds });
  } catch (error) {
    await conn.rollback();
    console.error('update tier thresholds failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update tier thresholds.' });
  } finally {
    conn.release();
  }
});

// How many days a tier lasts, and how long deposits add up. Players keep the
// period they are in; the new length counts for periods that start from now on.
app.put('/api/tier-period', requireSupervisorAuth, requireMaster, async (req, res) => {
  const days = req.body?.days;
  if (!validPeriodDays(days)) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Enter a whole number of days from ${MIN_DAYS} to ${MAX_DAYS}.` });
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const roomId = requestRoomId(req);
    const previousDays = await getPeriodDays(conn, roomId);
    if (days !== previousDays) {
      await setPeriodDays(conn, roomId, days, req.user.name || req.user.username || 'Supervisor');
      await writeAuditLog(req.user, 'tier_period_updated', 'tier_configuration', null, { previousDays, days }, conn);
    }
    await conn.commit();
    return res.json({ success: true, periodDays: days });
  } catch (error) {
    await conn.rollback();
    console.error('update tier period failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the number of days.' });
  } finally {
    conn.release();
  }
});

app.get('/api/review/customers/manual-tiers', requireSupervisorAuth, async (req, res) => {
  try {
    const [customers] = await db.query(
            `SELECT a.name, a.phone, u.tier_override AS rewardTier, u.tier_override_up AS movedUp,
              u.reward_tier AS originalTier,
              u.lifetime_transaction_volume AS lifetimeVolume,
              u.period_volume AS periodVolume,
              u.transaction_count AS transactionCount,
              u.last_activity_at AS lastActivityAt,
              u.tier_override_by AS changedBy
       FROM customer_usage u
       JOIN applications a ON a.phone = u.phone AND a.game_room_id = u.game_room_id
       WHERE u.game_room_id = ? AND u.tier_override IS NOT NULL
       ORDER BY u.updated_at DESC, a.name ASC`,
      [requestRoomId(req)],
    );
    return res.status(200).json({ success: true, customers: withEasternTimes(customers, 'lastActivityAt') });
  } catch (error) {
    console.error('load manually changed customer tiers failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load manually changed customer tiers.' });
  }
});

app.post('/api/review/customers/:phone/tier', requireSupervisorAuth, requireMaster, requirePlayerInRoom, async (req, res) => {
  const tier = String(req.body?.tier || '');
  if (!Object.prototype.hasOwnProperty.call(TIER_RANK, tier)) {
    return res.status(400).json({ success: false, code: 'INVALID_TIER', message: 'Select a valid customer tier.' });
  }

  try {
    const conn = await db.getConnection();
    try {
      const [usageRows] = await conn.query(
        `SELECT reward_tier, tier_override, ${shownTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
        [normalizePhone(req.params.phone), requestRoomId(req)],
      );
      if (!usageRows[0]) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Customer usage not found.' });
      const automaticTier = usageRows[0].reward_tier;
      // Back to the tier of their deposits: the same as Revert to Normal.
      if (tier === automaticTier && usageRows[0].tier_override) return await revertCustomerTier(req, res);
      if (tier === automaticTier) {
        return res.status(400).json({ success: false, code: 'SAME_TIER', message: `This player is already ${tier}. Choose another tier.` });
      }
      await conn.query(
        'UPDATE customer_usage SET tier_override = ?, tier_override_up = ?, tier_override_by = ? WHERE phone = ? AND game_room_id = ?',
        [tier, TIER_RANK[tier] > TIER_RANK[automaticTier] ? 1 : 0, req.user.name || req.user.username || 'Supervisor', normalizePhone(req.params.phone), requestRoomId(req)]
      );
      const [[now]] = await conn.query(`SELECT ${shownTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = ?`, [normalizePhone(req.params.phone), requestRoomId(req)]);
      if (tier === 'Diamond') await showAgain(conn, normalizePhone(req.params.phone), requestRoomId(req));
      // Only what the player sees change is news: free days can already give them more.
      await createTierChangeNotification({
        connection: conn,
        phone: normalizePhone(req.params.phone),
        gameRoomId: requestRoomId(req),
        previousTier: usageRows[0].shown,
        newTier: now.shown,
      });
      await writeAuditLog(req.user, 'customer_tier_changed', 'customer', normalizePhone(req.params.phone), {
        previousTier: usageRows[0].tier_override || usageRows[0].reward_tier,
        newTier: tier,
        automaticTier,
        reason: 'manual_override',
      }, conn);
      return res.status(200).json({ success: true, tier, shownTier: now.shown });
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('update customer tier failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update customer tier.' });
  }
});

async function revertCustomerTier(req, res) {
  const phone = normalizePhone(req.params.phone);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [usageRows] = await conn.query(
      `SELECT reward_tier, tier_override, ${shownTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = ? AND tier_override IS NOT NULL`,
      [phone, requestRoomId(req)]
    );
    if (!usageRows[0]) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NO_TIER_OVERRIDE', message: 'No manual tier override exists for this customer.' });
    }

    const tier = usageRows[0].reward_tier;
    await conn.query(
      'UPDATE customer_usage SET tier_override = NULL, tier_override_up = 0, tier_override_by = NULL WHERE phone = ? AND game_room_id = ?',
      [phone, requestRoomId(req)]
    );
    const [[now]] = await conn.query(`SELECT ${shownTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = ?`, [phone, requestRoomId(req)]);
    if (tier === 'Diamond') await showAgain(conn, phone, requestRoomId(req));
    await createTierChangeNotification({
      connection: conn,
      phone,
      gameRoomId: requestRoomId(req),
      previousTier: usageRows[0].shown,
      newTier: now.shown,
    });
    await writeAuditLog(req.user, 'customer_tier_changed', 'customer', phone, {
      previousTier: usageRows[0].tier_override || usageRows[0].reward_tier,
      newTier: tier,
      reason: 'manual_override_reverted',
    }, conn);
    await conn.commit();
    return res.status(200).json({ success: true, tier, shownTier: now.shown });
  } catch (error) {
    await conn.rollback();
    console.error('revert customer tier override failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to revert customer tier.' });
  } finally {
    conn.release();
  }
}
app.post('/api/review/customers/:phone/tier/revert', requireSupervisorAuth, requireMaster, requirePlayerInRoom, revertCustomerTier);

async function openApplication(req, res) {
  try {
    const application = await getApplication(req.params.phone, requestRoomId(req));

    if (!application) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Application not found.' });
    }

    await writeAuditLog(req.user, 'customer_profile_viewed', 'customer', application.phone, { source: 'application_review' });

    return res.status(200).json({ success: true, application });
  } catch (error) {
    console.error('get application failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load application.', error: error.message });
  }
}
app.get('/api/review/applications/:phone', requireSupervisorAuth, requirePlayerInRoom, openApplication);

async function saveApplication(req, res) {
  if (!['basic', 'supervisor'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }

  try {
    const previousApplication = await getApplication(req.params.phone, requestRoomId(req));
    const result = await updateApplication(req.params.phone, requestRoomId(req), req.body || {});

    if (!result.success) {
      const statusCode = result.code === 'NOT_FOUND' ? 404 : 409;
      return res.status(statusCode).json({
        ...result,
        message: result.code === 'REVIEW_CLOSED'
          ? 'Only pending or approved customer profiles can be edited.'
          : result.code === 'INVALID_PLAYER_ID'
            ? 'Player ID must be numeric.'
          : 'Application not found.',
      });
    }

    const editableFields = ['name', 'email', 'playerMobileId', 'playerId', 'facebook', 'instagram', 'telegram'];
    const changes = Object.fromEntries(editableFields
      .filter((field) => req.body?.[field] !== undefined && String(previousApplication?.[field] ?? '') !== String(result.application[field] ?? ''))
      .map((field) => [field, { from: previousApplication?.[field] ?? '', to: result.application[field] ?? '' }]));
    if (Object.keys(changes).length) {
      await writeAuditLog(req.user, 'customer_profile_edited', 'customer', result.application.phone, { changes });
    }

    return res.status(200).json({
      success: true,
      message: 'Application details updated.',
      application: result.application,
    });
  } catch (error) {
    console.error('update application failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update application.', error: error.message });
  }
}
app.patch('/api/review/applications/:phone', requireAuth(), requirePlayerInRoom, saveApplication);

async function decideOnApplication(req, res) {
  try {
    const decision = String(req.body?.decision || '').toLowerCase();
    const reviewer = req.user.name || req.user.username || (req.user.role === 'basic' ? 'Basic user' : 'Supervisor');
    const result = await decideApplication(req.params.phone, requestRoomId(req), decision, reviewer);

    if (!result.success) {
      let statusCode = 400;

      if (result.code === 'NOT_FOUND') statusCode = 404;
      if (result.code === 'REVIEW_CLOSED') statusCode = 409;

      return res.status(statusCode).json({
        ...result,
        message: result.code === 'INVALID_DECISION'
          ? 'Decision must be Approved or Rejected.'
          : result.code === 'MISSING_REQUIRED_FIELDS'
            ? 'Player ID and Player Mobile ID are required before approval.'
            : result.code === 'REVIEW_CLOSED'
              ? 'This application has already been reviewed.'
              : 'Application not found.',
      });
    }

    await writeAuditLog(req.user, result.application.status === 'approved' ? 'application_approved' : 'application_rejected', 'customer', result.application.phone, {
      decision: result.application.status,
    });

    const sms = await sendReviewDecisionSms(result.application.phone, result.application.status);

    return res.status(200).json({
      success: true,
      message: `Application ${result.application.status}.`,
      application: result.application,
      sms,
    });
  } catch (error) {
    console.error('application decision failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to complete review decision.', error: error.message });
  }
}
app.post('/api/review/applications/:phone/decision', requireSupervisorAuth, requirePlayerInRoom, decideOnApplication);

// The same for a basic user the room's master chose for it: only players who are waiting for approval.
const onlyWaiting = async (req, res, next) => {
  try {
    const application = await getApplication(req.params.phone, requestRoomId(req));
    if (application?.status === 'pending_review') return next();
    return res.status(409).json({ success: false, code: 'REVIEW_CLOSED', message: 'This application has already been reviewed.' });
  } catch (error) {
    console.error('check application failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load this application.' });
  }
};
app.get('/api/basic/approvals', requireApproverAuth, async (req, res) => {
  try {
    return res.json({ success: true, applications: await listApplications('pending_review', requestRoomId(req)) });
  } catch (error) {
    console.error('list waiting players failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load applications.' });
  }
});
app.get('/api/basic/approvals/:phone', requireApproverAuth, requirePlayerInRoom, onlyWaiting, openApplication);
app.patch('/api/basic/approvals/:phone', requireApproverAuth, requirePlayerInRoom, onlyWaiting, saveApplication);
app.post('/api/basic/approvals/:phone/decision', requireApproverAuth, requirePlayerInRoom, onlyWaiting, decideOnApplication);

app.use('/api/member-approvals', memberApprovals({ requirePlayerInRoom, onlyWaiting, openApplication, saveApplication, decideOnApplication }));

// The name of the uploaded file, sent URL-encoded so any language works. Only kept for the history.
function uploadFileName(header) {
  try {
    return decodeURIComponent(String(header || '')).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  } catch {
    return '';
  }
}

// Past P3M uploads of this game room, from the audit log. Older ones have no file name.
app.get('/api/supervisor/uploads', requireSupervisorAuth, async (req, res) => {
  const pageSize = 10;
  try {
    const roomId = requestRoomId(req);
    const [[{ total }]] = await db.query(
      "SELECT COUNT(*) AS total FROM audit_logs WHERE game_room_id = ? AND action = 'transaction_csv_uploaded'",
      [roomId],
    );
    const pageCount = Math.max(1, Math.ceil(Number(total) / pageSize));
    const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), pageCount);
    const [rows] = await db.query(
      `SELECT id, actor_name AS uploadedBy, details, created_at AS uploadedAt
       FROM audit_logs
       WHERE game_room_id = ? AND action = 'transaction_csv_uploaded'
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      [roomId, pageSize, (page - 1) * pageSize],
    );
    const uploads = rows.map(({ details, ...row }) => {
      const counts = (typeof details === 'string' ? JSON.parse(details) : details) || {};
      return {
        ...row,
        fileName: counts.fileName || null,
        imported: Number(counts.imported || 0),
        duplicates: Number(counts.duplicates || 0),
        unmatched: Number(counts.unmatched || 0),
        invalid: Number(counts.invalid || 0),
        // Made before the player signed up, or already coming from PayFe.
        leftOut: Number(counts.beforeSignup || 0) + Number(counts.fromPayfe || 0) + Number(counts.whileFrozen || 0),
      };
    });
    return res.status(200).json({ success: true, uploads, pagination: { page, pageSize, pageCount, total: Number(total) } });
  } catch (error) {
    console.error('load upload history failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load upload history.' });
  }
});

app.post('/api/uploads/transactions', requireSupervisorAuth, async (req, res) => {
  try {
    const csv = typeof req.body === 'string' ? req.body : req.body?.csv;
    const result = await importTransactions(csv, req.user, requestRoomId(req), { fileName: uploadFileName(req.header('x-file-name')) });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.status(200).json({ success: true, message: 'Transaction upload processed.', ...result });
  } catch (error) {
    console.error('transaction upload failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to process transaction upload.' });
  }
});

app.get('/', (req, res) => {
  res.json({ message: 'P4P server is running' });
});

app.use((error, req, res, next) => {
  if (error.type === 'entity.too.large' && req.path === '/api/uploads/transactions') {
    return res.status(413).json({ success: false, code: 'FILE_TOO_LARGE', message: 'That file is too big. The limit is 10 MB.' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, code: 'IMAGE_TOO_LARGE', message: 'Profile images must be 5 MB or smaller.' });
  }

  return next(error);
});

async function startServer() {
  await migrateDatabase();
  await startTierDayJobs();
  startChatRetention();
  startChatStrikes();
  supervisorStrikes.startSupervisorStrikes();
  startFeedCleanup();
  signupProblems.startProblemCleanup();
  internetNumbers.startJobs();
  startBirthdayJobs();
  roomOwner.startRoomJobs();
  await startWelcomeMonthJobs();
  startPayfeSync();
  referrals.startReferralJobs();
  promos.startPromoJobs();
  startPhotoCleaning();
  pushNotifications.startPushJobs();
  disabledAccounts.startAccountJobs();
  monthlyBoard.startMonthlyBoard();
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Database migration failed. Server was not started.', error);
    process.exitCode = 1;
  });
}

module.exports = { app, startServer };
