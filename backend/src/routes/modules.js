/**
 * Staff API for: attendance, assignments, admission enquiries, fee receipts and push notifications.
 * Mounted in routes/index.js behind protect + staff. Admin-only parts (enquiries, receipts, sending pushes) are
 * guarded here and by the admin-only prefix list in index.js.
 *
 * Teacher scope: a batch with teachers assigned (Batch.teachers) can only be handled by those teachers (and admins).
 * A batch without assigned teachers is open to every teacher (keeps existing setups working).
 */
const router = require('express').Router();
const crypto = require('crypto');
const mongoose = require('mongoose');
const M = require('../models');
const { authorize } = require('../middleware/auth');
const { ApiError, asyncHandler, escapeRegex, parsePaging, pagedMeta } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const { normalizePhone, isValidPhone } = require('../utils/phone');
const { protectAadhaar, maskAadhaar, decrypt } = require('../utils/secure');
const { signQuery, validSignature } = require('../utils/fileAccess');
const { liveStudentStages } = require('../utils/fees');
const { sendReceipt } = require('../services/receipt');
const push = require('../services/push');
const autoNotify = require('../services/autoNotify');

const ADMIN = authorize('admin');
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const oid = (v) => mongoose.isValidObjectId(v);
/** Today's date in India as YYYY-MM-DD */
const istDay = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/* ---------- teacher batch scope ---------- */
const openToTeacher = (user) => ({ $or: [{ teachers: { $exists: false } }, { teachers: { $size: 0 } }, { teachers: user._id }] });
/** null = every batch (admin); otherwise the batch ids this teacher may work with */
const batchScope = async (user) => (user.role === 'admin' ? null : (await M.Batch.find(openToTeacher(user)).select('_id')).map((b) => b._id));
const loadBatch = async (user, id) => {
  if (!oid(id)) throw new ApiError(400, 'Choose a batch');
  const b = await M.Batch.findById(id);
  if (!b) throw new ApiError(404, 'Batch not found');
  if (user.role !== 'admin' && b.teachers?.length && !b.teachers.some((t) => String(t) === String(user._id))) {
    throw new ApiError(403, 'This batch is assigned to other teachers');
  }
  return b;
};

/* ======================================================================
 * ATTENDANCE
 * ==================================================================== */
const STATUSES = M.ATTENDANCE_STATUSES;
/** Teachers mark / change today's sheet; admins can correct any past day. Nobody marks the future. */
const canEdit = (user, date) => date <= istDay() && (user.role === 'admin' || date === istDay());

router.get(
  '/attendance/sheet',
  asyncHandler(async (req, res) => {
    const date = DAY_RE.test(String(req.query.date || '')) ? req.query.date : istDay();
    const b = await loadBatch(req.user, req.query.batch);
    const [students, sheet] = await Promise.all([
      M.User.find({ role: 'student', batch: b._id, status: 'active' }).select('name rollNo avatar phone').sort('name'),
      M.Attendance.findOne({ batch: b._id, date }).populate('markedBy updatedBy', 'name').populate('corrections.by', 'name'),
    ]);
    const marked = new Map((sheet?.records || []).map((r) => [String(r.student), r]));
    // students marked earlier who have since left the batch stay on that day's sheet
    const missing = [...marked.keys()].filter((id) => !students.some((s) => String(s._id) === id));
    const extra = missing.length ? await M.User.find({ _id: { $in: missing } }).select('name rollNo avatar phone') : [];
    const rows = [...students, ...extra].map((s) => ({
      _id: s._id, name: s.name, rollNo: s.rollNo, avatar: s.avatar, phone: s.phone,
      status: marked.get(String(s._id))?.status || null, note: marked.get(String(s._id))?.note || '',
    }));
    res.json({
      success: true,
      data: {
        batch: { _id: b._id, name: b.name }, date, today: istDay(), exists: !!sheet, canEdit: canEdit(req.user, date),
        markedBy: sheet?.markedBy, updatedBy: sheet?.updatedBy, updatedAt: sheet?.updatedAt, rows,
        corrections: sheet?.corrections || [],
      },
    });
  })
);

