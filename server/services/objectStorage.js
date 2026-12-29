const crypto = require('crypto');
const { createReadStream } = require('fs');
const fs = require('fs/promises');
const path = require('path');

// Files kept outside the database: in S3 when AWS_S3_BUCKET is set, otherwise under a local
// folder (development). Each store has its own S3 folder (prefix) so it can have its own
// permissions and clean-up rules. Keys look like "2026-12/<uuid>".
const KEY_PATTERN = /^\d{4}-\d{2}\/[0-9a-f-]{36}$/;
let s3Client = null;

function getS3() {
  if (!process.env.AWS_S3_BUCKET) return null;
  if (!s3Client) {
    const { S3Client } = require('@aws-sdk/client-s3');
    s3Client = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
  }
  return s3Client;
}

// The first and last byte of a Range header ("bytes=0-", "bytes=500-999", "bytes=-500"), or null
// when the file has no such part.
function byteRange(range, size) {
  if (!range) return size ? { start: 0, end: size - 1 } : null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : null;
}

function createObjectStorage({ prefix, localDir, label = 'file' }) {
  const bucket = process.env.AWS_S3_BUCKET || '';
  const s3Prefix = String(prefix).replace(/^\/+|\/+$/g, '');
  const localRoot = path.resolve(localDir);
  const s3 = getS3();

  function checkKey(key) {
    if (!KEY_PATTERN.test(String(key || ''))) {
      const error = new Error(`Invalid ${label} key.`);
      error.code = 'INVALID_OBJECT_KEY';
      throw error;
    }
    return key;
  }
  const localPath = (key) => path.join(localRoot, ...checkKey(key).split('/'));

  async function store(contentType, buffer) {
    const key = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}`;
    if (s3) {
      const { PutObjectCommand } = require('@aws-sdk/client-s3');
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${s3Prefix}/${key}`, Body: buffer, ContentType: contentType }));
      return key;
    }
    const filePath = localPath(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer, { flag: 'wx' });
    return key;
  }

  // The file's bytes, or null when it is gone.
  async function read(key) {
    checkKey(key);
    if (s3) {
      const { GetObjectCommand } = require('@aws-sdk/client-s3');
      try {
        const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `${s3Prefix}/${key}` }));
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

  // Part of a file as a stream, for playing videos: `range` is the browser's Range header, or
  // nothing for the whole file. Null when the file is gone; { status: 416 } when the part does not exist.
  async function readPart(key, range) {
    checkKey(key);
    if (s3) {
      const { GetObjectCommand } = require('@aws-sdk/client-s3');
      try {
        const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `${s3Prefix}/${key}`, ...(range ? { Range: range } : {}) }));
        return { status: object.ContentRange ? 206 : 200, contentRange: object.ContentRange, length: object.ContentLength, stream: object.Body };
      } catch (error) {
        if (error.name === 'InvalidRange' || error.$metadata?.httpStatusCode === 416) return { status: 416 };
        if (['NoSuchKey', 'AccessDenied', 'NotFound'].includes(error.name)) return null;
        if ([403, 404].includes(error.$metadata?.httpStatusCode)) return null;
        throw error;
      }
    }
    try {
      const { size } = await fs.stat(localPath(key));
      const part = byteRange(range, size);
      if (!part) return { status: 416 };
      return {
        status: range ? 206 : 200,
        contentRange: range ? `bytes ${part.start}-${part.end}/${size}` : undefined,
        length: part.end - part.start + 1,
        stream: createReadStream(localPath(key), part),
      };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function remove(key) {
    if (!key) return;
    checkKey(key);
    if (s3) {
      const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: `${s3Prefix}/${key}` }));
      return;
    }
    await fs.rm(localPath(key), { force: true });
  }

  return { store, read, readPart, remove, isS3Enabled: () => Boolean(s3), prefix: s3Prefix };
}

module.exports = { createObjectStorage, byteRange };
