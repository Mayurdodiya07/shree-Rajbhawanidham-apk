const router = require('express').Router();
const M = require('../models');
const { ApiError, asyncHandler, parsePaging, pagedMeta } = require('../utils/helpers');

/**
 * Student learning features: lecture progress (resume / watched), bookmarks, study time + streak,
 * roadmap topic completion, today's plan, app info. Mounted inside the student router, so every
 * query is already scoped to req.user.
 */

const IST_MS = 5.5 * 60 * 60 * 1000;
const dayKey = (d = new Date()) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);

/** Consecutive study days ending today (or yesterday, so the streak survives until the day is over). */
const computeStreak = (days) => {
  const set = new Set(days);
  let cursor = new Date(Date.now() + IST_MS);
  if (!set.has(cursor.toISOString().slice(0, 10))) cursor = new Date(cursor.getTime() - 86400000);
  let n = 0;
  while (set.has(cursor.toISOString().slice(0, 10))) {
    n += 1;
    cursor = new Date(cursor.getTime() - 86400000);
  }
  return n;
};

const forBatch = (user, extra = {}) => ({
  ...extra,
  $or: [{ batch: { $exists: false } }, { batch: null }, ...(user.batch ? [{ batch: user.batch }] : [])],
});

/* ---------- Lecture progress ---------- */

router.post(
  '/progress',
  asyncHandler(async (req, res) => {
    const { material, position, duration, watched } = req.body;
    const mat = await M.Material.findOne(forBatch(req.user, { _id: material, isPublished: true })).select('_id');
    if (!mat) throw new ApiError(404, 'Lecture not found');
    const pos = Math.max(0, Math.floor(Number(position) || 0));
    const dur = Math.max(0, Math.floor(Number(duration) || 0));
    const seconds = Math.min(Math.max(0, Math.floor(Number(watched) || 0)), 120); // never trust a big jump from the client

    const prev = await M.LectureProgress.findOne({ student: req.user._id, material: mat._id });
    // "Completed" only when the student has really reached the end (>= 90%), never merely for opening it
    const completed = !!prev?.completed || (dur > 60 && pos >= dur * 0.9);
    await M.LectureProgress.findOneAndUpdate(
      { student: req.user._id, material: mat._id },
      { $set: { positionSeconds: pos, durationSeconds: dur || prev?.durationSeconds || 0, completed, lastWatchedAt: new Date() }, $inc: { watchedSeconds: seconds } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    if (seconds > 0) {
      await M.StudyLog.findOneAndUpdate({ student: req.user._id, day: dayKey() }, { $inc: { seconds } }, { upsert: true, setDefaultsOnInsert: true });
    }
    res.json({ success: true, data: { completed } });
  })
);

router.get(
  '/progress',
  asyncHandler(async (req, res) => {
    const rows = await M.LectureProgress.find({ student: req.user._id }).select('material positionSeconds durationSeconds completed lastWatchedAt');
    res.json({ success: true, data: rows });
  })
);

/** Recently opened lectures with their material, newest first */
router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const rows = await M.LectureProgress.find({ student: req.user._id })
      .sort('-lastWatchedAt')
      .limit(30)
      .populate({ path: 'material', populate: { path: 'subject', select: 'name' } });
    res.json({ success: true, data: rows.filter((r) => r.material) });
  })
);

/* ---------- Bookmarks ---------- */

router.get(
  '/bookmarks',
  asyncHandler(async (req, res) => {
    const rows = await M.Bookmark.find({ student: req.user._id }).sort('-createdAt').populate({ path: 'material', populate: { path: 'subject', select: 'name' } });
    res.json({ success: true, data: rows.filter((r) => r.material && r.material.isPublished).map((r) => r.material) });
  })
);

router.put(
  '/bookmarks/:material',
  asyncHandler(async (req, res) => {
    const mat = await M.Material.findOne(forBatch(req.user, { _id: req.params.material, isPublished: true })).select('_id');
    if (!mat) throw new ApiError(404, 'Material not found');
    await M.Bookmark.updateOne({ student: req.user._id, material: mat._id }, { $setOnInsert: { student: req.user._id, material: mat._id } }, { upsert: true });
    res.json({ success: true, message: 'Saved' });
  })
);

