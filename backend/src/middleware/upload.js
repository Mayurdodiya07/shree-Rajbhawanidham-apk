const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

const dir = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(dir, { recursive: true });

const ALLOWED = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.mp3',
  '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.zip',
]);

const storage = multer.diskStorage({
  destination: dir,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED.has(ext)) return cb(new Error(`File type ${ext || 'unknown'} is not allowed`));
    cb(null, true);
  },
});

/** Recorded lectures: video files only, up to 5 GB (a 2-4 hour lecture at 720p is roughly 2-4 GB). */
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.webm', '.mkv']);

const uploadVideo = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!VIDEO_EXT.has(ext)) return cb(new Error('Please upload an MP4 (H.264) video. Other formats may not play on every phone.'));
    cb(null, true);
  },
});

module.exports = { upload, uploadVideo, VIDEO_EXT, uploadDir: dir };
