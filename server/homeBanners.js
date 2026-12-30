const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { validateFile } = require('./supportChat');
const { DEFAULT_GAME_ROOM_ID, OWNER_IN_ROOM_SQL, requestRoomId } = require('./gameRooms');

// Sliding banners at the top of the customer home screen. Players see the switched-on
// banners in order; only the master supervisor account can add, order, hide or delete them.
// Each game room has its own banners and community name, set by that room's master account.

const MAX_BANNERS = 6;
const MAX_COMMUNITY_NAME = 40;
const { mayManage } = require('./staffAccess');
const COMMUNITY_NAME_KEY = 'community_name';
const MAX_BANNER_BYTES = 5 * 1024 * 1024;
const BANNER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const router = express.Router();

async function isMasterSupervisor(id, gameRoomId) {
  const [[row]] = await db.query(
    `SELECT (is_master = 1 OR is_platform_owner = 1) AS is_master FROM supervisors
     WHERE id = ? AND is_active = 1 AND (game_room_id = ? OR (${OWNER_IN_ROOM_SQL}))`,
    [id, gameRoomId, gameRoomId],
  );
  return Boolean(Number(row?.is_master));
}

// Whoever sent this request may do a master's work: the master, or a basic user the master handed it to.
// A basic user's number says nothing about the supervisor with the same number.
async function mayActAsMaster(req) {
  if (req.user?.role === 'basic') return mayManage(req.staffAccess, req.originalUrl);
  return req.user?.role === 'supervisor' && isMasterSupervisor(req.user.id, requestRoomId(req));
}

