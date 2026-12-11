const path = require('path');
const { createObjectStorage } = require('./objectStorage');

// Community feed pictures: S3 feed-images/ (server/storage/feed-images locally). Pictures stay
// while their post is live and are deleted when the post is declined or deleted.
const storage = createObjectStorage({
  prefix: process.env.FEED_IMAGE_S3_PREFIX || 'feed-images',
  localDir: process.env.FEED_IMAGE_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'feed-images'),
  label: 'feed picture',
});

module.exports = {
  storeFeedImage: storage.store,
  readFeedImage: storage.read,
  removeFeedImage: storage.remove,
};
