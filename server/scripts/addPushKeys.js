// Makes this server's own key pair for phone notifications and adds it to its .env, once. The keys
// are never shown. Making new ones later would silence every phone that switched notifications on,
// so existing keys are left alone. Run it in the server folder: node scripts/addPushKeys.js
const fs = require('fs');
const path = require('path');
const { createKeys } = require('../webPush');

const file = process.argv[2] || path.join(process.cwd(), '.env');
const text = fs.readFileSync(file, 'utf8');
if (/^\s*PUSH_(PUBLIC|PRIVATE)_KEY\s*=/m.test(text)) {
  console.log('The keys for phone notifications are already there. Nothing was changed.');
} else {
  const keys = createKeys();
  const line = text.includes('\r\n') ? '\r\n' : '\n';
  fs.appendFileSync(file, `${text === '' || text.endsWith('\n') ? '' : line}PUSH_PUBLIC_KEY=${keys.publicKey}${line}PUSH_PRIVATE_KEY=${keys.privateKey}${line}`);
  console.log('Added the keys for phone notifications. Restart the server to use them.');
}
