const router = require('express').Router();
const crypto = require('crypto');
const User = require('../models/User');
const { crud, dateRange } = require('../utils/crud');
const { protect, authorize } = require('../middleware/auth');
const { ApiError, asyncHandler, parsePaging, pagedMeta } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const { creditFee } = require('../utils/fees');
const modules = require('./modules');
const autoNotify = require('../services/autoNotify');
const M = require('../models');

const STAFF = ['admin', 'teacher'];

/** Build a REST router for a model. Write = admin+teacher, delete = admin. */
const resource = (cfg, { write = STAFF, del = ['admin'] } = {}) => {
  const c = crud(cfg);
  const r = require('express').Router();
  r.get('/', c.list);
  r.get('/options', c.options);
  r.get('/:id', c.get);
  r.post('/', authorize(...write), c.create);
  r.post('/bulk', authorize(...write), c.bulk);
  r.put('/:id', authorize(...write), c.update);
  r.delete('/:id', authorize(...del), c.remove);
  return r;
};

router.use('/auth', require('./auth'));
router.use('/public', require('./public'));

// Fee receipt PDF: opened through a signed link (admin panel / student app), so it works in a plain browser tab
router.get('/receipt-pdf/:fee/:payment', modules.receiptPdf);
// Books & Material issue slip PDF: signed link, same as fee receipts
router.get('/book-slip-pdf/:slipNo', require('./books').slipPdf);

// Student mobile app API (students only, scoped to the logged-in student)
router.use('/student', protect, authorize('student'), require('./student'));

// Everything below requires a staff login (admin / teacher)
router.use(protect, authorize(...STAFF));

// Role policy: finance, admissions and app settings are admin-only. Teachers keep academics and student management.
router.use(['/fees', '/payment-accounts', '/payment-requests', '/gateway-payments', '/admissions', '/settings', '/enquiries', '/receipts'], authorize('admin'));

// Attendance, assignments, enquiries, receipts, push notifications (routes/modules.js)
router.use(modules.router);
// Doubts, practice-question control (routes/staffPlus.js)
router.use(require('./staffPlus'));
// Student Activity & Performance Dashboard: ADMIN ONLY (teachers get 403)
router.use('/activity', authorize('admin'), require('./activityAdmin'));
// Books & Material Management: admins + teachers allowed by an admin (checked inside routes/books.js)
router.use('/books', require('./books').router);

router.use('/dashboard', require('./dashboard'));
router.use('/search', require('./search'));
router.use('/uploads', require('./uploads'));
router.use('/syllabus', require('./syllabus'));
router.use('/roadmap', require('./roadmapPlan'));
router.use('/ai', require('./aiAdmin'));
router.use('/reports', require('./reports'));
router.use('/tests', require('./testBuilder'));

/* ---------- People ---------- */

/**
 * Safe student delete (admin). A student who has fee, payment, admission, test or evaluation records is never
 * deleted (that would orphan money and exam records); the office makes the account Inactive instead.
 * A student with none of those can be deleted; their personal progress rows are removed with them.
 */
const STUDENT_LINKS = [
  ['fee records', 'Fee'],
  ['payment screenshots', 'PaymentRequest'],
  ['online payments', 'GatewayPayment'],
  ['admissions', 'Admission'],
  ['test attempts', 'Attempt'],
  ['answer submissions', 'Submission'],
  ['mentor notes', 'MentorNote'],
];
const STUDENT_PERSONAL = ['Bookmark', 'LectureProgress', 'StudyLog', 'TopicProgress', 'SyllabusProgress', 'StudentMilestone', 'AiChat']; // AI usage logs are kept: they count toward the shared daily quota
router.delete(
  '/students/:id',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const student = await User.findOne({ _id: req.params.id, role: 'student' });
    if (!student) throw new ApiError(404, 'Record not found');
    const counts = await Promise.all(STUDENT_LINKS.map(([, m]) => (M[m] ? M[m].countDocuments({ student: student._id }) : 0)));
    const linked = STUDENT_LINKS.map(([label], i) => counts[i] && `${counts[i]} ${label}`).filter(Boolean);
    if (linked.length) {
      throw new ApiError(409, `${student.name} has ${linked.join(', ')}. To keep these records, the student cannot be deleted. Set the status to Inactive instead.`);
    }
    await student.deleteOne();
    await Promise.all(STUDENT_PERSONAL.filter((m) => M[m]).map((m) => M[m].deleteMany({ student: student._id })));
    audit(req, 'delete', 'Student', student);
    res.json({ success: true, message: 'Deleted successfully' });
  })
);
const userPrepare = (data, req, doc) => {
  const d = { ...data };
  ['email', 'phone', 'batch', 'dob'].forEach((k) => {
    if (d[k] === '' || d[k] === null) d[k] = undefined;
  });
  if (!d.password) delete d.password; // keep existing password when editing
  if (doc && doc.role === 'admin' && req.user.role !== 'admin') throw new ApiError(403, 'Not allowed');
  return d;
};

router.use(
  '/students',
  resource({
    Model: M.User,
    baseFilter: { role: 'student' },
    forceBody: { role: 'student' },
    searchFields: ['name', 'email', 'phone', 'rollNo', 'college', 'city'],
    filterFields: ['status', 'batch', 'language'],
    populate: [{ path: 'batch', select: 'name code' }],
    sort: '-createdAt',
    prepare: userPrepare,
    // entries = students enrolled in the range; left = made inactive (record last updated) in the range
    summary: async (filter, query) => {
      const { status, ...rest } = filter;
      const [entered, active, inactive, left] = await Promise.all([
        M.User.countDocuments(rest),
        M.User.countDocuments({ ...rest, status: 'active' }),
        M.User.countDocuments({ ...rest, status: 'inactive' }),
        (async () => {
          const { createdAt, ...noDate } = rest;
          const range = dateRange(query);
          return M.User.countDocuments({ ...noDate, status: 'inactive', ...(range ? { updatedAt: range } : {}) });
        })(),
      ]);
      return { entered, active, inactive, left };
    },
  })
);