router.put(
  '/attendance/sheet',
  asyncHandler(async (req, res) => {
    const { date, records, reason } = req.body;
    if (!DAY_RE.test(String(date || ''))) throw new ApiError(400, 'date must be YYYY-MM-DD');
    if (date > istDay()) throw new ApiError(400, 'Attendance cannot be marked for a future date');
    if (!canEdit(req.user, date)) throw new ApiError(403, "Teachers can mark only today's attendance. Ask an admin to correct an earlier day.");
    const b = await loadBatch(req.user, req.body.batch);
    if (!Array.isArray(records) || !records.length) throw new ApiError(400, 'Mark at least one student');

    const sheet = await M.Attendance.findOne({ batch: b._id, date });
    const allowed = new Set((await M.User.find({ role: 'student', batch: b._id }).distinct('_id')).map(String));
    (sheet?.records || []).forEach((r) => allowed.add(String(r.student)));
    const clean = [];
    const seen = new Set();
    for (const r of records) {
      const id = String(r.student || '');
      if (!allowed.has(id)) throw new ApiError(400, 'A student in the list does not belong to this batch');
      if (!STATUSES.includes(r.status)) throw new ApiError(400, 'Status must be present, absent or leave');
      if (seen.has(id)) continue;
      seen.add(id);
      clean.push({ student: id, status: r.status, note: String(r.note || '').slice(0, 200) });
    }

    if (!sheet) {
      const created = await M.Attendance.create({ batch: b._id, date, records: clean, markedBy: req.user._id, updatedBy: req.user._id }).catch((e) => {
        if (e.code === 11000) throw new ApiError(409, 'Someone saved this attendance a moment ago. Reload and try again.');
        throw e;
      });
      audit(req, 'create', 'Attendance', created, `Attendance ${b.name} ${date}: ${clean.filter((r) => r.status === 'present').length}/${clean.length} present`);
      return res.status(201).json({ success: true, message: 'Attendance saved', data: created });
    }
    // log every changed status (who, when, from -> to, why)
    const before = new Map(sheet.records.map((r) => [String(r.student), r.status]));
    const corrections = clean
      .filter((r) => before.has(r.student) && before.get(r.student) !== r.status)
      .map((r) => ({ by: req.user._id, student: r.student, from: before.get(r.student), to: r.status, reason: String(reason || '').slice(0, 300) }));
    const merged = new Map(sheet.records.map((r) => [String(r.student), r]));
    clean.forEach((r) => merged.set(r.student, r));
    sheet.records = [...merged.values()];
    sheet.updatedBy = req.user._id;
    sheet.corrections.push(...corrections);
    await sheet.save();
    if (corrections.length) audit(req, 'update', 'Attendance', sheet, `Attendance ${b.name} ${date}: ${corrections.length} correction(s)${reason ? ` - ${reason}` : ''}`);
    res.json({ success: true, message: corrections.length ? `Saved (${corrections.length} change(s) logged)` : 'Attendance saved', data: sheet });
  })
);

/** Per-student totals for a batch and date range, plus a per-day series */
router.get(
  '/attendance/report',
  asyncHandler(async (req, res) => {
    const b = await loadBatch(req.user, req.query.batch);
    const to = DAY_RE.test(String(req.query.to || '')) ? req.query.to : istDay();
    const from = DAY_RE.test(String(req.query.from || '')) ? req.query.from : `${to.slice(0, 7)}-01`;
    const match = { batch: b._id, date: { $gte: from, $lte: to } };
    const [byStudent, byDay, students] = await Promise.all([
      M.Attendance.aggregate([
        { $match: match },
        { $unwind: '$records' },
        { $group: { _id: '$records.student', present: { $sum: { $cond: [{ $eq: ['$records.status', 'present'] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ['$records.status', 'absent'] }, 1, 0] } }, leave: { $sum: { $cond: [{ $eq: ['$records.status', 'leave'] }, 1, 0] } } } },
      ]),
      M.Attendance.aggregate([
        { $match: match },
        { $unwind: '$records' },
        { $group: { _id: '$date', present: { $sum: { $cond: [{ $eq: ['$records.status', 'present'] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ['$records.status', 'absent'] }, 1, 0] } }, leave: { $sum: { $cond: [{ $eq: ['$records.status', 'leave'] }, 1, 0] } } } },
        { $sort: { _id: 1 } },
      ]),
      M.User.find({ role: 'student', batch: b._id }).select('name rollNo status').sort('name'),
    ]);
    const stats = new Map(byStudent.map((s) => [String(s._id), s]));
    const ids = new Set(students.map((s) => String(s._id)));
    const others = byStudent.filter((s) => !ids.has(String(s._id))).map((s) => s._id);
    const extra = others.length ? await M.User.find({ _id: { $in: others } }).select('name rollNo status') : [];
    const pct = (a, b2) => (b2 ? Math.round((a / b2) * 1000) / 10 : null);
    const rows = [...students, ...extra].map((s) => {
      const x = stats.get(String(s._id)) || { present: 0, absent: 0, leave: 0 };
      const days = x.present + x.absent + x.leave;
      return { _id: s._id, name: s.name, rollNo: s.rollNo, status: s.status, present: x.present, absent: x.absent, leave: x.leave, days, percentage: pct(x.present, days), percentageExLeave: pct(x.present, x.present + x.absent) };
    });
    const totals = rows.reduce((a, r) => ({ present: a.present + r.present, absent: a.absent + r.absent, leave: a.leave + r.leave }), { present: 0, absent: 0, leave: 0 });
    res.json({
      success: true,
      data: { batch: { _id: b._id, name: b.name }, from, to, daysMarked: byDay.length, rows, days: byDay.map((d) => ({ date: d._id, present: d.present, absent: d.absent, leave: d.leave })), totals: { ...totals, percentage: pct(totals.present, totals.present + totals.absent + totals.leave) } },
    });
  })
);

/** Today at a glance: one row per active batch the user may handle */
router.get(
  '/attendance/today',
  asyncHandler(async (req, res) => {
    const date = istDay();
    const scope = await batchScope(req.user);
    const batches = await M.Batch.find({ status: { $ne: 'completed' }, ...(scope ? { _id: { $in: scope } } : {}) }).select('name').sort('name');
    const [sheets, counts] = await Promise.all([
      M.Attendance.find({ date, batch: { $in: batches.map((b) => b._id) } }).populate('markedBy', 'name'),
      M.User.aggregate([{ $match: { role: 'student', status: 'active', batch: { $in: batches.map((b) => b._id) } } }, { $group: { _id: '$batch', n: { $sum: 1 } } }]),
    ]);
    const n = new Map(counts.map((c) => [String(c._id), c.n]));
    const rows = batches.map((b) => {
      const s = sheets.find((x) => String(x.batch) === String(b._id));
      const c = (st) => (s ? s.records.filter((r) => r.status === st).length : 0);
      return { batch: { _id: b._id, name: b.name }, students: n.get(String(b._id)) || 0, marked: !!s, present: c('present'), absent: c('absent'), leave: c('leave'), markedBy: s?.markedBy?.name, updatedAt: s?.updatedAt };
    });
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    res.json({ success: true, data: { date, rows, totals: { batches: rows.length, marked: rows.filter((r) => r.marked).length, students: sum('students'), present: sum('present'), absent: sum('absent'), leave: sum('leave') } } });
  })
);

