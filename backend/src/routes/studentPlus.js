/**
 * Student app API for: doubts, academic calendar + personal planner / revision reminders, personal notes, daily quiz and
 * practice, study timer, performance analytics, global search, notification preferences, study overview and batch extras.
 * Mounted inside the student router (behind protect + student role): every query is scoped to req.user.
 */
const router = require('express').Router();
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const mongoose = require('mongoose');
const M = require('../models');
const { uploadDir } = require('../middleware/upload');
const { ApiError, asyncHandler, escapeRegex } = require('../utils/helpers');
const { visibility } = require('../utils/testEngine');
const { NOTIFICATION_TYPES, SINGLE_TYPES } = M;

const oid = (v) => typeof v === 'string' && mongoose.isValidObjectId(v);
const IST_MS = 5.5 * 3600 * 1000;
const dayKey = (d = new Date()) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const date = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const forBatch = (user, extra = {}) => ({
  ...extra,
  $or: [{ batch: { $exists: false } }, { batch: null }, ...(user.batch ? [{ batch: user.batch }] : [])],
});
/** assignments meant for this student (same rule as studentModules.js) */
const myAssignments = (user) => ({
  batch: user.batch || null,
  status: 'published',
  $or: [{ students: { $size: 0 } }, { students: { $exists: false } }, { students: user._id }],
});
const noticeFilter = (user) => ({ isPublished: true, publishAt: { $lte: new Date() }, $or: [{ audience: 'all' }, { audience: 'batch', batch: user.batch }] });
const streakOf = (days) => {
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
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/* ======================================================================
 * DOUBTS
 * ==================================================================== */
const IMG_EXT = { '.jpg': 1, '.jpeg': 1, '.png': 1, '.webp': 1 };
const IMG_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const doubtUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const ext = IMG_EXT[path.extname(file.originalname).toLowerCase()] ? path.extname(file.originalname).toLowerCase() : IMG_MIME[file.mimetype] || '.jpg';
      cb(null, `doubt-${req.user._id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 3 },
  fileFilter: (req, file, cb) => (IMG_EXT[path.extname(file.originalname).toLowerCase()] || IMG_MIME[file.mimetype] ? cb(null, true) : cb(new ApiError(400, 'Attach photos (JPG / PNG / WebP) only'))),
});
const dropFiles = (files) => (files || []).forEach((f) => fs.promises.unlink(f.path).catch(() => {}));
const fileRows = (files) => (files || []).map((f) => ({ url: `/uploads/${f.filename}`, name: Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200), size: f.size, mime: f.mimetype }));

const doubtRow = (d) => {
  const last = d.messages[d.messages.length - 1];
  return {
    _id: d._id,
    title: d.title,
    status: d.status,
    subject: d.subject,
    assignedTo: d.assignedTo ? { _id: d.assignedTo._id, name: d.assignedTo.name } : null,
    messages: d.messages.length,
    lastMessage: last ? { text: (last.text || '').slice(0, 140), role: last.role, at: last.at, files: (last.files || []).length } : null,
    lastActivityAt: d.lastActivityAt,
    unread: d.unreadForStudent,
    createdAt: d.createdAt,
  };
};

router.get(
  '/doubts',
  asyncHandler(async (req, res) => {
    const filter = { student: req.user._id };
    if (M.DOUBT_STATUSES.includes(req.query.status)) filter.status = req.query.status;
    const rows = await M.Doubt.find(filter).populate('subject', 'name').populate('assignedTo', 'name').sort('-lastActivityAt').limit(200);
    const all = await M.Doubt.aggregate([{ $match: { student: req.user._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
    res.json({ success: true, data: rows.map(doubtRow), counts: Object.fromEntries(all.map((x) => [x._id, x.n])) });
  })
);

router.post(
  '/doubts',
  doubtUpload.array('files', 3),
  asyncHandler(async (req, res) => {
    try {
      const title = str(req.body.title, 200);
      const text = str(req.body.text, 5000);
      if (!title) throw new ApiError(400, 'Write your question');
      const subject = oid(req.body.subject) ? await M.Subject.findById(req.body.subject).select('_id') : null;
      const d = await M.Doubt.create({
        student: req.user._id,
        batch: req.user.batch || undefined,
        subject: subject ? subject._id : undefined,
        title,
        messages: [{ by: req.user._id, role: 'student', text: text || title, files: fileRows(req.files) }],
        unreadForStaff: true,
        unreadForStudent: false,
      });
      res.status(201).json({ success: true, message: 'Doubt sent to your teachers', data: { _id: d._id } });
    } catch (e) {
      dropFiles(req.files);
      throw e;
    }
  })
);

router.get(
  '/doubts/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Doubt not found');
    const d = await M.Doubt.findOneAndUpdate({ _id: req.params.id, student: req.user._id }, { $set: { unreadForStudent: false } }, { returnDocument: 'after' })
      .populate('subject', 'name')
      .populate('assignedTo', 'name')
      .populate('messages.by', 'name avatar role');
    if (!d) throw new ApiError(404, 'Doubt not found');
    res.json({
      success: true,
      data: {
        ...doubtRow(d),
        messages: d.messages.map((m) => ({ _id: m._id, role: m.role, by: m.by ? { name: m.by.name, avatar: m.by.avatar } : null, text: m.text, files: m.files, at: m.at, mine: m.role === 'student' })),
      },
    });
  })
);

router.post(
  '/doubts/:id/reply',
  doubtUpload.array('files', 3),
  asyncHandler(async (req, res) => {
    try {
      if (!oid(req.params.id)) throw new ApiError(404, 'Doubt not found');
      const text = str(req.body.text, 5000);
      const files = fileRows(req.files);
      if (!text && !files.length) throw new ApiError(400, 'Write a message or attach a photo');
      // replying re-opens an answered / closed doubt so a teacher looks at it again
      const d = await M.Doubt.findOneAndUpdate(
        { _id: req.params.id, student: req.user._id },
        { $push: { messages: { by: req.user._id, role: 'student', text, files, at: new Date() } }, $set: { status: 'open', lastActivityAt: new Date(), unreadForStaff: true, closedAt: null } },
        { returnDocument: 'after' }
      );
      if (!d) throw new ApiError(404, 'Doubt not found');
      res.json({ success: true, message: 'Sent' });
    } catch (e) {
      dropFiles(req.files);
      throw e;
    }
  })
);

router.put(
  '/doubts/:id/close',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Doubt not found');
    const d = await M.Doubt.findOneAndUpdate({ _id: req.params.id, student: req.user._id }, { $set: { status: 'closed', closedAt: new Date(), closedBy: req.user._id } }, { returnDocument: 'after' });
    if (!d) throw new ApiError(404, 'Doubt not found');
    res.json({ success: true, message: 'Marked as solved' });
  })
);

/* ======================================================================
 * CALENDAR
 * ==================================================================== */
const EVENT_KIND = { holiday: 'holiday', exam: 'exam', lecture: 'lecture', guest_lecture: 'lecture', test: 'exam', important: 'important' };

/** What the app needs to open a lecture / study item (same fields the study list sends) */
const MATERIAL_FIELDS = '_id title type url description subject batch isPublished allowDownload durationMinutes instructor thumbnail';
/** a linked material only counts when this student may open it */
const openableMaterial = (user, m) => {
  if (!m || !m.isPublished) return null;
  if (m.batch && String(m.batch) !== String(user.batch || '')) return null;
  const o = m.toObject ? m.toObject() : { ...m };
  delete o.batch;
  delete o.isPublished;
  return o;
};

/** Every dated item this student may see between from and to, in one shape */
const calendarItems = async (user, from, to) => {
  const range = { $gte: from, $lt: to };
  const now = new Date();
  const [tests, asgs, events, lives, personal, notices, materials] = await Promise.all([
    M.Test.find(forBatch(user, { status: 'published', $and: [{ $or: [{ scheduledAt: range }, { scheduledAt: null, endsAt: range }] }] })).select('title type scheduledAt endsAt durationMinutes'),
    M.Assignment.find({ ...myAssignments(user), dueAt: range }).select('title dueAt subject').populate('subject', 'name'),
    M.Event.find(forBatch(user, { startAt: range }))
      .select('title type startAt endAt venue link speaker description allDay remindMinutes material liveClass')
      .populate({ path: 'material', select: MATERIAL_FIELDS, populate: { path: 'subject', select: 'name' } })
      .populate('liveClass', 'title isPublished batch state'),
    M.LiveClass.find(forBatch(user, { isPublished: true, state: { $ne: 'cancelled' }, scheduledAt: range }))
      .select('title scheduledAt endsAt instructor recording')
      .populate({ path: 'recording', select: MATERIAL_FIELDS, populate: { path: 'subject', select: 'name' } }),
    M.PersonalEvent.find({ student: user._id, startAt: range }).populate('subject', 'name').populate('topic', 'name'),
    // announcements on the day they were published (never ones scheduled for later)
    from < now ? M.Notice.find({ ...noticeFilter(user), publishAt: { $gte: from, $lt: to < now ? to : now } }).select('title body priority target attachmentUrl publishAt').limit(300) : [],
    // lectures / study material on the day they were published (or uploaded, when no date was set)
    M.Material.find(
      forBatch(user, {
        isPublished: true,
        type: { $ne: 'current_affairs' },
        $and: [{ $or: [{ publishedOn: range }, { publishedOn: null, createdAt: range }] }],
      })
    )
      .select(`${MATERIAL_FIELDS} publishedOn createdAt`)
      .populate('subject', 'name')
      .limit(300),
  ]);
  const liveOk = (l) => l && l.isPublished !== false && l.state !== 'cancelled' && (!l.batch || String(l.batch) === String(user.batch || ''));
  const items = [
    ...tests.map((t) => ({ id: `test-${t._id}`, refId: t._id, source: 'test', kind: 'test', title: t.title, startAt: t.scheduledAt || t.endsAt, endAt: t.scheduledAt ? t.endsAt : undefined, closesOnly: !t.scheduledAt, meta: { type: t.type, durationMinutes: t.durationMinutes } })),
    ...asgs.map((a) => ({ id: `asg-${a._id}`, refId: a._id, source: 'assignment', kind: 'assignment', title: a.title, startAt: a.dueAt, meta: { subject: a.subject ? a.subject.name : null } })),
    ...events.map((e) => {
      const material = openableMaterial(user, e.material);
      return {
        id: `event-${e._id}`,
        refId: e._id,
        source: 'event',
        kind: EVENT_KIND[e.type] || 'event',
        title: e.title,
        startAt: e.startAt,
        endAt: e.endAt,
        allDay: !!e.allDay || e.type === 'holiday',
        remindMinutes: e.remindMinutes,
        meta: { type: e.type, venue: e.venue, link: e.link, speaker: e.speaker, description: e.description, material, liveClass: liveOk(e.liveClass) ? e.liveClass._id : null },
      };
    }),
    ...lives.map((l) => ({ id: `live-${l._id}`, refId: l._id, source: 'live', kind: 'live', title: l.title, startAt: l.scheduledAt, endAt: l.endsAt, meta: { instructor: l.instructor, recording: openableMaterial(user, l.recording) } })),
    ...personal.map((p) => ({ id: `mine-${p._id}`, refId: p._id, source: 'personal', kind: p.kind, title: p.title, startAt: p.startAt, endAt: p.endAt, allDay: p.allDay, remindMinutes: p.remindMinutes, done: p.done, editable: true, clientId: p.clientId, meta: { note: p.note, subject: p.subject ? { _id: p.subject._id, name: p.subject.name } : null, topic: p.topic ? { _id: p.topic._id, name: p.topic.name } : null } })),
    ...notices.map((n) => ({ id: `notice-${n._id}`, refId: n._id, source: 'notice', kind: 'announcement', title: n.title, startAt: n.publishAt, meta: { priority: n.priority, notice: n } })),
    ...materials.map((m) => ({
      id: `material-${m._id}`,
      refId: m._id,
      source: 'material',
      kind: m.type === 'video' ? 'lecture' : 'material',
      title: m.title,
      startAt: m.publishedOn || m.createdAt,
      allDay: !!m.publishedOn, // a publication date has no time of day
      meta: { type: m.type, instructor: m.instructor, subject: m.subject ? m.subject.name : null, material: openableMaterial(user, m) },
    })),
  ].filter((x) => x.startAt);
  return items.sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
};

router.get(
  '/calendar',
  asyncHandler(async (req, res) => {
    const from = date(req.query.from) || new Date(Date.now() - 7 * 86400000);
    let to = date(req.query.to) || new Date(from.getTime() + 42 * 86400000);
    if (to <= from) throw new ApiError(400, 'End date must be after the start date');
    if (to - from > 120 * 86400000) to = new Date(from.getTime() + 120 * 86400000); // at most ~4 months per request
    res.json({ success: true, data: await calendarItems(req.user, from, to), range: { from, to } });
  })
);

/** Home dashboard: next exam, next 3 events and the deadlines of the coming week */
router.get(
  '/calendar/upcoming',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const items = await calendarItems(req.user, now, new Date(now.getTime() + 60 * 86400000));
    const exam = items.find((x) => x.kind === 'exam') || items.find((x) => x.kind === 'test' && ['full_length', 'mains_mock'].includes(x.meta?.type)) || null;
    const weekEnd = now.getTime() + 7 * 86400000;
    res.json({
      success: true,
      data: {
        nextExam: exam,
        events: items.filter((x) => x.kind !== 'holiday' && x.source !== 'notice' && x.source !== 'material' && !(x.source === 'personal' && x.done)).slice(0, 3),
        deadlines: items.filter((x) => (x.kind === 'assignment' || (x.kind === 'test' && x.closesOnly)) && new Date(x.startAt).getTime() <= weekEnd).slice(0, 5),
      },
    });
  })
);

const personalBody = async (body, existing) => {
  const out = {};
  if (body.title !== undefined) out.title = str(body.title, 200);
  if (body.note !== undefined) out.note = str(body.note, 2000);
  if (body.kind !== undefined) out.kind = M.PERSONAL_KINDS.includes(body.kind) ? body.kind : 'study';
  if (body.startAt !== undefined) out.startAt = date(body.startAt);
  if (body.endAt !== undefined) out.endAt = date(body.endAt) || undefined;
  if (body.allDay !== undefined) out.allDay = !!body.allDay;
  if (body.remindMinutes !== undefined) {
    const n = Number(body.remindMinutes);
    out.remindMinutes = body.remindMinutes === null || body.remindMinutes === '' || !Number.isFinite(n) ? undefined : Math.max(0, Math.min(10080, Math.round(n)));
  }
  if (body.subject !== undefined) out.subject = oid(body.subject) ? body.subject : undefined;
  if (body.topic !== undefined) out.topic = oid(body.topic) ? body.topic : undefined;
  if (body.done !== undefined) {
    out.done = !!body.done;
    out.doneAt = out.done ? (existing && existing.done ? existing.doneAt : new Date()) : undefined;
  }
  const start = out.startAt !== undefined ? out.startAt : existing && existing.startAt;
  if (!start) throw new ApiError(400, 'Choose a date');
  if (out.endAt && out.endAt < start) throw new ApiError(400, 'End time must be after the start time');
  return out;
};

router.get(
  '/calendar/personal',
  asyncHandler(async (req, res) => {
    const filter = { student: req.user._id };
    if (M.PERSONAL_KINDS.includes(req.query.kind)) filter.kind = req.query.kind;
    if (req.query.status === 'pending') filter.done = false;
    if (req.query.status === 'done') filter.done = true;
    const rows = await M.PersonalEvent.find(filter).populate('subject', 'name').populate('topic', 'name').sort(req.query.status === 'done' ? '-doneAt' : 'startAt').limit(300);
    res.json({ success: true, data: rows });
  })
);

/** Create (idempotent by clientId: an entry made offline and sent twice is stored once) */
router.post(
  '/calendar/personal',
  asyncHandler(async (req, res) => {
    const clientId = str(req.body.clientId, 64) || undefined;
    if (clientId) {
      const existing = await M.PersonalEvent.findOne({ student: req.user._id, clientId });
      if (existing) return res.json({ success: true, data: existing, duplicate: true });
    }
    const body = await personalBody(req.body, null);
    if (!body.title) throw new ApiError(400, 'Title is required');
    try {
      const doc = await M.PersonalEvent.create({ ...body, student: req.user._id, clientId });
      res.status(201).json({ success: true, data: doc });
    } catch (e) {
      if (e.code === 11000) return res.json({ success: true, data: await M.PersonalEvent.findOne({ student: req.user._id, clientId }), duplicate: true });
      throw e;
    }
  })
);

router.put(
  '/calendar/personal/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Entry not found');
    const doc = await M.PersonalEvent.findOne({ _id: req.params.id, student: req.user._id });
    if (!doc) throw new ApiError(404, 'Entry not found');
    const body = await personalBody(req.body, doc);
    if (body.title === '') throw new ApiError(400, 'Title is required');
    doc.set(body);
    await doc.save();
    res.json({ success: true, data: doc });
  })
);

router.delete(
  '/calendar/personal/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Entry not found');
    await M.PersonalEvent.deleteOne({ _id: req.params.id, student: req.user._id });
    res.json({ success: true, message: 'Deleted' });
  })
);

/* ======================================================================
 * NOTES (offline-first on the phone; synced here)
 * ==================================================================== */
const noteBody = (b) => {
  const out = {};
  if (b.title !== undefined) out.title = str(b.title, 200);
  if (b.body !== undefined) out.body = typeof b.body === 'string' ? b.body.slice(0, 50000) : '';
  if (b.subject !== undefined) out.subject = oid(b.subject) ? b.subject : undefined;
  if (b.topic !== undefined) out.topic = oid(b.topic) ? b.topic : undefined;
  if (b.important !== undefined) out.important = !!b.important;
  if (b.bookmarked !== undefined) out.bookmarked = !!b.bookmarked;
  return out;
};

/** ?since=ISO returns everything changed after that moment, deletes included (for sync); otherwise the live notes */
router.get(
  '/notes',
  asyncHandler(async (req, res) => {
    const since = date(req.query.since);
    const filter = { student: req.user._id, ...(since ? { updatedAt: { $gt: since } } : { deletedAt: null }) };
    const rows = await M.StudentNote.find(filter).populate('subject', 'name').populate('topic', 'name').sort('-updatedAt').limit(2000);
    res.json({ success: true, data: rows, serverTime: new Date() });
  })
);

router.post(
  '/notes',
  asyncHandler(async (req, res) => {
    const clientId = str(req.body.clientId, 64) || undefined;
    const body = noteBody(req.body);
    if (!body.title && !body.body) throw new ApiError(400, 'Write something first');
    if (clientId) {
      const existing = await M.StudentNote.findOne({ student: req.user._id, clientId });
      if (existing) return res.json({ success: true, data: existing, duplicate: true });
    }
    try {
      const doc = await M.StudentNote.create({ ...body, student: req.user._id, clientId });
      res.status(201).json({ success: true, data: doc });
    } catch (e) {
      if (e.code === 11000) return res.json({ success: true, data: await M.StudentNote.findOne({ student: req.user._id, clientId }), duplicate: true });
      throw e;
    }
  })
);

/** baseUpdatedAt = the server version the phone edited; if the note changed since (edited on another phone) -> 409 + server copy */
router.put(
  '/notes/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Note not found');
    const doc = await M.StudentNote.findOne({ _id: req.params.id, student: req.user._id });
    if (!doc || doc.deletedAt) throw new ApiError(404, 'Note not found');
    const base = date(req.body.baseUpdatedAt);
    if (base && doc.updatedAt.getTime() > base.getTime() + 1000 && !req.body.force) {
      throw new ApiError(409, 'This note was changed on another device', { server: doc });
    }
    doc.set(noteBody(req.body));
    await doc.save();
    res.json({ success: true, data: doc });
  })
);

router.delete(
  '/notes/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Note not found');
    await M.StudentNote.updateOne({ _id: req.params.id, student: req.user._id, deletedAt: null }, { $set: { deletedAt: new Date(), title: '', body: '' } });
    res.json({ success: true, message: 'Deleted' });
  })
);

/* ======================================================================
 * DAILY QUIZ / PRACTICE
 * Only questions staff opened for practice, or questions of tests that are already over, and NEVER a question that
 * belongs to a draft, upcoming or running test.
 * ==================================================================== */
// worked out on every request (no cache): a question added to a new test must disappear from practice at once
const practiceIds = async () => {
  const now = new Date();
  const tests = await M.Test.find({}).select('status endsAt questions picks.question items.q').lean();
  const restricted = new Set();
  const finished = new Set();
  for (const t of tests) {
    const ids = [...(t.questions || []), ...(t.picks || []).map((p) => p.question), ...(t.items || []).map((i) => i.q)].filter(Boolean).map(String).filter((x) => /^[0-9a-f]{24}$/i.test(x));
    const over = t.status === 'closed' || (t.status === 'published' && t.endsAt && new Date(t.endsAt) < now);
    ids.forEach((id) => (over ? finished : restricted).add(id));
  }
  restricted.forEach((id) => finished.delete(id));
  return { restricted: [...restricted], finished: [...finished] };
};
const poolFilter = async (extra = {}) => {
  const { restricted, finished } = await practiceIds();
  return {
    ...extra,
    isActive: { $ne: false },
    status: 'published',
    type: { $in: SINGLE_TYPES },
    // kept inside $and so a caller's own _id / $or condition is never overwritten
    $and: [{ _id: { $nin: restricted.map((x) => new mongoose.Types.ObjectId(x)) } }, { $or: [{ practice: true }, { _id: { $in: finished.map((x) => new mongoose.Types.ObjectId(x)) } }] }],
  };
};
/** a question as the student sees it before answering (no key) */
const quizView = (q) => ({
  _id: q._id,
  type: q.type,
  question: q.question,
  passage: q.passage,
  image: q.image,
  difficulty: q.difficulty,
  subject: q.subject && q.subject.name ? { _id: q.subject._id, name: q.subject.name } : null,
  topic: q.topic && q.topic.name ? { _id: q.topic._id, name: q.topic.name } : null,
  options: (q.options || []).map((o, i) => ({ i, en: o.en, gu: o.gu, hi: o.hi })),
});
const seeded = (seed) => {
  let h = crypto.createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    h = (h * 1664525 + 1013904223) >>> 0;
    return h / 4294967296;
  };
};

router.get(
  '/quiz/options',
  asyncHandler(async (req, res) => {
    const filter = await poolFilter();
    const [bySubject, byTopic, byDiff] = await Promise.all([
      M.Question.aggregate([{ $match: filter }, { $group: { _id: '$subject', n: { $sum: 1 } } }]),
      M.Question.aggregate([{ $match: filter }, { $group: { _id: { s: '$subject', t: '$topic' }, n: { $sum: 1 } } }]),
      M.Question.aggregate([{ $match: filter }, { $group: { _id: '$difficulty', n: { $sum: 1 } } }]),
    ]);
    const subjects = await M.Subject.find({ _id: { $in: bySubject.map((x) => x._id).filter(Boolean) } }).select('name order').sort('order');
    const topicIds = byTopic.map((x) => x._id.t).filter(Boolean);
    const topics = await M.Topic.find({ _id: { $in: topicIds } }).select('name subject');
    const tName = new Map(topics.map((t) => [String(t._id), t.name]));
    res.json({
      success: true,
      data: {
        total: bySubject.reduce((a, x) => a + x.n, 0),
        difficulties: Object.fromEntries(byDiff.map((x) => [x._id || 'medium', x.n])),
        subjects: subjects.map((s) => ({
          _id: s._id,
          name: s.name,
          count: (bySubject.find((x) => String(x._id) === String(s._id)) || {}).n || 0,
          topics: byTopic.filter((x) => String(x._id.s) === String(s._id) && x._id.t && tName.has(String(x._id.t))).map((x) => ({ _id: x._id.t, name: tName.get(String(x._id.t)), count: x.n })),
        })),
      },
    });
  })
);

/** Today's 10 questions: the same set for everyone on a day (fair to compare), new set tomorrow */
router.get(
  '/quiz/daily',
  asyncHandler(async (req, res) => {
    const day = dayKey();
    const done = await M.PracticeAttempt.findOne({ student: req.user._id, day, mode: 'daily' });
    if (done) return res.json({ success: true, data: { day, done: true, attempt: { _id: done._id, total: done.total, correct: done.correct, wrong: done.wrong, skipped: done.skipped } } });
    const ids = (await M.Question.find(await poolFilter()).select('_id').sort('_id').lean()).map((x) => String(x._id));
    const rnd = seeded(`${day}:${req.user.batch || 'all'}`);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const pick = ids.slice(0, 10);
    const qs = await M.Question.find({ _id: { $in: pick } }).populate('subject', 'name').populate('topic', 'name');
    const byId = new Map(qs.map((q) => [String(q._id), q]));
    res.json({ success: true, data: { day, done: false, questions: pick.map((id) => byId.get(id)).filter(Boolean).map(quizView) } });
  })
);

/** Random practice set: by subject / topic / difficulty */
router.get(
  '/quiz/practice',
  asyncHandler(async (req, res) => {
    const extra = {};
    if (oid(req.query.subject)) extra.subject = new mongoose.Types.ObjectId(req.query.subject);
    if (oid(req.query.topic)) extra.topic = new mongoose.Types.ObjectId(req.query.topic);
    if (['easy', 'medium', 'hard'].includes(req.query.difficulty)) extra.difficulty = req.query.difficulty;
    const count = Math.max(5, Math.min(30, parseInt(req.query.count, 10) || 10));
    const sample = await M.Question.aggregate([{ $match: await poolFilter(extra) }, { $sample: { size: count } }, { $project: { _id: 1 } }]);
    const qs = await M.Question.find({ _id: { $in: sample.map((x) => x._id) } }).populate('subject', 'name').populate('topic', 'name');
    res.json({ success: true, data: { questions: qs.map(quizView) } });
  })
);

const loadPracticeQuestions = async (ids) => {
  const clean = [...new Set(ids.filter(oid))].slice(0, 40);
  return M.Question.find(await poolFilter({ _id: { $in: clean.map((x) => new mongoose.Types.ObjectId(x)) } }));
};
/* belt and braces: never hand out a question of a draft / upcoming / running test */
const allowed = async (qs) => {
  const { restricted } = await practiceIds();
  const r = new Set(restricted);
  return qs.filter((q) => !r.has(String(q._id)));
};

/** Instant feedback for one question */
router.post(
  '/quiz/check',
  asyncHandler(async (req, res) => {
    const [q] = await allowed(await loadPracticeQuestions([String(req.body.question || '')]));
    if (!q) throw new ApiError(404, 'Question not available for practice');
    const sel = Number(req.body.selected);
    res.json({ success: true, data: { correct: Number.isInteger(sel) && sel === q.correctIndex, correctIndex: q.correctIndex, explanation: q.explanation } });
  })
);

router.post(
  '/quiz/finish',
  asyncHandler(async (req, res) => {
    const mode = ['daily', 'subject', 'topic', 'mixed'].includes(req.body.mode) ? req.body.mode : 'mixed';
    const given = (Array.isArray(req.body.items) ? req.body.items : []).filter((x) => x && oid(String(x.question)));
    if (!given.length) throw new ApiError(400, 'Answer at least one question');
    const qs = await allowed(await loadPracticeQuestions(given.map((x) => String(x.question))));
    const byId = new Map(qs.map((q) => [String(q._id), q]));
    const items = [];
    for (const g of given) {
      const q = byId.get(String(g.question));
      if (!q || items.some((x) => String(x.question) === String(q._id))) continue;
      const sel = Number.isInteger(Number(g.selected)) && g.selected !== null && g.selected !== '' ? Number(g.selected) : undefined;
      items.push({ question: q._id, selected: sel, correct: sel !== undefined && sel === q.correctIndex, subject: q.subject, topic: q.topic });
    }
    if (!items.length) throw new ApiError(400, 'These questions are not available for practice');
    const correct = items.filter((x) => x.correct).length;
    const skipped = items.filter((x) => x.selected === undefined).length;
    try {
      const doc = await M.PracticeAttempt.create({
        student: req.user._id,
        mode,
        day: dayKey(),
        subject: oid(req.body.subject) ? req.body.subject : undefined,
        topic: oid(req.body.topic) ? req.body.topic : undefined,
        difficulty: ['easy', 'medium', 'hard'].includes(req.body.difficulty) ? req.body.difficulty : undefined,
        items,
        total: items.length,
        correct,
        wrong: items.length - correct - skipped,
        skipped,
        timeTakenSeconds: Math.max(0, Math.min(Number(req.body.timeTakenSeconds) || 0, 4 * 3600)),
      });
      res.status(201).json({
        success: true,
        data: {
          _id: doc._id,
          total: doc.total,
          correct,
          wrong: doc.wrong,
          skipped,
          review: items.map((x) => {
            const q = byId.get(String(x.question));
            return { question: x.question, selected: x.selected, correct: x.correct, correctIndex: q.correctIndex, explanation: q.explanation };
          }),
        },
      });
    } catch (e) {
      if (e.code === 11000) throw new ApiError(409, "You have already taken today's quiz");
      throw e;
    }
  })
);

router.get(
  '/quiz/history',
  asyncHandler(async (req, res) => {
    const rows = await M.PracticeAttempt.find({ student: req.user._id }).select('-items').populate('subject', 'name').populate('topic', 'name').sort('-createdAt').limit(60);
    const all = await M.PracticeAttempt.aggregate([
      { $match: { student: req.user._id } },
      { $group: { _id: null, rounds: { $sum: 1 }, total: { $sum: '$total' }, correct: { $sum: '$correct' }, wrong: { $sum: '$wrong' }, days: { $addToSet: '$day' }, dailyDays: { $addToSet: { $cond: [{ $eq: ['$mode', 'daily'] }, '$day', null] } } } },
    ]);
    const s = all[0] || { rounds: 0, total: 0, correct: 0, wrong: 0, days: [], dailyDays: [] };
    const bySubject = await M.PracticeAttempt.aggregate([
      { $match: { student: req.user._id } },
      { $unwind: '$items' },
      { $group: { _id: '$items.subject', total: { $sum: 1 }, correct: { $sum: { $cond: ['$items.correct', 1, 0] } } } },
    ]);
    const subjects = await M.Subject.find({ _id: { $in: bySubject.map((x) => x._id).filter(Boolean) } }).select('name');
    const sName = new Map(subjects.map((x) => [String(x._id), x.name]));
    res.json({
      success: true,
      data: {
        rounds: rows,
        stats: {
          rounds: s.rounds,
          answered: s.total,
          correct: s.correct,
          accuracy: pct(s.correct, s.correct + s.wrong),
          practiceStreak: streakOf(s.days),
          dailyStreak: streakOf((s.dailyDays || []).filter(Boolean)),
          bySubject: bySubject.filter((x) => x._id && sName.has(String(x._id))).map((x) => ({ subject: { _id: x._id, name: sName.get(String(x._id)) }, total: x.total, correct: x.correct, accuracy: pct(x.correct, x.total) })),
        },
      },
    });
  })
);

/* ======================================================================
 * STUDY TIMER
 * ==================================================================== */
router.post(
  '/study/sessions',
  asyncHandler(async (req, res) => {
    const clientId = str(req.body.clientId, 64);
    if (!clientId) throw new ApiError(400, 'clientId is required');
    const startedAt = date(req.body.startedAt);
    const endedAt = date(req.body.endedAt);
    if (!startedAt || !endedAt || endedAt <= startedAt) throw new ApiError(400, 'Invalid session time');
    if (endedAt.getTime() > Date.now() + 5 * 60 * 1000) throw new ApiError(400, 'Session ends in the future');
    const span = Math.round((endedAt - startedAt) / 1000);
    const seconds = Math.round(Math.min(Number(req.body.seconds) || span, span + 5, 6 * 3600));
    if (seconds < 1) throw new ApiError(400, 'Session is too short');
    const existing = await M.StudySession.findOne({ student: req.user._id, clientId });
    if (existing) return res.json({ success: true, data: existing, duplicate: true });
    const day = dayKey(startedAt);
    let doc;
    try {
      doc = await M.StudySession.create({
        student: req.user._id,
        clientId,
        mode: req.body.mode === 'pomodoro' ? 'pomodoro' : 'timer',
        subject: oid(req.body.subject) ? req.body.subject : undefined,
        label: str(req.body.label, 120) || undefined,
        startedAt,
        endedAt,
        seconds,
        day,
      });
    } catch (e) {
      if (e.code === 11000) return res.json({ success: true, data: await M.StudySession.findOne({ student: req.user._id, clientId }), duplicate: true });
      throw e;
    }
    // counted once (only when the session row was created): study hours + streak
    await M.StudyLog.updateOne({ student: req.user._id, day }, { $inc: { seconds } }, { upsert: true });
    res.status(201).json({ success: true, data: doc });
  })
);

router.get(
  '/study/sessions',
  asyncHandler(async (req, res) => {
    const days = Math.max(7, Math.min(90, parseInt(req.query.days, 10) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const [sessions, logs, allDays] = await Promise.all([
      M.StudySession.find({ student: req.user._id, startedAt: { $gte: since } }).populate('subject', 'name').sort('-startedAt').limit(300),
      M.StudyLog.find({ student: req.user._id, day: { $gte: dayKey(since) } }).select('day seconds'),
      M.StudyLog.find({ student: req.user._id, seconds: { $gt: 0 } }).select('day'),
    ]);
    const perDay = Object.fromEntries(logs.map((l) => [l.day, l.seconds]));
    const last7 = [...Array(7)].map((_, i) => {
      const d = dayKey(new Date(Date.now() - (6 - i) * 86400000));
      return { day: d, seconds: perDay[d] || 0 };
    });
    const target = req.user.dailyStudyTargetMinutes || 0;
    res.json({
      success: true,
      data: {
        sessions,
        today: perDay[dayKey()] || 0,
        week: last7.reduce((a, x) => a + x.seconds, 0),
        last7,
        targetMinutes: target,
        streak: streakOf(allDays.map((x) => x.day)),
        timerSeconds: sessions.reduce((a, s) => a + s.seconds, 0),
      },
    });
  })
);

/* ======================================================================
 * PREFERENCES
 * ==================================================================== */
const MUTABLE = NOTIFICATION_TYPES.filter((t) => t !== 'general');
router.get(
  '/prefs',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: { mutedNotifications: req.user.mutedNotifications || [], dailyStudyTargetMinutes: req.user.dailyStudyTargetMinutes || 0, categories: MUTABLE } });
  })
);
router.put(
  '/prefs',
  asyncHandler(async (req, res) => {
    const set = {};
    if (Array.isArray(req.body.mutedNotifications)) set.mutedNotifications = [...new Set(req.body.mutedNotifications.filter((x) => MUTABLE.includes(x)))];
    if (req.body.dailyStudyTargetMinutes !== undefined) set.dailyStudyTargetMinutes = Math.max(0, Math.min(1440, Math.round(Number(req.body.dailyStudyTargetMinutes) || 0)));
    const u = await M.User.findByIdAndUpdate(req.user._id, { $set: set }, { returnDocument: 'after' }).select('mutedNotifications dailyStudyTargetMinutes');
    res.json({ success: true, message: 'Saved', data: { mutedNotifications: u.mutedNotifications || [], dailyStudyTargetMinutes: u.dailyStudyTargetMinutes || 0, categories: MUTABLE } });
  })
);

/* ======================================================================
 * PERFORMANCE ANALYTICS (only results the student is allowed to see)
 * ==================================================================== */
router.get(
  '/analytics',
  asyncHandler(async (req, res) => {
    const u = req.user;
    const [attempts, tests, logs, practice, allDays] = await Promise.all([
      M.Attempt.find({ student: u._id })
        .sort('submittedAt')
        .select('test score maxMarks correct wrong unanswered submittedAt timeTakenSeconds review.subject review.topic review.status')
        .populate('test', 'title type totalMarks resultMode resultsReleased answerMode endsAt'),
      M.Test.find(forBatch(u, { status: 'published' })).select('_id scheduledAt endsAt'),
      M.StudyLog.find({ student: u._id, day: { $gte: dayKey(new Date(Date.now() - 90 * 86400000)) } }).select('day seconds'),
      M.PracticeAttempt.aggregate([{ $match: { student: u._id } }, { $group: { _id: null, total: { $sum: '$total' }, correct: { $sum: '$correct' }, wrong: { $sum: '$wrong' } } }]),
      M.StudyLog.find({ student: u._id, seconds: { $gt: 0 } }).select('day'),
    ]);
    const visible = attempts.filter((a) => a.test && visibility(a.test).resultVisible && (a.maxMarks || a.test.totalMarks) > 0);
    const rows = visible.map((a) => {
      const max = a.maxMarks || a.test.totalMarks;
      return { _id: a._id, test: { _id: a.test._id, title: a.test.title, type: a.test.type }, score: a.score, maxMarks: max, percent: Math.round((Math.max(0, a.score) / max) * 1000) / 10, correct: a.correct, wrong: a.wrong, unanswered: a.unanswered, at: a.submittedAt, review: a.review || [] };
    });
    const avg = (list) => (list.length ? Math.round((list.reduce((x, r) => x + r.percent, 0) / list.length) * 10) / 10 : null);
    const last3 = rows.slice(-3);
    const prev3 = rows.slice(-6, -3);
    const improvement = last3.length && prev3.length ? Math.round((avg(last3) - avg(prev3)) * 10) / 10 : null;

    // subject / topic accuracy from per-question reviews
    const group = (key) => {
      const m = new Map();
      rows.forEach((r) =>
        r.review.forEach((x) => {
          const ref = x[key];
          if (!ref || !ref._id) return;
          const row = m.get(String(ref._id)) || { _id: ref._id, name: ref.name, total: 0, correct: 0, wrong: 0, skipped: 0 };
          row.total += 1;
          if (x.status === 'correct') row.correct += 1;
          else if (x.status === 'wrong') row.wrong += 1;
          else if (x.status === 'skipped') row.skipped += 1;
          m.set(String(ref._id), row);
        })
      );
      return [...m.values()].map((x) => ({ ...x, accuracy: pct(x.correct, x.correct + x.wrong), weak: x.total >= 3 && pct(x.correct, x.correct + x.wrong) < 50 }));
    };
    const bySubject = group('subject').sort((a, b) => b.total - a.total);
    const byTopic = group('topic');
    const weakSubjects = bySubject.filter((x) => x.weak).sort((a, b) => a.accuracy - b.accuracy);
    const weakTopics = byTopic.filter((x) => x.weak).sort((a, b) => a.accuracy - b.accuracy).slice(0, 10);
    const strongTopics = byTopic.filter((x) => x.total >= 3 && x.accuracy >= 75).sort((a, b) => b.accuracy - a.accuracy).slice(0, 5);

    const bucket = (fmt) => {
      const m = new Map();
      rows.forEach((r) => {
        const k = fmt(new Date(new Date(r.at).getTime() + IST_MS));
        const b = m.get(k) || { period: k, tests: 0, sum: 0 };
        b.tests += 1;
        b.sum += r.percent;
        m.set(k, b);
      });
      return [...m.values()].map((b) => ({ period: b.period, tests: b.tests, avgPercent: Math.round((b.sum / b.tests) * 10) / 10 }));
    };
    const isoWeek = (d) => {
      const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const day = t.getUTCDay() || 7;
      t.setUTCDate(t.getUTCDate() + 4 - day);
      const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
      return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y) / 86400000 + 1) / 7)).padStart(2, '0')}`;
    };

    // completion: tests that were open to this student and are over or running
    const now = new Date();
    const offered = tests.filter((t) => !t.scheduledAt || t.scheduledAt <= now);
    const attemptedIds = new Set(attempts.map((a) => String(a.test && a.test._id)));
    const missed = offered.filter((t) => t.endsAt && t.endsAt < now && !attemptedIds.has(String(t._id))).length;

    // batch rank by average percentage (only counts; never other students' names or scores)
    let rank = null;
    if (u.batch && rows.length) {
      const mates = await M.User.find({ role: 'student', batch: u.batch, status: 'active' }).select('_id');
      const mateAttempts = await M.Attempt.find({ student: { $in: mates.map((m) => m._id) } }).select('student test score maxMarks').populate('test', 'totalMarks resultMode resultsReleased answerMode endsAt');
      const per = new Map();
      mateAttempts.forEach((a) => {
        if (!a.test || !visibility(a.test).resultVisible) return;
        const max = a.maxMarks || a.test.totalMarks;
        if (!(max > 0)) return;
        const p = per.get(String(a.student)) || { sum: 0, n: 0 };
        p.sum += (Math.max(0, a.score) / max) * 100;
        p.n += 1;
        per.set(String(a.student), p);
      });
      const avgs = [...per.entries()].map(([id, p]) => ({ id, v: p.sum / p.n })).sort((a, b) => b.v - a.v);
      const pos = avgs.findIndex((x) => x.id === String(u._id));
      if (pos >= 0) rank = { position: pos + 1, of: avgs.length, topAverage: Math.round(avgs[0].v * 10) / 10 };
    }

    const perDay = Object.fromEntries(logs.map((l) => [l.day, l.seconds]));
    const studyLast30 = [...Array(30)].map((_, i) => {
      const d = dayKey(new Date(Date.now() - (29 - i) * 86400000));
      return { day: d, seconds: perDay[d] || 0 };
    });
    const p = practice[0] || { total: 0, correct: 0, wrong: 0 };

    // plain, data-based suggestions (no invented numbers)
    const tips = [];
    weakTopics.slice(0, 3).forEach((t) => tips.push({ kind: 'weak_topic', topic: t.name, accuracy: t.accuracy }));
    if (weakSubjects[0]) tips.push({ kind: 'weak_subject', subject: weakSubjects[0].name, accuracy: weakSubjects[0].accuracy });
    if (missed > 0) tips.push({ kind: 'missed_tests', count: missed });
    const week = studyLast30.slice(-7).reduce((a, x) => a + x.seconds, 0);
    if (u.dailyStudyTargetMinutes && week < u.dailyStudyTargetMinutes * 60 * 7 * 0.6) tips.push({ kind: 'study_time', weekMinutes: Math.round(week / 60), targetMinutes: u.dailyStudyTargetMinutes });
    if (improvement !== null && improvement < 0) tips.push({ kind: 'score_drop', by: Math.abs(improvement) });
    if (improvement !== null && improvement > 0) tips.push({ kind: 'score_up', by: improvement });
    if (!rows.length) tips.push({ kind: 'no_tests' });

    res.json({
      success: true,
      data: {
        overall: {
          tests: rows.length,
          average: avg(rows),
          highest: rows.length ? Math.max(...rows.map((r) => r.percent)) : null,
          lowest: rows.length ? Math.min(...rows.map((r) => r.percent)) : null,
          lastPercent: rows.length ? rows[rows.length - 1].percent : null,
          improvement,
          resultPending: attempts.length - visible.length,
        },
        completion: { offered: offered.length, attempted: attemptedIds.size, missed },
        trend: rows.slice(-20).map(({ review, ...r }) => r),
        weekly: bucket(isoWeek).slice(-12),
        monthly: bucket((d) => d.toISOString().slice(0, 7)).slice(-12),
        bySubject,
        weakSubjects,
        weakTopics,
        strongTopics,
        study: { last30: studyLast30, total30: studyLast30.reduce((a, x) => a + x.seconds, 0), streak: streakOf(allDays.map((x) => x.day)), targetMinutes: u.dailyStudyTargetMinutes || 0 },
        practice: { answered: p.total, accuracy: pct(p.correct, p.correct + p.wrong) },
        rank,
        tips,
      },
    });
  })
);

