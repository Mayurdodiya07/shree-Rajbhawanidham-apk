/**
 * Staff (admin + teacher) API for doubt resolution and practice-question control.
 * Teachers see doubts of the batches they may work with (routes/modules.js batchScope) or doubts assigned to them;
 * only admins assign doubts to a teacher.
 */
const router = require('express').Router();
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const mongoose = require('mongoose');
const M = require('../models');
const { authorize } = require('../middleware/auth');
const { uploadDir } = require('../middleware/upload');
const { ApiError, asyncHandler, escapeRegex, parsePaging, pagedMeta } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const autoNotify = require('../services/autoNotify');
const { batchScope } = require('./modules');

const oid = (v) => typeof v === 'string' && mongoose.isValidObjectId(v);

/** filter of the doubts this staff member may see */
const visibleTo = async (user) => {
  const scope = await batchScope(user);
  if (!scope) return {};
  return { $or: [{ assignedTo: user._id }, { batch: { $in: scope } }, { batch: null }, { batch: { $exists: false } }] };
};
const loadDoubt = async (req) => {
  if (!oid(req.params.id)) throw new ApiError(404, 'Doubt not found');
  const d = await M.Doubt.findOne({ _id: req.params.id, ...(await visibleTo(req.user)) });
  if (!d) throw new ApiError(404, 'Doubt not found');
  return d;
};