/** One student's attendance (staff view, e.g. student detail page) */
router.get(
  '/attendance/student/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Student not found');
    const student = await M.User.findOne({ _id: req.params.id, role: 'student' }).select('name batch');
    if (!student) throw new ApiError(404, 'Student not found');
    const rows = await M.Attendance.aggregate([
      { $match: { 'records.student': student._id } },
      { $unwind: '$records' },
      { $match: { 'records.student': student._id } },
      { $sort: { date: -1 } },
      { $limit: 400 },
      { $project: { _id: 0, date: 1, batch: 1, status: '$records.status', note: '$records.note' } },
    ]);
    const present = rows.filter((r) => r.status === 'present').length;
    res.json({ success: true, data: { rows, summary: { days: rows.length, present, absent: rows.filter((r) => r.status === 'absent').length, leave: rows.filter((r) => r.status === 'leave').length, percentage: rows.length ? Math.round((present / rows.length) * 1000) / 10 : null } } });
  })
);

/* ======================================================================
 * ASSIGNMENTS
 * ==================================================================== */
const ASSIGNMENT_POP = [{ path: 'batch', select: 'name' }, { path: 'subject', select: 'name' }, { path: 'createdBy', select: 'name' }, { path: 'students', select: 'name rollNo' }];

const cleanAssignment = (body) => {
  const d = {};
  ['title', 'description', 'status'].forEach((k) => body[k] !== undefined && (d[k] = typeof body[k] === 'string' ? body[k].trim() : body[k]));
  if (body.dueAt !== undefined) {
    const due = new Date(body.dueAt);
    if (Number.isNaN(due.getTime())) throw new ApiError(400, 'Set a valid deadline');
    d.dueAt = due;
  }
  if (body.maxMarks !== undefined) d.maxMarks = Math.max(0, Number(body.maxMarks) || 0);
  if (body.allowLate !== undefined) d.allowLate = !!body.allowLate;
  if (body.subject !== undefined) d.subject = oid(body.subject) ? body.subject : undefined;
  if (body.students !== undefined) d.students = (Array.isArray(body.students) ? body.students : []).filter(oid);
  if (body.attachments !== undefined) {
    d.attachments = (Array.isArray(body.attachments) ? body.attachments : [])
      .filter((f) => f && typeof f.url === 'string' && /^\/uploads\/[\w.-]+$/.test(f.url))
      .slice(0, 10)
      .map((f) => ({ url: f.url, name: String(f.name || '').slice(0, 200), size: Number(f.size) || undefined, mime: f.mime }));
  }
  if (d.status && !['draft', 'published', 'closed'].includes(d.status)) throw new ApiError(400, 'Invalid status');
  return d;
};

const loadAssignment = async (user, id) => {
  if (!oid(id)) throw new ApiError(404, 'Assignment not found');
  const a = await M.Assignment.findById(id);
  if (!a) throw new ApiError(404, 'Assignment not found');
  await loadBatch(user, a.batch); // teacher scope check
  return a;
};

/** Students an assignment is meant for */
const targetStudents = (a) =>
  M.User.find({ role: 'student', ...(a.students?.length ? { _id: { $in: a.students } } : { batch: a.batch, status: 'active' }) }).select('name rollNo avatar phone').sort('name');

router.get(
  '/assignments',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = {};
    const scope = await batchScope(req.user);
    if (scope) filter.batch = { $in: scope };
    if (oid(req.query.batch)) filter.batch = scope && !scope.some((s) => String(s) === req.query.batch) ? null : req.query.batch;
    if (['draft', 'published', 'closed'].includes(req.query.status)) filter.status = req.query.status;
    if (typeof req.query.q === 'string' && req.query.q.trim()) filter.title = new RegExp(escapeRegex(req.query.q.trim()), 'i');
    const [rows, total] = await Promise.all([M.Assignment.find(filter).populate(ASSIGNMENT_POP).sort('-dueAt').skip(skip).limit(limit), M.Assignment.countDocuments(filter)]);
    const ids = rows.map((r) => r._id);
    const [subs, batchCounts] = await Promise.all([
      M.AssignmentSubmission.aggregate([
        { $match: { assignment: { $in: ids } } },
        { $group: { _id: '$assignment', submitted: { $sum: 1 }, evaluated: { $sum: { $cond: [{ $eq: ['$status', 'evaluated'] }, 1, 0] } }, late: { $sum: { $cond: ['$late', 1, 0] } } } },
      ]),
      M.User.aggregate([{ $match: { role: 'student', status: 'active', batch: { $in: rows.map((r) => r.batch?._id).filter(Boolean) } } }, { $group: { _id: '$batch', n: { $sum: 1 } } }]),
    ]);
    const s = new Map(subs.map((x) => [String(x._id), x]));
    const n = new Map(batchCounts.map((x) => [String(x._id), x.n]));
    const data = rows.map((r) => {
      const st = s.get(String(r._id)) || { submitted: 0, evaluated: 0, late: 0 };
      const targets = r.students?.length || n.get(String(r.batch?._id)) || 0;
      return { ...r.toObject(), stats: { targets, submitted: st.submitted, evaluated: st.evaluated, pending: st.submitted - st.evaluated, late: st.late, missing: Math.max(targets - st.submitted, 0) } };
    });
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/assignments/:id',
  asyncHandler(async (req, res) => {
    const a = await loadAssignment(req.user, req.params.id);
    res.json({ success: true, data: await a.populate(ASSIGNMENT_POP) });
  })
);

