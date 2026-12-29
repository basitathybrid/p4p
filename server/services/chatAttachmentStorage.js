const path = require('path');
const { createObjectStorage } = require('./objectStorage');

// Support chat files (photos, PDFs, videos) live outside the database so they cannot fill the
// server's disk. In S3 they sit under support-attachments/, where a bucket lifecycle rule deletes
// them 90 days after upload as a backstop for the hourly clean-up.
const storage = createObjectStorage({
  prefix: process.env.CHAT_ATTACHMENT_S3_PREFIX || 'support-attachments',
  localDir: process.env.CHAT_ATTACHMENT_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'support-attachments'),
  label: 'chat attachment',
});

module.exports = {
  storeChatAttachment: storage.store,
  readChatAttachment: storage.read,
  readChatAttachmentPart: storage.readPart,
  removeChatAttachment: storage.remove,
  isS3Enabled: storage.isS3Enabled,
  S3_PREFIX: storage.prefix,
};