router.get(
  '/students/:id/overview',
  asyncHandler(async (req, res) => {
    const student = await M.User.findOne({ _id: req.params.id, role: 'student' }).populate('batch', 'name code');
    if (!student) throw new ApiError(404, 'Student not found');
    const [fee, attempts, submissions, notes] = await Promise.all([
      M.Fee.findOne({ student: student._id }).sort('-createdAt'),
      M.Attempt.find({ student: student._id }).sort('-submittedAt').limit(10).populate('test', 'title totalMarks type'),
      M.Submission.find({ student: student._id }).sort('-createdAt').limit(10),
      M.MentorNote.find({ student: student._id }).sort('-date').limit(10).populate('mentor', 'name'),
    ]);
    const percents = attempts.filter((a) => a.test?.totalMarks).map((a) => (a.score / a.test.totalMarks) * 100);
    const avgPercent = percents.length ? Math.round(percents.reduce((s, p) => s + p, 0) / percents.length) : 0;
    // fee details are admin-only (role policy)
    res.json({ success: true, data: { student, fee: req.user.role === 'admin' ? fee : undefined, attempts, submissions, notes, stats: { avgPercent, attempts: attempts.length } } });
  })
);

const makePassword = () => `Rb@${crypto.randomInt(100000, 999999)}`;

router.post(
  '/students/:id/reset-password',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const student = await User.findOne({ _id: req.params.id, role: 'student' });
    if (!student) throw new ApiError(404, 'Student not found');
    const password = String(req.body.password || '').trim() || makePassword();
    if (password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');
    student.password = password; // hashed by the model on save
    await student.save();
    res.json({
      success: true,
      message: 'Password reset',
      credentials: { loginId: student.phone || student.email, password, rollNo: student.rollNo, subscriptionEnd: student.subscriptionEnd, name: student.name },
    });
  })
);

const MILESTONES = require('../utils/milestones');

router.get(
  '/students/:id/milestones',
  asyncHandler(async (req, res) => {
    const student = await M.User.findOne({ _id: req.params.id, role: 'student' }).select('_id');
    if (!student) throw new ApiError(404, 'Student not found');
    const rows = await M.StudentMilestone.find({ student: student._id });
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    const data = MILESTONES.map((m) => ({
      ...m,
      done: !!byKey[m.key]?.done,
      doneAt: byKey[m.key]?.doneAt,
      note: byKey[m.key]?.note || '',
    }));
    res.json({ success: true, data });
  })
);

router.put(
  '/students/:id/milestones/:key',
  asyncHandler(async (req, res) => {
    if (!MILESTONES.some((m) => m.key === req.params.key)) throw new ApiError(404, 'Unknown milestone');
    const student = await M.User.findOne({ _id: req.params.id, role: 'student' }).select('_id');
    if (!student) throw new ApiError(404, 'Student not found');
    const update = { updatedBy: req.user._id };
    if (req.body.done !== undefined) {
      update.done = !!req.body.done;
      update.doneAt = update.done ? new Date() : null;
    }
    if (typeof req.body.note === 'string') update.note = req.body.note;
    const row = await M.StudentMilestone.findOneAndUpdate(
      { student: student._id, key: req.params.key },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, data: row });
  })
);

router.use(
  '/staff',
  authorize('admin'),
  resource(
    {
      Model: M.User,
      baseFilter: { role: { $in: ['admin', 'teacher'] } },
      searchFields: ['name', 'email', 'phone'],
      filterFields: ['status', 'role'],
      sort: 'name',
      prepare: (data, req, doc) => {
        const d = userPrepare(data, req, doc);
        if (!['admin', 'teacher'].includes(d.role)) d.role = 'teacher';
        return d;
      },
    },
    { write: ['admin'], del: ['admin'] }
  )
);

/* ---------- Academics ---------- */
/** Batch setup page: everything linked to one batch, with counts (documents, tests, materials, roadmap, live classes, students) */
router.get(
  '/batches/:id/overview',
  asyncHandler(async (req, res) => {
    const batch = await M.Batch.findById(req.params.id);
    if (!batch) throw new ApiError(404, 'Batch not found');
    const b = batch._id;
    const own = { batch: b };
    const [docs, tests, materials, quarters, live, students, syllabi, common] = await Promise.all([
      M.BatchDocument.aggregate([{ $match: own }, { $group: { _id: '$kind', n: { $sum: 1 } } }]),
      M.Test.find(own).select('title type status scheduledAt questions totalMarks').sort('-createdAt').limit(100),
      M.Material.aggregate([{ $match: own }, { $group: { _id: '$type', n: { $sum: 1 } } }]),
      M.Quarter.countDocuments(own),
      M.LiveClass.countDocuments(own),
      User.countDocuments({ role: 'student', batch: b }),
      M.Syllabus.find({ batches: b }).select('name status'),
      // content without a batch is shown to every batch
      Promise.all([M.Test.countDocuments({ batch: null }), M.Material.countDocuments({ batch: null }), M.Quarter.countDocuments({ batch: null }), M.Syllabus.countDocuments({ $or: [{ batches: { $exists: false } }, { batches: { $size: 0 } }] })]),
    ]);
    const byKey = (rows) => Object.fromEntries(rows.map((r) => [r._id, r.n]));
    res.json({
      success: true,
      data: {
        batch,
        documents: byKey(docs),
        tests,
        materials: byKey(materials),
        quarters,
        liveClasses: live,
        students,
        syllabi,
        shared: { tests: common[0], materials: common[1], quarters: common[2], syllabi: common[3] },
      },
    });
  })
);