router.post(
  '/assignments',
  asyncHandler(async (req, res) => {
    const b = await loadBatch(req.user, req.body.batch);
    const d = cleanAssignment(req.body);
    if (!d.title) throw new ApiError(400, 'Title is required');
    if (!d.dueAt) throw new ApiError(400, 'Set a deadline');
    if (d.students?.length) {
      const inBatch = await M.User.countDocuments({ _id: { $in: d.students }, role: 'student', batch: b._id });
      if (inBatch !== d.students.length) throw new ApiError(400, 'Selected students must belong to the chosen batch');
    }
    const a = await M.Assignment.create({ ...d, batch: b._id, createdBy: req.user._id, publishedAt: (d.status || 'published') === 'published' ? new Date() : undefined });
    audit(req, 'create', 'Assignment', a, `Assignment "${a.title}" for ${b.name}`);
    autoNotify.assignment(a, req);
    res.status(201).json({ success: true, message: 'Assignment created', data: await a.populate(ASSIGNMENT_POP) });
  })
);

router.put(
  '/assignments/:id',
  asyncHandler(async (req, res) => {
    const a = await loadAssignment(req.user, req.params.id);
    const d = cleanAssignment(req.body);
    if (req.body.batch && String(req.body.batch) !== String(a.batch)) {
      if (await M.AssignmentSubmission.exists({ assignment: a._id })) throw new ApiError(409, 'Students have already submitted; the batch cannot be changed');
      d.batch = (await loadBatch(req.user, req.body.batch))._id;
    }
    if (d.students?.length) {
      const inBatch = await M.User.countDocuments({ _id: { $in: d.students }, role: 'student', batch: d.batch || a.batch });
      if (inBatch !== d.students.length) throw new ApiError(400, 'Selected students must belong to the chosen batch');
    }
    const wasPublished = a.status === 'published';
    a.set(d);
    if (!wasPublished && a.status === 'published') a.publishedAt = new Date();
    await a.save();
    audit(req, 'update', 'Assignment', a, `Assignment "${a.title}"`);
    if (!wasPublished && a.status === 'published') autoNotify.assignment(a, req);
    res.json({ success: true, message: 'Updated successfully', data: await a.populate(ASSIGNMENT_POP) });
  })
);

router.delete(
  '/assignments/:id',
  asyncHandler(async (req, res) => {
    const a = await loadAssignment(req.user, req.params.id);
    if (req.user.role !== 'admin' && String(a.createdBy) !== String(req.user._id)) throw new ApiError(403, 'Only the creator or an admin can delete this assignment');
    if (await M.AssignmentSubmission.exists({ assignment: a._id })) throw new ApiError(409, 'Students have already submitted. Close the assignment instead of deleting it.');
    await a.deleteOne();
    audit(req, 'delete', 'Assignment', a);
    res.json({ success: true, message: 'Deleted successfully' });
  })
);

/** Everyone the assignment is for, with their submission (or "not submitted") */
router.get(
  '/assignments/:id/submissions',
  asyncHandler(async (req, res) => {
    const a = await loadAssignment(req.user, req.params.id);
    const [students, subs] = await Promise.all([targetStudents(a), M.AssignmentSubmission.find({ assignment: a._id }).populate('evaluatedBy', 'name')]);
    const by = new Map(subs.map((s) => [String(s.student), s]));
    const extraIds = subs.map((s) => s.student).filter((id) => !students.some((st) => String(st._id) === String(id)));
    const extra = extraIds.length ? await M.User.find({ _id: { $in: extraIds } }).select('name rollNo avatar phone') : [];
    const rows = [...students, ...extra].map((st) => {
      const s = by.get(String(st._id));
      return { student: st, submission: s || null, state: !s ? (a.dueAt < new Date() ? 'missing' : 'not_submitted') : s.status === 'evaluated' ? 'evaluated' : s.status === 'returned' ? 'returned' : s.late ? 'late' : 'submitted' };
    });
    res.json({ success: true, data: { assignment: await a.populate(ASSIGNMENT_POP), rows } });
  })
);

/** Marks + feedback ("returned" = sent back to the student to redo) */
router.put(
  '/assignment-submissions/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Submission not found');
    const s = await M.AssignmentSubmission.findById(req.params.id);
    if (!s) throw new ApiError(404, 'Submission not found');
    const a = await loadAssignment(req.user, s.assignment);
    const status = req.body.status === 'returned' ? 'returned' : 'evaluated';
    if (status === 'evaluated') {
      const marks = Number(req.body.marks);
      if (req.body.marks === '' || req.body.marks === undefined || Number.isNaN(marks) || marks < 0 || marks > a.maxMarks) throw new ApiError(400, `Marks must be between 0 and ${a.maxMarks}`);
      s.marks = marks;
    }
    s.feedback = String(req.body.feedback || '').slice(0, 2000);
    s.status = status;
    s.evaluatedBy = req.user._id;
    s.evaluatedAt = new Date();
    await s.save();
    audit(req, 'update', 'AssignmentSubmission', s, `Evaluated "${a.title}"`);
    res.json({ success: true, message: status === 'evaluated' ? 'Marks saved' : 'Returned to the student', data: s });
  })
);

