const router = require('express').Router();
const mongoose = require('mongoose');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const { usableFilter, snapshotQuestion } = require('../utils/testEngine');

/**
 * Custom paper builder (mounted at /tests, before the generic /tests resource).
 *  POST /generate         pick questions: manual / random / mixed / blueprint (nothing is saved)
 *  GET  /:id/preview      the full paper with answer key, for admin review
 *  POST /:id/publish      validate, freeze a snapshot of every question, publish
 *  POST /:id/duplicate    copy as a new draft
 */

const oid = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(v) : null);

/** A topic plus everything below it (sub-topics, sub-sub-topics...) */
const expandTopics = async (ids) => {
  const all = new Set(ids.map(String));
  let frontier = [...all];
  while (frontier.length) {
    const kids = await M.Topic.find({ parent: { $in: frontier } }).select('_id');
    frontier = kids.map((k) => String(k._id)).filter((id) => !all.has(id));
    frontier.forEach((id) => all.add(id));
  }
  return [...all].map(oid).filter(Boolean);
};

const POP = [
  { path: 'subject', select: 'name' },
  { path: 'chapter', select: 'name' },
  { path: 'topic', select: 'name' },
  { path: 'subtopic', select: 'name' },
];

const brief = (q, pick) => ({
  question: q,
  section: pick.section || 0,
  marks: pick.marks != null ? pick.marks : q.marks != null ? q.marks : 1,
  negative: pick.negative != null ? pick.negative : q.negativeMarks || 0,
});

const clampNum = (v, d = null) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? d : Math.max(0, Number(v)));

router.post(
  '/generate',
  asyncHandler(async (req, res) => {
    const b = req.body;
    const mode = ['manual', 'random', 'mixed', 'blueprint'].includes(b.mode) ? b.mode : 'random';
    const marks = clampNum(b.marks);
    const negative = clampNum(b.negative);
    const chosen = []; // {id, section}
    const taken = new Set();
    const shortages = [];

    const base = usableFilter();
    if (['en', 'gu', 'hi'].includes(b.language)) base[`question.${b.language}`] = { $exists: true, $ne: '' };
    if (Array.isArray(b.difficulty) && b.difficulty.length) base.difficulty = { $in: b.difficulty };

    const add = (docs, section) =>
      docs.forEach((d) => {
        const id = String(d._id);
        if (!taken.has(id)) {
          taken.add(id);
          chosen.push({ id, section });
        }
      });

    // manual picks always come first, in the order given
    if (mode === 'manual' || mode === 'mixed') {
      const ids = (Array.isArray(b.manual) ? b.manual : []).map(oid).filter(Boolean);
      const found = await M.Question.find({ _id: { $in: ids }, ...usableFilter() }).select('_id');
      const ok = new Set(found.map((f) => String(f._id)));
      add(ids.filter((id) => ok.has(String(id))).map((id) => ({ _id: id })), 0);
    }

    const scopeFilter = async (row) => {
      const f = { ...base };
      if (row.topic) {
        const set = await expandTopics([row.topic]);
        f.$or = [{ topic: { $in: set } }, { subtopic: { $in: set } }];
      } else if (row.chapter) f.chapter = oid(row.chapter);
      else if (row.subject) f.subject = oid(row.subject);
      return f;
    };

    const sample = async (filter, n) => {
      if (n <= 0) return [];
      const f = { ...filter, _id: { $nin: [...taken].map(oid) } };
      return M.Question.aggregate([{ $match: f }, { $sample: { size: n } }, { $project: { _id: 1 } }]);
    };

    if (mode === 'blueprint') {
      for (const row of Array.isArray(b.blueprint) ? b.blueprint : []) {
        const want = Math.max(0, parseInt(row.count, 10) || 0);
        const f = await scopeFilter(row);
        if (row.difficulty) f.difficulty = row.difficulty;
        const got = await sample(f, want);
        add(got, parseInt(row.section, 10) || 0);
        if (got.length < want) shortages.push({ ...row, wanted: want, found: got.length });
      }
    } else if (mode === 'random' || mode === 'mixed') {
      const target = Math.max(0, parseInt(b.count, 10) || 0);
      const need = target - chosen.length;
      const topicSet = Array.isArray(b.topics) && b.topics.length ? await expandTopics(b.topics) : null;
      const f = { ...base };
      if (topicSet) f.$or = [{ topic: { $in: topicSet } }, { subtopic: { $in: topicSet } }];
      else if (b.chapter) f.chapter = oid(b.chapter);
      else if (b.subject) f.subject = oid(b.subject);
      const mix = b.difficultyMix || {};
      const total = ['easy', 'medium', 'hard'].reduce((s, k) => s + (Number(mix[k]) || 0), 0);
      if (need > 0 && total > 0) {
        for (const k of ['easy', 'medium', 'hard']) {
          const n = Math.round((need * (Number(mix[k]) || 0)) / total);
          add(await sample({ ...f, difficulty: k }, n), 0);
        }
      }
      // top up (also covers rounding and a missing difficulty mix)
      const left = target - chosen.length;
      if (left > 0) add(await sample(f, left), 0);
      if (chosen.length < target) shortages.push({ wanted: target, found: chosen.length });
    }

    const docs = await M.Question.find({ _id: { $in: chosen.map((c) => c.id) } }).populate(POP);
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const picks = chosen
      .map((c) => ({ q: byId.get(c.id), section: c.section }))
      .filter((c) => c.q)
      .map((c) => brief(c.q, { section: c.section, marks, negative }));
    res.json({ success: true, data: { picks, shortages } });
  })
);

