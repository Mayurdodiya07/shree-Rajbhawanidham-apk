const router = require('express').Router();
const M = require('../models');
const { authorize } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { audit } = require('../utils/audit');

/**
 * Admin syllabus tools that go beyond plain CRUD: the whole tree in one call (with question counts),
 * drag-and-drop ordering, bulk enable / publish / move / copy / delete and CSV import.
 * Plain create / edit / delete of syllabi, subjects, chapters and topics is the generic resource in routes/index.js.
 */
const STAFF_WRITE = authorize('admin', 'teacher');
const MODELS = { syllabus: M.Syllabus, subject: M.Subject, chapter: M.Chapter, topic: M.Topic };

const idStr = (v) => (v ? String(v) : null);

/** Question counts per topic: usable (published + active) and all */
const questionCounts = async () => {
  const rows = await M.Question.aggregate([
    { $match: { topic: { $ne: null } } },
    {
      $group: {
        _id: '$topic',
        total: { $sum: 1 },
        usable: { $sum: { $cond: [{ $and: [{ $eq: ['$isActive', true] }, { $not: [{ $in: ['$status', ['draft', 'reviewed']] }] }] }, 1, 0] } },
      },
    },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), { total: r.total, usable: r.usable }]));
};

router.get(
  '/tree',
  asyncHandler(async (req, res) => {
    const [syllabi, subjects, chapters, topics, counts, planned] = await Promise.all([
      M.Syllabus.find().sort('order createdAt'),
      M.Subject.find().sort('order createdAt'),
      M.Chapter.find().sort('order createdAt'),
      M.Topic.find().sort('order createdAt'),
      questionCounts(),
      M.RoadmapItem.aggregate([{ $match: { topic: { $ne: null } } }, { $group: { _id: '$topic', n: { $sum: 1 } } }]),
    ]);
    const plannedBy = Object.fromEntries(planned.map((p) => [String(p._id), p.n]));
    res.json({
      success: true,
      data: {
        syllabi,
        subjects,
        chapters,
        topics: topics.map((t) => ({ ...t.toObject(), questions: counts[String(t._id)] || { total: 0, usable: 0 }, roadmapUses: plannedBy[String(t._id)] || 0 })),
      },
    });
  })
);

/** Stable order after drag & drop: ids in the new order */
router.post(
  '/reorder',
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const Model = MODELS[req.body.model];
    const ids = Array.isArray(req.body.ids) ? req.body.ids.slice(0, 2000) : [];
    if (!Model || !ids.length) throw new ApiError(400, 'Nothing to reorder');
    await Model.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i } } } })));
    res.json({ success: true, message: 'Order saved' });
  })
);

/** Every descendant topic id (sub-topics, sub-sub-topics...) of the given topics, including themselves */
const withDescendants = async (ids) => {
  const all = new Set(ids.map(String));
  let frontier = [...all];
  while (frontier.length) {
    const kids = await M.Topic.find({ parent: { $in: frontier } }).select('_id');
    frontier = kids.map((k) => String(k._id)).filter((id) => !all.has(id));
    frontier.forEach((id) => all.add(id));
  }
  return [...all];
};

const usage = async (topicIds) => {
  const [questions, roadmap, materials] = await Promise.all([
    M.Question.countDocuments({ $or: [{ topic: { $in: topicIds } }, { subtopic: { $in: topicIds } }] }),
    M.RoadmapItem.countDocuments({ topic: { $in: topicIds } }),
    M.Material.countDocuments({ topic: { $in: topicIds } }),
  ]);
  return { questions, roadmap, materials };
};

