// Shared by the phone notifications for players (pushNotifications.js) and for supervisors and basic
// users (staffPush.js).
const crypto = require('crypto');
const db = require('./db');

// One browser has one address, also when a player and a supervisor both use it.
const TABLES = ['push_subscriptions', 'staff_push_subscriptions', 'basic_push_subscriptions'];
const known = (table) => { if (!TABLES.includes(table)) throw new Error(`Unknown device list: ${table}`); return table; };

const hash = (endpoint) => crypto.createHash('sha256').update(String(endpoint || '')).digest('hex');

// Notes it as sent first, so two runs can never send the same thing twice.
async function claim(key) {
  const [result] = await db.query('INSERT IGNORE INTO push_log (push_key) VALUES (?)', [key]);
  return result.affectedRows > 0;
}

async function deliver(jobs, send, table = 'push_subscriptions') {
  const queue = [...jobs];
  let sent = 0;
  const work = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const result = await send(job.device, job.message, job.options);
      if (result === 'sent') sent += 1;
      if (result === 'gone') await db.query(`DELETE FROM ${known(table)} WHERE id = ?`, [job.device.id]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(10, queue.length) }, work));
  return sent;
}

// Switched off for one of them: the browser may only drop its address when nobody else uses it.
async function usedElsewhere(endpoint, table) {
  const others = TABLES.filter((name) => name !== known(table));
  const [[row]] = await db.query(`SELECT ${others.map((name) => `EXISTS (SELECT 1 FROM ${name} WHERE endpoint_hash = ?)`).join(' OR ')} AS found`, others.map(() => hash(endpoint)));
  return Boolean(Number(row.found));
}

const answer = (work) => async (req, res) => {
  try {
    await work(req, res);
  } catch (error) {
    console.error('phone notification switch failed:', error);
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
  }
};
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });

module.exports = { hash, claim, deliver, usedElsewhere, answer, refuse };
