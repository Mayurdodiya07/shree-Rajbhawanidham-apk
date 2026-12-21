const router = require('express').Router();
const { User, Batch, Test, Question, Material, Submission, Fee, Event, Notice, Attempt } = require('../models');
const { liveStudentStages } = require('../utils/fees');
const M = require('../models');

const IST = 5.5 * 3600 * 1000;
const istDay = (d = new Date()) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

/**
 * KPIs for the new modules, all read live from the database:
 * today's attendance, upcoming exams, assignment checks waiting, enquiries (admin), batch / student performance.
 * Teachers see only the batches they may handle (Batch.teachers empty or containing them).
 */
const buildModuleStats = async (user, now) => {
  const isAdmin = user.role === 'admin';
  const scopeIds = isAdmin ? null : (await Batch.find({ $or: [{ teachers: { $exists: false } }, { teachers: { $size: 0 } }, { teachers: user._id }] }).select('_id')).map((b) => b._id);
  const inScope = scopeIds ? { $in: scopeIds } : { $exists: true };
  const today = istDay(now);
  const activeBatches = await Batch.find({ status: { $ne: 'completed' }, ...(scopeIds ? { _id: { $in: scopeIds } } : {}) }).select('_id name');
  const batchIds = activeBatches.map((b) => b._id);
  const assignmentIds = await M.Assignment.find({ batch: inScope }).distinct('_id');

  const [sheets, activeStudents, upcomingTests, openAssignments, pendingChecks, lateChecks, enquiries, due, batchPerf, topStudents] = await Promise.all([
    M.Attendance.find({ date: today, batch: { $in: batchIds } }).select('records batch'),
    User.countDocuments({ role: 'student', status: 'active', batch: { $in: batchIds } }),
    Test.countDocuments({ status: 'published', scheduledAt: { $gte: now } }),
    M.Assignment.countDocuments({ batch: inScope, status: 'published', dueAt: { $gte: now } }),
    M.AssignmentSubmission.countDocuments({ assignment: { $in: assignmentIds }, status: 'submitted' }),
    M.AssignmentSubmission.countDocuments({ assignment: { $in: assignmentIds }, status: 'submitted', late: true }),
    isAdmin ? M.Enquiry.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]) : [],
    isAdmin ? M.Enquiry.countDocuments({ nextFollowUpAt: { $lte: new Date(`${today}T23:59:59+05:30`) }, status: { $nin: ['converted', 'closed', 'not_interested'] } }) : 0,
    // average percentage of all attempts per batch (attempt score / test total marks)
    Attempt.aggregate([
      { $lookup: { from: 'tests', localField: 'test', foreignField: '_id', as: 't', pipeline: [{ $project: { totalMarks: 1 } }] } },
      { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'u', pipeline: [{ $project: { batch: 1 } }] } },
      { $set: { t: { $arrayElemAt: ['$t', 0] }, u: { $arrayElemAt: ['$u', 0] } } },
      { $match: { 't.totalMarks': { $gt: 0 }, 'u.batch': scopeIds ? { $in: scopeIds } : { $ne: null } } },
      { $group: { _id: '$u.batch', avg: { $avg: { $multiply: [{ $divide: ['$score', '$t.totalMarks'] }, 100] } }, attempts: { $sum: 1 }, students: { $addToSet: '$student' } } },
      { $lookup: { from: 'batches', localField: '_id', foreignField: '_id', as: 'b', pipeline: [{ $project: { name: 1 } }] } },
      { $project: { _id: 0, batch: { $arrayElemAt: ['$b.name', 0] }, batchId: '$_id', average: '$avg', attempts: 1, students: { $size: '$students' } } },
      { $sort: { average: -1 } },
    ]),
    Attempt.aggregate([
      { $lookup: { from: 'tests', localField: 'test', foreignField: '_id', as: 't', pipeline: [{ $project: { totalMarks: 1 } }] } },
      { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'u', pipeline: [{ $project: { name: 1, rollNo: 1, batch: 1 } }] } },
      { $set: { t: { $arrayElemAt: ['$t', 0] }, u: { $arrayElemAt: ['$u', 0] } } },
      { $match: { 't.totalMarks': { $gt: 0 }, 'u._id': { $exists: true }, ...(scopeIds ? { 'u.batch': { $in: scopeIds } } : {}) } },
      { $group: { _id: '$student', name: { $first: '$u.name' }, rollNo: { $first: '$u.rollNo' }, avg: { $avg: { $multiply: [{ $divide: ['$score', '$t.totalMarks'] }, 100] } }, attempts: { $sum: 1 } } },
      { $sort: { avg: -1, attempts: -1 } },
      { $limit: 5 },
    ]),
  ]);
  const count = (st) => sheets.reduce((a, s) => a + s.records.filter((r) => r.status === st).length, 0);
  const present = count('present');
  const absent = count('absent');
  const leave = count('leave');
  const marked = present + absent + leave;
  const enq = Object.fromEntries((enquiries || []).map((x) => [x._id, x.n]));
  return {
    attendanceToday: { date: today, batches: activeBatches.length, batchesMarked: sheets.length, activeStudents, present, absent, leave, percentage: marked ? round1((present / marked) * 100) : null },
    exams: { upcoming: upcomingTests },
    assignments: { open: openAssignments, pendingChecks, late: lateChecks },
    enquiries: isAdmin ? { total: Object.values(enq).reduce((a, n) => a + n, 0), new: enq.new || 0, followUp: (enq.follow_up || 0) + (enq.contacted || 0) + (enq.interested || 0), converted: enq.converted || 0, dueToday: due } : null,
    batchPerformance: batchPerf.map((b) => ({ ...b, average: round1(b.average) })),
    topStudents: topStudents.map((s) => ({ _id: s._id, name: s.name, rollNo: s.rollNo, average: round1(s.avg), attempts: s.attempts })),
  };
};

/** Latest things that happened, newest first, mixed from several collections */
const buildRecentActivity = async (withFees) => {
  const [students, attempts, payments, notices, submissions] = await Promise.all([
    User.find({ role: 'student' }).sort('-createdAt').limit(5).select('name rollNo createdAt').lean(),
    Attempt.find().sort('-submittedAt').limit(5).populate('student', 'name rollNo').populate('test', 'title').lean(),
    !withFees ? [] : Fee.aggregate([
      ...liveStudentStages,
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
    const isAdmin = req.user.role === 'admin'; // fee figures are admin-only (role policy)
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
        ...liveStudentStages,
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
        ...liveStudentStages,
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
      buildRecentActivity(isAdmin),
      buildUpcoming(now),
    ]);
    const modules = await buildModuleStats(req.user, now);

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
        fees: isAdmin ? { total: f.net, collected: f.paid, pending: f.due } : null,
        attempts: { total: avgScore[0]?.attempts || 0, averageScore: Math.round((avgScore[0]?.avg || 0) * 10) / 10 },
        studentsByBatch: byBatch,
        monthlyCollection: isAdmin ? months : [],
        upcomingEvents,
        recentStudents,
        recentNotices,
        recentActivity,
        upcoming,
        ...modules,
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
      req.user.role !== 'admin' ? [] : Fee.aggregate([
        ...liveStudentStages,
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