/** Bulk actions on topics: enable | disable | publish | draft | move | copy | delete */
router.post(
  '/topics/bulk',
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const { action } = req.body;
    const picked = Array.isArray(req.body.ids) ? req.body.ids : [];
    if (!picked.length) throw new ApiError(400, 'Select at least one topic');
    const ids = await withDescendants(picked);

    if (['enable', 'disable'].includes(action)) {
      await M.Topic.updateMany({ _id: { $in: ids } }, { $set: { isActive: action === 'enable' } });
    } else if (['publish', 'draft'].includes(action)) {
      await M.Topic.updateMany({ _id: { $in: ids } }, { $set: { status: action === 'publish' ? 'published' : 'draft' } });
    } else if (action === 'delete') {
      if (req.user.role !== 'admin') throw new ApiError(403, 'Only an admin can delete');
      const used = await usage(ids);
      if (used.questions || used.roadmap || used.materials) {
        throw new ApiError(409, `These topics are still in use (${used.questions} questions, ${used.roadmap} roadmap entries, ${used.materials} materials). Disable them instead, or remove those links first.`);
      }
      await M.Topic.deleteMany({ _id: { $in: ids } });
    } else if (action === 'move' || action === 'copy') {
      const target = await M.Chapter.findById(req.body.chapter);
      if (!target) throw new ApiError(400, 'Choose the destination chapter');
      const newParent = req.body.parent ? await M.Topic.findById(req.body.parent) : null;
      if (newParent && String(newParent.chapter) !== String(target._id)) throw new ApiError(400, 'Parent topic is in another chapter');
      if (newParent && ids.includes(String(newParent._id))) throw new ApiError(400, 'A topic cannot be placed inside itself');
      const baseLevel = newParent ? newParent.level + 1 : 0;

      // only the roots of the selection are re-parented; descendants keep their own parent
      const idSet = new Set(ids);
      const docs = await M.Topic.find({ _id: { $in: ids } });
      const roots = docs.filter((d) => !d.parent || !idSet.has(String(d.parent)));

      if (action === 'move') {
        const shift = (rootLevel) => baseLevel - rootLevel;
        for (const root of roots) {
          const delta = shift(root.level);
          const family = docs.filter((d) => d._id.equals(root._id) || isUnder(d, root, docs));
          for (const d of family) {
            d.subject = target.subject;
            d.chapter = target._id;
            d.level = Math.max(0, d.level + delta);
            if (d._id.equals(root._id)) d.parent = newParent ? newParent._id : null;
            await d.save();
          }
        }
      } else {
        const map = new Map();
        const copyOne = async (d, parentId, level) => {
          let name = d.name.en;
          // keep names unique inside the destination
          while (await M.Topic.exists({ chapter: target._id, parent: parentId, 'name.en': name })) name = `${name} (copy)`;
          const o = d.toObject();
          delete o._id;
          delete o.createdAt;
          delete o.updatedAt;
          delete o.__v;
          const clone = await M.Topic.create({ ...o, subject: target.subject, chapter: target._id, parent: parentId, level, name: { ...o.name, en: name }, status: 'draft' });
          map.set(String(d._id), clone._id);
          for (const kid of docs.filter((x) => idStr(x.parent) === String(d._id))) await copyOne(kid, clone._id, level + 1);
        };
        for (const root of roots) await copyOne(root, newParent ? newParent._id : null, baseLevel);
      }
    } else {
      throw new ApiError(400, 'Unknown action');
    }
    audit(req, `topics-${action}`, 'Topic', ids[0], `${action}: ${ids.length} topic(s)`);
    res.json({ success: true, message: 'Done', data: { affected: ids.length } });
  })
);

const isUnder = (d, root, docs) => {
  let cur = d;
  const byId = new Map(docs.map((x) => [String(x._id), x]));
  while (cur && cur.parent) {
    if (String(cur.parent) === String(root._id)) return true;
    cur = byId.get(String(cur.parent));
  }
  return false;
};

/** Publish / unpublish any of syllabus, subject, chapter (topics use /topics/bulk) */
router.post(
  '/status',
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const Model = MODELS[req.body.model];
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    const status = req.body.status === 'published' ? 'published' : 'draft';
    if (!Model || Model === M.Topic || !ids.length) throw new ApiError(400, 'Nothing to update');
    await Model.updateMany({ _id: { $in: ids } }, { $set: { status } });
    audit(req, status === 'published' ? 'publish' : 'unpublish', req.body.model, ids[0], `${status}: ${ids.length} ${req.body.model}(s)`);
    res.json({ success: true, message: 'Updated' });
  })
);

