const router = require('express').Router();
const M = require('../models');
const { authorize } = require('../middleware/auth');
const { ApiError, asyncHandler, escapeRegex, parsePaging, pagedMeta } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const ai = require('../services/aiTutor');
const { providers } = require('../services/ai');
const { sendAiError } = require('./aiHttp');

/** Admin side of the AI tutor: settings, pilot students, usage / cost tracking, a try-it box and question-draft generator. */
const ADMIN = authorize('admin');

router.get(
  '/settings',
  ADMIN,
  asyncHandler(async (req, res) => {
    const s = await ai.getSettings();
    // the key itself is never sent anywhere; only whether the server has one
    res.json({ success: true, data: { ...s, keyConfigured: s.provider === 'mock' || !!process.env.GEMINI_API_KEY, providers, resting: ai.coolingStatus() } });
  })
);

router.put(
  '/settings',
  ADMIN,
  asyncHandler(async (req, res) => {
    const s = await ai.saveSettings(req.body);
    audit(req, 'update', 'AiSettings', null, `AI settings: ${s.enabled ? 'ON' : 'OFF'}, mode ${s.mode}, ${s.provider}/${(s.models || []).join('>')}, ${s.dailyLimit}/day ${s.monthlyLimit}/month`);
    res.json({ success: true, message: 'Saved', data: s });
  })
);

router.get(
  '/stats',
  ADMIN,
  asyncHandler(async (req, res) => {
    const today = ai.dayStart();
    const month = ai.monthStart();
    const sum = async (since) => {
      const [r] = await M.AiUsage.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: null, requests: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } }, errors: { $sum: { $cond: ['$ok', 0, 1] } }, inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' }, cost: { $sum: '$estimatedCostUsd' }, students: { $addToSet: '$student' } } },
      ]);
      return r ? { requests: r.requests, ok: r.ok, errors: r.errors, inputTokens: r.inputTokens, outputTokens: r.outputTokens, estimatedCostUsd: r.cost, students: r.students.filter(Boolean).length } : { requests: 0, ok: 0, errors: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0, students: 0 };
    };
    const [t, m, errors, byKind, daily, top, pilot, s] = await Promise.all([
      sum(today),
      sum(month),
      M.AiUsage.aggregate([{ $match: { ok: false, createdAt: { $gte: month } } }, { $group: { _id: '$errorCode', n: { $sum: 1 } } }]),
      M.AiUsage.aggregate([{ $match: { createdAt: { $gte: month } } }, { $group: { _id: '$kind', n: { $sum: 1 } } }]),
      M.AiUsage.aggregate([
        { $match: { createdAt: { $gte: new Date(Date.now() - 14 * 86400000) } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } }, requests: { $sum: 1 }, errors: { $sum: { $cond: ['$ok', 0, 1] } }, tokens: { $sum: { $add: ['$inputTokens', '$outputTokens'] } } } },
        { $sort: { _id: 1 } },
      ]),
      M.AiUsage.aggregate([{ $match: { createdAt: { $gte: month }, student: { $ne: null } } }, { $group: { _id: '$student', requests: { $sum: 1 }, tokens: { $sum: { $add: ['$inputTokens', '$outputTokens'] } } } }, { $sort: { requests: -1 } }, { $limit: 8 }]),
      M.User.countDocuments({ role: 'student', aiEnabled: true }),
      ai.getSettings(),
    ]);
    const names = await M.User.find({ _id: { $in: top.map((x) => x._id) } }).select('name rollNo');
    const nameBy = Object.fromEntries(names.map((u) => [String(u._id), u]));
    res.json({
      success: true,
      data: {
        today: t,
        month: m,
        tier: 'free',
        globalDailyLimit: s.globalDailyLimit,
        errorsByCode: errors.map((e) => ({ code: e._id, count: e.n })),
        byKind: byKind.map((e) => ({ kind: e._id, count: e.n })),
        daily: daily.map((d) => ({ day: d._id, requests: d.requests, errors: d.errors, tokens: d.tokens })),
        topStudents: top.map((x) => ({ _id: x._id, name: nameBy[String(x._id)]?.name || '—', rollNo: nameBy[String(x._id)]?.rollNo, requests: x.requests, tokens: x.tokens })),
        pilotStudents: pilot,
      },
    });
  })
);