/** Report: one row per assignment (completion, average marks) and one row per student (done / late / missing / average) */
router.get(
  '/assignments-report',
  asyncHandler(async (req, res) => {
    const b = await loadBatch(req.user, req.query.batch);
    const assignments = await M.Assignment.find({ batch: b._id, status: { $ne: 'draft' } }).sort('dueAt').select('title dueAt maxMarks students');
    const [subs, students] = await Promise.all([
      M.AssignmentSubmission.find({ assignment: { $in: assignments.map((x) => x._id) } }).select('assignment student status marks late'),
      M.User.find({ role: 'student', batch: b._id, status: 'active' }).select('name rollNo').sort('name'),
    ]);
    const forA = (a) => subs.filter((s) => String(s.assignment) === String(a._id));
    const isTarget = (a, st) => !a.students?.length || a.students.some((x) => String(x) === String(st._id));
    const avg = (arr) => (arr.length ? Math.round((arr.reduce((x, y) => x + y, 0) / arr.length) * 10) / 10 : null);
    const byAssignment = assignments.map((a) => {
      const ss = forA(a);
      const targets = a.students?.length || students.length;
      const marked = ss.filter((s) => s.status === 'evaluated' && a.maxMarks);
      return { _id: a._id, title: a.title, dueAt: a.dueAt, maxMarks: a.maxMarks, targets, submitted: ss.length, late: ss.filter((s) => s.late).length, evaluated: marked.length, missing: Math.max(targets - ss.length, 0), averagePercent: avg(marked.map((s) => (s.marks / a.maxMarks) * 100)) };
    });
    const now = new Date();
    const byStudent = students.map((st) => {
      const mine = assignments.filter((a) => isTarget(a, st));
      const ss = subs.filter((s) => String(s.student) === String(st._id));
      const due = mine.filter((a) => a.dueAt <= now);
      const marked = ss.filter((s) => s.status === 'evaluated').map((s) => {
        const a = assignments.find((x) => String(x._id) === String(s.assignment));
        return a?.maxMarks ? (s.marks / a.maxMarks) * 100 : null;
      }).filter((x) => x !== null);
      return { _id: st._id, name: st.name, rollNo: st.rollNo, assigned: mine.length, submitted: ss.length, late: ss.filter((s) => s.late).length, missing: due.filter((a) => !ss.some((s) => String(s.assignment) === String(a._id))).length, averagePercent: avg(marked) };
    });
    res.json({ success: true, data: { batch: { _id: b._id, name: b.name }, byAssignment, byStudent } });
  })
);

/* ======================================================================
 * ADMISSION ENQUIRIES (admin only)
 * ==================================================================== */
const ENQ_FIELDS = ['firstName', 'middleName', 'lastName', 'fullName', 'gender', 'birthDate', 'mobile', 'whatsapp', 'email', 'city', 'permanentAddress', 'currentAddress', 'education', 'examTarget', 'previousCoaching', 'guardianOccupation', 'guardianMobile', 'source', 'batch', 'status', 'nextFollowUpAt', 'assignedTo', 'remarks'];
const enqOut = (e) => {
  const o = e.toObject ? e.toObject() : { ...e };
  delete o.aadhaarEnc;
  o.aadhaar = maskAadhaar(o.aadhaarLast4);
  return o;
};
const cleanEnquiry = (body) => {
  const d = {};
  ENQ_FIELDS.forEach((k) => {
    if (body[k] === undefined) return;
    d[k] = body[k] === '' ? undefined : body[k];
  });
  ['mobile', 'whatsapp', 'guardianMobile'].forEach((k) => {
    if (d[k]) {
      d[k] = normalizePhone(d[k]);
      if (!isValidPhone(d[k])) throw new ApiError(400, 'Mobile numbers must have 10 digits');
    }
  });
  if (d.status && !M.ENQUIRY_STATUSES.includes(d.status)) throw new ApiError(400, 'Invalid status');
  if (d.status === 'converted') delete d.status; // only the convert action sets this
  if (!d.fullName && (d.firstName || d.lastName)) d.fullName = [d.firstName, d.middleName, d.lastName].filter(Boolean).join(' ');
  if (body.aadhaar !== undefined) {
    const a = protectAadhaar(body.aadhaar);
    if (body.aadhaar && !a.enc) throw new ApiError(400, 'Aadhaar number must have 12 digits');
    d.aadhaarLast4 = a.last4;
    d.aadhaarEnc = a.enc;
  }
  return d;
};

