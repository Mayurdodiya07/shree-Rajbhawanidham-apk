const path = require('path');
const fs = require('fs');
const { privateDir } = require('../middleware/upload');
const { ApiError } = require('./helpers');

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.txt': 'text/plain; charset=utf-8', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };

/** Streams one file of the private store. `file` = { key, name } from the database; the key is never trusted as a path. */
const sendPrivate = (res, file, { download = false } = {}) => {
  if (!file || !/^[\w-]+\.[a-z0-9]{1,5}$/i.test(file.key || '')) throw new ApiError(404, 'File not found');
  const full = path.join(privateDir, file.key);
  if (!fs.existsSync(full)) throw new ApiError(404, 'File not found');
  const ext = path.extname(file.key).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.name || file.key)}`);
  fs.createReadStream(full).pipe(res);
};

/** Public description of a file list: index + name + type, no storage key */
const fileMeta = (list) => (list || []).map((f, i) => ({ index: i, name: f.name || `File ${i + 1}`, mime: f.mime || MIME[path.extname(f.key || '').toLowerCase()] || '', size: f.size }));

module.exports = { sendPrivate, fileMeta };