router.use(
  '/batch-documents',
  resource({ Model: M.BatchDocument, searchFields: ['title', 'section', 'fileName'], filterFields: ['batch', 'kind', 'isPublished'], populate: [{ path: 'batch', select: 'name' }], sort: 'kind section order createdAt' })
);

router.use(
  '/batches',
  resource({
    Model: M.Batch, searchFields: ['name', 'code'], filterFields: ['status'], sort: '-startDate', populate: [{ path: 'teachers', select: 'name' }],
    // only an admin decides which teachers are in charge of a batch
    prepare: (d, req, doc) => {
      const out = { ...d };
      // fee breakdown: drop rows left completely empty in the form
      if (out.feeHeads !== undefined) {
        out.feeHeads = (Array.isArray(out.feeHeads) ? out.feeHeads : [])
          .filter((h) => h && (String(h.name || '').trim() || Number(h.amount) > 0))
          .map((h) => ({ name: String(h.name || '').trim(), amount: Number(h.amount) || 0, gstRate: Number(h.gstRate) || 0 }));
      }
      if (req.user.role !== 'admin') delete out.teachers;
      else if (out.teachers !== undefined) out.teachers = (Array.isArray(out.teachers) ? out.teachers : []).filter(Boolean).map((t) => (t && t._id) || t);
      return out;
    },
  })
);

const noEmpty = (d, keys) => {
  const o = { ...d };
  keys.forEach((k) => {
    if (o[k] === '' || o[k] === null) o[k] = undefined;
  });
  return o;
};

router.use(
  '/subjects',
  resource({
    Model: M.Subject,
    searchFields: ['name.en', 'name.gu', 'name.hi'],
    filterFields: ['paper', 'syllabus', 'status'],
    sort: 'order',
    auditName: 'Subject',
    prepare: (d) => noEmpty(d, ['syllabus']),
  })
);

router.use(
  '/syllabi',
  resource({ Model: M.Syllabus, searchFields: ['name.en', 'name.gu', 'name.hi'], filterFields: ['status'], sort: 'order', auditName: 'Syllabus' })
);

router.use(
  '/chapters',
  resource({
    Model: M.Chapter,
    searchFields: ['name.en', 'name.gu', 'name.hi'],
    filterFields: ['subject', 'status'],
    populate: [{ path: 'subject', select: 'name' }],
    sort: 'order',
    auditName: 'Chapter',
  })
);

router.use(
  '/topics',
  resource({
    Model: M.Topic,
    searchFields: ['name.en', 'name.gu', 'name.hi', 'description'],
    filterFields: ['subject', 'chapter', 'parent', 'status', 'difficulty'],
    sort: 'order',
    auditName: 'Topic',
    prepare: async (d) => {
      const o = noEmpty(d, ['parent']);
      const chapter = await M.Chapter.findById(o.chapter);
      if (!chapter) throw new ApiError(400, 'Choose a chapter');
      o.subject = chapter.subject;
      if (o.parent) {
        const parent = await M.Topic.findById(o.parent);
        if (!parent || String(parent.chapter) !== String(chapter._id)) throw new ApiError(400, 'Parent topic must be in the same chapter');
        o.level = parent.level + 1;
      } else {
        o.parent = null;
        o.level = 0;
      }
      return o;
    },
  })
);

router.use(
  '/banners',
  resource({
    Model: M.Banner,
    searchFields: ['title.en', 'title.gu', 'title.hi', 'subtitle.en'],
    filterFields: ['batch'],
    populate: [{ path: 'batch', select: 'name' }],
    sort: 'order',
    prepare: (d) => {
      const o = { ...d, batch: d.batch || undefined, startsAt: d.startsAt || undefined, endsAt: d.endsAt || undefined };
      // display settings: blank fields fall back to the defaults, so a half-filled form never stores nulls
      if (d.display && typeof d.display === 'object') {
        const defaults = new M.AppPopup().display.toObject();
        const given = Object.fromEntries(Object.entries(d.display).filter(([k, v]) => k in defaults && v !== '' && v !== null && v !== undefined));
        o.display = { ...defaults, ...given };
      }
      return o;
    },
  })
);

/* Launch pop-ups shown when the student app opens */
router.use(
  '/popups',
  resource({
    Model: M.AppPopup,
    searchFields: ['title.en', 'title.gu', 'title.hi'],
    filterFields: ['batch'],
    populate: [{ path: 'batch', select: 'name' }],
    sort: 'order',
    prepare: (d) => ({ ...d, batch: d.batch || undefined, startsAt: d.startsAt || undefined, endsAt: d.endsAt || undefined }),
  })
);

