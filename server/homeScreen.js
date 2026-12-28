// The kinds of device on which a player has Play4Perks on the Home Screen. A website in Safari
// cannot find this out by itself, so the app says so when it is opened from its icon, and the
// "Add to Home Screen" line then stays away for that player on that kind of device.
const db = require('./db');

const DEVICES = ['iphone', 'ipad', 'android'];

async function homeScreenDevices(phone) {
  const [rows] = await db.query('SELECT device FROM customer_home_screen WHERE phone = ? ORDER BY device', [phone]);
  return rows.map((row) => row.device);
}

async function rememberHomeScreen(req, res) {
  const device = req.body?.device;
  if (!DEVICES.includes(device)) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Unknown device.' });
  try {
    await db.query('INSERT IGNORE INTO customer_home_screen (phone, device) VALUES (?, ?)', [req.customerPhone, device]);
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('remember home screen failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save this.' });
  }
}

module.exports = { homeScreenDevices, rememberHomeScreen };
