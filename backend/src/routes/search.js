const router = require('express').Router();
const mongoose = require('mongoose');
const M = require('../models');
const { asyncHandler, escapeRegex } = require('../utils/helpers');

const LIMIT = 5;

/**
 * Global search across the whole panel: GET /search?q=...
 * Matches names, e-mail, phone, roll no / enrollment, ids, titles, etc. Returns small groups with a link target.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q.length < 2) return res.json({ success: true, data: [] });

    const rx = new RegExp(escapeRegex(q), 'i');
    const digits = q.replace(/\D/g, '');
    const phoneRx = digits.length >= 4 ? new RegExp(escapeRegex(digits.slice(-10))) : null;
    const isId = mongoose.isValidObjectId(q) && q.length === 24;
    const or = (fields, extra = []) => ({ $or: [...fields.map((f) => ({ [f]: rx })), ...extra] });
    const idMatch = isId ? [{ _id: q }] : [];
    const lim = (query) => query.limit(LIMIT).lean();

    const personFields = ['name', 'email', 'phone', 'rollNo', 'college', 'city', 'guardianName', 'guardianPhone'];
    const phoneMatch = phoneRx ? [{ phone: phoneRx }, { guardianPhone: phoneRx }] : [];
    const isAdmin = req.user.role === 'admin';

    const [students, staff, batches, subjects, tests, materials, questions, notices, events, submissions, quarters, mentorNotes] = await Promise.all([
      lim(M.User.find({ role: 'student', ...or(personFields, [...phoneMatch, ...idMatch]) }).select('name rollNo phone email batch status').populate('batch', 'name')),
      isAdmin ? lim(M.User.find({ role: { $in: ['admin', 'teacher'] }, ...or(['name', 'email', 'phone'], [...phoneMatch, ...idMatch]) }).select('name email phone role')) : [],
      lim(M.Batch.find(or(['name', 'code', 'description'], idMatch)).select('name code status')),
      lim(M.Subject.find(or(['name.en', 'name.gu', 'name.hi'], idMatch)).select('name paper')),
      lim(M.Test.find(or(['title.en', 'title.gu', 'title.hi'], idMatch)).select('title type status')),
      lim(M.Material.find(or(['title.en', 'title.gu', 'title.hi', 'description'], idMatch)).select('title type')),
      lim(M.Question.find(or(['question.en', 'question.gu', 'question.hi', 'tags'], idMatch)).select('question difficulty')),
      lim(M.Notice.find(or(['title.en', 'title.gu', 'title.hi'], idMatch)).select('title priority')),
      lim(M.Event.find(or(['title.en', 'title.gu', 'title.hi', 'speaker', 'venue'], idMatch)).select('title startAt')),
      lim(M.Submission.find(or(['questionText', 'feedback'], idMatch)).select('questionText paper status').populate('student', 'name')),
      lim(M.Quarter.find(or(['title.en', 'title.gu', 'title.hi', 'theme', 'topics.subject', 'topics.sources'], idMatch)).select('title year quarterNo theme')),
      lim(M.MentorNote.find(or(['note'], idMatch)).select('note type student').populate('student', 'name')),
    ]);

    // Fee records are found through the student (name / roll no / phone) and shown as the student's fee
    const feeStudentIds = students.map((s) => s._id);
    // fee records are admin-only (role policy)
    const fees = feeStudentIds.length && req.user.role === 'admin'
      ? await lim(M.Fee.find({ student: { $in: feeStudentIds } }).select('student status dueAmount').populate('student', 'name rollNo'))
      : [];

    const groups = [
      ['students', students.map((s) => ({ id: s._id, title: s.name, sub: [s.rollNo, s.phone, s.email, s.batch?.name].filter(Boolean).join(' · '), badge: s.status, to: `/students/${s._id}` }))],
      ['staff', staff.map((s) => ({ id: s._id, title: s.name, sub: [s.role, s.email, s.phone].filter(Boolean).join(' · '), to: `/staff?q=${encodeURIComponent(s.name)}` }))],
      ['fees', fees.map((f) => ({ id: f._id, title: f.student?.name, sub: [f.student?.rollNo, `due ${f.dueAmount}`].filter(Boolean).join(' · '), badge: f.status, to: `/fees?q=${encodeURIComponent(f.student?.name || '')}` }))],
      ['batches', batches.map((b) => ({ id: b._id, title: b.name, sub: b.code, badge: b.status, to: `/batches?q=${encodeURIComponent(b.name)}` }))],
      ['subjects', subjects.map((s) => ({ id: s._id, title: s.name, sub: s.paper, to: `/subjects?q=${encodeURIComponent(s.name?.en || '')}` }))],
      ['tests', tests.map((t) => ({ id: t._id, title: t.title, sub: t.type, badge: t.status, to: `/tests?q=${encodeURIComponent(t.title?.en || '')}` }))],
      ['questions', questions.map((x) => ({ id: x._id, title: x.question, sub: x.difficulty, to: `/questions?q=${encodeURIComponent((x.question?.en || '').slice(0, 40))}` }))],
      ['materials', materials.map((m) => ({ id: m._id, title: m.title, sub: m.type, to: `/materials?q=${encodeURIComponent(m.title?.en || '')}` }))],
      ['submissions', submissions.map((x) => ({ id: x._id, title: x.questionText, sub: [x.paper, x.student?.name].filter(Boolean).join(' · '), badge: x.status, to: `/evaluations?q=${encodeURIComponent(x.questionText.slice(0, 40))}` }))],
      ['roadmap', quarters.map((x) => ({ id: x._id, title: x.title, sub: `Year ${x.year} · Q${x.quarterNo}${x.theme ? ` · ${x.theme}` : ''}`, to: '/roadmap' }))],
      ['mentorNotes', mentorNotes.map((x) => ({ id: x._id, title: x.note.slice(0, 80), sub: [x.type, x.student?.name].filter(Boolean).join(' · '), to: `/mentor-notes?q=${encodeURIComponent(x.note.slice(0, 40))}` }))],
      ['notices', notices.map((n) => ({ id: n._id, title: n.title, sub: n.priority, to: `/notices?q=${encodeURIComponent(n.title?.en || '')}` }))],
      ['events', events.map((e) => ({ id: e._id, title: e.title, sub: e.startAt && new Date(e.startAt).toISOString().slice(0, 10), to: `/events?q=${encodeURIComponent(e.title?.en || '')}` }))],
    ];

    res.json({ success: true, data: groups.filter(([, items]) => items.length).map(([type, items]) => ({ type, items })) });
  })
);

module.exports = router;