/* ======================================================================
 * GLOBAL SEARCH (only what this student may open)
 * ==================================================================== */
const sylFilter = (u) => ({ status: 'published', isActive: { $ne: false }, $or: [{ batches: { $exists: false } }, { batches: { $size: 0 } }, ...(u.batch ? [{ batches: u.batch }] : [])] });
const visibleSubjectIds = async (u) => {
  const [syllabi, subjects] = await Promise.all([M.Syllabus.find(sylFilter(u)).select('_id'), M.Subject.find({ isActive: { $ne: false }, status: { $ne: 'draft' } }).select('_id syllabus')]);
  const ok = new Set(syllabi.map((s) => String(s._id)));
  return subjects.filter((s) => !s.syllabus || ok.has(String(s.syllabus))).map((s) => s._id);
};
const l10nOr = (field, re) => ['en', 'gu', 'hi'].map((k) => ({ [`${field}.${k}`]: re }));

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = str(req.query.q, 80);
    if (q.length < 2) return res.json({ success: true, data: {} });
    const re = new RegExp(escapeRegex(q), 'i');
    const u = req.user;
    const only = typeof req.query.type === 'string' ? req.query.type : '';
    const want = (k) => !only || only === k;
    const lim = only ? 30 : 6;
    const subIds = await visibleSubjectIds(u);
    const [subjects, topics, materials, tests, notices, events, assignments, notes] = await Promise.all([
      want('subjects') ? M.Subject.find({ _id: { $in: subIds }, $or: l10nOr('name', re) }).select('name').limit(lim) : [],
      want('topics') ? M.Topic.find({ subject: { $in: subIds }, status: 'published', isActive: { $ne: false }, $or: l10nOr('name', re) }).select('name subject chapter').populate('subject', 'name').limit(lim) : [],
      want('materials') ? M.Material.find(forBatch(u, { isPublished: true, $and: [{ $or: [...l10nOr('title', re), { description: re }, { instructor: re }] }] })).select('title type subject url thumbnail durationMinutes allowDownload fileName').populate('subject', 'name').limit(lim) : [],
      want('tests') ? M.Test.find(forBatch(u, { status: 'published', $and: [{ $or: l10nOr('title', re) }] })).select('title type scheduledAt endsAt').limit(lim) : [],
      want('notices') ? M.Notice.find({ ...noticeFilter(u), $and: [{ $or: [...l10nOr('title', re), ...l10nOr('body', re)] }] }).select('title body publishAt priority').sort('-publishAt').limit(lim) : [],
      want('events') ? M.Event.find(forBatch(u, { $and: [{ $or: [...l10nOr('title', re), { speaker: re }, { venue: re }] }] })).select('title type startAt venue').sort('-startAt').limit(lim) : [],
      want('assignments') ? M.Assignment.find({ ...myAssignments(u), $and: [{ $or: [{ title: re }, { description: re }] }] }).select('title dueAt').sort('-dueAt').limit(lim) : [],
      want('notes') ? M.StudentNote.find({ student: u._id, deletedAt: null, $or: [{ title: re }, { body: re }] }).select('title body updatedAt clientId').sort('-updatedAt').limit(lim) : [],
    ]);
    res.json({ success: true, data: { subjects, topics, materials, tests, notices, events, assignments, notes: notes.map((n) => ({ _id: n._id, clientId: n.clientId, title: n.title, snippet: (n.body || '').slice(0, 120), updatedAt: n.updatedAt })) } });
  })
);

