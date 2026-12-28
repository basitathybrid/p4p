// The player's own Facebook, Instagram and Telegram, written on their Perk Pass. The staff of the
// game room see them in Player Details.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');

const router = express.Router();
const SITES = {
  facebook: { name: 'Facebook', address: /^(?:https?:\/\/)?(?:[a-z]+\.)?(?:facebook|fb)\.com\//i },
  instagram: { name: 'Instagram', address: /^(?:https?:\/\/)?(?:[a-z]+\.)?instagram\.com\//i, handle: /^[a-z0-9._]{1,30}$/i },
  telegram: { name: 'Telegram', address: /^(?:https?:\/\/)?(?:t|telegram)\.me\//i, handle: /^[a-z0-9_]{3,32}$/i },
};

// { links } or { field, problem }. An Instagram or Telegram address is stored as its name only.
function readLinks(body) {
  const links = {};
  for (const [field, { name, address, handle }] of Object.entries(SITES)) {
    if (body?.[field] !== undefined && typeof body[field] !== 'string') return { field, problem: `Check your ${name} name.` };
    let value = String(body?.[field] || '').replace(/\s+/g, ' ').trim();
    if (value.length > 200 || /[<>"\\]/.test(value)) return { field, problem: `Check your ${name} name.` };
    if (handle) {
      value = value.replace(address, '').split(/[/?#]/)[0].replace(/^@/, '');
      if (value && !handle.test(value)) return { field, problem: `Enter your ${name} name, for example @yourname.` };
    } else if (/^https?:|\//i.test(value) && !address.test(value)) return { field, problem: `Enter your ${name} name or a link from facebook.com.` };
    links[field] = value;
  }
  return { links };
}

router.put('/', requireCustomerAuth, express.json({ limit: '4kb' }), async (req, res) => {
  const { links, field, problem } = readLinks(req.body);
  if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', field, message: problem });
  const [phone, gameRoomId] = [req.customerPhone, requestRoomId(req)];
  try {
    await db.query('UPDATE applications SET facebook = ?, instagram = ?, telegram = ? WHERE phone = ? AND game_room_id = ?',
      [links.facebook, links.instagram, links.telegram, phone, gameRoomId]);
    await writeAuditLog({ role: 'customer', name: 'Player (from the app)', gameRoomId }, 'player_social_links', 'customer', phone, {});
    return res.json({ success: true, links });
  } catch (error) {
    console.error('save social links failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save your links. Please try again.' });
  }
});

module.exports = { router, readLinks };