/* Live classes: schedule + stream link (plays inside the student app) */
router.use(
  '/live-classes',
  resource({
    Model: M.LiveClass,
    searchFields: ['title.en', 'title.gu', 'title.hi', 'instructor'],
    filterFields: ['batch', 'subject', 'state'],
    populate: [{ path: 'batch', select: 'name' }, { path: 'subject', select: 'name' }, { path: 'recording', select: 'title' }],
    sort: '-scheduledAt',
    prepare: (d) => {
      const url = String(d.streamUrl || '').trim();
      if (url && !/^https?:\/\//i.test(url)) throw new ApiError(400, 'The stream link must start with https://');
      return { ...d, streamUrl: url, batch: d.batch || undefined, subject: d.subject || undefined, recording: d.recording || undefined, endsAt: d.endsAt || undefined };
    },
    afterSave: (doc, req) => req.method === 'POST' && autoNotify.live(doc, req),
  })
);

router.use(
  '/quarters',
  resource({
    Model: M.Quarter,
    searchFields: ['title.en', 'title.gu', 'title.hi', 'theme'],
    filterFields: ['year', 'batch'],
    populate: [{ path: 'batch', select: 'name' }],
    sort: 'quarterNo',
    prepare: (d) => ({ ...d, batch: d.batch || undefined }),
  })
);

router.use(
  '/questions',
  resource({
    Model: M.Question,
    searchFields: ['question.en', 'question.gu', 'question.hi', 'tags'],
    filterFields: ['subject', 'chapter', 'topic', 'difficulty', 'type', 'status', 'language', 'practice'],
    populate: [
      { path: 'subject', select: 'name paper' },
      { path: 'chapter', select: 'name' },
      { path: 'topic', select: 'name' },
    ],
    auditName: 'Question',
    prepare: async (d) => {
      const o = noEmpty(d, ['subject', 'chapter', 'topic', 'subtopic', 'language']);
      // a topic decides its chapter and subject, so the links can never disagree
      const anchor = o.subtopic || o.topic;
      if (anchor) {
        const t = await M.Topic.findById(anchor);
        if (!t) throw new ApiError(400, 'Topic not found');
        o.topic = o.topic || t._id;
        o.chapter = t.chapter;
        o.subject = t.subject;
      } else if (o.chapter) {
        const c = await M.Chapter.findById(o.chapter);
        if (c) o.subject = c.subject;
      }
      if (o.type === 'truefalse' && !(o.options && o.options.length)) {
        o.options = [{ en: 'True', gu: 'સાચું', hi: 'सही' }, { en: 'False', gu: 'ખોટું', hi: 'गलत' }];
      }
      if (Array.isArray(o.answers)) o.answers = o.answers.map((x) => String(x).trim()).filter(Boolean);
      return o;
    },
  })
);

router.use(
  '/tests',
  resource({
    Model: M.Test,
    searchFields: ['title.en', 'title.gu', 'title.hi'],
    filterFields: ['type', 'status', 'batch', 'subject'],
    populate: [
      { path: 'batch', select: 'name' },
      { path: 'subject', select: 'name' },
    ],
    auditName: 'Test',
    prepare: async (d, req, doc) => {
      const o = noEmpty(d, ['batch', 'subject', 'language']);
      delete o.items; // the frozen snapshot is written only by Publish
      delete o.publishedAt;
      if (Array.isArray(o.picks)) {
        o.picks = o.picks.filter((p) => p && p.question).map((p) => ({ question: p.question, section: Number(p.section) || 0, marks: p.marks === '' || p.marks == null ? undefined : Number(p.marks), negative: p.negative === '' || p.negative == null ? undefined : Number(p.negative) }));
        o.questions = o.picks.map((p) => p.question);
      }
      if (doc && doc.items && doc.items.length) {
        // once published the paper is frozen; only schedule / status / audience can still change
        // (original-paper tests change their key / files through PUT /tests/:id/document, which re-marks attempts)
        ['picks', 'questions', 'sections', 'blueprint', 'mode', 'topics', 'totalMarks', 'durationMinutes', 'negativeMarking', 'language', 'paper', 'format'].forEach((k) => delete o[k]);
        if (o.status === 'draft') {
          if (await M.Attempt.exists({ test: doc._id })) throw new ApiError(409, 'Students have already attempted this test, so it cannot go back to draft. Close it or duplicate it.');
          o.items = [];
        }
      }
      return o;
    },
  })
);

router.get(
  '/tests/:id/results',
  asyncHandler(async (req, res) => {
    const test = await M.Test.findById(req.params.id).select('title totalMarks type');
    if (!test) throw new ApiError(404, 'Test not found');
    const { page, limit, skip } = parsePaging(req.query);
    const [rows, total, agg] = await Promise.all([
      M.Attempt.find({ test: test._id }).sort('-score timeTakenSeconds').skip(skip).limit(limit).populate('student', 'name rollNo phone'),
      M.Attempt.countDocuments({ test: test._id }),
      M.Attempt.aggregate([
        { $match: { test: test._id } },
        { $group: { _id: null, avg: { $avg: '$score' }, max: { $max: '$score' }, min: { $min: '$score' } } },
      ]),
    ]);
    const data = rows.map((a, i) => ({ ...a.toObject(), rank: skip + i + 1 }));
    res.json({
      success: true,
      data,
      test,
      summary: { average: Math.round((agg[0]?.avg || 0) * 100) / 100, highest: agg[0]?.max || 0, lowest: agg[0]?.min || 0 },
      meta: pagedMeta(page, limit, total),
    });
  })
);

router.use(
  '/materials',
  resource({
    Model: M.Material,
    searchFields: ['title.en', 'title.gu', 'title.hi', 'description'],
    filterFields: ['type', 'subject', 'batch', 'topic', 'chapter'],
    populate: [
      { path: 'subject', select: 'name' },
      { path: 'batch', select: 'name' },
    ],
    prepare: (d) => noEmpty(d, ['batch', 'subject', 'chapter', 'topic']),
    afterSave: (doc, req) => req.method === 'POST' && autoNotify.material(doc, req),
  })
);

router.use(
  '/submissions',
  resource({
    Model: M.Submission,
    searchFields: ['questionText', 'feedback'],
    filterFields: ['status', 'paper', 'student'],
    populate: [
      { path: 'student', select: 'name rollNo' },
      { path: 'evaluatedBy', select: 'name' },
    ],
    prepare: (d, req) => {
      const out = { ...d, batch: d.batch || undefined };
      if (out.marks !== undefined && out.marks !== null && out.marks !== '') {
        out.status = 'evaluated';
        out.evaluatedBy = req.user._id;
        out.evaluatedAt = new Date();
      }
      return out;
    },
  })
);

router.use(
  '/mentor-notes',
  resource({
    Model: M.MentorNote,
    dateField: 'date',
    searchFields: ['note'],
    filterFields: ['type', 'student', 'milestone'],
    populate: [
      { path: 'student', select: 'name rollNo' },
      { path: 'mentor', select: 'name' },
    ],
    sort: '-date',
    prepare: (d, req, doc) => ({ ...d, mentor: doc?.mentor || req.user._id }),
  })
);

/* ---------- Communication ---------- */
router.use(
  '/notices',
  resource({
    Model: M.Notice,
    dateField: 'publishAt',
    searchFields: ['title.en', 'title.gu', 'title.hi'],
    filterFields: ['priority', 'audience', 'batch'],
    populate: [{ path: 'batch', select: 'name' }],
    sort: '-publishAt',
    prepare: (d, req, doc) => ({
      ...d,
      batch: d.audience === 'batch' ? d.batch || undefined : undefined,
      publishAt: d.publishAt || doc?.publishAt || new Date(),
      createdBy: doc?.createdBy || req.user._id,
    }),
    afterSave: (doc, req) => req.method === 'POST' && autoNotify.notice(doc, req),
  })
);

router.use(
  '/events',
  resource({
    Model: M.Event,
    dateField: 'startAt',
    searchFields: ['title.en', 'title.gu', 'title.hi', 'speaker'],
    filterFields: ['type', 'batch'],
    populate: [{ path: 'batch', select: 'name' }, { path: 'material', select: 'title type' }, { path: 'liveClass', select: 'title scheduledAt' }],
    sort: '-startAt',
    prepare: (d) => ({ ...d, batch: d.batch || undefined, endAt: d.endAt || undefined, material: d.material || undefined, liveClass: d.liveClass || undefined, remindMinutes: ['', 'none', null].includes(d.remindMinutes) ? undefined : d.remindMinutes }),
    afterSave: (doc, req) => req.method === 'POST' && autoNotify.event(doc, req),
  })
);

/* ---------- Finance ---------- */
const feeCfg = {
  Model: M.Fee,
  // totals for the filtered records; "collectedInRange" counts payments actually received between from and to
  summary: async (filter, query) => {
    const fees = await M.Fee.find(filter).select('netAmount paidAmount dueAmount payments');
    const range = dateRange(query);
    const inRange = (d) => !range || ((!range.$gte || d >= range.$gte) && (!range.$lt || d < range.$lt));
    const sum = (k) => fees.reduce((a, f) => a + (f[k] || 0), 0);
    const collectedInRange = fees.reduce((a, f) => a + f.payments.filter((p) => inRange(p.date)).reduce((x, p) => x + p.amount, 0), 0);
    return { records: fees.length, total: sum('netAmount'), paid: sum('paidAmount'), due: sum('dueAmount'), collectedInRange };
  },
  filterFields: ['status', 'batch', 'student'],
  populate: [
    { path: 'student', select: 'name rollNo phone' },
    { path: 'batch', select: 'name' },
  ],
  prepare: (d) => {
    const out = { ...d, batch: d.batch || undefined, dueDate: d.dueDate || undefined };
    delete out.payments; // payments are managed through the dedicated endpoints
    delete out.paidAmount;
    delete out.dueAmount;
    delete out.netAmount;
    delete out.status;
    return out;
  },
};
const feeCrud = crud(feeCfg);

router.get(
  '/fees',
  asyncHandler(async (req, res, next) => {
    // allow searching by student name/roll number
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const rx = new RegExp(req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const ids = await M.User.find({ role: 'student', $or: [{ name: rx }, { rollNo: rx }, { phone: rx }] }).distinct('_id');
      req.query.student = undefined;
      const { page, limit, skip } = parsePaging(req.query);
      const filter = { student: { $in: ids } };
      ['status', 'batch'].forEach((k) => {
        if (typeof req.query[k] === 'string' && req.query[k]) filter[k] = req.query[k];
      });
      const range = dateRange(req.query);
      if (range) filter.createdAt = range;
      const [data, total] = await Promise.all([
        M.Fee.find(filter).populate(feeCfg.populate).sort('-createdAt').skip(skip).limit(limit),
        M.Fee.countDocuments(filter),
      ]);
      return res.json({ success: true, data, meta: pagedMeta(page, limit, total), summary: await feeCfg.summary(filter, req.query) });
    }
    return feeCrud.list(req, res, next);
  })
);
router.get('/fees/:id', feeCrud.get);
router.post('/fees', feeCrud.create);
router.put('/fees/:id', feeCrud.update);
router.delete('/fees/:id', authorize('admin'), feeCrud.remove);

router.post(
  '/fees/:id/payments',
  asyncHandler(async (req, res) => {
    // balance check + credit in one atomic step (a double click cannot record the payment twice past the balance)
    const fee = await creditFee(req.params.id, {
      amount: Number(req.body.amount),
      date: req.body.date || new Date(),
      mode: req.body.mode || 'cash',
      reference: req.body.reference,
      note: req.body.note,
    });
    const full = await M.Fee.findById(fee._id).populate(feeCfg.populate);
    res.status(201).json({ success: true, message: 'Payment recorded', data: full });
  })
);

router.delete(
  '/fees/:id/payments/:paymentId',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const fee = await M.Fee.findById(req.params.id);
    if (!fee) throw new ApiError(404, 'Fee record not found');
    fee.payments.pull(req.params.paymentId);
    await fee.save();
    const full = await M.Fee.findById(fee._id).populate(feeCfg.populate);
    res.json({ success: true, message: 'Payment removed', data: full });
  })
);