/* ======================================================================
 * STUDY OVERVIEW + BATCH EXTRAS
 * ==================================================================== */
router.get(
  '/study/overview',
  asyncHandler(async (req, res) => {
    const u = req.user;
    const subIds = await visibleSubjectIds(u);
    const [counts, subjects, done] = await Promise.all([
      M.Material.aggregate([{ $match: forBatch(u, { isPublished: true }) }, { $group: { _id: { s: '$subject', t: '$type' }, n: { $sum: 1 } } }]),
      M.Subject.find({ _id: { $in: subIds } }).select('name image paper order').sort('order'),
      M.LectureProgress.find({ student: u._id, completed: true }).select('material').populate('material', 'subject'),
    ]);
    const doneBy = {};
    done.forEach((d) => d.material && d.material.subject && (doneBy[String(d.material.subject)] = (doneBy[String(d.material.subject)] || 0) + 1));
    const data = subjects.map((s) => {
      const mine = counts.filter((c) => String(c._id.s) === String(s._id));
      return { _id: s._id, name: s.name, image: s.image, paper: s.paper, total: mine.reduce((a, c) => a + c.n, 0), byType: Object.fromEntries(mine.map((c) => [c._id.t, c.n])), completed: doneBy[String(s._id)] || 0 };
    });
    const general = counts.filter((c) => !c._id.s).reduce((a, c) => a + c.n, 0);
    res.json({ success: true, data: { subjects: data, unassigned: general } });
  })
);

