const router = require('express').Router();
const mongoose = require('mongoose');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const { usableFilter, snapshotQuestion, documentItems, gradeAll } = require('../utils/testEngine');
const { sendPrivate } = require('../utils/privateFiles');
const path = require('path');
const multer = require('multer');
const { extractPaper, IMPORT_EXT } = require('../services/paperImport');
const { sendAiError } = require('./aiHttp');

/**
 * Custom paper builder (mounted at /tests, before the generic /tests resource).
 *  POST /generate         pick questions: manual / random / mixed / blueprint (nothing is saved)
 *  GET  /:id/preview      the full paper with answer key, for admin review
 *  POST /:id/publish      validate, freeze a snapshot of every question, publish
 *  POST /:id/duplicate    copy as a new draft
 *  POST /import/parse     read an uploaded paper (+ optional answer key) with AI -> questions for review (nothing is saved)
 *  POST /import/save      save the reviewed questions to the bank and create a draft test from them
 * Original-paper tests (format 'document', no AI):
 *  GET  /:id/files/:group/:index   staff view of paper / key / solution / extra files (private store)
 *  PUT  /:id/document              after publishing: change the answer key / key, solution, extra files -> re-marks attempts
 *  POST /:id/release               release (or hold back) results for tests with result mode "manual" / "after end"
 */

const oid = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(v) : null);

/** A topic plus everything below it (sub-topics, sub-sub-topics...) */
const expandTopics = async (ids) => {
  const all = new Set(ids.map(String));
  let frontier = [...all];
  while (frontier.length) {
    const kids = await M.Topic.find({ parent: { $in: frontier } }).select('_id');
    frontier = kids.map((k) => String(k._id)).filter((id) => !all.has(id));
    frontier.forEach((id) => all.add(id));
  }
  return [...all].map(oid).filter(Boolean);
};

const POP = [
  { path: 'subject', select: 'name' },
  { path: 'chapter', select: 'name' },
  { path: 'topic', select: 'name' },
  { path: 'subtopic', select: 'name' },
];

const brief = (q, pick) => ({
  question: q,
  section: pick.section || 0,
  marks: pick.marks != null ? pick.marks : q.marks != null ? q.marks : 1,
  negative: pick.negative != null ? pick.negative : q.negativeMarks || 0,
});

const clampNum = (v, d = null) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? d : Math.max(0, Number(v)));

