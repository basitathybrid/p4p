const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

// Support chat files (photos, PDFs, videos) live outside the database so they cannot fill the
// server's disk. With AWS_S3_BUCKET set they go to S3 under their own folder; the bucket has a
// lifecycle rule that deletes this folder's files 90 days after upload, as a backstop for the
// hourly clean-up. Without a bucket (local development) they go to server/storage.
const S3_BUCKET = process.env.AWS_S3_BUCKET || '';
const S3_PREFIX = String(process.env.CHAT_ATTACHMENT_S3_PREFIX || 'support-attachments').replace(/^\/+|\/+$/g, '');
const LOCAL_ROOT = path.resolve(
  process.env.CHAT_ATTACHMENT_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'support-attachments'),
);
const KEY_PATTERN = /^\d{4}-\d{2}\/[0-9a-f-]{36}$/;

let s3Client = null;
if (S3_BUCKET) {
  const { S3Client } = require('@aws-sdk/client-s3');
  s3Client = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
}

function checkKey(key) {
  if (!KEY_PATTERN.test(String(key || ''))) {
    const error = new Error('Invalid chat attachment key.');
    error.code = 'INVALID_ATTACHMENT_KEY';
    throw error;
  }
  return key;
}

function localPath(key) {
  return path.join(LOCAL_ROOT, ...checkKey(key).split('/'));
}

// Returns the key to save with the message, e.g. "2026-12/6f1c…".
async function storeChatAttachment(contentType, buffer) {
  const key = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}`;
  if (s3Client) {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    await s3Client.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: `${S3_PREFIX}/${key}`,
      Body: buffer,
      ContentType: contentType,
    }));
    return key;
  }
  const filePath = localPath(key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, buffer, { flag: 'wx' });
  return key;
}

// Returns the file's bytes, or null when it is gone.
async function readChatAttachment(key) {
  checkKey(key);
  if (s3Client) {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    try {
      const object = await s3Client.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: `${S3_PREFIX}/${key}` }));
      return Buffer.from(await object.Body.transformToByteArray());
    } catch (error) {
      // Without s3:ListBucket, a missing key comes back as AccessDenied (403) rather than 404.
      if (['NoSuchKey', 'AccessDenied', 'NotFound'].includes(error.name)) return null;
      if ([403, 404].includes(error.$metadata?.httpStatusCode)) return null;
      throw error;
    }
  }
  try {
    return await fs.readFile(localPath(key));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function removeChatAttachment(key) {
  if (!key) return;
  checkKey(key);
  if (s3Client) {
    const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
    await s3Client.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: `${S3_PREFIX}/${key}` }));
    return;
  }
  await fs.rm(localPath(key), { force: true });
}

module.exports = {
  storeChatAttachment,
  readChatAttachment,
  removeChatAttachment,
  isS3Enabled: () => Boolean(s3Client),
  S3_PREFIX,
};