router.get(
  '/enquiries',
  ADMIN,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = {};
    ['status', 'source'].forEach((k) => typeof req.query[k] === 'string' && req.query[k] && (filter[k] = req.query[k]));
    if (oid(req.query.batch)) filter.batch = req.query.batch;
    if (req.query.due === '1') {
      filter.nextFollowUpAt = { $lte: new Date(`${istDay()}T23:59:59+05:30`) };
      filter.status = { $nin: ['converted', 'closed', 'not_interested'] };
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
      filter.$or = [{ fullName: rx }, { mobile: rx }, { whatsapp: rx }, { email: rx }, { city: rx }];
    }
    const sortKey = req.query.sort === 'followup' ? 'nextFollowUpAt' : '-createdAt';
    const [rows, total, byStatus, due] = await Promise.all([
      M.Enquiry.find(filter).populate('batch', 'name').populate('student', 'name rollNo').sort(sortKey).skip(skip).limit(limit),
      M.Enquiry.countDocuments(filter),
      M.Enquiry.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      M.Enquiry.countDocuments({ nextFollowUpAt: { $lte: new Date(`${istDay()}T23:59:59+05:30`) }, status: { $nin: ['converted', 'closed', 'not_interested'] } }),
    ]);
    const summary = Object.fromEntries(M.ENQUIRY_STATUSES.map((s) => [s, byStatus.find((x) => x._id === s)?.n || 0]));
    summary.total = byStatus.reduce((a, x) => a + x.n, 0);
    summary.dueFollowUps = due;
    res.json({ success: true, data: rows.map(enqOut), meta: pagedMeta(page, limit, total), summary });
  })
);

router.get(
  '/enquiries/:id',
  ADMIN,
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Enquiry not found');
    const e = await M.Enquiry.findById(req.params.id).populate('batch', 'name totalFee').populate('student', 'name rollNo phone').populate('followUps.by convertedBy assignedTo', 'name');
    if (!e) throw new ApiError(404, 'Enquiry not found');
    res.json({ success: true, data: enqOut(e) });
  })
);

router.post(
  '/enquiries',
  ADMIN,
  asyncHandler(async (req, res) => {
    const d = cleanEnquiry(req.body);
    if (!d.fullName) throw new ApiError(400, 'Name is required');
    if (!d.mobile && !d.whatsapp && !d.email) throw new ApiError(400, 'Enter a mobile number or e-mail');
    const e = await M.Enquiry.create({ ...d, status: d.status || 'new', followUps: [{ note: 'Enquiry created', status: d.status || 'new', by: req.user._id }] });
    audit(req, 'create', 'Enquiry', e, `Enquiry ${e.fullName}`);
    res.status(201).json({ success: true, message: 'Enquiry saved', data: enqOut(e) });
  })
);

router.put(
  '/enquiries/:id',
  ADMIN,
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Enquiry not found');
    const e = await M.Enquiry.findById(req.params.id);
    if (!e) throw new ApiError(404, 'Enquiry not found');
    const d = cleanEnquiry(req.body);
    if (e.status === 'converted' && d.status) delete d.status; // a converted enquiry stays converted
    const statusChanged = d.status && d.status !== e.status;
    e.set(d);
    if (statusChanged) e.followUps.push({ note: 'Status changed', status: d.status, by: req.user._id });
    await e.save();
    audit(req, 'update', 'Enquiry', e, `Enquiry ${e.fullName}`);
    res.json({ success: true, message: 'Updated successfully', data: enqOut(e) });
  })
);

router.post(
  '/enquiries/:id/follow-ups',
  ADMIN,
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Enquiry not found');
    const note = String(req.body.note || '').trim();
    if (!note) throw new ApiError(400, 'Write what was discussed');
    const status = M.ENQUIRY_STATUSES.includes(req.body.status) && req.body.status !== 'converted' ? req.body.status : undefined;
    const next = req.body.nextFollowUpAt ? new Date(req.body.nextFollowUpAt) : null;
    if (next && Number.isNaN(next.getTime())) throw new ApiError(400, 'Invalid follow-up date');
    const e = await M.Enquiry.findById(req.params.id);
    if (!e) throw new ApiError(404, 'Enquiry not found');
    e.followUps.push({ note, status: status || e.status, by: req.user._id, nextFollowUpAt: next || undefined });
    if (status && e.status !== 'converted') e.status = status;
    e.nextFollowUpAt = next || undefined;
    await e.save();
    const full = await M.Enquiry.findById(e._id).populate('batch', 'name totalFee').populate('student', 'name rollNo phone').populate('followUps.by convertedBy assignedTo', 'name');
    res.status(201).json({ success: true, message: 'Follow-up added', data: enqOut(full) });
  })
);

/** Full Aadhaar number, on purpose only (each view is written to the audit log) */
router.get(
  '/enquiries/:id/aadhaar',
  ADMIN,
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Enquiry not found');
    const e = await M.Enquiry.findById(req.params.id).select('+aadhaarEnc fullName');
    if (!e) throw new ApiError(404, 'Enquiry not found');
    if (!e.aadhaarEnc) throw new ApiError(404, 'No Aadhaar number stored');
    const value = decrypt(e.aadhaarEnc);
    // stored but unreadable = the encryption key changed (see scripts/rekey-aadhaar.js)
    if (!value) throw new ApiError(500, 'The stored Aadhaar number cannot be decrypted: DATA_ENCRYPTION_KEY was changed. Run scripts/rekey-aadhaar.js.');
    audit(req, 'view', 'Enquiry', e, `Viewed Aadhaar of ${e.fullName}`);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: { aadhaar: value.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3') } });
  })
);

const GENDER = { male: 'male', female: 'female', 'પુરુષ': 'male', 'સ્ત્રી': 'female', 'पुरुष': 'male', 'स्त्री': 'female', 'महिला': 'female', m: 'male', f: 'female' };
const makePassword = () => `Rb@${crypto.randomInt(100000, 999999)}`;

