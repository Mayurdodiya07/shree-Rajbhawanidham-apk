const router = require('express').Router();
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { analyze } = require('../utils/testEngine');

/** Admin reports: batch-wise, student-wise and per-test topic analysis (new-style attempts carry a per-question review). */

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const maxOf = (a) => a.maxMarks || (a.test && a.test.totalMarks) || 0;

router.get(
  '/batch',
  asyncHandler(async (req, res) => {
    const filter = { role: 'student', status: 'active' };
    if (req.query.batch) filter.batch = req.query.batch;
    const students = await M.User.find(filter).select('name rollNo phone batch').sort('name').limit(500);
    const ids = students.map((s) => s._id);
    const [attempts, done, totals] = await Promise.all([
      M.Attempt.find({ student: { $in: ids } }).select('student test score maxMarks submittedAt').populate('test', 'title totalMarks'),
      M.SyllabusProgress.aggregate([{ $match: { student: { $in: ids }, done: true } }, { $group: { _id: '$student', n: { $sum: 1 } } }]),
      M.Topic.countDocuments({ status: 'published', isActive: true }),
    ]);
    const doneBy = Object.fromEntries(done.map((d) => [String(d._id), d.n]));
    const by = {};
    attempts.forEach((a) => (by[String(a.student)] = by[String(a.student)] || []).push(a));

    const rows = students.map((s) => {
      const list = by[String(s._id)] || [];
      const percents = list.filter((a) => maxOf(a)).map((a) => pct(a.score, maxOf(a)));
      return {
        _id: s._id,
        name: s.name,
        rollNo: s.rollNo,
        phone: s.phone,
        attempts: list.length,
        avgPercent: percents.length ? Math.round(percents.reduce((x, y) => x + y, 0) / percents.length) : 0,
        lastAttemptAt: list.length ? list.reduce((m, a) => (a.submittedAt > m ? a.submittedAt : m), list[0].submittedAt) : null,
        topicsDone: doneBy[String(s._id)] || 0,
        topicsTotal: totals,
      };
    });

    const tests = {};
    attempts.forEach((a) => {
      if (!a.test) return;
      const t = (tests[String(a.test._id)] = tests[String(a.test._id)] || { _id: a.test._id, title: a.test.title, attempts: 0, sum: 0, best: 0 });
      const p = pct(a.score, maxOf(a));
      t.attempts += 1;
      t.sum += p;
      t.best = Math.max(t.best, p);
    });
    res.json({
      success: true,
      data: {
        students: rows,
        tests: Object.values(tests).map((t) => ({ _id: t._id, title: t.title, attempts: t.attempts, avgPercent: Math.round(t.sum / t.attempts), best: t.best })),
        summary: { students: rows.length, active: rows.filter((r) => r.attempts).length, avgPercent: rows.filter((r) => r.attempts).length ? Math.round(rows.filter((r) => r.attempts).reduce((s, r) => s + r.avgPercent, 0) / rows.filter((r) => r.attempts).length) : 0 },
      },
    });
  })
);

router.get(
  '/student/:id',
  asyncHandler(async (req, res) => {
    const student = await M.User.findOne({ _id: req.params.id, role: 'student' }).select('name rollNo phone batch').populate('batch', 'name');
    if (!student) throw new ApiError(404, 'Student not found');
    const attempts = await M.Attempt.find({ student: student._id }).sort('-submittedAt').populate('test', 'title totalMarks');
    const reviews = attempts.flatMap((a) => a.review || []);
    const [done, total] = await Promise.all([M.SyllabusProgress.countDocuments({ student: student._id, done: true }), M.Topic.countDocuments({ status: 'published', isActive: true })]);
    const an = analyze(reviews);
    res.json({
      success: true,
      data: {
        student,
        attempts: attempts.map((a) => ({ _id: a._id, test: a.test, score: a.score, maxMarks: maxOf(a), percent: pct(a.score, maxOf(a)), correct: a.correct, wrong: a.wrong, unanswered: a.unanswered, submittedAt: a.submittedAt, attemptNo: a.attemptNo })),
        ...an,
        weakTopics: an.byTopic.filter((t) => t.weak && t._id).sort((a, b) => a.accuracy - b.accuracy).slice(0, 10),
        progress: { done, total },
      },
    });
  })
);

router.get(
  '/test/:id',
  asyncHandler(async (req, res) => {
    const test = await M.Test.findById(req.params.id).select('title totalMarks items');
    if (!test) throw new ApiError(404, 'Test not found');
    const attempts = await M.Attempt.find({ test: test._id }).limit(3000);
    const reviews = attempts.flatMap((a) => a.review || []);
    const an = analyze(reviews);
    const perQuestion = new Map();
    reviews.forEach((r) => {
      const row = perQuestion.get(r.q) || { q: r.q, correct: 0, wrong: 0, skipped: 0 };
      row[r.status] += 1;
      perQuestion.set(r.q, row);
    });
    const items = new Map((test.items || []).map((it) => [it.q, it]));
    res.json({
      success: true,
      data: {
        attempts: attempts.length,
        ...an,
        questions: [...perQuestion.values()].map((r) => ({ ...r, question: items.get(r.q)?.question, accuracy: pct(r.correct, r.correct + r.wrong) })).sort((a, b) => a.accuracy - b.accuracy),
      },
    });
  })
);

router.get(
  '/audit',
  asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin') throw new ApiError(403, 'Admin only');
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit, 10) || 25, 100);
    const filter = {};
    if (req.query.entity) filter.entity = req.query.entity;
    if (req.query.q) filter.summary = new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [data, total] = await Promise.all([M.AuditLog.find(filter).sort('-createdAt').skip((page - 1) * limit).limit(limit), M.AuditLog.countDocuments(filter)]);
    res.json({ success: true, data, meta: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) } });
  })
);

module.exports = router;