/* Offline payments: QR / UPI accounts shown to students, and the payment proofs they upload */
router.use(
  '/payment-accounts',
  resource({ Model: M.PaymentAccount, searchFields: ['label', 'upiId', 'holderName'], filterFields: ['app', 'isActive'], sort: 'order' }, { write: ['admin'] })
);

/* Current affairs: feeds the admin configures (YouTube playlists, news RSS), what they pulled in, and curated newspaper / book links */
const caService = require('../services/currentAffairs');
router.post(
  '/ca-sources/refresh-all',
  asyncHandler(async (req, res) => {
    await caService.refreshAll();
    res.json({ success: true, message: 'Refreshed' });
  })
);
router.post(
  '/ca-sources/:id/refresh',
  asyncHandler(async (req, res) => {
    const src = await M.CurrentAffairsSource.findById(req.params.id);
    if (!src) throw new ApiError(404, 'Source not found');
    await caService.refreshSource(src);
    res.json({ success: true, message: src.lastError ? `Could not read this feed: ${src.lastError}` : 'Refreshed', data: src });
  })
);
router.use(
  '/ca-sources',
  resource({
    Model: M.CurrentAffairsSource,
    searchFields: ['title', 'url'],
    filterFields: ['kind', 'category', 'language', 'isActive'],
    sort: 'category title',
    // reject links we cannot read (or must not fetch) up front instead of failing silently every 3 hours
    prepare: async (data) => {
      if (data.url) {
        data.url = String(data.url).trim();
        if (data.kind === 'youtube') await caService.toYoutubeFeed(data.url);
        else caService.assertPublicUrl(data.url);
      }
      return data;
    },
    // pull the new feed in the background so the admin does not wait for the other site
    afterSave: (doc) => {
      caService.refreshSource(doc).catch(() => {});
    },
  })
);
const caItemCrud = crud({
  Model: M.CurrentAffairsItem,
  filterFields: ['category', 'language', 'source', 'isHidden'],
  searchFields: ['title', 'summary', 'sourceName'],
  populate: [{ path: 'source', select: 'title' }],
  dateField: 'publishedAt',
  sort: '-publishedAt',
  summary: async () => {
    const [videos, news, hidden] = await Promise.all([
      M.CurrentAffairsItem.countDocuments({ category: 'video', isHidden: false }),
      M.CurrentAffairsItem.countDocuments({ category: 'news', isHidden: false }),
      M.CurrentAffairsItem.countDocuments({ isHidden: true }),
    ]);
    return { videos, news, hidden };
  },
});
router.get('/ca-items', caItemCrud.list);
router.put('/ca-items/:id', caItemCrud.update);
router.delete('/ca-items/:id', caItemCrud.remove);
router.use(
  '/reading-links',
  resource({ Model: M.ReadingLink, searchFields: ['title', 'url', 'description'], filterFields: ['kind', 'language', 'isActive'], sort: 'kind order title' })
);