// Checked against the database on every request, so taking master away works at once.
async function requireMaster(req, res, next) {
  try {
    if (await mayActAsMaster(req)) return next();
    return res.status(403).json({ success: false, code: 'MASTER_ONLY', message: 'Only the master account can change banners.' });
  } catch (error) {
    console.error('check master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

// The version is the time the banner last changed plus a signature. A hidden banner's picture
// is served only to an address carrying that signature, which only its own room's master gets,
// so nobody can walk banner numbers to see another room's hidden (unreleased) banners.
function signVersion(id, changedAt) {
  return crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update(`banner:${id}:${changedAt}`).digest('hex').slice(0, 20);
}

function version(row) {
  const changedAt = new Date(row.updated_at).getTime() || 0;
  return `${changedAt}.${signVersion(row.id, changedAt)}`;
}

function versionMatches(row, value) {
  const expected = version(row);
  const given = String(value || '');
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

async function allBanners(gameRoomId) {
  const [rows] = await db.query(
    'SELECT id, image_type, is_active, sort_order, created_by, created_at, updated_at, LENGTH(image_data) AS bytes FROM home_banners WHERE game_room_id = ? ORDER BY sort_order, id',
    [gameRoomId],
  );
  return rows.map((row) => ({
    id: row.id,
    version: version(row),
    isActive: Boolean(Number(row.is_active)),
    createdBy: row.created_by,
    createdAt: row.created_at,
    bytes: Number(row.bytes || 0),
  }));
}

// The community name shown in bold under the banners. Empty means nothing is shown.
async function getCommunityName(conn, gameRoomId) {
  const [[row]] = await conn.query(
    'SELECT setting_value FROM site_settings WHERE game_room_id = ? AND setting_key = ?',
    [gameRoomId, COMMUNITY_NAME_KEY],
  );
  return row?.setting_value || '';
}

function cleanCommunityName(value) {
  if (typeof value !== 'string') return null;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function bannerLabel(banners, id) {
  const index = banners.findIndex((banner) => String(banner.id) === String(id));
  return index >= 0 ? `Banner ${index + 1}` : `Banner ${id}`;
}

// ---------- Players ----------

router.get('/', requireCustomerAuth, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, updated_at FROM home_banners WHERE game_room_id = ? AND is_active = 1 ORDER BY sort_order, id LIMIT ?',
      [requestRoomId(req), MAX_BANNERS],
    );
    return res.json({
      success: true,
      communityName: await getCommunityName(db, requestRoomId(req)),
      // The scenes made for Damian's own banners play only in Freeplay Kingz (2026-12-30).
      ownScenes: requestRoomId(req) === DEFAULT_GAME_ROOM_ID,
      banners: rows.map((row) => ({ id: row.id, version: version(row) })),
    });
  } catch (error) {
    console.error('load home banners failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load banners.' });
  }
});

// Images are public: an <img> cannot send a login token, and banners are meant to be seen.
// The version in the address changes whenever a banner changes, so browsers can cache them.
router.get('/:id/image', async (req, res) => {
  try {
    const [[row]] = await db.query('SELECT id, image_type, image_data, is_active, updated_at FROM home_banners WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).end();
    if (!Number(row.is_active) && !versionMatches(row, req.query.v)) return res.status(404).end();
    res.set('Content-Type', row.image_type);
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.send(row.image_data);
  } catch (error) {
    console.error('load banner image failed:', error);
    return res.status(500).end();
  }
});

// ---------- Master account ----------

router.get('/access', requireSupervisorAuth, async (req, res) => {
  try {
    return res.json({ success: true, isMaster: await mayActAsMaster(req) });
  } catch (error) {
    console.error('check banner access failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
});

router.get('/manage', requireSupervisorAuth, requireMaster, async (req, res) => {
  try {
    return res.json({
      success: true,
      maxBanners: MAX_BANNERS,
      maxCommunityName: MAX_COMMUNITY_NAME,
      communityName: await getCommunityName(db, requestRoomId(req)),
      banners: await allBanners(requestRoomId(req)),
    });
  } catch (error) {
    console.error('load banners for master failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load banners.' });
  }
});

router.post('/manage', requireSupervisorAuth, requireMaster,
  express.raw({ type: () => true, limit: MAX_BANNER_BYTES }),
  async (req, res) => {
    const type = String(req.header('content-type') || '').toLowerCase().split(';')[0];
    if (!BANNER_TYPES.has(type)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Upload a JPG, PNG or WebP image.' });
    }
    const problem = validateFile(type, req.body);
    if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[count]] = await conn.query('SELECT COUNT(*) AS total, COALESCE(MAX(sort_order), 0) AS last FROM home_banners WHERE game_room_id = ? FOR UPDATE',
        [requestRoomId(req)],
      );
      if (Number(count.total) >= MAX_BANNERS) {
        await conn.rollback();
        return res.status(409).json({ success: false, code: 'TOO_MANY', message: `You can have up to ${MAX_BANNERS} banners. Delete one first.` });
      }
      const createdBy = String(req.user.name || req.user.username || 'Supervisor').slice(0, 120);
      const [result] = await conn.query(
        'INSERT INTO home_banners (image_type, image_data, sort_order, created_by, game_room_id) VALUES (?, ?, ?, ?, ?)',
        [type, req.body, Number(count.last) + 1, createdBy, requestRoomId(req)],
      );
      await writeAuditLog(req.user, 'home_banner_added', 'home_banner', result.insertId, { bytes: req.body.length }, conn);
      await conn.commit();
      return res.json({ success: true, maxBanners: MAX_BANNERS, banners: await allBanners(requestRoomId(req)) });
    } catch (error) {
      await conn.rollback();
      console.error('add banner failed:', error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to add the banner.' });
    } finally {
      conn.release();
    }
  });

router.put('/manage/order', requireSupervisorAuth, requireMaster, express.json({ limit: '2kb' }), async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT id FROM home_banners WHERE game_room_id = ? FOR UPDATE', [requestRoomId(req)]);
    const existing = rows.map((row) => String(row.id));
    if (!ids || ids.length !== existing.length || new Set(ids).size !== ids.length || !ids.every((id) => existing.includes(id))) {
      await conn.rollback();
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'The banner list changed. Refresh and try again.' });
    }
    for (const [index, id] of ids.entries()) {
      await conn.query('UPDATE home_banners SET sort_order = ? WHERE id = ? AND game_room_id = ?', [index + 1, id, requestRoomId(req)]);
    }
    await writeAuditLog(req.user, 'home_banners_reordered', 'home_banner', null, { order: ids }, conn);
    await conn.commit();
    return res.json({ success: true, maxBanners: MAX_BANNERS, banners: await allBanners(requestRoomId(req)) });
  } catch (error) {
    await conn.rollback();
    console.error('reorder banners failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the order.' });
  } finally {
    conn.release();
  }
});