/** Converts an enquiry into a student account (never twice; never a second account for the same phone / e-mail) */
router.post(
  '/enquiries/:id/convert',
  ADMIN,
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Enquiry not found');
    const e = await M.Enquiry.findById(req.params.id);
    if (!e) throw new ApiError(404, 'Enquiry not found');
    if (e.status === 'converted' || e.student) throw new ApiError(409, 'This enquiry was already converted');
    const phone = normalizePhone(req.body.phone || e.mobile || e.whatsapp || '');
    if (!phone || !isValidPhone(phone)) throw new ApiError(400, 'The enquiry needs a valid 10-digit mobile number');
    const email = String(req.body.email ?? e.email ?? '').trim().toLowerCase() || undefined;
    const batch = await M.Batch.findById(req.body.batch || e.batch);
    if (!batch) throw new ApiError(400, 'Choose the batch for this student');
    const existing = await M.User.findOne({ $or: [{ phone }, ...(email ? [{ email }] : [])] }).select('name rollNo role');
    if (existing) throw new ApiError(409, `An account with this phone or e-mail already exists (${existing.name}${existing.rollNo ? `, ${existing.rollNo}` : ''})`);
    const password = String(req.body.password || '').trim() || makePassword();
    if (password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');
    const years = Math.min(Math.max(Number(req.body.years) || 3, 1), 10);

    const claimed = await M.Enquiry.findOneAndUpdate(
      { _id: e._id, status: { $ne: 'converted' }, student: { $exists: false } },
      { $set: { status: 'converted', convertedAt: new Date(), convertedBy: req.user._id } }
    );
    if (!claimed) throw new ApiError(409, 'This enquiry was already converted');

    let student;
    try {
      const start = new Date();
      const end = new Date(start);
      end.setFullYear(end.getFullYear() + years);
      student = await M.User.create({
        name: e.fullName, phone, email, password, role: 'student', batch: batch._id,
        gender: GENDER[String(e.gender || '').trim().toLowerCase()] || GENDER[String(e.gender || '').trim()] || '',
        dob: e.birthDate, address: e.currentAddress || e.permanentAddress, city: e.city, education: e.education,
        guardianPhone: e.guardianMobile, parentJob: e.guardianOccupation, subscriptionStart: start, subscriptionEnd: end,
      });
      // a fee plan without any payment: money is only added once it is received and verified
      if (req.body.createFee !== false && batch.totalFee > 0) await M.Fee.create({ student: student._id, batch: batch._id, totalAmount: batch.totalFee });
    } catch (err) {
      if (student) {
        await M.Fee.deleteMany({ student: student._id });
        await M.User.deleteOne({ _id: student._id });
      }
      await M.Enquiry.updateOne({ _id: e._id }, { $set: { status: e.status }, $unset: { convertedAt: 1, convertedBy: 1 } });
      if (err.code === 11000) throw new ApiError(409, 'An account with this phone or e-mail already exists');
      throw err;
    }
    await M.Enquiry.updateOne({ _id: e._id }, { $set: { student: student._id, batch: batch._id }, $push: { followUps: { note: `Converted to student account (${student.rollNo || phone})`, status: 'converted', by: req.user._id, at: new Date() } } });
    audit(req, 'create', 'Student', student, `Converted enquiry ${e.fullName} to a student`);
    res.status(201).json({ success: true, message: 'Student account created', credentials: { loginId: phone, password, rollNo: student.rollNo, name: student.name, subscriptionEnd: student.subscriptionEnd }, data: { studentId: student._id } });
  })
);

/** Enquiries are archived, never destroyed */
router.delete(
  '/enquiries/:id',
  ADMIN,
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(404, 'Enquiry not found');
    const e = await M.Enquiry.findById(req.params.id).select('+aadhaarEnc');
    if (!e) throw new ApiError(404, 'Enquiry not found');
    await M.ArchivedRecord.create({ collectionName: 'enquiries', originalId: e._id, reason: 'Deleted from the admin panel', doc: e.toObject(), archivedBy: req.user._id });
    await e.deleteOne();
    audit(req, 'delete', 'Enquiry', e, `Archived enquiry ${e.fullName}`);
    res.json({ success: true, message: 'Enquiry archived' });
  })
);

/* ======================================================================
 * FEE RECEIPTS (admin) - one per recorded (verified) payment
 * ==================================================================== */
const receiptLink = (feeId, paymentId) => `/api/receipt-pdf/${feeId}/${paymentId}?${signQuery(`receipt-${feeId}-${paymentId}`)}`;

