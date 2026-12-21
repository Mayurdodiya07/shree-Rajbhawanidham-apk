/**
 * Student app: my books & printed material (what the office gave me, what is still pending for my batch) and the
 * in-app acknowledgement of a slip. Also records opens / downloads of DIGITAL study material (separate data).
 */
const router = require('express').Router();
const mongoose = require('mongoose');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { studentStatus, slipLink } = require('./books');

const istDay = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

router.get(
  '/books',
  asyncHandler(async (req, res) => {
    const data = await studentStatus(req.user._id);
    // group the history by slip (one slip = one visit to the office); cancelled lines are left out for the student
    const slips = new Map();
    data.issues
      .filter((i) => i.status !== 'cancelled')
      .forEach((i) => {
        if (!slips.has(i.slipNo)) slips.set(i.slipNo, { slipNo: i.slipNo, issuedAt: i.issuedAt, issuedByName: i.issuedByName, acknowledged: null, pdf: slipLink(i.slipNo), lines: [] });
        const s = slips.get(i.slipNo);
        if (i.acknowledged?.at) s.acknowledged = i.acknowledged;
        s.lines.push({ _id: i._id, title: i.itemTitle, code: i.itemCode, qty: i.qty, returnedQty: i.returnedQty, status: i.status, kind: i.kind });
      });
    res.json({
      success: true,
      data: { items: data.items.filter((r) => r.forBatch || r.held > 0), summary: data.summary, slips: [...slips.values()] },
    });
  })
);

router.post(
  '/books/slips/:slipNo/ack',
  asyncHandler(async (req, res) => {
    const r = await M.BookIssue.updateMany(
      { slipNo: String(req.params.slipNo), student: req.user._id, status: { $ne: 'cancelled' }, 'acknowledged.at': { $exists: false } },
      { $set: { acknowledged: { at: new Date(), via: 'app', byName: req.user.name } } }
    );
    if (!r.matchedCount) {
      const exists = await M.BookIssue.exists({ slipNo: String(req.params.slipNo), student: req.user._id });
      if (!exists) throw new ApiError(404, 'Slip not found');
    }
    res.json({ success: true, data: { acknowledged: true } });
  })
);

/** digital material: one counter row per student / material / action / day (opened or saved in the app) */
router.post(
  '/materials/:id/access',
  asyncHandler(async (req, res) => {
    const action = req.body.action === 'download' ? 'download' : 'open';
    if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, 'Invalid material');
    const m = await M.Material.findById(req.params.id).select('batch');
    if (!m || (m.batch && String(m.batch) !== String(req.user.batch))) throw new ApiError(404, 'Material not found');
    const now = new Date();
    await M.MaterialAccess.updateOne(
      { student: req.user._id, material: m._id, action, day: istDay() },
      { $inc: { count: 1 }, $set: { lastAt: now }, $setOnInsert: { firstAt: now } },
      { upsert: true }
    ).catch((e) => {
      if (e.code !== 11000) throw e; // two taps at once: the other one counted it
    });
    res.json({ success: true });
  })
);

module.exports = router;