const loadTest = async (id) => {
  const test = await M.Test.findById(id);
  if (!test) throw new ApiError(404, 'Test not found');
  return test;
};

router.get(
  '/:id/preview',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    let rows;
    if (test.items.length) {
      rows = test.items.map((it) => ({ snapshot: it, section: it.section, marks: it.marks, negative: it.negative }));
    } else {
      const ids = test.picks.length ? test.picks.map((p) => p.question) : test.questions;
      const docs = await M.Question.find({ _id: { $in: ids } }).populate(POP);
      const byId = new Map(docs.map((d) => [String(d._id), d]));
      const picks = test.picks.length ? test.picks : test.questions.map((q) => ({ question: q, section: 0 }));
      rows = picks
        .map((p) => ({ q: byId.get(String(p.question)), pick: p }))
        .filter((r) => r.q)
        .map((r) => {
          const marks = r.pick.marks != null ? r.pick.marks : r.q.marks != null ? r.q.marks : 1;
          const negative = r.pick.negative != null ? r.pick.negative : r.q.negativeMarks || 0;
          return { snapshot: snapshotQuestion(r.q, { section: r.pick.section, marks, negative }), section: r.pick.section || 0, marks, negative };
        });
    }
    const totalMarks = rows.reduce((s, r) => s + r.marks, 0);
    res.json({ success: true, data: { test: { ...test.toObject(), items: undefined }, rows, totalMarks, frozen: test.items.length > 0 } });
  })
);

router.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    if (test.status === 'published' && test.items.length) throw new ApiError(409, 'This test is already published');
    const picks = test.picks.length ? test.picks : test.questions.map((q) => ({ question: q, section: 0 }));
    if (!picks.length) throw new ApiError(400, 'Add questions before publishing');
    if (test.scheduledAt && test.endsAt && test.endsAt <= test.scheduledAt) throw new ApiError(400, 'End time must be after the start time');

    const docs = await M.Question.find({ _id: { $in: picks.map((p) => p.question) } }).populate(POP);
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const problems = [];
    const items = [];
    picks.forEach((p, i) => {
      const q = byId.get(String(p.question));
      if (!q) return problems.push(`Question ${i + 1} no longer exists`);
      if (q.isActive === false || ['draft', 'reviewed'].includes(q.status)) problems.push(`Question ${i + 1} is not published`);
      else if (!['mcq', 'multi', 'truefalse', 'match', 'fill', 'assertion', 'statement', 'passage', 'image'].includes(q.type || 'mcq')) problems.push(`Question ${i + 1} (${q.type}) needs manual evaluation`);
      else items.push(snapshotQuestion(q, p));
    });
    if (problems.length) throw new ApiError(400, problems.slice(0, 5).join('; '));

    test.items = items;
    test.questions = items.map((it) => it.q);
    test.totalMarks = Math.round(items.reduce((s, it) => s + it.marks, 0) * 100) / 100;
    if (test.sections.length && test.sections.every((s) => s.durationMinutes > 0)) test.durationMinutes = test.sections.reduce((s, x) => s + x.durationMinutes, 0);
    test.status = 'published';
    test.publishedAt = new Date();
    await test.save();
    audit(req, 'publish', 'Test', test, `Published test "${test.title.en || test.title.gu || ''}" (${items.length} questions, ${test.totalMarks} marks)`);
    res.json({ success: true, message: 'Published', data: test });
  })
);

router.post(
  '/:id/duplicate',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    const o = test.toObject();
    ['_id', 'createdAt', 'updatedAt', '__v', 'items', 'publishedAt', 'scheduledAt', 'endsAt'].forEach((k) => delete o[k]);
    // a published test only keeps its old `questions`; rebuild picks from the frozen items so the copy stays editable
    if (!o.picks.length && test.items.length) o.picks = test.items.map((it) => ({ question: it.q, section: it.section || 0, marks: it.marks, negative: it.negative }));
    const copy = await M.Test.create({ ...o, status: 'draft', title: { ...o.title, en: `${o.title.en || o.title.gu || o.title.hi || 'Test'} (copy)` } });
    audit(req, 'duplicate', 'Test', copy, `Duplicated test ${test._id}`);
    res.status(201).json({ success: true, message: 'Duplicated', data: copy });
  })
);

module.exports = router;