/* Online (Razorpay) payments: every UPI / card / netbanking / EMI attempt, with how it was paid */
const gatewayCfg = {
  Model: M.GatewayPayment,
  filterFields: ['status', 'method', 'student'],
  searchFields: ['paymentId', 'orderId', 'vpa', 'bank'],
  populate: [{ path: 'student', select: 'name rollNo phone batch', populate: { path: 'batch', select: 'name' } }],
  dateField: 'createdAt',
  sort: '-createdAt',
  summary: async (filter) => {
    const paid = { ...filter, status: 'paid' };
    delete paid.method;
    const [tot, byMethod, failed] = await Promise.all([
      M.GatewayPayment.aggregate([{ $match: paid }, { $group: { _id: null, amount: { $sum: '$amount' }, fee: { $sum: '$gatewayFee' }, count: { $sum: 1 } } }]),
      M.GatewayPayment.aggregate([{ $match: paid }, { $group: { _id: { $cond: ['$emi', 'emi', '$method'] }, amount: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { amount: -1 } }]),
      M.GatewayPayment.countDocuments({ ...filter, status: 'failed' }),
    ]);
    const t = tot[0] || { amount: 0, fee: 0, count: 0 };
    return {
      collected: t.amount,
      count: t.count,
      gatewayFee: Math.round(t.fee * 100) / 100,
      net: Math.round((t.amount - t.fee) * 100) / 100,
      failed,
      byMethod: byMethod.map((m) => ({ method: m._id || 'other', amount: m.amount, count: m.count })),
    };
  },
};
const gatewayCrud = crud(gatewayCfg);
router.get('/gateway-payments', gatewayCrud.list);
router.get('/gateway-payments/:id', gatewayCrud.get);

const proofCfg = {
  Model: M.PaymentRequest,
  filterFields: ['status', 'student'],
  searchFields: ['reference', 'note'],
  populate: [
    { path: 'student', select: 'name rollNo phone email avatar batch', populate: { path: 'batch', select: 'name' } },
    { path: 'account', select: 'label app upiId' },
    { path: 'reviewedBy', select: 'name' },
  ],
  dateField: 'paidOn',
  sort: '-createdAt',
  summary: async (filter) => {
    const { status, ...rest } = filter;
    const [pending, approved, rejected, amt] = await Promise.all([
      M.PaymentRequest.countDocuments({ ...rest, status: 'pending' }),
      M.PaymentRequest.countDocuments({ ...rest, status: 'approved' }),
      M.PaymentRequest.countDocuments({ ...rest, status: 'rejected' }),
      M.PaymentRequest.aggregate([{ $match: { ...rest, status: 'approved' } }, { $group: { _id: null, sum: { $sum: '$amount' } } }]),
    ]);
    return { pending, approved, rejected, approvedAmount: amt[0]?.sum || 0 };
  },
};
const proofCrud = crud(proofCfg);
router.get('/payment-requests', proofCrud.list);
router.get('/payment-requests/:id', proofCrud.get);
router.delete('/payment-requests/:id', authorize('admin'), proofCrud.remove);

/** Approve = record the amount against the student's fee; reject = keep a remark for the student */
router.post(
  '/payment-requests/:id/review',
  asyncHandler(async (req, res) => {
    const pr = await M.PaymentRequest.findById(req.params.id);
    if (!pr) throw new ApiError(404, 'Payment request not found');
    if (pr.status !== 'pending') throw new ApiError(409, `Already ${pr.status}`);
    const { action, remark } = req.body;
    if (!['approve', 'reject'].includes(action)) throw new ApiError(400, 'Invalid action');

    let fee;
    let amount;
    if (action === 'approve') {
      fee = pr.fee
        ? await M.Fee.findById(pr.fee)
        : await M.Fee.findOne({ student: pr.student, dueAmount: { $gt: 0 } }).sort('-createdAt');
      if (!fee) throw new ApiError(400, 'This student has no fee record with a balance. Create a fee plan first.');
      amount = Number(req.body.amount) || pr.amount;
      if (amount > fee.dueAmount) throw new ApiError(400, `Amount exceeds the due balance (${fee.dueAmount})`);
    }

    // Claim the request atomically: only one of two simultaneous clicks gets past this line
    const claimed = await M.PaymentRequest.findOneAndUpdate(
      { _id: pr._id, status: 'pending' },
      { $set: { status: action === 'approve' ? 'approved' : 'rejected', remark, reviewedBy: req.user._id, reviewedAt: new Date(), ...(fee ? { fee: fee._id, amount } : {}) } },
      { returnDocument: 'after' }
    );
    if (!claimed) throw new ApiError(409, 'This payment was already reviewed');

    if (action === 'approve') {
      try {
        await creditFee(fee._id, { amount, date: pr.paidOn, mode: 'upi', reference: pr.reference, note: pr.note || 'Offline payment (screenshot verified)' });
      } catch (e) {
        // the money could not be recorded (e.g. the balance changed a moment ago): put the request back to pending
        await M.PaymentRequest.updateOne({ _id: pr._id }, { $set: { status: 'pending', fee: pr.fee, amount: pr.amount }, $unset: { reviewedBy: 1, reviewedAt: 1, remark: 1 } });
        throw e;
      }
    }
    const full = await M.PaymentRequest.findById(pr._id).populate(proofCfg.populate);
    res.json({ success: true, message: action === 'approve' ? 'Payment approved and recorded' : 'Payment rejected', data: full });
  })
);

/* ---------- New admissions (form + documents + payment proof from the app) ---------- */
const admissionPopulate = [
  { path: 'batch', select: 'name totalFee' },
  { path: 'payment.account', select: 'label app upiId' },
  { path: 'reviewedBy', select: 'name' },
  { path: 'student', select: 'name rollNo phone' },
];
const admissionCrud = crud({
  Model: M.Admission,
  filterFields: ['status', 'batch'],
  searchFields: ['fullName', 'whatsapp', 'formNo', 'email'],
  populate: admissionPopulate,
  sort: '-createdAt',
  summary: async (filter) => {
    const { status, ...rest } = filter;
    const [pending, approved, rejected] = await Promise.all(
      ['pending', 'approved', 'rejected'].map((st) => M.Admission.countDocuments({ ...rest, status: st }))
    );
    return { pending, approved, rejected, total: pending + approved + rejected };
  },
});
router.get('/admissions', admissionCrud.list);
router.get('/admissions/:id', admissionCrud.get);
router.delete('/admissions/:id', authorize('admin'), admissionCrud.remove);


/**
 * Approve = create the student account (roll no. is generated), a fee record with this payment,
 * and a subscription. The generated password is returned ONCE so the office can send it to the student.
 */
router.post(
  '/admissions/:id/review',
  asyncHandler(async (req, res) => {
    const adm = await M.Admission.findById(req.params.id).populate('batch');
    if (!adm) throw new ApiError(404, 'Admission not found');
    if (adm.status !== 'pending') throw new ApiError(409, `Already ${adm.status}`);
    const { action, remark } = req.body;
    if (!['approve', 'reject'].includes(action)) throw new ApiError(400, 'Invalid action');

    let credentials;
    if (action === 'approve') {
      const years = Math.min(Math.max(Number(req.body.years) || 3, 1), 10);
      const amount = Number(req.body.amount) || adm.payment?.amount;
      if (!amount || amount < 1) throw new ApiError(400, 'Enter the amount received');
      if (await User.exists({ $or: [{ phone: adm.whatsapp }, ...(adm.email ? [{ email: adm.email }] : [])] })) {
        throw new ApiError(409, 'A student with this phone or e-mail already exists');
      }
      const password = String(req.body.password || '').trim() || makePassword();
      if (password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');

      // Claim the admission atomically so two simultaneous approvals cannot create two accounts / fee records
      const claimed = await M.Admission.findOneAndUpdate(
        { _id: adm._id, status: 'pending' },
        { $set: { status: 'approved', remark, reviewedBy: req.user._id, reviewedAt: new Date() } }
      );
      if (!claimed) throw new ApiError(409, 'This admission was already reviewed');
      const unclaim = () => M.Admission.updateOne({ _id: adm._id }, { $set: { status: 'pending' }, $unset: { reviewedBy: 1, reviewedAt: 1, remark: 1 } });

      const start = new Date();
      const end = new Date(start);
      end.setFullYear(end.getFullYear() + years);
      let student;
      try {
        student = await User.create({
          name: adm.fullName,
          phone: adm.whatsapp,
          email: adm.email,
          password,
          role: 'student',
          batch: adm.batch?._id,
          dob: adm.birthDate,
          caste: adm.caste,
          education: adm.education,
          address: adm.currentAddress,
          nativePlace: adm.nativePlace,
          city: adm.nativePlace,
          guardianPhone: adm.parentPhone1,
          guardianPhone2: adm.parentPhone2,
          parentJob: adm.parentJob,
          avatar: adm.photo,
          subscriptionStart: start,
          subscriptionEnd: end,
        });
        const total = Math.max(Number(adm.batch?.totalFee) || 0, amount);
        await M.Fee.create({
          student: student._id,
          batch: adm.batch?._id,
          totalAmount: total,
          payments: [{ amount, date: adm.payment?.paidOn || start, mode: 'upi', reference: adm.payment?.reference, note: `Admission ${adm.formNo} (screenshot verified)` }],
        });
      } catch (e) {
        // undo a half-finished approval so the office can simply try again
        if (student) await User.deleteOne({ _id: student._id });
        await unclaim();
        throw e;
      }
      await M.Admission.updateOne({ _id: adm._id }, { $set: { student: student._id } });
      credentials = { loginId: student.phone, password, rollNo: student.rollNo, subscriptionEnd: end };
    } else {
      const claimed = await M.Admission.findOneAndUpdate(
        { _id: adm._id, status: 'pending' },
        { $set: { status: 'rejected', remark, reviewedBy: req.user._id, reviewedAt: new Date() } }
      );
      if (!claimed) throw new ApiError(409, 'This admission was already reviewed');
    }
    const full = await M.Admission.findById(adm._id).populate(admissionPopulate);
    res.json({ success: true, message: action === 'approve' ? 'Admission approved. Student account created.' : 'Admission rejected', data: full, credentials });
  })
);

/** Rules & declaration text (and/or a PDF/image) shown to candidates before they pay */
router.get(
  '/settings/admission',
  asyncHandler(async (req, res) => {
    const row = await M.Setting.findOne({ key: 'admission' });
    res.json({ success: true, data: row?.value || {} });
  })
);
router.put(
  '/settings/admission',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const value = { rulesText: String(req.body.rulesText || ''), rulesFile: String(req.body.rulesFile || ''), note: String(req.body.note || '') };
    await M.Setting.findOneAndUpdate({ key: 'admission' }, { value }, { upsert: true, new: true });
    res.json({ success: true, message: 'Saved', data: value });
  })
);