router.put('/manage/community-name', requireSupervisorAuth, requireMaster, express.json({ limit: '2kb' }), async (req, res) => {
  const name = cleanCommunityName(req.body?.name);
  if (name === null) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Type the community name.' });
  }
  if (name.length > MAX_COMMUNITY_NAME) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Keep the name to ${MAX_COMMUNITY_NAME} characters or fewer.` });
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await getCommunityName(conn, requestRoomId(req));
    const updatedBy = String(req.user.name || req.user.username || 'Supervisor').slice(0, 120);
    await conn.query(
      `INSERT INTO site_settings (game_room_id, setting_key, setting_value, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [requestRoomId(req), COMMUNITY_NAME_KEY, name, updatedBy],
    );
    if (before !== name) {
      await writeAuditLog(req.user, 'community_name_changed', 'site_setting', null, { from: before, to: name }, conn);
    }
    await conn.commit();
    return res.json({ success: true, communityName: name });
  } catch (error) {
    await conn.rollback();
    console.error('save community name failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the community name.' });
  } finally {
    conn.release();
  }
});

// Swap a banner's picture and keep its place in the order.
router.put('/manage/:id/image', requireSupervisorAuth, requireMaster,
  express.raw({ type: () => true, limit: MAX_BANNER_BYTES }),
  async (req, res) => {
    const type = String(req.header('content-type') || '').toLowerCase().split(';')[0];
    if (!BANNER_TYPES.has(type)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Upload a JPG, PNG or WebP image.' });
    }
    const problem = validateFile(type, req.body);
    if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
    try {
      const before = await allBanners(requestRoomId(req));
      // Bump updated_at by a second at least, so the new picture gets a new address and no old copy is shown.
      const [result] = await db.query(
        'UPDATE home_banners SET image_type = ?, image_data = ?, updated_at = GREATEST(CURRENT_TIMESTAMP, updated_at + INTERVAL 1 SECOND) WHERE id = ? AND game_room_id = ?',
        [type, req.body, req.params.id, requestRoomId(req)],
      );
      if (!result.affectedRows) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'That banner no longer exists.' });
      await writeAuditLog(req.user, 'home_banner_replaced', 'home_banner', req.params.id, { banner: bannerLabel(before, req.params.id), bytes: req.body.length });
      return res.json({ success: true, maxBanners: MAX_BANNERS, banners: await allBanners(requestRoomId(req)) });
    } catch (error) {
      console.error('replace banner failed:', error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to upload the new image.' });
    }
  });

router.put('/manage/:id', requireSupervisorAuth, requireMaster, express.json({ limit: '1kb' }), async (req, res) => {
  if (typeof req.body?.isActive !== 'boolean') {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose whether to show the banner.' });
  }
  try {
    const before = await allBanners(requestRoomId(req));
    const [result] = await db.query('UPDATE home_banners SET is_active = ? WHERE id = ? AND game_room_id = ?', [req.body.isActive ? 1 : 0, req.params.id, requestRoomId(req)]);
    if (!result.affectedRows) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'That banner no longer exists.' });
    await writeAuditLog(req.user, req.body.isActive ? 'home_banner_shown' : 'home_banner_hidden', 'home_banner', req.params.id, { banner: bannerLabel(before, req.params.id) });
    return res.json({ success: true, maxBanners: MAX_BANNERS, banners: await allBanners(requestRoomId(req)) });
  } catch (error) {
    console.error('update banner failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update the banner.' });
  }
});

router.delete('/manage/:id', requireSupervisorAuth, requireMaster, async (req, res) => {
  try {
    const before = await allBanners(requestRoomId(req));
    const [result] = await db.query('DELETE FROM home_banners WHERE id = ? AND game_room_id = ?', [req.params.id, requestRoomId(req)]);
    if (!result.affectedRows) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'That banner no longer exists.' });
    await writeAuditLog(req.user, 'home_banner_deleted', 'home_banner', req.params.id, { banner: bannerLabel(before, req.params.id) });
    return res.json({ success: true, maxBanners: MAX_BANNERS, banners: await allBanners(requestRoomId(req)) });
  } catch (error) {
    console.error('delete banner failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to delete the banner.' });
  }
});

module.exports = { router, MAX_BANNERS, MAX_COMMUNITY_NAME, isMasterSupervisor, mayActAsMaster, getCommunityName };
