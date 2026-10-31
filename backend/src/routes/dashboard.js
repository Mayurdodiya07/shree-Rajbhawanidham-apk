const router = require('express').Router();
const { User, Batch, Test, Question, Material, Submission, Fee, Event, Notice, Attempt } = require('../models');

/** Latest things that happened, newest first, mixed from several collections */
const buildRecentActivity = async () => {
  const [students, attempts, payments, notices, submissions] = await Promise.all([
    User.find({ role: 'student' }).sort('-createdAt').limit(5).select('name rollNo createdAt').lean(),
    Attempt.find().sort('-submittedAt').limit(5).populate('student', 'name rollNo').populate('test', 'title').lean(),
    Fee.aggregate([
      { $unwind: '$payments' },
      { $sort: { 'payments.date': -1 } },
      { $limit: 5 },
      { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'st' } },
      { $project: { _id: 0, at: '$payments.date', amount: '$payments.amount', name: { $arrayElemAt: ['$st.name', 0] }, rollNo: { $arrayElemAt: ['$st.rollNo', 0] } } },
    ]),
    Notice.find({ isPublished: true }).sort('-createdAt').limit(5).select('title createdAt').lean(),
    Submission.find().sort('-createdAt').limit(5).populate('student', 'name').select('paper student createdAt').lean(),
  ]);

  const items = [
    ...students.map((x) => ({ type: 'student', at: x.createdAt, title: x.name, sub: x.rollNo })),
    ...attempts.map((x) => ({ type: 'attempt', at: x.submittedAt, title: x.test?.title, sub: x.student?.name })),
    ...payments.map((x) => ({ type: 'payment', at: x.at, amount: x.amount, title: x.name, sub: x.rollNo })),
    ...notices.map((x) => ({ type: 'notice', at: x.createdAt, title: x.title })),
    ...submissions.map((x) => ({ type: 'submission', at: x.createdAt, title: x.student?.name, sub: x.paper })),
  ];
  return items.filter((x) => x.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);
};

/** Next scheduled tests and events together, soonest first */
const buildUpcoming = async (now) => {
  const [tests, events] = await Promise.all([
    Test.find({ status: 'published', scheduledAt: { $gte: now } }).sort('scheduledAt').limit(5).select('title type scheduledAt durationMinutes questions').lean(),
    Event.find({ startAt: { $gte: now } }).sort('startAt').limit(5).select('title type startAt speaker venue').lean(),
  ]);
  return [
    ...tests.map((x) => ({ kind: 'test', at: x.scheduledAt, title: x.title, questions: x.questions.length, minutes: x.durationMinutes })),
    ...events.map((x) => ({ kind: 'event', type: x.type, at: x.startAt, title: x.title, speaker: x.speaker, venue: x.venue })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at)).slice(0, 5);
};
const { ApiError, asyncHandler } = require('../utils/helpers');

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      totalStudents, activeStudents, staff, batches, tests, questions, materials,
      pendingEvaluations, feeTotals, upcomingEvents, recentStudents, byBatch, monthly, recentNotices, avgScore, recentActivity, upcoming,
    ] = await Promise.all([
      User.countDocuments({ role: 'student' }),
      User.countDocuments({ role: 'student', status: 'active' }),
      User.countDocuments({ role: { $in: ['admin', 'teacher'] } }),
      Batch.countDocuments(),
      Test.countDocuments(),
      Question.countDocuments(),
      Material.countDocuments(),
      Submission.countDocuments({ status: 'pending' }),
      Fee.aggregate([
        { $group: { _id: null, net: { $sum: '$netAmount' }, paid: { $sum: '$paidAmount' }, due: { $sum: '$dueAmount' } } },
      ]),
      Event.find({ startAt: { $gte: now } }).sort('startAt').limit(5),
      User.find({ role: 'student' }).sort('-createdAt').limit(6).populate('batch', 'name'),
      User.aggregate([
        { $match: { role: 'student' } },
        { $group: { _id: '$batch', count: { $sum: 1 } } },
        { $lookup: { from: 'batches', localField: '_id', foreignField: '_id', as: 'batch' } },
        { $project: { _id: 0, name: { $ifNull: [{ $arrayElemAt: ['$batch.name', 0] }, 'Unassigned'] }, count: 1 } },
      ]),
      Fee.aggregate([
        { $unwind: '$payments' },
        { $match: { 'payments.date': { $gte: sixMonthsAgo } } },
        {
          $group: {
            _id: { y: { $year: '$payments.date' }, m: { $month: '$payments.date' } },
            amount: { $sum: '$payments.amount' },
          },
        },
      ]),
      Notice.find({ isPublished: true }).sort('-createdAt').limit(4),
      Attempt.aggregate([{ $group: { _id: null, avg: { $avg: '$score' }, attempts: { $sum: 1 } } }]),
      buildRecentActivity(),
      buildUpcoming(now),
    ]);

    // Always return 6 months, even when empty
    const months = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const hit = monthly.find((x) => x._id.y === d.getFullYear() && x._id.m === d.getMonth() + 1);
      months.push({ month: d.toLocaleString('en', { month: 'short' }), year: d.getFullYear(), amount: hit ? hit.amount : 0 });
    }

    const f = feeTotals[0] || { net: 0, paid: 0, due: 0 };
    res.json({
      success: true,
      data: {
        counts: { totalStudents, activeStudents, staff, batches, tests, questions, materials, pendingEvaluations },
        fees: { total: f.net, collected: f.paid, pending: f.due },
        attempts: { total: avgScore[0]?.attempts || 0, averageScore: Math.round((avgScore[0]?.avg || 0) * 10) / 10 },
        studentsByBatch: byBatch,
        monthlyCollection: months,
        upcomingEvents,
        recentStudents,
        recentNotices,
        recentActivity,
        upcoming,
      },
    });
  })
);

/** Everything that happened on (or is scheduled for) one calendar day: GET /dashboard/day?date=YYYY-MM-DD */
router.get(
  '/day',
  asyncHandler(async (req, res) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(req.query.date || ''));
    if (!m) throw new ApiError(400, 'date must be YYYY-MM-DD');
    const from = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    const range = (field) => ({ [field]: { $gte: from, $lt: to } });

    const [events, notices, payments, newStudents, attempts, tests, submissions] = await Promise.all([
      Event.find(range('startAt')).sort('startAt'),
      Notice.find({ ...range('publishAt'), isPublished: true }).sort('publishAt'),
      Fee.aggregate([
        { $unwind: '$payments' },
        { $match: { 'payments.date': { $gte: from, $lt: to } } },
        { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'st' } },
        { $project: { _id: 0, amount: '$payments.amount', mode: '$payments.mode', studentId: '$student', student: { $arrayElemAt: ['$st.name', 0] } } },
      ]),
      User.find({ role: 'student', ...range('createdAt') }).select('name rollNo').populate('batch', 'name'),
      Attempt.find(range('submittedAt')).sort('-score').populate('student', 'name').populate('test', 'title totalMarks'),
      Test.find(range('scheduledAt')).select('title type status'),
      Submission.find(range('createdAt')).select('questionText paper status').populate('student', 'name'),
    ]);

    res.json({
      success: true,
      data: {
        date: req.query.date,
        collected: payments.reduce((sum, p) => sum + p.amount, 0),
        events, notices, payments, newStudents, attempts, tests, submissions,
      },
    });
  })
);

module.exports = router;