/**
 * Staff notification feed: everything waiting for the office to act on. Nothing is stored; it is read live
 * from the pending admissions, payment proofs and answer submissions, newest first.
 */
router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    // admissions and payment screenshots are admin-only (role policy): a teacher only sees answer submissions
    const isAdmin = req.user.role === 'admin';
    const [admissions, proofs, answers, nAdm, nPay, nAns] = await Promise.all([
      isAdmin ? M.Admission.find({ status: 'pending' }).sort('-createdAt').limit(10).select('fullName formNo createdAt payment.amount') : [],
      isAdmin ? M.PaymentRequest.find({ status: 'pending' }).sort('-createdAt').limit(10).populate('student', 'name rollNo').select('student amount createdAt') : [],
      M.Submission.find({ status: 'pending' }).sort('-createdAt').limit(10).populate('student', 'name rollNo').select('student paper createdAt'),
      isAdmin ? M.Admission.countDocuments({ status: 'pending' }) : 0,
      isAdmin ? M.PaymentRequest.countDocuments({ status: 'pending' }) : 0,
      M.Submission.countDocuments({ status: 'pending' }),
    ]);
    const items = [
      ...admissions.map((a) => ({ id: `adm-${a._id}`, type: 'admission', name: a.fullName, ref: a.formNo, amount: a.payment?.amount, at: a.createdAt, link: `/payments?tab=admissions&status=pending` })),
      ...proofs.map((p) => ({ id: `pay-${p._id}`, type: 'payment', name: p.student?.name, ref: p.student?.rollNo, amount: p.amount, at: p.createdAt, link: `/payments?tab=requests&status=pending` })),
      ...answers.map((a) => ({ id: `ans-${a._id}`, type: 'answer', name: a.student?.name, ref: a.paper, at: a.createdAt, link: `/evaluations?status=pending` })),
    ]
      .sort((x, y) => new Date(y.at) - new Date(x.at))
      .slice(0, 20);
    res.json({ success: true, data: { items, pending: { admissions: nAdm, payments: nPay, answers: nAns, total: nAdm + nPay + nAns } } });
  })
);