router.get(
  '/batch/extra',
  asyncHandler(async (req, res) => {
    const u = req.user;
    if (!u.batch) return res.json({ success: true, data: { teachers: [], schedule: [], announcements: [], subjects: [] } });
    const now = new Date();
    const [batch, lives, events, notices, subIds] = await Promise.all([
      M.Batch.findById(u.batch).select('teachers').populate('teachers', 'name avatar'),
      M.LiveClass.find({ batch: u.batch, isPublished: true, state: { $ne: 'cancelled' }, scheduledAt: { $gte: new Date(now.getTime() - 3 * 3600000), $lte: new Date(now.getTime() + 14 * 86400000) } }).select('title scheduledAt endsAt instructor').sort('scheduledAt').limit(10),
      M.Event.find(forBatch(u, { startAt: { $gte: now, $lte: new Date(now.getTime() + 30 * 86400000) } })).select('title type startAt venue').sort('startAt').limit(10),
      M.Notice.find({ isPublished: true, publishAt: { $lte: now }, audience: 'batch', batch: u.batch }).select('title publishAt priority').sort('-publishAt').limit(5),
      visibleSubjectIds(u),
    ]);
    const subjects = await M.Subject.find({ _id: { $in: subIds } }).select('name').sort('order');
    res.json({
      success: true,
      data: {
        teachers: (batch?.teachers || []).map((t) => ({ _id: t._id, name: t.name, avatar: t.avatar })),
        schedule: [
          ...lives.map((l) => ({ kind: 'live', title: l.title, startAt: l.scheduledAt, endAt: l.endsAt, by: l.instructor })),
          ...events.map((e) => ({ kind: EVENT_KIND[e.type] || 'event', title: e.title, startAt: e.startAt, venue: e.venue })),
        ].sort((a, b) => new Date(a.startAt) - new Date(b.startAt)),
        announcements: notices,
        subjects,
      },
    });
  })
);

module.exports = router;
