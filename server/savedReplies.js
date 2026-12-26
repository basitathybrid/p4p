// Saved replies for the staff's support chat, like in Meta Business Suite: a name, a message, and
// if wanted a shortcut (typed as /shortcut) and a picture. A game room's supervisors and staff
// share one list and can all add, change and delete. Choosing one only fills the message box, so
// sending stays the chat's own job. Mounted behind the chat's sign-in checks (supportChat.js).
const express = require('express');
const db = require('./db');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');

const LIMITS = { title: 60, shortcut: 25, body: 3000, replies: 300, imageBytes: 2 * 1024 * 1024 };
const IMAGE_CHECKS = {
  'image/jpeg': (data) => data[0] === 255 && data[1] === 216 && data[2] === 255,
  'image/png': (data) => data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/webp': (data) => data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
};

const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const text = (value) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim() : '');

// The reply from the form, or what is wrong with it. image: undefined keeps the one there is,
// null takes it away.
function readReply(input) {
  const title = text(input?.title).replace(/\s+/g, ' ');
  const body = text(input?.body);
  const shortcut = text(input?.shortcut).replace(/^\/+/, '').toLowerCase();
  if (!title || title.length > LIMITS.title) return { error: `Give it a name of 1 to ${LIMITS.title} characters.` };
  if (!body || body.length > LIMITS.body) return { error: `Write a message of 1 to ${LIMITS.body} characters.` };
  if (shortcut && !/^[\p{L}\p{M}\p{N}_-]+$/u.test(shortcut)) return { error: 'A shortcut can only have letters, numbers and dashes, without spaces.' };
  if (shortcut.length > LIMITS.shortcut) return { error: `A shortcut can have up to ${LIMITS.shortcut} characters.` };
  const reply = { title, body, shortcut: shortcut || null };
  if (input.image === null) reply.image = null;
  else if (input.image !== undefined) {
    const { type, data } = input.image;
    const bytes = typeof data === 'string' ? Buffer.from(data, 'base64') : Buffer.alloc(0);
    if (!Object.hasOwn(IMAGE_CHECKS, type) || !IMAGE_CHECKS[type](bytes)) return { error: 'The picture must be a JPG, PNG or WebP.' };
    if (bytes.length > LIMITS.imageBytes) return { error: 'The picture must be 2 MB or smaller.' };
    reply.image = { type, bytes };
  }
  return { reply };
}

const COLUMNS = 'id, title, shortcut, body, image_type IS NOT NULL AS has_image, updated_by, UNIX_TIMESTAMP(updated_at) AS version';
const mapReply = (row) => ({
  id: Number(row.id), title: row.title, shortcut: row.shortcut || '', body: row.body, hasImage: Boolean(Number(row.has_image)),
  updatedBy: row.updated_by || '', version: Number(row.version),
});

const router = express.Router();
router.use((req, res, next) => (['supervisor', 'basic'].includes(req.user?.role) ? next() : refuse(res, 403, 'FORBIDDEN', 'Access denied.')));

const failed = (res, what, error) => {
  if (error.code === 'ER_DUP_ENTRY') return refuse(res, 409, 'SHORTCUT_TAKEN', 'Another saved reply already has this shortcut. Choose a different one.');
  console.error(`${what} failed:`, error);
  return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
};

const findReply = async (id, gameRoomId) => (await db.query(`SELECT ${COLUMNS} FROM support_saved_replies WHERE id = ? AND game_room_id = ?`, [Number(id) || 0, gameRoomId]))[0][0];
const missing = (res) => refuse(res, 404, 'NOT_FOUND', 'This saved reply is no longer there. Someone may have deleted it.');

// Also what the chat fills in for {my name} and {game room}.
router.get('/', async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const [[rows], [[room]]] = await Promise.all([
      db.query(`SELECT ${COLUMNS} FROM support_saved_replies WHERE game_room_id = ? ORDER BY title, id`, [gameRoomId]),
      db.query('SELECT name FROM game_rooms WHERE id = ?', [gameRoomId]),
    ]);
    return res.json({ success: true, replies: rows.map(mapReply), myName: req.user.name || '', gameRoom: room?.name || '' });
  } catch (error) {
    return failed(res, 'load saved replies', error);
  }
});