router.delete(
  '/bookmarks/:material',
  asyncHandler(async (req, res) => {
    await M.Bookmark.deleteOne({ student: req.user._id, material: req.params.material });
    res.json({ success: true, message: 'Removed' });
  })
);

/* ---------- Roadmap topic completion ---------- */

router.get(
  '/roadmap/progress',
  asyncHandler(async (req, res) => {
    const rows = await M.TopicProgress.find({ student: req.user._id, done: true }).select('quarter topic');
    res.json({ success: true, data: rows.map((r) => `${r.quarter}:${r.topic}`) });
  })
);

router.put(
  '/roadmap/:quarter/topics/:topic',
  asyncHandler(async (req, res) => {
    const q = await M.Quarter.findOne(forBatch(req.user, { _id: req.params.quarter, isPublished: true }));
    if (!q || !q.topics.id(req.params.topic)) throw new ApiError(404, 'Topic not found');
    const done = !!req.body.done;
    await M.TopicProgress.findOneAndUpdate(
      { student: req.user._id, quarter: q._id, topic: req.params.topic },
      { $set: { done, doneAt: done ? new Date() : null } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, data: { done } });
  })
);

/* ---------- Home extras: continue learning, today's plan, study stats, exam countdown, fee summary ---------- */

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const u = req.user;
    const now = new Date();
    const [last, logs, attemptDays, quarters, batch, setting, fee, pendingTests, unread, topicsDone] = await Promise.all([
      M.LectureProgress.findOne({ student: u._id, completed: false, positionSeconds: { $gt: 0 } })
        .sort('-lastWatchedAt')
        .populate({ path: 'material', populate: { path: 'subject', select: 'name' } }),
      M.StudyLog.find({ student: u._id }).select('day seconds'),
      M.Attempt.find({ student: u._id }).select('submittedAt'),
      M.Quarter.find(forBatch(u, { isPublished: true })).sort('quarterNo'),
      u.batch ? M.Batch.findById(u.batch).select('startDate') : null,
      M.Setting.findOne({ key: 'app' }),
      M.Fee.findOne({ student: u._id }).sort('-createdAt').select('netAmount paidAmount dueAmount dueDate status'),
      M.Test.find(forBatch(u, { status: 'published' })).select('_id'),
      M.Notice.countDocuments({
        isPublished: true,
        publishAt: { $lte: now, ...(u.noticesSeenAt ? { $gt: u.noticesSeenAt } : {}) },
        $or: [{ audience: 'all' }, { audience: 'batch', batch: u.batch }],
      }),
      M.TopicProgress.find({ student: u._id, done: true }).select('quarter topic'),
    ]);

    // study time + streak: lecture watching and test attempts both count as study activity
    const totalSeconds = logs.reduce((s, l) => s + l.seconds, 0);
    const today = dayKey();
    const todaySeconds = logs.find((l) => l.day === today)?.seconds || 0;
    const activeDays = new Set([...logs.filter((l) => l.seconds >= 60).map((l) => l.day), ...attemptDays.map((a) => dayKey(a.submittedAt))]);
    const streak = computeStreak([...activeDays]);

    // today's plan: topics of the quarter the batch is currently in (from the batch start date)
    let current = null;
    if (batch?.startDate && quarters.length) {
      const months = (now - batch.startDate) / (30.4375 * 86400000);
      const no = Math.min(12, Math.max(1, Math.floor(months / 3) + 1));
      current = quarters.find((q) => q.quarterNo === no) || null;
    }
    const doneSet = new Set(topicsDone.map((t) => `${t.quarter}:${t.topic}`));

    // topics the admin placed in the roadmap (new syllabus): this quarter's, for the current month or the whole quarter
    const lang = u.language || 'en';
    const planned = await M.RoadmapItem.find({ kind: { $in: ['study', 'revision'] }, quarter: { $in: quarters.map((q) => q._id) } }).populate('topic', 'name status isActive');
    const okItems = planned.filter((i) => i.topic && i.topic.status === 'published' && i.topic.isActive !== false);
    const doneTopics = new Set((await M.SyllabusProgress.find({ student: u._id, done: true }).select('topic')).map((d) => String(d.topic)));
    const planTopicIds = [...new Set(okItems.map((i) => String(i.topic._id)))];
    let todaysSyllabus = [];
    if (current && batch?.startDate) {
      const monthInQuarter = Math.floor(((now - batch.startDate) / (30.4375 * 86400000)) % 3) + 1;
      const seen = new Set();
      todaysSyllabus = okItems
        .filter((i) => String(i.quarter) === String(current._id) && (i.month === 0 || i.month === monthInQuarter))
        .filter((i) => (seen.has(String(i.topic._id)) ? false : seen.add(String(i.topic._id))))
        .map((i) => ({ _id: i.topic._id, quarter: null, subject: i.topic.name[lang] || i.topic.name.en, target: i.kind === 'revision' ? 'Revision' : undefined, done: doneTopics.has(String(i.topic._id)) }));
    }
    const attempted = new Set((await M.Attempt.find({ student: u._id }).select('test')).map((a) => String(a.test)));
    const pending = pendingTests.filter((t) => !attempted.has(String(t._id))).length;

    const watched = await M.LectureProgress.find({ student: u._id, completed: true }).select('material');
    const watchedSet = new Set(watched.map((w) => String(w.material)));
    const nextLectures = (await M.Material.find(forBatch(u, { isPublished: true, type: 'video' })).populate('subject', 'name').sort('-createdAt').limit(12))
      .filter((m) => !watchedSet.has(String(m._id)) && String(m._id) !== String(last?.material?._id))
      .slice(0, 3);

    const s = setting?.value || {};
    const quotes = (Array.isArray(s.quotes) ? s.quotes : []).filter(Boolean);
    const dayNo = Math.floor((Date.now() + IST_MS) / 86400000);

    res.json({
      success: true,
      data: {
        continueLearning: last?.material
          ? { material: last.material, positionSeconds: last.positionSeconds, durationSeconds: last.durationSeconds }
          : null,
        plan: {
          quarter: current ? { _id: current._id, quarterNo: current.quarterNo, title: current.title, theme: current.theme } : null,
          topics: [
            ...todaysSyllabus,
            ...(current ? current.topics.map((t) => ({ _id: t._id, quarter: current._id, subject: t.subject, target: t.target, done: doneSet.has(`${current._id}:${t._id}`) })) : []),
          ],
          pendingTests: pending,
          nextLectures,
        },
        syllabus: {
          total: quarters.reduce((a, q) => a + q.topics.length, 0) + planTopicIds.length,
          done: quarters.reduce((a, q) => a + q.topics.filter((t) => doneSet.has(`${q._id}:${t._id}`)).length, 0) + planTopicIds.filter((id) => doneTopics.has(id)).length,
        },
        study: { totalHours: Math.round((totalSeconds / 3600) * 10) / 10, todayMinutes: Math.round(todaySeconds / 60), streak },
        exam: s.examDate ? { name: s.examName || '', date: s.examDate } : null,
        fee,
        unreadNotices: unread,
        quote: quotes.length ? quotes[dayNo % quotes.length] : '',
      },
    });
  })
);

router.post(
  '/notices/seen',
  asyncHandler(async (req, res) => {
    req.user.noticesSeenAt = new Date();
    await req.user.save();
    res.json({ success: true });
  })
);

/** Support details, privacy policy and terms (managed by the admin) */
router.get(
  '/app-info',
  asyncHandler(async (req, res) => {
    const v = (await M.Setting.findOne({ key: 'app' }))?.value || {};
    res.json({
      success: true,
      data: {
        supportPhone: v.supportPhone || '',
        supportWhatsapp: v.supportWhatsapp || '',
        supportEmail: v.supportEmail || '',
        supportHours: v.supportHours || '',
        socialTelegram: v.socialTelegram || '',
        socialWhatsapp: v.socialWhatsapp || '',
        socialYoutube: v.socialYoutube || '',
        socialInstagram: v.socialInstagram || '',
        socialWebsite: v.socialWebsite || '',
        shareText: v.shareText || '',
        privacy: v.privacy || '',
        terms: v.terms || '',
      },
    });
  })
);

module.exports = router;