router.post(
  '/generate',
  asyncHandler(async (req, res) => {
    const b = req.body;
    const mode = ['manual', 'random', 'mixed', 'blueprint'].includes(b.mode) ? b.mode : 'random';
    const marks = clampNum(b.marks);
    const negative = clampNum(b.negative);
    const chosen = []; // {id, section}
    const taken = new Set();
    const shortages = [];

    const base = usableFilter();
    if (['en', 'gu', 'hi'].includes(b.language)) base[`question.${b.language}`] = { $exists: true, $ne: '' };
    if (Array.isArray(b.difficulty) && b.difficulty.length) base.difficulty = { $in: b.difficulty };

    const add = (docs, section) =>
      docs.forEach((d) => {
        const id = String(d._id);
        if (!taken.has(id)) {
          taken.add(id);
          chosen.push({ id, section });
        }
      });

    // manual picks always come first, in the order given
    if (mode === 'manual' || mode === 'mixed') {
      const ids = (Array.isArray(b.manual) ? b.manual : []).map(oid).filter(Boolean);
      const found = await M.Question.find({ _id: { $in: ids }, ...usableFilter() }).select('_id');
      const ok = new Set(found.map((f) => String(f._id)));
      add(ids.filter((id) => ok.has(String(id))).map((id) => ({ _id: id })), 0);
    }

    const scopeFilter = async (row) => {
      const f = { ...base };
      if (row.topic) {
        const set = await expandTopics([row.topic]);
        f.$or = [{ topic: { $in: set } }, { subtopic: { $in: set } }];
      } else if (row.chapter) f.chapter = oid(row.chapter);
      else if (row.subject) f.subject = oid(row.subject);
      return f;
    };

    const sample = async (filter, n) => {
      if (n <= 0) return [];
      const f = { ...filter, _id: { $nin: [...taken].map(oid) } };
      return M.Question.aggregate([{ $match: f }, { $sample: { size: n } }, { $project: { _id: 1 } }]);
    };

    if (mode === 'blueprint') {
      for (const row of Array.isArray(b.blueprint) ? b.blueprint : []) {
        const want = Math.max(0, parseInt(row.count, 10) || 0);
        const f = await scopeFilter(row);
        if (row.difficulty) f.difficulty = row.difficulty;
        const got = await sample(f, want);
        add(got, parseInt(row.section, 10) || 0);
        if (got.length < want) shortages.push({ ...row, wanted: want, found: got.length });
      }
    } else if (mode === 'random' || mode === 'mixed') {
      const target = Math.max(0, parseInt(b.count, 10) || 0);
      const need = target - chosen.length;
      const topicSet = Array.isArray(b.topics) && b.topics.length ? await expandTopics(b.topics) : null;
      const f = { ...base };
      if (topicSet) f.$or = [{ topic: { $in: topicSet } }, { subtopic: { $in: topicSet } }];
      else if (b.chapter) f.chapter = oid(b.chapter);
      else if (b.subject) f.subject = oid(b.subject);
      const mix = b.difficultyMix || {};
      const total = ['easy', 'medium', 'hard'].reduce((s, k) => s + (Number(mix[k]) || 0), 0);
      if (need > 0 && total > 0) {
        for (const k of ['easy', 'medium', 'hard']) {
          const n = Math.round((need * (Number(mix[k]) || 0)) / total);
          add(await sample({ ...f, difficulty: k }, n), 0);
        }
      }
      // top up (also covers rounding and a missing difficulty mix)
      const left = target - chosen.length;
      if (left > 0) add(await sample(f, left), 0);
      if (chosen.length < target) shortages.push({ wanted: target, found: chosen.length });
    }

    const docs = await M.Question.find({ _id: { $in: chosen.map((c) => c.id) } }).populate(POP);
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const picks = chosen
      .map((c) => ({ q: byId.get(c.id), section: c.section }))
      .filter((c) => c.q)
      .map((c) => brief(c.q, { section: c.section, marks, negative }));
    res.json({ success: true, data: { picks, shortages } });
  })
);

/* ---------- import a ready question paper (PDF / images / Word / text) ---------- */

const paperUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 30 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!IMPORT_EXT.has(ext)) return cb(new ApiError(400, `"${file.originalname}" is not supported. Use PDF, JPG, PNG, WEBP, Word (.docx), PowerPoint (.pptx) or TXT.`));
    cb(null, true);
  },
}).fields([{ name: 'files', maxCount: 25 }, { name: 'keyFiles', maxCount: 5 }]);

router.post(
  '/import/parse',
  (req, res, next) => paperUpload(req, res, (err) => (err ? next(err.code === 'LIMIT_FILE_SIZE' ? new ApiError(400, 'Each file can be at most 15 MB') : err) : next())),
  asyncHandler(async (req, res) => {
    // multer reads file names as latin1; fix Gujarati / Hindi file names
    const fix = (arr) => (arr || []).map((f) => ({ ...f, originalname: Buffer.from(f.originalname, 'latin1').toString('utf8') }));
    const files = fix(req.files?.files);
    const keyFiles = fix(req.files?.keyFiles);
    try {
      const data = await extractPaper({ user: req.user, files, keyFiles, keyText: req.body.keyText, language: ['en', 'gu', 'hi'].includes(req.body.language) ? req.body.language : '' });
      data.fileName = [...files, ...keyFiles].map((f) => f.originalname).join(', ');
      audit(req, 'import', 'Test', null, `Read ${data.questions.length} question(s) from ${data.fileName}`);
      res.json({ success: true, data });
    } catch (e) {
      if (e.code) return sendAiError(res, e);
      throw e;
    }
  })
);

