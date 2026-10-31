const router = require('express').Router();
const { upload, uploadVideo } = require('../middleware/upload');
const { ApiError } = require('../utils/helpers');

router.post('/', upload.single('file'), (req, res) => {
  if (!req.file) throw new ApiError(400, 'No file uploaded');
  res.status(201).json({
    success: true,
    data: {
      url: `/uploads/${req.file.filename}`,
      name: req.file.originalname,
      size: req.file.size,
    },
  });
});

// Large recorded lectures (up to 5 GB). Streams straight to disk, so memory use stays small.
router.post('/video', uploadVideo.single('file'), (req, res) => {
  if (!req.file) throw new ApiError(400, 'No video uploaded');
  res.status(201).json({
    success: true,
    data: { url: `/uploads/${req.file.filename}`, name: req.file.originalname, size: req.file.size },
  });
});

module.exports = router;
