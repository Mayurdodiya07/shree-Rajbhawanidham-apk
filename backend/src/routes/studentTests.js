const express = require('express');
const M = require('../models');
const { ApiError, asyncHandler } = require('../utils/helpers');
const { studentQuestion, correctView, analyze, round2, shuffled, gradeAll, visibility, downloadRights } = require('../utils/testEngine');
const { sendPrivate, fileMeta } = require('../utils/privateFiles');

/**
 * Student tests. Two kinds live side by side:
 *  - new-style (test.items present): a frozen snapshot made at publish; supports every auto-marked question type,
 *    sections, shuffling, per-question marks and several attempts.
 *  - legacy (no items): the original single-attempt MCQ flow, left exactly as it was so old results keep working.
 * Original-paper tests (format 'document') are new-style tests whose questions are "Question N" of an uploaded PDF /
 * image paper; the paper, answer key and solution files are streamed only through the checked /files route below.
 * Result / answer visibility follows the test's resultMode / answerMode (defaults = show right after submitting).
 */
module.exports = ({ forBatch }) => {
  const router = express.Router();

  const attemptsOf = (studentId) => M.Attempt.find({ student: studentId }).select('test score maxMarks attemptNo submittedAt').sort('-submittedAt');

  router.get(
    '/tests',
    asyncHandler(async (req, res) => {
      const [tests, attempts] = await Promise.all([
        M.Test.find(forBatch(req.user, { status: 'published' })).select('-items -picks -blueprint -paper.answers -paper.files -paper.keyFiles -paper.solutionFiles -paper.extraFiles').populate('subject', 'name').sort('-scheduledAt -createdAt'),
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
        const count = t.format === 'document' ? (t.paper && t.paper.questionCount) || 0 : t.questions.length;
        const vis = visibility(t, now);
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
          score: last && vis.resultVisible ? last.score : undefined,
          bestScore: vis.resultVisible ? best : null,
          resultPending: !!last && !vis.resultVisible,
          format: t.format || 'questions',
          downloads: (({ configured, available, availableAt }) => ({ configured, available, availableAt }))(downloadRights(t, now)),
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

  /**
   * Server clock for an attempt: the first open fixes startedAt and the deadline; opening again (app restarted, network
   * lost) returns the same session with the real time left and the answers auto-saved so far.
   */
  const GRACE_MS = 60 * 1000; // network delay allowance for the final save / submit
  const openSession = async (test, studentId, attemptNo) => {
    const now = new Date();
    const key = { test: test._id, student: studentId, attemptNo };
    try {
      return await M.TestSession.findOneAndUpdate(
        key,
        { $setOnInsert: { startedAt: now, deadline: new Date(now.getTime() + test.durationMinutes * 60 * 1000), answers: [] } },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (e) {
      if (e.code === 11000) return M.TestSession.findOne(key); // two opens at the same moment
      throw e;
    }
  };
  const sessionInfo = (session, test) => ({
    remainingSeconds: Math.max(0, Math.floor((session.deadline.getTime() - Date.now()) / 1000)),
    startedAt: session.startedAt,
    deadline: session.deadline,
    saved: session.answers || [],
    allowCalculator: !!test.allowCalculator,
  });
  /** keeps only well-formed answers ({question, value}) and never more than the paper can hold */
  const cleanAnswers = (list, max) =>
    (Array.isArray(list) ? list : [])
      .filter((a) => a && typeof a.question === 'string' && a.question.length <= 64 && a.value !== undefined && a.value !== null)
      .slice(0, max + 5)
      .map((a) => ({ question: a.question, value: a.value }));
  const alreadySubmitted = async (test, studentId) => {
    const last = await M.Attempt.findOne({ test: test._id, student: studentId }).sort('-submittedAt').select('_id');
    return new ApiError(409, 'You have already attempted this test', { attemptId: last ? last._id : undefined });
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
      if (used >= (test.maxAttempts || 1)) throw await alreadySubmitted(test, req.user._id);
      checkWindow(test);
      if (!(test.items && test.items.length) && !(test.questions && test.questions.length)) throw new ApiError(400, 'This test has no questions yet');
      const session = await openSession(test, req.user._id, used + 1);

      if (test.items && test.items.length) {
        const isDoc = test.format === 'document';
        let items = test.items.map((it, i) => ({ it, i }));
        // an original paper is printed in a fixed order, so it is never shuffled
        if (test.shuffleQuestions && !isDoc) {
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
            questions: items.map(({ it }) => studentQuestion(it, { shuffleOptions: test.shuffleOptions && !isDoc })),
            format: test.format || 'questions',
            ...sessionInfo(session, test),
            ...(isDoc ? { paper: { files: fileMeta(test.paper.files), questionCount: test.items.length, optionCount: test.paper.optionCount || 4 } } : {}),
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
          ...sessionInfo(session, test),
          questions: test.questions.map((q) => ({ _id: q._id, type: 'mcq', question: q.question, options: q.options.map((o, i) => ({ i, en: o.en, gu: o.gu, hi: o.hi })) })),
        },
      });
    })
  );

  /** Auto-save of the answers so far (every few seconds from the app). Refused after the server deadline. */
  router.post(
    '/tests/:id/save',
    asyncHandler(async (req, res) => {
      const test = await loadTest(req);
      const used = await M.Attempt.countDocuments({ test: test._id, student: req.user._id });
      if (used >= (test.maxAttempts || 1)) throw await alreadySubmitted(test, req.user._id);
      const session = await M.TestSession.findOne({ test: test._id, student: req.user._id, attemptNo: used + 1 });
      if (!session) throw new ApiError(404, 'Open the test first');
      if (Date.now() > session.deadline.getTime() + GRACE_MS) throw new ApiError(409, 'Time is over. Your last saved answers will be submitted.');
      const max = (test.items && test.items.length) || (test.questions && test.questions.length) || 0;
      session.answers = cleanAnswers(req.body.answers, max);
      session.savedAt = new Date();
      session.saves += 1;
      await session.save();
      res.json({ success: true, data: { savedAt: session.savedAt, saved: session.answers.length, remainingSeconds: Math.max(0, Math.floor((session.deadline.getTime() - Date.now()) / 1000)) } });
    })
  );

  /** Stores the attempt; a second submit of the same attempt (double tap, retry after a lost response) is refused by the unique index */
  const createAttempt = async (test, studentId, doc) => {
    try {
      return await M.Attempt.create(doc);
    } catch (e) {
      if (e.code === 11000) throw await alreadySubmitted(test, studentId);
      throw e;
    }
  };

  router.post(
    '/tests/:id/submit',
    asyncHandler(async (req, res) => {
      const test = await loadTest(req);
      const used = await M.Attempt.countDocuments({ test: test._id, student: req.user._id });
      if (used >= (test.maxAttempts || 1)) throw await alreadySubmitted(test, req.user._id);
      const session = await M.TestSession.findOne({ test: test._id, student: req.user._id, attemptNo: used + 1 });
      const now = Date.now();
      // after the server deadline (+ grace) only the answers auto-saved in time count, whatever the phone sends
      const late = !!session && now > session.deadline.getTime() + GRACE_MS;
      const source = late ? session.answers : Array.isArray(req.body.answers) ? req.body.answers : [];
      const given = new Map(source.map((a) => [String(a.question), a.value !== undefined ? a.value : a.selected]));
      const spent = session
        ? Math.max(0, Math.round((Math.min(now, session.deadline.getTime()) - session.startedAt.getTime()) / 1000))
        : Math.max(0, Math.min(Number(req.body.timeTakenSeconds) || 0, test.durationMinutes * 60 + 60));
      const finish = () => (session ? M.TestSession.deleteOne({ _id: session._id }) : null);

      if (test.items && test.items.length) {
        const g = gradeAll(test.items, given);
        const attempt = await createAttempt(test, req.user._id, {
          test: test._id,
          student: req.user._id,
          answers: g.answers,
          review: g.review,
          score: g.score,
          maxMarks: g.maxMarks,
          correct: g.correct,
          wrong: g.wrong,
          pending: g.pending,
          unanswered: g.unanswered,
          attemptNo: used + 1,
          timeTakenSeconds: spent,
        });
        await finish();
        if (!visibility(test).resultVisible) return res.status(201).json({ success: true, data: { _id: attempt._id, resultPending: true } });
        return res.status(201).json({ success: true, data: { _id: attempt._id, score: attempt.score, totalMarks: attempt.maxMarks, correct: g.correct, wrong: g.wrong, unanswered: g.unanswered, pending: g.pending } });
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
      const attempt = await createAttempt(test, req.user._id, { test: test._id, student: req.user._id, attemptNo: used + 1, answers, score, correct, wrong, unanswered: test.questions.length - correct - wrong, timeTakenSeconds: spent });
      await finish();
      res.status(201).json({ success: true, data: { _id: attempt._id, score, totalMarks: test.totalMarks, correct, wrong, unanswered: attempt.unanswered } });
    })
  );

  router.get(
    '/attempts',
    asyncHandler(async (req, res) => {
      const rows = await M.Attempt.find({ student: req.user._id }).sort('-submittedAt').populate('test', 'title type totalMarks format resultMode resultsReleased answerMode endsAt').select('-answers -review');
      const data = rows.map((a) => {
        const o = a.toObject();
        if (o.test && !visibility(o.test).resultVisible) {
          ['score', 'correct', 'wrong', 'unanswered', 'pending', 'maxMarks'].forEach((k) => delete o[k]);
          o.resultPending = true;
        }
        if (o.test) ['resultMode', 'resultsReleased', 'answerMode', 'endsAt'].forEach((k) => delete o.test[k]);
        return o;
      });
      res.json({ success: true, data });
    })
  );

  /** Review: correct answers and explanations are revealed only after submission */
  router.get(
    '/attempts/:id',
    asyncHandler(async (req, res) => {
      const raw = await M.Attempt.findOne({ _id: req.params.id, student: req.user._id }).populate('test', 'title totalMarks maxAttempts scheduledAt endsAt status format resultMode resultsReleased answerMode release paper.files paper.keyFiles paper.solutionFiles paper.extraFiles');
      if (!raw) throw new ApiError(404, 'Attempt not found');

      if (raw.review && raw.review.length) {
        const vis = visibility(raw.test);
        const isDoc = raw.test.format === 'document';
        const paperInfo = isDoc
          ? {
              files: fileMeta(raw.test.paper.files),
              keyFiles: vis.answersVisible ? fileMeta(raw.test.paper.keyFiles) : [],
              solutionFiles: vis.answersVisible ? fileMeta(raw.test.paper.solutionFiles) : [],
              extraFiles: vis.answersVisible ? fileMeta(raw.test.paper.extraFiles) : [],
            }
          : undefined;
        if (!vis.resultVisible) {
          // submitted, but the score is released later: only say so
          return res.json({
            success: true,
            data: {
              _id: raw._id,
              test: { _id: raw.test._id, title: raw.test.title },
              testId: raw.test._id,
              resultPending: true,
              resultMode: raw.test.resultMode,
              endsAt: raw.test.endsAt,
              submittedAt: raw.submittedAt,
              attemptNo: raw.attemptNo,
              format: raw.test.format,
              paper: paperInfo,
              downloads: (({ configured, available, availableAt }) => ({ configured, available, availableAt }))(downloadRights(raw.test)),
              review: [],
            },
          });
        }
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
            pending: raw.pending || 0,
            answersVisible: vis.answersVisible,
            format: raw.test.format || 'questions',
            paper: paperInfo,
            downloads: (({ configured, available, availableAt }) => ({ configured, available, availableAt }))(downloadRights(raw.test)),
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
              explanation: vis.answersVisible ? r.snapshot.explanation : undefined,
              subject: r.subject ? r.subject.name : null,
              chapter: r.chapter ? r.chapter.name : null,
              topic: r.topic ? r.topic.name : null,
              paperNo: r.snapshot.paperNo,
              ...(vis.answersVisible ? correctView(r.snapshot) : {}),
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

  /**
   * Original-paper files. paper: once the test has started (and afterwards, for review). key / solution / extra: only
   * after this student has submitted AND the test's answer rule allows it. Every check is done here, on the server.
   */
  router.get(
    '/tests/:id/files/:group/:index',
    asyncHandler(async (req, res) => {
      const group = { paper: 'files', key: 'keyFiles', solution: 'solutionFiles', extra: 'extraFiles' }[req.params.group];
      if (!group) throw new ApiError(404, 'File not found');
      const test = await M.Test.findOne(forBatch(req.user, { _id: req.params.id, status: { $in: ['published', 'closed'] }, format: 'document' }));
      if (!test) throw new ApiError(404, 'Test not found');
      const attempted = await M.Attempt.exists({ test: test._id, student: req.user._id });
      if (group === 'files') {
        if (test.scheduledAt && test.scheduledAt > new Date()) throw new ApiError(403, 'This test has not started yet');
        if (!attempted && test.endsAt && test.endsAt < new Date()) throw new ApiError(403, 'This test is closed');
      } else {
        if (!attempted) throw new ApiError(403, 'Submit the test first');
        if (!visibility(test).answersVisible) throw new ApiError(403, 'Answers are not released yet');
      }
      const file = (test.paper[group] || [])[parseInt(req.params.index, 10)];
      sendPrivate(res, file);
    })
  );

  const loadDocTest = async (req) => {
    const test = await M.Test.findOne(forBatch(req.user, { _id: req.params.id, status: { $in: ['published', 'closed'] }, format: 'document' }));
    if (!test) throw new ApiError(404, 'Test not found');
    return test;
  };
  const DL_GROUP = { paper: 'files', key: 'keyFiles', solution: 'solutionFiles' };

  /** What this student may download / print for a test right now (server time), with the file list of each allowed part */
  router.get(
    '/tests/:id/downloads',
    asyncHandler(async (req, res) => {
      const test = await loadDocTest(req);
      const r = downloadRights(test);
      res.json({
        success: true,
        data: {
          ...r,
          serverTime: new Date(),
          paper: r.paperDownload || r.paperPrint ? fileMeta(test.paper.files) : [],
          key: r.keyDownload ? fileMeta(test.paper.keyFiles) : [],
          solution: r.solutionDownload ? fileMeta(test.paper.solutionFiles) : [],
        },
      });
    })
  );

  /**
   * A file to keep: ?purpose=download or ?purpose=print. Re-checks everything on every request - batch, test status,
   * scheduled end time on the server clock, and the admin's per-part switch - so turning a switch off stops it at once.
   */
  router.get(
    '/tests/:id/download/:group/:index',
    asyncHandler(async (req, res) => {
      const group = DL_GROUP[req.params.group];
      if (!group) throw new ApiError(404, 'File not found');
      const test = await loadDocTest(req);
      const r = downloadRights(test);
      if (!r.configured) throw new ApiError(403, 'Download is not enabled for this test');
      if (!r.available) {
        throw new ApiError(403, r.availableAt ? `Available after the test ends (${new Date(r.availableAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })})` : 'Not available for this test');
      }
      const print = req.query.purpose === 'print';
      const allowed = group === 'files' ? (print ? r.paperPrint : r.paperDownload) : group === 'keyFiles' ? r.keyDownload : r.solutionDownload;
      if (!allowed) throw new ApiError(403, print ? 'Printing is not allowed for this test' : 'Download is not allowed for this file');
      sendPrivate(res, (test.paper[group] || [])[parseInt(req.params.index, 10)], { download: true });
    })
  );

  return router;
};