router.post(
  '/import/save',
  asyncHandler(async (req, res) => {
    const b = req.body;
    const lang = ['en', 'gu', 'hi'].includes(b.language) ? b.language : 'gu';
    const list = Array.isArray(b.questions) ? b.questions : [];
    if (!list.length) throw new ApiError(400, 'No questions to save');
    if (list.length > 300) throw new ApiError(400, 'At most 300 questions per test');
    const title = String(b.title || '').trim();
    if (!title) throw new ApiError(400, 'Enter the test title');

    const problems = [];
    const clean = list.map((q, i) => {
      const text = String(q.question || '').trim();
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => String(o || '').trim());
      const ci = Number(q.correctIndex);
      if (!text) problems.push(`Q${i + 1}: question text is empty`);
      else if (options.length < 2 || options.length > 6 || options.some((o) => !o)) problems.push(`Q${i + 1}: needs 2-6 filled options`);
      else if (!(Number.isInteger(ci) && ci >= 0 && ci < options.length)) problems.push(`Q${i + 1}: select the correct answer`);
      return { text, options, ci, explanation: String(q.explanation || '').trim() };
    });
    if (problems.length) throw new ApiError(400, problems.slice(0, 5).join('; ') + (problems.length > 5 ? ` (+${problems.length - 5} more)` : ''));

    const marks = clampNum(b.marks, 1);
    const negative = clampNum(b.negative, 0);
    const subject = oid(b.subject) || undefined;
    const source = `Imported paper${b.fileName ? `: ${String(b.fileName).slice(0, 150)}` : ''}`;
    const docs = await M.Question.insertMany(
      clean.map((q) => ({
        type: 'mcq',
        subject,
        language: lang,
        difficulty: ['easy', 'medium', 'hard'].includes(b.difficulty) ? b.difficulty : 'medium',
        question: { [lang]: q.text },
        options: q.options.map((o) => ({ [lang]: o })),
        correctIndex: q.ci,
        explanation: q.explanation ? { [lang]: q.explanation } : undefined,
        marks,
        negativeMarks: negative,
        source,
        tags: ['imported'],
        status: 'published',
      }))
    );

    const test = await M.Test.create({
      title: { [lang]: title },
      type: ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'].includes(b.type) ? b.type : 'subject',
      subject,
      batch: oid(b.batch) || undefined,
      language: lang,
      mode: 'manual',
      durationMinutes: Math.max(1, parseInt(b.durationMinutes, 10) || Math.max(10, docs.length)),
      negativeMarking: negative,
      maxAttempts: 1,
      picks: docs.map((d) => ({ question: d._id, section: 0, marks, negative })),
      questions: docs.map((d) => d._id),
      totalMarks: Math.round(docs.length * marks * 100) / 100,
      description: source,
      status: 'draft',
    });
    audit(req, 'create', 'Test', test, `Imported test "${title}" with ${docs.length} question(s)`);
    res.status(201).json({ success: true, message: `${docs.length} questions saved. Review the test and publish it.`, data: { _id: test._id, count: docs.length } });
  })
);

const loadTest = async (id) => {
  const test = await M.Test.findById(id);
  if (!test) throw new ApiError(404, 'Test not found');
  return test;
};

router.get(
  '/:id/preview',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    let rows;
    if (test.items.length) {
      rows = test.items.map((it) => ({ snapshot: it, section: it.section, marks: it.marks, negative: it.negative }));
    } else {
      const ids = test.picks.length ? test.picks.map((p) => p.question) : test.questions;
      const docs = await M.Question.find({ _id: { $in: ids } }).populate(POP);
      const byId = new Map(docs.map((d) => [String(d._id), d]));
      const picks = test.picks.length ? test.picks : test.questions.map((q) => ({ question: q, section: 0 }));
      rows = picks
        .map((p) => ({ q: byId.get(String(p.question)), pick: p }))
        .filter((r) => r.q)
        .map((r) => {
          const marks = r.pick.marks != null ? r.pick.marks : r.q.marks != null ? r.q.marks : 1;
          const negative = r.pick.negative != null ? r.pick.negative : r.q.negativeMarks || 0;
          return { snapshot: snapshotQuestion(r.q, { section: r.pick.section, marks, negative }), section: r.pick.section || 0, marks, negative };
        });
    }
    const totalMarks = rows.reduce((s, r) => s + r.marks, 0);
    res.json({ success: true, data: { test: { ...test.toObject(), items: undefined }, rows, totalMarks, frozen: test.items.length > 0 } });
  })
);