router.get(
  '/receipts',
  ADMIN,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const pm = {};
    const fromD = DAY_RE.test(String(req.query.from || '')) ? new Date(`${req.query.from}T00:00:00+05:30`) : null;
    const toD = DAY_RE.test(String(req.query.to || '')) ? new Date(`${req.query.to}T23:59:59.999+05:30`) : null;
    if (fromD || toD) pm['payments.date'] = { ...(fromD ? { $gte: fromD } : {}), ...(toD ? { $lte: toD } : {}) };
    if (['cash', 'upi', 'bank', 'cheque', 'online'].includes(req.query.mode)) pm['payments.mode'] = req.query.mode;
    const base = [{ $match: oid(req.query.batch) ? { batch: new mongoose.Types.ObjectId(req.query.batch) } : {} }, ...liveStudentStages, { $unwind: '$payments' }, { $match: pm }];
    const look = [
      { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'st', pipeline: [{ $project: { name: 1, rollNo: 1, phone: 1 } }] } },
      { $lookup: { from: 'batches', localField: 'batch', foreignField: '_id', as: 'bt', pipeline: [{ $project: { name: 1 } }] } },
      { $set: { student: { $arrayElemAt: ['$st', 0] }, batch: { $arrayElemAt: ['$bt', 0] } } },
    ];
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? new RegExp(escapeRegex(req.query.q.trim()), 'i') : null;
    const search = q ? [{ $match: { $or: [{ 'student.name': q }, { 'student.rollNo': q }, { 'student.phone': q }, { 'payments.receiptNo': q }, { 'payments.reference': q }] } }] : [];
    const [out] = await M.Fee.aggregate([
      ...base, ...look, ...search,
      {
        $facet: {
          rows: [{ $sort: { 'payments.date': -1, 'payments._id': -1 } }, { $skip: skip }, { $limit: limit }, { $project: { _id: 0, fee: '$_id', payment: '$payments', student: 1, batch: 1, status: 1, dueAmount: 1 } }],
          total: [{ $count: 'n' }],
          sum: [{ $group: { _id: null, amount: { $sum: '$payments.amount' } } }],
        },
      },
    ]);
    const total = out.total[0]?.n || 0;
    const data = out.rows.map((r) => ({ ...r, receiptUrl: receiptLink(r.fee, r.payment._id) }));
    res.json({ success: true, data, meta: pagedMeta(page, limit, total), summary: { count: total, amount: out.sum[0]?.amount || 0 } });
  })
);

/** Public route handler (mounted before login in index.js): a signed link opens the PDF, nothing else does */
const receiptPdf = asyncHandler(async (req, res) => {
  const { fee: feeId, payment: paymentId } = req.params;
  if (!oid(feeId) || !oid(paymentId) || !validSignature(`receipt-${feeId}-${paymentId}`, req.query.e, req.query.s)) {
    throw new ApiError(403, 'This receipt link is not valid or has expired. Open it again from the app or admin panel.');
  }
  const fee = await M.Fee.findById(feeId).populate('student', 'name rollNo phone email').populate('batch', 'name feeHeads');
  const payment = fee?.payments.id(paymentId);
  if (!fee || !payment) throw new ApiError(404, 'Receipt not found');
  await sendReceipt(res, fee, payment, { download: req.query.download === '1' });
});

/* ======================================================================
 * PUSH NOTIFICATIONS
 * ==================================================================== */
router.get('/push/status', asyncHandler(async (req, res) => res.json({ success: true, data: push.status() })));

router.get(
  '/push',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query);
    const filter = {};
    if (M.NOTIFICATION_TYPES.includes(req.query.type)) filter.type = req.query.type;
    if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status;
    if (req.query.auto === '1') filter.auto = true;
    if (req.query.auto === '0') filter.auto = false;
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
      filter.$or = [{ 'title.en': rx }, { 'title.gu': rx }, { 'body.en': rx }, { 'body.gu': rx }];
    }
    const [rows, total] = await Promise.all([
      M.Notification.find(filter).populate('target.batch', 'name').populate('target.students', 'name rollNo').populate('createdBy', 'name').sort('-createdAt').skip(skip).limit(limit),
      M.Notification.countDocuments(filter),
    ]);
    res.json({ success: true, data: rows, meta: pagedMeta(page, limit, total) });
  })
);

router.post(
  '/push',
  ADMIN,
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const title = { en: String(b.title?.en || '').trim(), gu: String(b.title?.gu || '').trim(), hi: String(b.title?.hi || '').trim() };
    const body = { en: String(b.body?.en || '').trim(), gu: String(b.body?.gu || '').trim(), hi: String(b.body?.hi || '').trim() };
    if (!title.en) throw new ApiError(400, 'English title is required');
    const kind = ['all', 'batch', 'students'].includes(b.target?.kind) ? b.target.kind : 'all';
    const target = { kind };
    if (kind === 'batch') {
      if (!oid(b.target.batch) || !(await M.Batch.exists({ _id: b.target.batch }))) throw new ApiError(400, 'Choose a batch');
      target.batch = b.target.batch;
    }
    if (kind === 'students') {
      target.students = (b.target.students || []).filter(oid);
      if (!target.students.length) throw new ApiError(400, 'Choose at least one student');
    }
    const type = M.NOTIFICATION_TYPES.includes(b.type) ? b.type : 'general';
    const route = ['notice', 'test', 'material', 'live', 'assignment', 'fees', 'attendance', 'notifications'].includes(b.data?.route) ? b.data.route : 'notifications';
    const doc = await push.notify({ type, title, body, target, data: { route, id: oid(b.data?.id) ? String(b.data.id) : '' }, createdBy: req.user._id });
    audit(req, 'create', 'Notification', doc, `Push "${title.en}" to ${kind}`);
    const msg = { sent: 'Notification sent', partial: 'Sent to some devices (see failures)', failed: 'Sending failed', not_configured: 'Saved to the app inbox. Push is not configured yet (Firebase).', no_devices: 'Saved to the app inbox. No registered devices for these students yet.' }[doc.status];
    res.status(201).json({ success: true, message: msg || 'Saved', data: doc });
  })
);

module.exports = { router, receiptPdf, receiptLink, istDay, batchScope };
