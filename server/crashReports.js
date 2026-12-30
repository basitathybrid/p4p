// When the app breaks or does not load on someone's phone it says so here (client/index.html), one
// line in the API's log: search it for "app crash". Open to everyone, because the app may break before
// sign-in: so it is small, limited, and nothing that looks like a phone number, an email or a code stays.
const express = require('express');

const KINDS = ['crash', 'start', 'not-loaded', 'slow'];
const MOST_AN_HOUR = 60;

// Pure: the line for the log, or null when it is not a report of ours.
function crashLine(body, userAgent = '') {
  if (!body || !KINDS.includes(body.kind)) return null;
  const clean = (value, length) => String(typeof value === 'string' ? value : '')
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/[^\s@"']+@[^\s@"']+\.[^\s@"']+/g, '<email>')
    .replace(/\?[^\s:)]*/g, '')
    .replace(/eyJ[\w.-]+/g, '<code>')
    .replace(/\+?\d[\d ()-]{5,}\d/g, '<number>')
    .replace(/\s+/g, ' ').trim().slice(0, length);
  const at = Date.parse(body.at);
  return `app crash: ${body.kind} | ${clean(body.page, 80)} | ${Number.isFinite(at) ? new Date(at).toISOString() : 'no time'} | ${clean(body.build, 60)} | ${clean(userAgent, 160)} | ${clean(body.text, 900)}`;
}

let hour = 0;
let taken = 0;
// Pure but for the counter: at most this many an hour, so nobody can fill the disk.
function mayWrite(now = Date.now()) {
  const current = Math.floor(now / 3600000);
  if (current !== hour) [hour, taken] = [current, 0];
  taken += 1;
  return taken <= MOST_AN_HOUR;
}

const router = express.Router();
router.post('/', express.json({ limit: '6kb' }), (req, res) => {
  const line = crashLine(req.body, req.get('user-agent'));
  if (!line) return res.status(400).json({ success: false, message: 'Not a report.' });
  if (mayWrite()) console.log(line);
  return res.status(204).end();
});

module.exports = { router, crashLine, mayWrite, MOST_AN_HOUR };
