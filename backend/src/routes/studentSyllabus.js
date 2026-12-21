const express = require('express');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { usableFilter } = require('../utils/testEngine');

/**
 * Student side of the dynamic syllabus + roadmap. Students only ever get published, switched-on content
 * (a topic is hidden if its chapter, subject, syllabus or parent topic is hidden), scoped to their batch.
 */
module.exports = ({ forBatch }) => {
  const router = express.Router();

  /** a syllabus limited to some batches is only for students of those batches; one with no batches is for everyone */
  const sylFilter = (u) => ({
    status: 'published',
    isActive: { $ne: false },
    $or: [{ batches: { $exists: false } }, { batches: { $size: 0 } }, ...(u && u.batch ? [{ batches: u.batch }] : [])],
  });

  const visibleTopics = async (u) => {
    const [syllabi, subjects] = await Promise.all([M.Syllabus.find(sylFilter(u)).select('_id'), M.Subject.find({ isActive: { $ne: false }, status: { $ne: 'draft' } })]);
    const okSyl = new Set(syllabi.map((s) => String(s._id)));
    const subs = subjects.filter((s) => !s.syllabus || okSyl.has(String(s.syllabus))).sort((a, b) => a.order - b.order);
    const subIds = subs.map((s) => s._id);
    const [chapters, topics] = await Promise.all([
      M.Chapter.find({ subject: { $in: subIds }, status: 'published', isActive: { $ne: false } }).sort('order createdAt'),
      M.Topic.find({ subject: { $in: subIds }, status: 'published', isActive: { $ne: false } }).sort('order createdAt'),
    ]);
    const chapIds = new Set(chapters.map((c) => String(c._id)));
    let list = topics.filter((t) => chapIds.has(String(t.chapter)));
    // drop topics whose parent chain is hidden
    for (;;) {
      const ids = new Set(list.map((t) => String(t._id)));
      const next = list.filter((t) => !t.parent || ids.has(String(t.parent)));
      if (next.length === list.length) break;
      list = next;
    }
    return { subjects: subs, chapters, topics: list };
  };

  /** Per-topic accuracy from the student's own test reviews */
  const accuracyByTopic = async (studentId) => {
    const attempts = await M.Attempt.find({ student: studentId, 'review.0': { $exists: true } }).sort('-submittedAt').limit(200).select('review.topic review.status');
    const acc = {};
    attempts.forEach((a) =>
      a.review.forEach((r) => {
        if (!r.topic) return;
        const row = (acc[String(r.topic._id)] = acc[String(r.topic._id)] || { correct: 0, wrong: 0 });
        if (r.status === 'correct') row.correct += 1;
        else if (r.status === 'wrong') row.wrong += 1;
      })
    );
    return acc;
  };

  router.get(
    '/syllabus',
    asyncHandler(async (req, res) => {
      const u = req.user;
      const { subjects, chapters, topics } = await visibleTopics(req.user);
      const topicIds = topics.map((t) => t._id);
      const [done, materials, counts, acc, syllabi] = await Promise.all([
        M.SyllabusProgress.find({ student: u._id, done: true, topic: { $in: topicIds } }).select('topic'),
        M.Material.find(forBatch(u, { isPublished: true, topic: { $in: topicIds } })).sort('-createdAt'),
        M.Question.aggregate([{ $match: { ...usableFilter(), topic: { $in: topicIds } } }, { $group: { _id: '$topic', n: { $sum: 1 } } }]),
        accuracyByTopic(u._id),
        M.Syllabus.find().select('name'),
      ]);
      const doneSet = new Set(done.map((d) => String(d.topic)));
      const matBy = {};
      materials.forEach((m) => (matBy[String(m.topic)] = matBy[String(m.topic)] || []).push(m));
      const qBy = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
      const sylName = Object.fromEntries(syllabi.map((s) => [String(s._id), s.name]));

      const node = (t) => {
        const a = acc[String(t._id)];
        return {
          _id: t._id,
          name: t.name,
          description: t.description,
          difficulty: t.difficulty,
          estimatedMinutes: t.estimatedMinutes,
          notes: t.notes,
          videoUrl: t.videoUrl,
          done: doneSet.has(String(t._id)),
          materials: matBy[String(t._id)] || [],
          questions: qBy[String(t._id)] || 0,
          accuracy: a && a.correct + a.wrong ? Math.round((a.correct / (a.correct + a.wrong)) * 100) : null,
          children: topics.filter((k) => String(k.parent) === String(t._id)).map(node),
        };
      };
      const count = (n) => n.reduce((acc2, x) => ({ total: acc2.total + 1 + count(x.children).total, done: acc2.done + (x.done ? 1 : 0) + count(x.children).done }), { total: 0, done: 0 });

      const data = subjects
        .map((s) => {
          const chs = chapters
            .filter((c) => String(c.subject) === String(s._id))
            .map((c) => {
              const tops = topics.filter((t) => String(t.chapter) === String(c._id) && !t.parent).map(node);
              return { _id: c._id, name: c.name, description: c.description, topics: tops, ...count(tops) };
            });
          return {
            _id: s._id,
            name: s.name,
            image: s.image,
            syllabus: s.syllabus ? sylName[String(s.syllabus)] : null,
            chapters: chs,
            total: chs.reduce((x, c) => x + c.total, 0),
            done: chs.reduce((x, c) => x + c.done, 0),
          };
        })
        .filter((s) => s.chapters.length);
      res.json({ success: true, data });
    })
  );

  router.put(
    '/syllabus/topics/:id',
    asyncHandler(async (req, res) => {
      const { topics } = await visibleTopics(req.user);
      if (!topics.some((t) => String(t._id) === req.params.id)) throw new ApiError(404, 'Topic not found');
      const done = !!req.body.done;
      await M.SyllabusProgress.findOneAndUpdate({ student: req.user._id, topic: req.params.id }, { $set: { done, doneAt: done ? new Date() : null } }, { upsert: true, setDefaultsOnInsert: true });
      res.json({ success: true, data: { done } });
    })
  );

  /** Year > quarter > month > week plan built from the admin's roadmap items */
  router.get(
    '/roadmap/plan',
    asyncHandler(async (req, res) => {
      const u = req.user;
      const [quarters, vis] = await Promise.all([M.Quarter.find(forBatch(u, { isPublished: true })).sort('quarterNo'), visibleTopics(u)]);
      const topicBy = new Map(vis.topics.map((t) => [String(t._id), t]));
      const chapBy = new Map(vis.chapters.map((c) => [String(c._id), c]));
      const subBy = new Map(vis.subjects.map((s) => [String(s._id), s]));
      const items = await M.RoadmapItem.find({ quarter: { $in: quarters.map((q) => q._id) } }).populate('test', 'title type status batch scheduledAt endsAt questions maxAttempts totalMarks durationMinutes').sort('month week order createdAt');
      const [done, attempts] = await Promise.all([
        M.SyllabusProgress.find({ student: u._id, done: true }).select('topic'),
        M.Attempt.find({ student: u._id }).select('test'),
      ]);
      const doneSet = new Set(done.map((d) => String(d.topic)));
      const attempted = new Set(attempts.map((a) => String(a.test)));
      const now = new Date();

      const out = quarters.map((q) => {
        const list = [];
        items
          .filter((i) => String(i.quarter) === String(q._id))
          .forEach((i) => {
            const base = { _id: i._id, month: i.month, week: i.week, kind: i.kind, startDate: i.startDate, endDate: i.endDate, targetDate: i.targetDate, studyHours: i.studyHours, priority: i.priority, note: i.note };
            if (i.kind === 'test') {
              const t = i.test;
              if (!t || t.status !== 'published' || (t.batch && String(t.batch) !== String(u.batch))) return;
              list.push({ ...base, test: { _id: t._id, title: t.title, type: t.type, durationMinutes: t.durationMinutes, totalMarks: t.totalMarks, questionCount: t.questions.length, available: (!t.scheduledAt || t.scheduledAt <= now) && (!t.endsAt || t.endsAt >= now) }, done: attempted.has(String(t._id)) });
            } else {
              const t = topicBy.get(String(i.topic));
              if (!t) return;
              list.push({
                ...base,
                topic: { _id: t._id, name: t.name, difficulty: t.difficulty, estimatedMinutes: t.estimatedMinutes, subject: subBy.get(String(t.subject)) ? subBy.get(String(t.subject)).name : null, chapter: chapBy.get(String(t.chapter)) ? chapBy.get(String(t.chapter)).name : null },
                done: doneSet.has(String(t._id)),
              });
            }
          });
        return {
          _id: q._id,
          year: q.year,
          quarterNo: q.quarterNo,
          monthFrom: q.monthFrom,
          monthTo: q.monthTo,
          title: q.title,
          theme: q.theme,
          startDate: q.startDate,
          endDate: q.endDate,
          targetDate: q.targetDate,
          studyHours: q.studyHours,
          priority: q.priority,
          items: list,
          total: list.length,
          done: list.filter((x) => x.done).length,
        };
      });
      res.json({ success: true, data: out });
    })
  );

  return router;
};