const readBody = express.json({ limit: '4mb' });

router.post('/', readBody, async (req, res) => {
  const { reply, error } = readReply(req.body);
  if (error) return refuse(res, 400, 'VALIDATION_ERROR', error);
  try {
    const gameRoomId = requestRoomId(req);
    const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM support_saved_replies WHERE game_room_id = ?', [gameRoomId]);
    if (Number(total) >= LIMITS.replies) return refuse(res, 409, 'TOO_MANY', `There can be up to ${LIMITS.replies} saved replies. Delete one you no longer use first.`);
    const [result] = await db.query(
      'INSERT INTO support_saved_replies (game_room_id, title, shortcut, body, image_type, image_data, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [gameRoomId, reply.title, reply.shortcut, reply.body, reply.image?.type || null, reply.image?.bytes || null, req.user.name || null, req.user.name || null],
    );
    await writeAuditLog(req.user, 'saved_reply_created', 'saved_reply', result.insertId, { name: reply.title, message: reply.body.slice(0, 200) });
    return res.status(201).json({ success: true, reply: mapReply(await findReply(result.insertId, gameRoomId)) });
  } catch (problem) {
    return failed(res, 'create saved reply', problem);
  }
});

router.put('/:id', readBody, async (req, res) => {
  const { reply, error } = readReply(req.body);
  if (error) return refuse(res, 400, 'VALIDATION_ERROR', error);
  try {
    const gameRoomId = requestRoomId(req);
    const before = await findReply(req.params.id, gameRoomId);
    if (!before) return missing(res);
    const picture = reply.image === undefined ? '' : ', image_type = ?, image_data = ?';
    await db.query(
      `UPDATE support_saved_replies SET title = ?, shortcut = ?, body = ?, updated_by = ?, updated_at = NOW()${picture} WHERE id = ? AND game_room_id = ?`,
      [reply.title, reply.shortcut, reply.body, req.user.name || null, ...(picture ? [reply.image?.type || null, reply.image?.bytes || null] : []), before.id, gameRoomId],
    );
    await writeAuditLog(req.user, 'saved_reply_updated', 'saved_reply', before.id, { name: reply.title, before: before.body.slice(0, 200), message: reply.body.slice(0, 200) });
    const saved = await findReply(before.id, gameRoomId);
    return saved ? res.json({ success: true, reply: mapReply(saved) }) : missing(res);
  } catch (problem) {
    return failed(res, 'update saved reply', problem);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const before = await findReply(req.params.id, gameRoomId);
    if (!before) return missing(res);
    await db.query('DELETE FROM support_saved_replies WHERE id = ? AND game_room_id = ?', [before.id, gameRoomId]);
    await writeAuditLog(req.user, 'saved_reply_deleted', 'saved_reply', before.id, { name: before.title, message: before.body.slice(0, 1000) });
    return res.json({ success: true });
  } catch (problem) {
    return failed(res, 'delete saved reply', problem);
  }
});

router.get('/:id/image', async (req, res) => {
  try {
    const [[row]] = await db.query('SELECT image_type, image_data FROM support_saved_replies WHERE id = ? AND game_room_id = ? AND image_type IS NOT NULL', [Number(req.params.id) || 0, requestRoomId(req)]);
    if (!row) return refuse(res, 404, 'NOT_FOUND', 'This picture is no longer there.');
    res.set({ 'Content-Type': row.image_type, 'X-Content-Type-Options': 'nosniff' });
    return res.send(row.image_data);
  } catch (problem) {
    return failed(res, 'load saved reply picture', problem);
  }
});

router.use((error, req, res, next) => (error.type === 'entity.too.large' ? refuse(res, 413, 'TOO_LARGE', 'The picture must be 2 MB or smaller.') : next(error)));

module.exports = { LIMITS, readReply, router };
