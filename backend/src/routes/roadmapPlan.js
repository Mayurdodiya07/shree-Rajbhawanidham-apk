const router = require('express').Router();
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { audit } = require('../utils/audit');

/**
 * Roadmap planning: place syllabus topics (study / revision) and tests into
 * year > quarter > month > week. One topic can sit in many periods; the same topic in the
 * same period and kind is never stored twice (unique refKey).
 */

const POPULATE = [
  { path: 'topic', select: 'name level difficulty estimatedMinutes parent status isActive' },
  { path: 'subject', select: 'name' },
  { path: 'chapter', select: 'name' },
  { path: 'test', select: 'title type status scheduledAt' },
];

const num = (v, min, max, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : d;
};
const dateOrUndef = (v) => (v ? new Date(v) : undefined);
const pick = (b) => ({
  startDate: dateOrUndef(b.startDate),
  endDate: dateOrUndef(b.endDate),
  targetDate: dateOrUndef(b.targetDate),
  studyHours: Math.max(0, Number(b.studyHours) || 0),
  priority: ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium',
  note: b.note ? String(b.note).slice(0, 500) : undefined,
});

router.get(
  '/plan',
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.quarter) filter.quarter = req.query.quarter;
    const items = await M.RoadmapItem.find(filter).populate(POPULATE).sort('month week order createdAt');
    res.json({ success: true, data: items });
  })
);

/** Assign topics (or one test) to a period. Existing combinations are skipped, not duplicated. */
router.post(
  '/assign',
  asyncHandler(async (req, res) => {
    const b = req.body;
    const quarter = await M.Quarter.findById(b.quarter);
    if (!quarter) throw new ApiError(400, 'Choose a quarter');
    const kind = ['study', 'revision', 'test'].includes(b.kind) ? b.kind : 'study';
    const month = num(b.month, 0, 3);
    const week = month === 0 ? 0 : num(b.week, 0, 5);
    const base = { quarter: quarter._id, month, week, kind, ...pick(b) };

    const docs = [];
    if (kind === 'test') {
      const test = await M.Test.findById(b.test).select('subject');
      if (!test) throw new ApiError(400, 'Choose a test');
      docs.push({ ...base, test: test._id, subject: test.subject, refKey: `test:${test._id}` });
    } else {
      const ids = Array.isArray(b.topics) ? b.topics : [];
      if (!ids.length) throw new ApiError(400, 'Select at least one topic');
      const topics = await M.Topic.find({ _id: { $in: ids } }).select('subject chapter');
      topics.forEach((t) => docs.push({ ...base, topic: t._id, chapter: t.chapter, subject: t.subject, refKey: `${kind}:${t._id}` }));
    }

    let created = 0;
    let existing = 0;
    for (const d of docs) {
      const r = await M.RoadmapItem.updateOne(
        { quarter: d.quarter, month: d.month, week: d.week, refKey: d.refKey },
        { $setOnInsert: d },
        { upsert: true }
      );
      if (r.upsertedCount) created += 1;
      else existing += 1;
    }
    audit(req, 'assign', 'RoadmapItem', quarter._id, `Roadmap: ${created} ${kind} item(s) added to Q${quarter.quarterNo}${month ? ` M${month}` : ''}${week ? ` W${week}` : ''}`);
    res.status(201).json({ success: true, message: `${created} added${existing ? `, ${existing} already there` : ''}`, data: { created, existing } });
  })
);

router.put(
  '/items/:id',
  asyncHandler(async (req, res) => {
    const item = await M.RoadmapItem.findById(req.params.id);
    if (!item) throw new ApiError(404, 'Item not found');
    const b = req.body;
    if (b.month !== undefined) item.month = num(b.month, 0, 3);
    if (b.week !== undefined) item.week = item.month === 0 ? 0 : num(b.week, 0, 5);
    Object.assign(item, pick({ ...item.toObject(), ...b }));
    try {
      await item.save();
    } catch (e) {
      if (e.code === 11000) throw new ApiError(409, 'This topic is already planned in that period');
      throw e;
    }
    res.json({ success: true, message: 'Updated successfully', data: await item.populate(POPULATE) });
  })
);

router.post(
  '/items/delete',
  asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    if (!ids.length) throw new ApiError(400, 'Nothing selected');
    const r = await M.RoadmapItem.deleteMany({ _id: { $in: ids } });
    audit(req, 'delete', 'RoadmapItem', ids[0], `Roadmap: removed ${r.deletedCount} item(s)`);
    res.json({ success: true, message: 'Removed', data: { removed: r.deletedCount } });
  })
);

/** Move items to another quarter / month / week; entries that would collide are left where they are */
router.post(
  '/items/move',
  asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    const quarter = await M.Quarter.findById(req.body.quarter);
    if (!ids.length || !quarter) throw new ApiError(400, 'Choose items and a destination');
    const month = num(req.body.month, 0, 3);
    const week = month === 0 ? 0 : num(req.body.week, 0, 5);
    let moved = 0;
    for (const id of ids) {
      try {
        const r = await M.RoadmapItem.updateOne({ _id: id }, { $set: { quarter: quarter._id, month, week } });
        moved += r.modifiedCount;
      } catch (e) {
        if (e.code !== 11000) throw e;
      }
    }
    res.json({ success: true, message: `${moved} moved`, data: { moved } });
  })
);

module.exports = router;