router.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    if (test.status === 'published' && test.items.length) throw new ApiError(409, 'This test is already published');
    if (test.format === 'document') return publishDocument(req, res, test);
    const picks = test.picks.length ? test.picks : test.questions.map((q) => ({ question: q, section: 0 }));
    if (!picks.length) throw new ApiError(400, 'Add questions before publishing');
    if (test.scheduledAt && test.endsAt && test.endsAt <= test.scheduledAt) throw new ApiError(400, 'End time must be after the start time');

    const docs = await M.Question.find({ _id: { $in: picks.map((p) => p.question) } }).populate(POP);
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const problems = [];
    const items = [];
    picks.forEach((p, i) => {
      const q = byId.get(String(p.question));
      if (!q) return problems.push(`Question ${i + 1} no longer exists`);
      if (q.isActive === false || ['draft', 'reviewed'].includes(q.status)) problems.push(`Question ${i + 1} is not published`);
      else if (!['mcq', 'multi', 'truefalse', 'match', 'fill', 'assertion', 'statement', 'passage', 'image'].includes(q.type || 'mcq')) problems.push(`Question ${i + 1} (${q.type}) needs manual evaluation`);
      else items.push(snapshotQuestion(q, p));
    });
    if (problems.length) throw new ApiError(400, problems.slice(0, 5).join('; '));

    test.items = items;
    test.questions = items.map((it) => it.q);
    test.totalMarks = Math.round(items.reduce((s, it) => s + it.marks, 0) * 100) / 100;
    if (test.sections.length && test.sections.every((s) => s.durationMinutes > 0)) test.durationMinutes = test.sections.reduce((s, x) => s + x.durationMinutes, 0);
    test.status = 'published';
    test.publishedAt = new Date();
    await test.save();
    audit(req, 'publish', 'Test', test, `Published test "${test.title.en || test.title.gu || ''}" (${items.length} questions, ${test.totalMarks} marks)`);
    require('../services/autoNotify').test(test, req);
    res.json({ success: true, message: 'Published', data: test });
  })
);

/* ---------- original paper (document) tests: no AI ---------- */

const GROUPS = { paper: 'files', key: 'keyFiles', solution: 'solutionFiles', extra: 'extraFiles' };

const cleanAnswers = (arr, n, opts) =>
  Array.from({ length: n }, (_, i) => {
    const v = Array.isArray(arr) ? arr[i] : null;
    const num = v === '' || v === null || v === undefined ? NaN : Number(v);
    return Number.isInteger(num) && num >= 0 && num < opts ? num : null;
  });

const publishDocument = async (req, res, test) => {
  const p = test.paper || {};
  const n = parseInt(p.questionCount, 10) || 0;
  const opts = parseInt(p.optionCount, 10) || 4;
  if (!(p.files || []).length) throw new ApiError(400, 'Upload the question paper (PDF or images) before publishing');
  if (n < 1) throw new ApiError(400, 'Enter the number of questions');
  if (test.scheduledAt && test.endsAt && test.endsAt <= test.scheduledAt) throw new ApiError(400, 'End time must be after the start time');
  test.paper.answers = cleanAnswers(p.answers, n, opts);
  const missing = test.paper.answers.map((a, i) => (a === null ? i + 1 : null)).filter(Boolean);
  if (p.evaluation !== 'manual' && missing.length) {
    throw new ApiError(400, `Answer missing for question ${missing.slice(0, 15).join(', ')}${missing.length > 15 ? ` (+${missing.length - 15} more)` : ''}. Enter them or choose "manual evaluation".`);
  }
  test.items = documentItems(test);
  test.questions = [];
  test.totalMarks = Math.round(test.items.reduce((s, it) => s + it.marks, 0) * 100) / 100;
  test.negativeMarking = Number(p.negative) || 0;
  test.status = 'published';
  test.publishedAt = new Date();
  await test.save();
  audit(req, 'publish', 'Test', test, `Published original-paper test "${test.title.en || test.title.gu || ''}" (${n} questions, ${test.totalMarks} marks${missing.length ? `, ${missing.length} answer(s) pending` : ''})`);
  require('../services/autoNotify').test(test, req);
  res.json({ success: true, message: missing.length ? `Published. ${missing.length} answer(s) still pending - enter them later to finish marking.` : 'Published', data: test });
};