const ATTACH_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
const replyUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `doubt-staff-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 3 },
  fileFilter: (req, file, cb) => (ATTACH_EXT.has(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(new ApiError(400, 'Attach photos or PDF files only'))),
});

router.get(
  '/doubts/summary',
  asyncHandler(async (req, res) => {
    const base = await visibleTo(req.user);
    const [byStatus, unread, mine] = await Promise.all([
      M.Doubt.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      M.Doubt.countDocuments({ ...base, unreadForStaff: true, status: 'open' }),
      M.Doubt.countDocuments({ assignedTo: req.user._id, status: 'open' }),
    ]);
    res.json({ success: true, data: { ...Object.fromEntries(byStatus.map((x) => [x._id, x.n])), unread, assignedToMe: mine } });
  })
);

router.get(
  '/doubts',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const and = [await visibleTo(req.user)];
    if (M.DOUBT_STATUSES.includes(req.query.status)) and.push({ status: req.query.status });
    if (oid(req.query.batch)) and.push({ batch: req.query.batch });
    if (oid(req.query.subject)) and.push({ subject: req.query.subject });
    if (req.query.assigned === 'me') and.push({ assignedTo: req.user._id });
    if (req.query.assigned === 'none') and.push({ $or: [{ assignedTo: null }, { assignedTo: { $exists: false } }] });
    if (typeof req.query.q === 'string' && req.query.q.trim()) and.push({ title: new RegExp(escapeRegex(req.query.q.trim()), 'i') });
    const filter = { $and: and };
    const [rows, total] = await Promise.all([
      M.Doubt.find(filter).select('-messages.files').populate('student', 'name rollNo').populate('batch', 'name').populate('subject', 'name').populate('assignedTo', 'name').sort('-lastActivityAt').skip(skip).limit(limit),
      M.Doubt.countDocuments(filter),
    ]);
    const data = rows.map((d) => {
      const o = d.toObject();
      const last = o.messages[o.messages.length - 1];
      o.lastMessage = last ? { text: (last.text || '').slice(0, 160), role: last.role, at: last.at } : null;
      o.messageCount = o.messages.length;
      delete o.messages;
      return o;
    });
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/doubts/:id',
  asyncHandler(async (req, res) => {
    const d = await loadDoubt(req);
    if (d.unreadForStaff) await M.Doubt.updateOne({ _id: d._id }, { $set: { unreadForStaff: false } });
    await d.populate([
      { path: 'student', select: 'name rollNo phone' },
      { path: 'batch', select: 'name' },
      { path: 'subject', select: 'name' },
      { path: 'assignedTo', select: 'name' },
      { path: 'messages.by', select: 'name role' },
    ]);
    res.json({ success: true, data: d });
  })
);

router.post(
  '/doubts/:id/reply',
  replyUpload.array('files', 3),
  asyncHandler(async (req, res) => {
    try {
      const d = await loadDoubt(req);
      const text = typeof req.body.text === 'string' ? req.body.text.trim().slice(0, 5000) : '';
      const files = (req.files || []).map((f) => ({ url: `/uploads/${f.filename}`, name: Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200), size: f.size, mime: f.mimetype }));
      if (!text && !files.length) throw new ApiError(400, 'Write a reply or attach a file');
      const close = req.body.close === 'true' || req.body.close === true;
      d.messages.push({ by: req.user._id, role: req.user.role, text, files, at: new Date() });
      d.status = close ? 'closed' : 'answered';
      if (close) {
        d.closedAt = new Date();
        d.closedBy = req.user._id;
      }
      d.lastActivityAt = new Date();
      d.unreadForStudent = true;
      d.unreadForStaff = false;
      if (!d.assignedTo) d.assignedTo = req.user._id; // whoever answers first takes it
      await d.save();
      autoNotify.doubtReply(d, req);
      res.json({ success: true, message: 'Reply sent' });
    } catch (e) {
      (req.files || []).forEach((f) => fs.promises.unlink(f.path).catch(() => {}));
      throw e;
    }
  })
);

/** status change (teacher + admin); assignment to a teacher (admin only) */
router.put(
  '/doubts/:id',
  asyncHandler(async (req, res) => {
    const d = await loadDoubt(req);
    if (req.body.status !== undefined) {
      if (!M.DOUBT_STATUSES.includes(req.body.status)) throw new ApiError(400, 'Invalid status');
      d.status = req.body.status;
      d.closedAt = req.body.status === 'closed' ? new Date() : undefined;
      d.closedBy = req.body.status === 'closed' ? req.user._id : undefined;
    }
    if (req.body.assignedTo !== undefined) {
      if (req.user.role !== 'admin') throw new ApiError(403, 'Only an admin can assign doubts');
      if (req.body.assignedTo) {
        const t = oid(req.body.assignedTo) ? await M.User.findOne({ _id: req.body.assignedTo, role: { $in: ['teacher', 'admin'] }, status: 'active' }).select('_id name') : null;
        if (!t) throw new ApiError(400, 'Choose an active teacher');
        d.assignedTo = t._id;
      } else d.assignedTo = undefined;
      audit(req, 'assign', 'Doubt', d._id, `Doubt "${d.title}" assigned`);
    }
    await d.save();
    res.json({ success: true, message: 'Saved', data: d });
  })
);

/** Opens / closes questions for the student Daily Quiz and practice */
router.post(
  '/questions/practice',
  asyncHandler(async (req, res) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).filter(oid).slice(0, 1000);
    if (!ids.length) throw new ApiError(400, 'Select questions first');
    const r = await M.Question.updateMany({ _id: { $in: ids } }, { $set: { practice: !!req.body.practice } });
    audit(req, 'update', 'Question', null, `${r.modifiedCount} question(s) ${req.body.practice ? 'opened for' : 'removed from'} practice`);
    res.json({ success: true, message: `${r.modifiedCount} question(s) updated`, data: { modified: r.modifiedCount } });
  })
);

/** Practice usage overview for staff */
router.get(
  '/practice/summary',
  authorize('admin', 'teacher'),
  asyncHandler(async (req, res) => {
    const [opened, rounds, today] = await Promise.all([
      M.Question.countDocuments({ practice: true, isActive: { $ne: false } }),
      M.PracticeAttempt.countDocuments({}),
      M.PracticeAttempt.countDocuments({ day: new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10) }),
    ]);
    res.json({ success: true, data: { openedQuestions: opened, rounds, roundsToday: today } });
  })
);

module.exports = router;
