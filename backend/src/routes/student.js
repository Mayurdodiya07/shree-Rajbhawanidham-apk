const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { uploadDir } = require('../middleware/upload');
const M = require('../models');
const MILESTONES = require('../utils/milestones');
const { visibility } = require('../utils/testEngine');
const { ApiError, asyncHandler, parsePaging, pagedMeta } = require('../utils/helpers');

/**
 * Student-facing API (mobile app). Mounted behind protect + authorize('student'):
 * every query is scoped to req.user, and correct answers are never sent before a test is submitted.
 */

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MIME_EXT = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/pjpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/** Extension to store: from the file name when it is an image type, otherwise from the MIME type (phones sometimes send odd names). null = not an image. */
const imageExt = (file) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (IMAGE_EXT.has(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  return MIME_EXT[String(file.mimetype || '').toLowerCase()] || null;
};

const imageUpload = (prefix, maxMb, message) =>
  multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (req, file, cb) => cb(null, `${prefix}-${req.user._id}-${Date.now()}${imageExt(file) || '.jpg'}`),
    }),
    limits: { fileSize: maxMb * 1024 * 1024 },
    fileFilter: (req, file, cb) => (imageExt(file) ? cb(null, true) : cb(new ApiError(400, message))),
  });

/** Profile photos: images only, 5 MB max, stored as avatar-<studentId>-<time>.<ext> */
const avatarUpload = imageUpload('avatar', 5, 'Please choose a JPG, PNG or WebP image');

/** Removes a previously uploaded avatar file (only our own avatar-* files, never anything else) */
const removeOldAvatar = (url) => {
  const name = path.basename(String(url || ''));
  if (!name.startsWith('avatar-') || !String(url).startsWith('/uploads/')) return;
  fs.promises.unlink(path.join(uploadDir, name)).catch(() => {});
};

const round2 = (n) => Math.round(n * 100) / 100;

/** Content for everyone, or for the student's own batch */
const forBatch = (user, extra = {}) => ({
  ...extra,
  $or: [{ batch: { $exists: false } }, { batch: null }, ...(user.batch ? [{ batch: user.batch }] : [])],
});

router.get(
  '/home',
  asyncHandler(async (req, res) => {
    const u = req.user;
    const now = new Date();
    const [batch, notices, events, fee, attempts, milestones, openTests] = await Promise.all([
      u.batch ? M.Batch.findById(u.batch).select('name code banner examName') : null,
      M.Notice.find({ isPublished: true, publishAt: { $lte: now }, $or: [{ audience: 'all' }, { audience: 'batch', batch: u.batch }] })
        .sort('-publishAt').limit(3),
      M.Event.find(forBatch(u, { startAt: { $gte: now } })).sort('startAt').limit(3),
      M.Fee.findOne({ student: u._id }).sort('-createdAt').select('netAmount paidAmount dueAmount dueDate status'),
      M.Attempt.find({ student: u._id }).populate('test', 'totalMarks resultMode resultsReleased answerMode endsAt'),
      M.StudentMilestone.find({ student: u._id, done: true }).select('key'),
      M.Test.find(forBatch(u, { status: 'published' })).select('_id'),
    ]);

    const doneTests = new Set(attempts.map((a) => String(a.test?._id)));
    // scores the institute has not released yet are left out of the average
    const percents = attempts.filter((a) => a.test?.totalMarks && visibility(a.test).resultVisible).map((a) => (a.score / a.test.totalMarks) * 100);
    const avgPercent = percents.length ? Math.round(percents.reduce((s, p) => s + p, 0) / percents.length) : 0;
    const doneKeys = new Set(milestones.map((m) => m.key));

    res.json({
      success: true,
      data: {
        student: u,
        batch,
        notices,
        events,
        fee,
        stats: {
          testsTaken: attempts.length,
          testsPending: openTests.filter((t) => !doneTests.has(String(t._id))).length,
          avgPercent,
        },
        milestones: { done: MILESTONES.filter((m) => doneKeys.has(m.key)).length, total: MILESTONES.length },
      },
    });
  })
);

/** Active offers / banners for this student's batch, inside their start/end window */
router.get(
  '/banners',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const data = await M.Banner.find({
      isActive: true,
      $and: [
        { $or: [{ batch: { $exists: false } }, { batch: null }, ...(req.user.batch ? [{ batch: req.user.batch }] : [])] },
        { $or: [{ startsAt: { $exists: false } }, { startsAt: null }, { startsAt: { $lte: now } }] },
        { $or: [{ endsAt: { $exists: false } }, { endsAt: null }, { endsAt: { $gte: now } }] },
      ],
    }).sort('order -createdAt').limit(10);
    res.json({ success: true, data });
  })
);