/** Re-marks every attempt of a document test against its current answer key (after the key was entered or corrected) */
const regrade = async (test) => {
  const attempts = await M.Attempt.find({ test: test._id, 'review.0': { $exists: true } });
  for (const a of attempts) {
    const given = new Map(a.review.map((r) => [r.q, r.response]));
    const g = gradeAll(test.items, given);
    Object.assign(a, { review: g.review, answers: g.answers, score: g.score, maxMarks: g.maxMarks, correct: g.correct, wrong: g.wrong, pending: g.pending, unanswered: g.unanswered });
    a.markModified('review');
    await a.save();
  }
  return attempts.length;
};

router.get(
  '/:id/files/:group/:index',
  asyncHandler(async (req, res) => {
    const group = GROUPS[req.params.group];
    if (!group) throw new ApiError(404, 'File not found');
    const test = await loadTest(req.params.id);
    sendPrivate(res, ((test.paper && test.paper[group]) || [])[parseInt(req.params.index, 10)]);
  })
);

const fileList = (v) =>
  (Array.isArray(v) ? v : [])
    .filter((f) => f && /^[\w-]+\.[a-z0-9]{1,5}$/i.test(f.key || ''))
    .map((f) => ({ key: f.key, name: String(f.name || '').slice(0, 200), size: Number(f.size) || 0, mime: String(f.mime || '').slice(0, 100) }));

router.put(
  '/:id/document',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    if (test.format !== 'document') throw new ApiError(400, 'Not an original-paper test');
    const b = req.body || {};
    const n = parseInt(test.paper.questionCount, 10) || 0;
    const opts = parseInt(test.paper.optionCount, 10) || 4;
    ['keyFiles', 'solutionFiles', 'extraFiles'].forEach((k) => {
      if (b[k] !== undefined) test.paper[k] = fileList(b[k]);
    });
    if (b.files !== undefined) {
      if (test.items.length && (await M.Attempt.exists({ test: test._id }))) throw new ApiError(409, 'Students have already attempted this paper, so the question paper file cannot be changed');
      test.paper.files = fileList(b.files);
    }
    let regraded = 0;
    if (b.answers !== undefined) {
      test.paper.answers = cleanAnswers(b.answers, n, opts);
      if (test.items.length) {
        test.items = test.items.map((it, i) => ({ ...it, correctIndex: test.paper.answers[i] }));
        test.markModified('items');
      }
    }
    test.markModified('paper');
    await test.save();
    if (b.answers !== undefined && test.items.length) regraded = await regrade(test);
    const pending = test.paper.answers.filter((a) => a === null).length;
    audit(req, 'update', 'Test', test, `Original-paper test "${test.title.en || test.title.gu || ''}": files / answer key updated${regraded ? `, ${regraded} attempt(s) re-marked` : ''}`);
    res.json({ success: true, message: regraded ? `Saved. ${regraded} attempt(s) re-marked.` : 'Saved', data: { test, regraded, pending } });
  })
);

router.post(
  '/:id/release',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    test.resultsReleased = req.body.released !== false;
    await test.save();
    audit(req, 'update', 'Test', test, `${test.resultsReleased ? 'Released' : 'Held back'} results of "${test.title.en || test.title.gu || ''}"`);
    res.json({ success: true, message: test.resultsReleased ? 'Results released to students' : 'Results hidden from students', data: { resultsReleased: test.resultsReleased } });
  })
);

router.post(
  '/:id/duplicate',
  asyncHandler(async (req, res) => {
    const test = await loadTest(req.params.id);
    const o = test.toObject();
    ['_id', 'createdAt', 'updatedAt', '__v', 'items', 'publishedAt', 'scheduledAt', 'endsAt', 'resultsReleased'].forEach((k) => delete o[k]);
    // a published test only keeps its old `questions`; rebuild picks from the frozen items so the copy stays editable
    if (test.format !== 'document' && !o.picks.length && test.items.length) o.picks = test.items.map((it) => ({ question: it.q, section: it.section || 0, marks: it.marks, negative: it.negative }));
    const copy = await M.Test.create({ ...o, status: 'draft', title: { ...o.title, en: `${o.title.en || o.title.gu || o.title.hi || 'Test'} (copy)` } });
    audit(req, 'duplicate', 'Test', copy, `Duplicated test ${test._id}`);
    res.status(201).json({ success: true, message: 'Duplicated', data: copy });
  })
);

module.exports = router;
