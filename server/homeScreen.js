// The kinds of device on which a player has Play4Perks on the Home Screen. A website in Safari
// cannot find this out by itself, so the app says so when it is opened from its icon, and the
// "Add to Home Screen" line then stays away for that player on that kind of device. Nor does a
// phone say that the icon was deleted, so the time it was last opened is kept too (installApp.js).
const db = require('./db');

const DEVICES = ['iphone', 'ipad', 'android'];

// { devices, opened }: every kind of device, and how many seconds ago each was last opened from its icon.
async function homeScreenDevices(phone) {
  const [rows] = await db.query('SELECT device, TIMESTAMPDIFF(SECOND, opened_at, UTC_TIMESTAMP()) AS ago FROM customer_home_screen WHERE phone = ? ORDER BY device', [phone]);
  return { devices: rows.map((row) => row.device), opened: Object.fromEntries(rows.map((row) => [row.device, Math.max(0, Number(row.ago))])) };
}

async function rememberHomeScreen(req, res) {
  const device = req.body?.device;
  if (!DEVICES.includes(device)) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Unknown device.' });
  try {
    await db.query('INSERT INTO customer_home_screen (phone, device, opened_at) VALUES (?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE opened_at = VALUES(opened_at)', [req.customerPhone, device]);
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('remember home screen failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save this.' });
  }
}

module.exports = { homeScreenDevices, rememberHomeScreen };