router.get(
  '/notices',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = { isPublished: true, publishAt: { $lte: new Date() }, $or: [{ audience: 'all' }, { audience: 'batch', batch: req.user.batch }] };
    const [data, total] = await Promise.all([M.Notice.find(filter).sort('-publishAt').skip(skip).limit(limit), M.Notice.countDocuments(filter)]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/events',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = forBatch(req.user, req.query.past === '1' ? { startAt: { $lt: new Date() } } : { startAt: { $gte: new Date() } });
    const sort = req.query.past === '1' ? '-startAt' : 'startAt';
    const [data, total] = await Promise.all([M.Event.find(filter).sort(sort).skip(skip).limit(limit), M.Event.countDocuments(filter)]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/roadmap',
  asyncHandler(async (req, res) => {
    const [data, batch] = await Promise.all([
      M.Quarter.find(forBatch(req.user, { isPublished: true })).sort('quarterNo'),
      req.user.batch ? M.Batch.findById(req.user.batch).select('name startDate endDate') : null,
    ]);
    res.json({ success: true, data, batch });
  })
);

/**
 * "My Batch" page: the student's own batch with its banner, course details, official documents (syllabus, roadmap,
 * exam pattern...) and how much batch content there is (tests by type, materials by type, roadmap, results).
 * Documents of other batches are never sent.
 */
router.get(
  '/batch',
  asyncHandler(async (req, res) => {
    const u = req.user;
    if (!u.batch) return res.json({ success: true, data: { batch: null, documents: [], counts: {} } });
    const [batch, documents, tests, materials, quarters, attempts] = await Promise.all([
      M.Batch.findById(u.batch).select('name code description startDate endDate status banner examName courseDetails'),
      M.BatchDocument.find({ batch: u.batch, isPublished: { $ne: false } }).select('kind title description section url fileName order createdAt updatedAt').sort('kind section order createdAt'),
      M.Test.aggregate([{ $match: forBatch(u, { status: 'published' }) }, { $group: { _id: '$type', n: { $sum: 1 } } }]),
      M.Material.aggregate([{ $match: forBatch(u, { isPublished: true }) }, { $group: { _id: '$type', n: { $sum: 1 } } }]),
      M.Quarter.countDocuments(forBatch(u, { isPublished: true })),
      M.Attempt.find({ student: u._id }).select('score maxMarks test').populate('test', 'resultMode resultsReleased answerMode endsAt'),
    ]);
    const byKey = (rows) => Object.fromEntries(rows.map((r) => [r._id, r.n]));
    const scored = attempts.filter((a) => a.maxMarks > 0 && (!a.test || visibility(a.test).resultVisible));
    res.json({
      success: true,
      data: {
        batch,
        documents,
        counts: {
          tests: byKey(tests),
          materials: byKey(materials),
          roadmapQuarters: quarters,
          attempts: attempts.length,
          avgPercent: scored.length ? Math.round(scored.reduce((n, a) => n + (Math.max(0, a.score) / a.maxMarks) * 100, 0) / scored.length) : null,
        },
      },
    });
  })
);

router.get(
  '/materials',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = forBatch(req.user, { isPublished: true });
    if (typeof req.query.type === 'string' && req.query.type) filter.type = req.query.type;
    if (typeof req.query.subject === 'string' && req.query.subject) filter.subject = req.query.subject;
    if (['en', 'gu', 'hi'].includes(req.query.language)) filter.language = { $in: [req.query.language, 'all', ''] };
    const [data, total] = await Promise.all([
      M.Material.find(filter).populate('subject', 'name').sort('-createdAt').skip(skip).limit(limit),
      M.Material.countDocuments(filter),
    ]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/subjects',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await M.Subject.find({ isActive: true }).sort('order') });
  })
);

router.get(
  '/fees',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await M.Fee.find({ student: req.user._id }).sort('-createdAt') });
  })
);

router.get(
  '/milestones',
  asyncHandler(async (req, res) => {
    const rows = await M.StudentMilestone.find({ student: req.user._id });
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    res.json({ success: true, data: MILESTONES.map((m) => ({ ...m, done: !!byKey[m.key]?.done, doneAt: byKey[m.key]?.doneAt })) });
  })
);

/* ---------- Tests (see studentTests.js) ---------- */
router.use(require('./studentTests')({ forBatch }));
router.use(require('./studentSyllabus')({ forBatch }));
router.use(require('./studentAi')());
router.use(require('./studentPay'));
router.use(require('./studentCurrentAffairs'));
router.use(require('./studentLive'));

router.post(
  '/avatar',
  avatarUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'No photo uploaded');
    const previous = req.user.avatar;
    req.user.avatar = `/uploads/${req.file.filename}`;
    await req.user.save();
    removeOldAvatar(previous);
    res.status(201).json({ success: true, message: 'Photo updated', data: req.user });
  })
);

router.delete(
  '/avatar',
  asyncHandler(async (req, res) => {
    removeOldAvatar(req.user.avatar);
    req.user.avatar = undefined;
    await req.user.save();
    res.json({ success: true, message: 'Photo removed', data: req.user });
  })
);

/* ---------- Offline payments: see the admin's QR codes, upload a payment screenshot ---------- */
const proofUpload = imageUpload('payproof', 8, 'Please choose a JPG, PNG or WebP screenshot');

router.get(
  '/payment-accounts',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await M.PaymentAccount.find({ isActive: true }).sort('order') });
  })
);

router.get(
  '/payments',
  asyncHandler(async (req, res) => {
    const data = await M.PaymentRequest.find({ student: req.user._id }).sort('-createdAt').populate('account', 'label app');
    res.json({ success: true, data });
  })
);

router.post(
  '/payments',
  proofUpload.single('screenshot'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Please attach the payment screenshot');
    const amount = Number(req.body.amount);
    if (!amount || amount < 1) throw new ApiError(400, 'Enter a valid amount');
    const fee = await M.Fee.findOne({ student: req.user._id }).sort('-createdAt').select('_id');
    const data = await M.PaymentRequest.create({
      student: req.user._id,
      fee: fee?._id,
      account: req.body.account || undefined,
      amount,
      paidOn: req.body.paidOn || new Date(),
      reference: req.body.reference,
      note: req.body.note,
      screenshot: `/uploads/${req.file.filename}`,
    });
    res.status(201).json({ success: true, message: 'Payment submitted for verification', data });
  })
);

router.use(require('./studentExtra'));
router.use(require('./studentModules')); // attendance, assignments, receipts, notifications
router.use(require('./studentBooks')); // physical books / material issued to me + digital material access log
router.use(require('./studentPlus')); // doubts, calendar, notes, quiz, study timer, analytics, search, prefs

module.exports = router;