/** Safe delete for syllabus / subject / chapter: refuses while content still hangs below it */
router.post(
  '/delete',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { model, id } = req.body;
    if (model === 'chapter') {
      const topics = await M.Topic.find({ chapter: id }).select('_id');
      const used = await usage(topics.map((t) => t._id));
      if (used.questions || used.roadmap || used.materials) throw new ApiError(409, `Chapter content is in use (${used.questions} questions, ${used.roadmap} roadmap entries, ${used.materials} materials). Disable it instead.`);
      await M.Topic.deleteMany({ chapter: id });
      await M.Chapter.deleteOne({ _id: id });
    } else if (model === 'subject') {
      const [chapters, questions, materials, tests] = await Promise.all([M.Chapter.countDocuments({ subject: id }), M.Question.countDocuments({ subject: id }), M.Material.countDocuments({ subject: id }), M.Test.countDocuments({ subject: id })]);
      if (chapters || questions || materials || tests) throw new ApiError(409, `Subject still has ${chapters} chapters, ${questions} questions, ${materials} materials, ${tests} tests. Disable it instead.`);
      await M.Subject.deleteOne({ _id: id });
    } else if (model === 'syllabus') {
      await M.Subject.updateMany({ syllabus: id }, { $unset: { syllabus: 1 } });
      await M.Syllabus.deleteOne({ _id: id });
    } else throw new ApiError(400, 'Unknown item');
    audit(req, 'delete', model, id);
    res.json({ success: true, message: 'Deleted successfully' });
  })
);

/* ---------- Import (CSV rows parsed in the browser) ---------- */

const clean = (v) => String(v ?? '').trim();
const L = (r, base) => {
  const out = {};
  for (const k of ['en', 'gu', 'hi']) if (clean(r[`${base}_${k}`])) out[k] = clean(r[`${base}_${k}`]);
  if (clean(r[base]) && !out.en) out.en = clean(r[base]);
  return out;
};

/**
 * Rows: syllabus?, subject, chapter, topic?, subtopic?, subsubtopic?, description, difficulty, minutes.
 * Names are matched by their English text, so re-importing the same file never creates duplicates.
 */
router.post(
  '/import',
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 5000) : [];
    if (!rows.length) throw new ApiError(400, 'No rows supplied');
    const stats = { syllabi: 0, subjects: 0, chapters: 0, topics: 0, skipped: 0 };
    const errors = [];
    const status = req.body.status === 'published' ? 'published' : 'draft';

    const findOrCreate = async (Model, filter, data, key) => {
      let doc = await Model.findOne(filter);
      if (!doc) {
        doc = await Model.create({ ...filter, ...data, status });
        stats[key] += 1;
      }
      return doc;
    };

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      try {
        const subj = L(r, 'subject');
        const chap = L(r, 'chapter');
        if (!subj.en) { stats.skipped += 1; continue; }
        let syllabus = null;
        if (clean(r.syllabus)) syllabus = await findOrCreate(M.Syllabus, { 'name.en': clean(r.syllabus) }, { name: { en: clean(r.syllabus) } }, 'syllabi');
        const subject = await findOrCreate(M.Subject, { 'name.en': subj.en }, { name: subj, ...(syllabus ? { syllabus: syllabus._id } : {}), status }, 'subjects');
        if (!chap.en) continue;
        const chapter = await findOrCreate(M.Chapter, { subject: subject._id, 'name.en': chap.en }, { name: chap }, 'chapters');
        let parent = null;
        let level = 0;
        const levels = [['topic'], ['subtopic'], ['subsubtopic']];
        for (const [base] of levels) {
          const nm = L(r, base);
          if (!nm.en) break;
          const isLast = !levels.slice(levels.findIndex(([b]) => b === base) + 1).some(([b]) => L(r, b).en);
          const extra = isLast
            ? { description: clean(r.description), difficulty: ['easy', 'medium', 'hard'].includes(clean(r.difficulty).toLowerCase()) ? clean(r.difficulty).toLowerCase() : 'medium', estimatedMinutes: Math.max(0, Number(r.minutes) || 0), notes: clean(r.notes), videoUrl: clean(r.video) }
            : {};
          const topic = await findOrCreate(M.Topic, { chapter: chapter._id, parent: parent ? parent._id : null, 'name.en': nm.en }, { subject: subject._id, level, name: nm, ...extra }, 'topics');
          parent = topic;
          level += 1;
        }
      } catch (e) {
        errors.push({ row: i + 1, message: e.message });
      }
    }
    audit(req, 'import', 'Syllabus', null, `CSV import: ${stats.subjects} subjects, ${stats.chapters} chapters, ${stats.topics} topics`);
    res.status(201).json({ success: true, message: `Imported ${stats.subjects} subjects, ${stats.chapters} chapters, ${stats.topics} topics`, data: { ...stats, failed: errors.length, errors: errors.slice(0, 20) } });
  })
);

module.exports = router;
