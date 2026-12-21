/**
 * Student app API for attendance, assignments, fee receipts and notifications.
 * Mounted under /student (already behind protect + student role): every query is scoped to req.user.
 */
const router = require('express').Router();
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const mongoose = require('mongoose');
const M = require('../models');
const { uploadDir } = require('../middleware/upload');
const { ApiError, asyncHandler, parsePaging, pagedMeta } = require('../utils/helpers');
const { sendReceipt } = require('../services/receipt');
const { inboxFilter } = require('../services/push');
const { receiptLink, istDay } = require('./modules');

const oid = (v) => mongoose.isValidObjectId(v);

/* ---------- attendance ---------- */
router.get(
  '/attendance',
  asyncHandler(async (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : istDay().slice(0, 7);
    const me = req.user._id;
    const all = await M.Attendance.aggregate([
      { $match: { 'records.student': me } },
      { $unwind: '$records' },
      { $match: { 'records.student': me } },
      { $project: { _id: 0, date: 1, status: '$records.status', note: '$records.note' } },
      { $sort: { date: -1 } },
    ]);
    const summary = (rows) => {
      const present = rows.filter((r) => r.status === 'present').length;
      const absent = rows.filter((r) => r.status === 'absent').length;
      const leave = rows.filter((r) => r.status === 'leave').length;
      return { days: rows.length, present, absent, leave, percentage: rows.length ? Math.round((present / rows.length) * 1000) / 10 : null };
    };
    const days = all.filter((r) => r.date.startsWith(month));
    // months that have data, newest first (for the month picker)
    const months = [...new Set(all.map((r) => r.date.slice(0, 7)))];
    res.json({ success: true, data: { month, days, monthSummary: summary(days), overall: summary(all), months } });
  })
);

/* ---------- assignments ---------- */
const mine = (user) => ({
  batch: user.batch || null,
  status: { $in: ['published', 'closed'] },
  $or: [{ students: { $size: 0 } }, { students: { $exists: false } }, { students: user._id }],
});
const shape = (a, sub, now = new Date()) => {
  const o = a.toObject ? a.toObject() : a;
  delete o.students;
  const overdue = o.dueAt && new Date(o.dueAt) < now;
  const state = sub ? (sub.status === 'evaluated' ? 'evaluated' : sub.status === 'returned' ? 'returned' : 'submitted') : overdue ? 'missing' : 'pending';
  const canSubmit = o.status === 'published' && (!sub || sub.status === 'returned' || (sub.status === 'submitted' && !overdue)) && (!overdue || o.allowLate);
  return { ...o, state, canSubmit, mySubmission: sub || null };
};

router.get(
  '/assignments',
  asyncHandler(async (req, res) => {
    const list = await M.Assignment.find(mine(req.user)).populate('subject', 'name').populate('createdBy', 'name').sort('-dueAt').limit(200);
    const subs = await M.AssignmentSubmission.find({ student: req.user._id, assignment: { $in: list.map((a) => a._id) } });
    const by = new Map(subs.map((s) => [String(s.assignment), s]));
    const data = list.map((a) => shape(a, by.get(String(a._id))));
    res.json({ success: true, data, summary: { pending: data.filter((d) => d.state === 'pending').length, missing: data.filter((d) => d.state === 'missing').length, submitted: data.filter((d) => d.state === 'submitted').length, evaluated: data.filter((d) => d.state === 'evaluated').length } });
  })
);

router.get(
  '/assignments/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Assignment not found');
    const a = await M.Assignment.findOne({ _id: req.params.id, ...mine(req.user) }).populate('subject', 'name').populate('createdBy', 'name');
    if (!a) throw new ApiError(404, 'Assignment not found');
    const sub = await M.AssignmentSubmission.findOne({ assignment: a._id, student: req.user._id });
    res.json({ success: true, data: shape(a, sub) });
  })
);

