const crypto = require('crypto');

// Players' game passwords are kept locked in the database: only this server, with its own secret,
// can read them. Each one belongs to its request and can't be moved to another player's.
// Changing JWT_SECRET makes the saved ones unreadable; the staff then send the login again.
function key() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set.');
  return Buffer.from(crypto.hkdfSync('sha256', process.env.JWT_SECRET, '', 'p4p-game-login', 32));
}

function lock(text, requestId) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(String(requestId)));
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

// null when it can't be read.
function unlock(locked, requestId) {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), locked.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(String(requestId)));
    decipher.setAuthTag(locked.subarray(12, 28));
    return Buffer.concat([decipher.update(locked.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

module.exports = { lock, unlock };