router.get(
  '/usage',
  ADMIN,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const filter = {};
    if (req.query.ok === 'false') filter.ok = false;
    if (req.query.kind) filter.kind = req.query.kind;
    const [data, total] = await Promise.all([M.AiUsage.find(filter).sort('-createdAt').skip(skip).limit(limit).populate('student', 'name rollNo').populate('user', 'name'), M.AiUsage.countDocuments(filter)]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

/** Students with their AI switch and this month's use */
router.get(
  '/students',
  ADMIN,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const filter = { role: 'student' };
    if (req.query.enabled === 'true') filter.aiEnabled = true;
    if (req.query.q) {
      const rx = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
      filter.$or = [{ name: rx }, { phone: rx }, { rollNo: rx }];
    }
    const [rows, total, s] = await Promise.all([M.User.find(filter).select('name rollNo phone aiEnabled aiDailyLimit aiMonthlyLimit').sort('name').skip(skip).limit(limit), M.User.countDocuments(filter), ai.getSettings()]);
    const ids = rows.map((r) => r._id);
    const [d, mo] = await Promise.all([
      M.AiUsage.aggregate([{ $match: { student: { $in: ids }, ok: true, createdAt: { $gte: ai.dayStart() } } }, { $group: { _id: '$student', n: { $sum: 1 } } }]),
      M.AiUsage.aggregate([{ $match: { student: { $in: ids }, ok: true, createdAt: { $gte: ai.monthStart() } } }, { $group: { _id: '$student', n: { $sum: 1 } } }]),
    ]);
    const dBy = Object.fromEntries(d.map((x) => [String(x._id), x.n]));
    const mBy = Object.fromEntries(mo.map((x) => [String(x._id), x.n]));
    res.json({
      success: true,
      data: rows.map((r) => ({ _id: r._id, name: r.name, rollNo: r.rollNo, phone: r.phone, aiEnabled: !!r.aiEnabled, aiDailyLimit: r.aiDailyLimit, aiMonthlyLimit: r.aiMonthlyLimit, today: dBy[String(r._id)] || 0, month: mBy[String(r._id)] || 0 })),
      meta: pagedMeta(page, limit, total),
      defaults: { dailyLimit: s.dailyLimit, monthlyLimit: s.monthlyLimit },
    });
  })
);

router.put(
  '/students/:id',
  ADMIN,
  asyncHandler(async (req, res) => {
    const u = await M.User.findOne({ _id: req.params.id, role: 'student' });
    if (!u) throw new ApiError(404, 'Student not found');
    const lim = (v) => (v === '' || v === null || v === undefined ? undefined : Math.max(0, Math.trunc(Number(v)) || 0));
    if (req.body.aiEnabled !== undefined) u.aiEnabled = !!req.body.aiEnabled;
    if ('aiDailyLimit' in req.body) u.aiDailyLimit = lim(req.body.aiDailyLimit);
    if ('aiMonthlyLimit' in req.body) u.aiMonthlyLimit = lim(req.body.aiMonthlyLimit);
    await u.save();
    audit(req, 'update', 'AiStudent', u, `AI ${u.aiEnabled ? 'enabled' : 'disabled'} for ${u.name}`);
    res.json({ success: true, message: 'Saved' });
  })
);

router.post(
  '/students/bulk',
  ADMIN,
  asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.slice(0, 500) : [];
    if (!ids.length) throw new ApiError(400, 'Select students');
    const r = await M.User.updateMany({ _id: { $in: ids }, role: 'student' }, { $set: { aiEnabled: !!req.body.aiEnabled } });
    audit(req, 'update', 'AiStudent', ids[0], `AI ${req.body.aiEnabled ? 'enabled' : 'disabled'} for ${r.modifiedCount} student(s)`);
    res.json({ success: true, message: `${r.modifiedCount} updated` });
  })
);

/** Admin tries the tutor exactly as a student would (no student limits, still counted in the global cap and the log) */
router.post(
  '/test',
  ADMIN,
  asyncHandler(async (req, res) => {
    try {
      const r = await ai.ask({ user: req.user, message: req.body.message, topicId: req.body.topicId || undefined, student: false });
      res.json({ success: true, data: r });
    } catch (e) {
      sendAiError(res, e);
    }
  })
);

/** Chat assistant for admins / teachers: knows how this project works plus live institute numbers, and answers general questions too */
router.post(
  '/assistant',
  authorize('admin', 'teacher'),
  asyncHandler(async (req, res) => {
    try {
      const s = await ai.getSettings();
      if (s.provider !== 'mock' && !process.env.GEMINI_API_KEY) return res.status(503).json({ success: false, code: 'config', message: 'AI key is not set on the server. Add GEMINI_API_KEY to backend/.env and restart the backend.' });
      res.json({ success: true, data: await require('../services/assistant').ask({ user: req.user, message: req.body.message, history: req.body.history }) });
    } catch (e) {
      sendAiError(res, e);
    }
  })
);

/** AI-written MCQs saved as DRAFT questions for staff to review; never published automatically */
router.post(
  '/generate-questions',
  authorize('admin', 'teacher'),
  asyncHandler(async (req, res) => {
    try {
      const r = await ai.makeQuestions({ user: req.user, topicId: req.body.topicId, count: req.body.count, difficulty: req.body.difficulty, language: ['en', 'gu', 'hi'].includes(req.body.language) ? req.body.language : 'en', base: { user: req.user._id, kind: 'admin_questions' }, staff: true });
      const created = [];
      for (const q of r.questions) {
        created.push(
          await M.Question.create({
            type: 'mcq',
            topic: r.topic._id,
            chapter: r.chapter._id,
            subject: r.subject._id,
            language: r.lang,
            difficulty: ['easy', 'medium', 'hard'].includes(req.body.difficulty) ? req.body.difficulty : 'medium',
            question: { [r.lang]: q.question },
            options: q.options.map((o) => ({ [r.lang]: o })),
            correctIndex: q.correctIndex,
            explanation: q.explanation ? { [r.lang]: q.explanation } : undefined,
            source: 'AI-generated draft - review before publishing',
            tags: ['ai-generated'],
            status: 'draft',
          })
        );
      }
      audit(req, 'create', 'Question', created[0], `AI drafted ${created.length} question(s) for topic ${r.topic.name.en}`);
      res.status(201).json({ success: true, message: `${created.length} draft questions created`, data: { count: created.length } });
    } catch (e) {
      sendAiError(res, e);
    }
  })
);

module.exports = router;