/** App-wide settings: exam date, support contacts, privacy policy, terms, daily quotes */
router.get(
  '/settings/app',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: (await M.Setting.findOne({ key: 'app' }))?.value || {} });
  })
);
router.put(
  '/settings/app',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const str = (v) => String(v || '').trim();
    const value = {
      examName: str(b.examName),
      examDate: b.examDate ? new Date(b.examDate) : null,
      supportPhone: str(b.supportPhone),
      supportWhatsapp: str(b.supportWhatsapp),
      supportEmail: str(b.supportEmail),
      supportHours: str(b.supportHours),
      /** printed on fee receipts (optional): GST number and office address */
      gstin: str(b.gstin).toUpperCase(),
      receiptAddress: str(b.receiptAddress),
      /** "Follow us" icons in the student app side menu, and the text used by Share */
      socialTelegram: str(b.socialTelegram),
      socialWhatsapp: str(b.socialWhatsapp),
      socialYoutube: str(b.socialYoutube),
      socialInstagram: str(b.socialInstagram),
      socialWebsite: str(b.socialWebsite),
      shareText: str(b.shareText),
      privacy: String(b.privacy || ''),
      terms: String(b.terms || ''),
      quotes: (Array.isArray(b.quotes) ? b.quotes : String(b.quotes || '').split('\n')).map(str).filter(Boolean).slice(0, 100),
    };
    if (value.examDate && Number.isNaN(value.examDate.getTime())) throw new ApiError(400, 'Enter a valid exam date');
    if (value.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(value.gstin)) throw new ApiError(400, 'GSTIN must be 15 characters, e.g. 24ABCDE1234F1Z5');
    await M.Setting.findOneAndUpdate({ key: 'app' }, { value }, { upsert: true, new: true });
    res.json({ success: true, message: 'Saved', data: value });
  })
);

module.exports = router;
