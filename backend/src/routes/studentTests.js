const express = require('express');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { studentQuestion, gradeItem, cleanValue, correctView, analyze, round2, shuffled } = require('../utils/testEngine');

/**
 * Student tests. Two kinds live side by side:
 *  - new-style (test.items present): a frozen snapshot made at publish; supports every auto-marked question type,
 *    sections, shuffling, per-question marks and several attempts.
 *  - legacy (no items): the original single-attempt MCQ flow, left exactly as it was so old results keep working.
 */
module.exports = ({ forBatch }) => {
  const router = express.Router();

  const attemptsOf = (studentId) => M.Attempt.find({ student: studentId }).select('test score maxMarks attemptNo submittedAt').sort('-submittedAt');

  router.get(
    '/tests',
    asyncHandler(async (req, res) => {
      const [tests, attempts] = await Promise.all([
        M.Test.find(forBatch(req.user, { status: 'published' })).select('-items -picks -blueprint').populate('subject', 'name').sort('-scheduledAt -createdAt'),
        attemptsOf(req.user._id),
      ]);
      const byTest = {};
      attempts.forEach((a) => (byTest[String(a.test)] = byTest[String(a.test)] || []).push(a));
      const now = new Date();
      const data = tests.map((t) => {
        const mine = byTest[String(t._id)] || [];
        const last = mine[0];
        const best = mine.reduce((m, a) => (m == null || a.score > m ? a.score : m), null);
        const max = t.maxAttempts || 1;
        const started = !t.scheduledAt || t.scheduledAt <= now;
        const open = !t.endsAt || t.endsAt >= now;
        const count = t.questions.length;
        return {
          _id: t._id,
          title: t.title,
          description: t.description,
          type: t.type,
          subject: t.subject,
          durationMinutes: t.durationMinutes,
          totalMarks: t.totalMarks,
          negativeMarking: t.negativeMarking,
          questionCount: count,
          sections: (t.sections || []).map((s) => ({ name: s.name, durationMinutes: s.durationMinutes })),
          scheduledAt: t.scheduledAt,
          endsAt: t.endsAt,
          maxAttempts: max,
          attemptsUsed: mine.length,
          attempted: mine.length > 0,
          lastAttemptId: last ? last._id : undefined,
          score: last ? last.score : undefined,
          bestScore: best,
          canRetake: mine.length > 0 && mine.length < max && started && open,
          upcoming: !started,
          closed: !open,
          available: count > 0 && started && open && mine.length < max,
        };
      });
      res.json({ success: true, data });
    })
  );

  const loadTest = async (req) => {
    const test = await M.Test.findOne(forBatch(req.user, { _id: req.params.id, status: 'published' }));
    if (!test) throw new ApiError(404, 'Test not found');
    return test;
  };

  const checkWindow = (test) => {
    const now = new Date();
    if (test.scheduledAt && test.scheduledAt > now) throw new ApiError(403, 'This test has not started yet');
    if (test.endsAt && test.endsAt < now) throw new ApiError(403, 'This test is closed');
  };

  /** Questions WITHOUT the answer key */
  router.get(
    '/tests/:id/start',
    asyncHandler(async (req, res) => {
      const test = await loadTest(req);
      const used = await M.Attempt.countDocuments({ test: test._id, student: req.user._id });
      if (used >= (test.maxAttempts || 1)) throw new ApiError(409, 'You have already attempted this test');
      checkWindow(test);

      if (test.items && test.items.length) {
        let items = test.items.map((it, i) => ({ it, i }));
        if (test.shuffleQuestions) {
          // shuffle inside each section, sections stay in order
          const sections = [...new Set(items.map((x) => x.it.section || 0))].sort((a, b) => a - b);
          items = sections.flatMap((s) => shuffled(items.filter((x) => (x.it.section || 0) === s)));
        }
        return res.json({
          success: true,
          data: {
            _id: test._id,
            title: test.title,
            instructions: test.instructions,
            durationMinutes: test.durationMinutes,
            totalMarks: test.totalMarks,
            sections: (test.sections || []).map((s) => ({ name: s.name, durationMinutes: s.durationMinutes })),
            attemptNo: used + 1,
            questions: items.map(({ it }) => studentQuestion(it, { shuffleOptions: test.shuffleOptions })),
          },
        });
      }

      // legacy single-attempt flow
      await test.populate('questions');
      if (!test.questions.length) throw new ApiError(400, 'This test has no questions yet');
      res.json({
        success: true,
        data: {
          _id: test._id,
          title: test.title,
          instructions: test.instructions,
          durationMinutes: test.durationMinutes,
          totalMarks: test.totalMarks,
          negativeMarking: test.negativeMarking,
          questions: test.questions.map((q) => ({ _id: q._id, type: 'mcq', question: q.question, options: q.options.map((o, i) => ({ i, en: o.en, gu: o.gu, hi: o.hi })) })),
        },
      });
    })
  );

  router.post(
    '/tests/:id/submit',
    asyncHandler(async (req, res) => {
      const test = await loadTest(req);
      const used = await M.Attempt.countDocuments({ test: test._id, student: req.user._id });
      if (used >= (test.maxAttempts || 1)) throw new ApiError(409, 'You have already attempted this test');
      const given = new Map((Array.isArray(req.body.answers) ? req.body.answers : []).map((a) => [String(a.question), a.value !== undefined ? a.value : a.selected]));
      const spent = Math.max(0, Math.min(Number(req.body.timeTakenSeconds) || 0, test.durationMinutes * 60 + 60));

      if (test.items && test.items.length) {
        let correct = 0;
        let wrong = 0;
        let score = 0;
        let max = 0;
        const answers = [];
        const review = test.items.map((it) => {
          const value = cleanValue(it, given.get(it.q));
          const g = gradeItem(it, value);
          if (g.status === 'correct') correct += 1;
          else if (g.status === 'wrong') wrong += 1;
          score += g.marks;
          max += it.marks;
          answers.push({ question: it.q, value, selected: typeof value === 'number' ? value : undefined });
          return { q: it.q, status: g.status, awarded: g.marks, max: it.marks, response: value, subject: it.subject, chapter: it.chapter, topic: it.topic, snapshot: it };
        });
        const attempt = await M.Attempt.create({
          test: test._id,
          student: req.user._id,
          answers,
          review,
          score: round2(score),
          maxMarks: round2(max),
          correct,
          wrong,
          unanswered: test.items.length - correct - wrong,
          attemptNo: used + 1,
          timeTakenSeconds: spent,
        });
        return res.status(201).json({ success: true, data: { _id: attempt._id, score: attempt.score, totalMarks: attempt.maxMarks, correct, wrong, unanswered: attempt.unanswered } });
      }

      // legacy
      await test.populate('questions');
      const perQuestion = test.totalMarks / test.questions.length;
      let correct = 0;
      let wrong = 0;
      const answers = test.questions.map((q) => {
        const sel = Number(given.get(String(q._id)));
        const answered = Number.isInteger(sel) && sel >= 0 && sel < q.options.length;
        if (answered) (sel === q.correctIndex ? (correct += 1) : (wrong += 1));
        return { question: q._id, selected: answered ? sel : undefined };
      });
      const score = round2(correct * perQuestion - wrong * perQuestion * test.negativeMarking);
      const attempt = await M.Attempt.create({ test: test._id, student: req.user._id, answers, score, correct, wrong, unanswered: test.questions.length - correct - wrong, timeTakenSeconds: spent });
      res.status(201).json({ success: true, data: { _id: attempt._id, score, totalMarks: test.totalMarks, correct, wrong, unanswered: attempt.unanswered } });
    })
  );

  router.get(
    '/attempts',
    asyncHandler(async (req, res) => {
      const data = await M.Attempt.find({ student: req.user._id }).sort('-submittedAt').populate('test', 'title type totalMarks').select('-answers -review');
      res.json({ success: true, data });
    })
  );

  /** Review: correct answers and explanations are revealed only after submission */
  router.get(
    '/attempts/:id',
    asyncHandler(async (req, res) => {
      const raw = await M.Attempt.findOne({ _id: req.params.id, student: req.user._id }).populate('test', 'title totalMarks maxAttempts scheduledAt endsAt');
      if (!raw) throw new ApiError(404, 'Attempt not found');

      if (raw.review && raw.review.length) {
        const attempted = raw.correct + raw.wrong;
        const an = analyze(raw.review);
        const used = await M.Attempt.countDocuments({ test: raw.test._id, student: req.user._id });
        const now = new Date();
        const t = raw.test;
        return res.json({
          success: true,
          data: {
            _id: raw._id,
            test: { _id: t._id, title: t.title, totalMarks: raw.maxMarks },
            testId: t._id,
            score: raw.score,
            maxMarks: raw.maxMarks,
            correct: raw.correct,
            wrong: raw.wrong,
            unanswered: raw.unanswered,
            accuracy: attempted ? Math.round((raw.correct / attempted) * 100) : 0,
            timeTakenSeconds: raw.timeTakenSeconds || 0,
            submittedAt: raw.submittedAt,
            attemptNo: raw.attemptNo,
            canRetake: used < (t.maxAttempts || 1) && (!t.endsAt || t.endsAt >= now) && (!t.scheduledAt || t.scheduledAt <= now),
            bySubject: an.bySubject,
            byChapter: an.byChapter,
            byTopic: an.byTopic,
            weakTopics: an.byTopic.filter((x) => x.weak && x._id).sort((a, b) => a.accuracy - b.accuracy).slice(0, 8),
            review: raw.review.map((r) => ({
              type: r.snapshot.type,
              question: r.snapshot.question,
              passage: r.snapshot.passage,
              image: r.snapshot.image,
              options: r.snapshot.options,
              pairs: r.snapshot.pairs,
              response: r.response,
              status: r.status,
              awarded: r.awarded,
              max: r.max,
              explanation: r.snapshot.explanation,
              subject: r.subject ? r.subject.name : null,
              chapter: r.chapter ? r.chapter.name : null,
              topic: r.topic ? r.topic.name : null,
              ...correctView(r.snapshot),
            })),
          },
        });
      }

      // legacy attempt
      await raw.populate({ path: 'answers.question', populate: { path: 'subject', select: 'name' } });
      const attempt = raw;
      const bySubjectMap = new Map();
      const review = attempt.answers.map((a) => {
        const q = a.question;
        const subj = q && q.subject;
        const key = subj ? String(subj._id) : 'other';
        const row = bySubjectMap.get(key) || { subject: subj ? subj.name : null, total: 0, correct: 0, wrong: 0, skipped: 0 };
        row.total += 1;
        if (a.selected === undefined || a.selected === null) row.skipped += 1;
        else if (q && a.selected === q.correctIndex) row.correct += 1;
        else row.wrong += 1;
        bySubjectMap.set(key, row);
        return {
          type: 'mcq',
          question: q && q.question,
          options: q && q.options,
          response: a.selected,
          selected: a.selected,
          correctIndex: q && q.correctIndex,
          explanation: q && q.explanation,
          subject: subj ? subj.name : null,
        };
      });
      const attempted = attempt.correct + attempt.wrong;
      const bySubject = [...bySubjectMap.values()].map((r) => ({ ...r, accuracy: r.correct + r.wrong ? Math.round((r.correct / (r.correct + r.wrong)) * 100) : 0 }));
      res.json({
        success: true,
        data: {
          _id: attempt._id,
          test: attempt.test,
          score: attempt.score,
          correct: attempt.correct,
          wrong: attempt.wrong,
          unanswered: attempt.unanswered,
          accuracy: attempted ? Math.round((attempt.correct / attempted) * 100) : 0,
          timeTakenSeconds: attempt.timeTakenSeconds || 0,
          submittedAt: attempt.submittedAt,
          bySubject,
          review,
        },
      });
    })
  );

  return router;
};