const SUB_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx']);
const MIME_EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/msword': '.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx' };
const subUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const ext = SUB_EXT.has(path.extname(file.originalname).toLowerCase()) ? path.extname(file.originalname).toLowerCase() : MIME_EXT[file.mimetype] || '.bin';
      cb(null, `asg-${req.user._id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (SUB_EXT.has(ext) || MIME_EXT[file.mimetype]) return cb(null, true);
    return cb(new ApiError(400, 'Attach PDF, photos (JPG / PNG) or Word files only'));
  },
});
const removeFiles = (files) => (files || []).forEach((f) => fs.promises.unlink(f.path).catch(() => {}));

/** Submit (or re-submit before the deadline / after the teacher returned it): text and up to 5 files */
router.post(
  '/assignments/:id/submit',
  subUpload.array('files', 5),
  asyncHandler(async (req, res) => {
    try {
      if (!oid(req.params.id)) throw new ApiError(404, 'Assignment not found');
      const a = await M.Assignment.findOne({ _id: req.params.id, ...mine(req.user) });
      if (!a) throw new ApiError(404, 'Assignment not found');
      if (a.status !== 'published') throw new ApiError(400, 'This assignment is closed');
      const now = new Date();
      const late = a.dueAt < now;
      if (late && !a.allowLate) throw new ApiError(400, 'The deadline has passed and late submissions are not accepted');
      const text = String(req.body.text || '').trim().slice(0, 5000);
      const files = (req.files || []).map((f) => ({ url: `/uploads/${f.filename}`, name: Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200), size: f.size, mime: f.mimetype }));
      if (!text && !files.length) throw new ApiError(400, 'Write your answer or attach a file');
      const existing = await M.AssignmentSubmission.findOne({ assignment: a._id, student: req.user._id });
      if (existing) {
        if (existing.status === 'evaluated') throw new ApiError(409, 'This assignment is already evaluated');
        if (existing.status === 'submitted' && late) throw new ApiError(409, 'You already submitted. Changes are not possible after the deadline.');
        const old = existing.files;
        existing.set({ text, files: files.length ? files : existing.files, submittedAt: now, late, status: 'submitted', resubmissions: existing.resubmissions + 1 });
        await existing.save();
        if (files.length) old.forEach((f) => fs.promises.unlink(path.join(uploadDir, path.basename(f.url))).catch(() => {}));
        return res.json({ success: true, message: 'Submission updated', data: existing });
      }
      const s = await M.AssignmentSubmission.create({ assignment: a._id, student: req.user._id, text, files, submittedAt: now, late });
      res.status(201).json({ success: true, message: late ? 'Submitted (late)' : 'Submitted', data: s });
    } catch (e) {
      removeFiles(req.files);
      if (e.code === 11000) throw new ApiError(409, 'Already submitted. Pull to refresh.');
      throw e;
    }
  })
);

/* ---------- fee receipts ---------- */
router.get(
  '/receipts',
  asyncHandler(async (req, res) => {
    const fees = await M.Fee.find({ student: req.user._id }).populate('batch', 'name').sort('-createdAt');
    const data = fees
      .flatMap((f) => f.payments.map((p) => ({ fee: f._id, batch: f.batch, payment: p, receiptUrl: receiptLink(f._id, p._id) })))
      .sort((x, y) => new Date(y.payment.date) - new Date(x.payment.date));
    res.json({ success: true, data });
  })
);

router.get(
  '/receipts/:fee/:payment/pdf',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.fee) || !oid(req.params.payment)) throw new ApiError(404, 'Receipt not found');
    const fee = await M.Fee.findOne({ _id: req.params.fee, student: req.user._id }).populate('student', 'name rollNo phone email').populate('batch', 'name feeHeads');
    const payment = fee?.payments.id(req.params.payment);
    if (!fee || !payment) throw new ApiError(404, 'Receipt not found');
    await sendReceipt(res, fee, payment);
  })
);

/* ---------- push devices + inbox ---------- */
router.post(
  '/devices',
  asyncHandler(async (req, res) => {
    const token = String(req.body.token || '').trim();
    if (token.length < 20 || token.length > 4096) throw new ApiError(400, 'Invalid device token');
    const platform = ['android', 'ios', 'web'].includes(req.body.platform) ? req.body.platform : 'android';
    const lang = ['en', 'gu', 'hi'].includes(req.body.lang) ? req.body.lang : req.user.language || 'en';
    // a token belongs to one phone: remove it from any other account (shared phone / re-login), then upsert here
    await M.User.updateMany({ _id: { $ne: req.user._id }, 'devices.token': token }, { $pull: { devices: { token } } });
    const updated = await M.User.updateOne({ _id: req.user._id, 'devices.token': token }, { $set: { 'devices.$.platform': platform, 'devices.$.lang': lang, 'devices.$.updatedAt': new Date() } });
    if (!updated.matchedCount) await M.User.updateOne({ _id: req.user._id }, { $push: { devices: { $each: [{ token, platform, lang, updatedAt: new Date() }], $slice: -5 } } });
    res.json({ success: true, message: 'Device registered' });
  })
);

router.delete(
  '/devices',
  asyncHandler(async (req, res) => {
    const token = String(req.body?.token || req.query.token || '').trim();
    if (token) await M.User.updateOne({ _id: req.user._id }, { $pull: { devices: { token } } });
    res.json({ success: true, message: 'Device removed' });
  })
);

router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 30);
    const filter = { ...inboxFilter(req.user), createdAt: { $gte: req.user.createdAt || new Date(0) } };
    const [rows, total] = await Promise.all([
      M.Notification.find(filter).select('type title body data createdAt sentAt').sort('-createdAt').skip(skip).limit(limit),
      M.Notification.countDocuments(filter),
    ]);
    res.json({ success: true, data: rows, meta: pagedMeta(page, limit, total) });
  })
);

module.exports = router;
