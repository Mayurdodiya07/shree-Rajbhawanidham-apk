/**
 * Student Activity & Performance Dashboard (ADMIN ONLY - mounted behind authorize('admin') in routes/index.js).
 * Everything is calculated from records the app already stores; nothing is written here:
 *   StudyLog        total study seconds per student per IST day (lectures, reading, timer)
 *   StudySession    study timer / Pomodoro sessions (with subject when the student picked one)
 *   PracticeAttempt daily quiz + practice rounds, marked on the server
 *   User.dailyStudyTargetMinutes   the student's current daily target
 *   StudentMilestone               goal checklist
 *   PersonalEvent (kind revision)  counted only; titles / notes are the student's own and are not returned
 * Personal notes (StudentNote) are never read by this file.
 */
const router = require('express').Router();
const mongoose = require('mongoose');
const M = require('../models');
const MILESTONES = require('../utils/milestones');
const { ApiError, asyncHandler, escapeRegex } = require('../utils/helpers');

const IST_MS = 5.5 * 3600 * 1000;
const DAY_MS = 86400000;
const dayKey = (d = new Date()) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (IST days, inclusive). Default: the last 30 days. At most 366 days. */
const rangeOf = (q) => {
  const to = isDay(q.to) ? q.to : dayKey();
  let from = isDay(q.from) ? q.from : addDays(to, -29);
  if (from > to) throw new ApiError(400, 'The start date must be before the end date');
  if (daysBetween(from, to) > 366) from = addDays(to, -365);
  return { from, to, days: daysBetween(from, to) };
};

/** current streak (ending today or yesterday) and longest streak in a set of IST days */
const streaks = (daySet) => {
  const days = [...daySet].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let cur = dayKey();
  if (!daySet.has(cur)) cur = addDays(cur, -1);
  let current = 0;
  while (daySet.has(cur)) {
    current += 1;
    cur = addDays(cur, -1);
  }
  return { current, longest };
};

const isoWeek = (day) => {
  const t = new Date(`${day}T00:00:00Z`);
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y) / DAY_MS + 1) / 7)).padStart(2, '0')}`;
};

/* ======================================================================
 * Overview: batch summary + one row per student
 * ==================================================================== */
router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const range = rangeOf(req.query);
    const userFilter = { role: 'student', status: req.query.status === 'all' ? { $in: ['active', 'inactive'] } : 'active' };
    if (mongoose.isValidObjectId(req.query.batch)) userFilter.batch = new mongoose.Types.ObjectId(req.query.batch);
    if (req.query.batch === 'none') userFilter.batch = null;
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const re = new RegExp(escapeRegex(req.query.q.trim()), 'i');
      userFilter.$or = [{ name: re }, { rollNo: re }, { phone: re }];
    }
    const students = await M.User.find(userFilter).select('name rollNo batch avatar dailyStudyTargetMinutes').populate('batch', 'name').sort('name').limit(2000).lean();
    const ids = students.map((s) => s._id);
    const inRange = { $gte: range.from, $lte: range.to };

    const [logs, sessions, practice, allStudyDays, dailyDays] = await Promise.all([
      M.StudyLog.find({ student: { $in: ids }, day: inRange, seconds: { $gt: 0 } }).select('student day seconds').lean(),
      M.StudySession.aggregate([
        { $match: { student: { $in: ids }, day: inRange } },
        { $group: { _id: '$student', seconds: { $sum: '$seconds' }, sessions: { $sum: 1 }, last: { $max: '$endedAt' } } },
      ]),
      M.PracticeAttempt.aggregate([
        { $match: { student: { $in: ids }, day: inRange } },
        { $group: { _id: '$student', rounds: { $sum: 1 }, daily: { $sum: { $cond: [{ $eq: ['$mode', 'daily'] }, 1, 0] } }, answered: { $sum: { $subtract: ['$total', '$skipped'] } }, total: { $sum: '$total' }, correct: { $sum: '$correct' }, wrong: { $sum: '$wrong' }, last: { $max: '$createdAt' } } },
      ]),
      // streaks look at all days, not only the filtered range
      M.StudyLog.find({ student: { $in: ids }, seconds: { $gt: 0 }, day: { $gte: addDays(dayKey(), -400) } }).select('student day').lean(),
      M.PracticeAttempt.find({ student: { $in: ids }, mode: 'daily', day: { $gte: addDays(dayKey(), -400) } }).select('student day').lean(),
    ]);

    const by = (rows, key = 'student') => rows.reduce((m, r) => (m.get(String(r[key])) || m.set(String(r[key]), []).get(String(r[key]))).push(r) && m, new Map());
    const logsBy = by(logs);
    const allDaysBy = by(allStudyDays);
    const dailyBy = by(dailyDays);
    const sessBy = new Map(sessions.map((s) => [String(s._id), s]));
    const pracBy = new Map(practice.map((p) => [String(p._id), p]));

    const rows = students.map((s) => {
      const id = String(s._id);
      const l = logsBy.get(id) || [];
      const studySeconds = l.reduce((a, x) => a + x.seconds, 0);
      const target = s.dailyStudyTargetMinutes || 0;
      const sess = sessBy.get(id);
      const p = pracBy.get(id);
      const lastDay = l.reduce((m, x) => (x.day > m ? x.day : m), '');
      const lastActive = [lastDay ? new Date(`${lastDay}T12:00:00+05:30`) : null, sess?.last, p?.last].filter(Boolean).sort((a, b) => b - a)[0] || null;
      return {
        _id: s._id,
        name: s.name,
        rollNo: s.rollNo,
        avatar: s.avatar,
        batch: s.batch ? { _id: s.batch._id, name: s.batch.name } : null,
        studySeconds,
        studyDays: l.length,
        avgPerDaySeconds: Math.round(studySeconds / range.days),
        timerSeconds: sess?.seconds || 0,
        timerSessions: sess?.sessions || 0,
        targetMinutes: target,
        targetMetDays: target ? l.filter((x) => x.seconds >= target * 60).length : null,
        practiceRounds: p?.rounds || 0,
        dailyQuizzes: p?.daily || 0,
        answered: p?.answered || 0,
        correct: p?.correct || 0,
        wrong: p?.wrong || 0,
        accuracy: p ? pct(p.correct, p.correct + p.wrong) : null,
        studyStreak: streaks(new Set((allDaysBy.get(id) || []).map((x) => x.day))).current,
        quizStreak: streaks(new Set((dailyBy.get(id) || []).map((x) => x.day))).current,
        lastActive,
      };
    });

    // batch summary
    const batches = new Map();
    for (const r of rows) {
      const key = r.batch ? String(r.batch._id) : 'none';
      const b = batches.get(key) || { batch: r.batch, students: 0, activeStudents: 0, studySeconds: 0, timerSeconds: 0, practiceRounds: 0, correct: 0, wrong: 0, withTarget: 0, targetMetDays: 0, targetDays: 0 };
      b.students += 1;
      if (r.studySeconds > 0 || r.practiceRounds > 0) b.activeStudents += 1;
      b.studySeconds += r.studySeconds;
      b.timerSeconds += r.timerSeconds;
      b.practiceRounds += r.practiceRounds;
      b.correct += r.correct;
      b.wrong += r.wrong;
      if (r.targetMinutes) {
        b.withTarget += 1;
        b.targetMetDays += r.targetMetDays;
        b.targetDays += range.days;
      }
      batches.set(key, b);
    }
    const batchRows = [...batches.values()]
      .map((b) => ({
        ...b,
        avgStudySecondsPerStudent: b.students ? Math.round(b.studySeconds / b.students) : 0,
        accuracy: pct(b.correct, b.correct + b.wrong),
        targetMetPercent: b.targetDays ? pct(b.targetMetDays, b.targetDays) : null,
      }))
      .sort((a, b) => b.studySeconds - a.studySeconds);

    // whole-range daily trend (all filtered students)
    const perDay = new Map();
    logs.forEach((x) => perDay.set(x.day, (perDay.get(x.day) || 0) + x.seconds));
    const trend = [...Array(range.days)].map((_, i) => {
      const d = addDays(range.from, i);
      return { day: d, studySeconds: perDay.get(d) || 0 };
    });

    const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
    res.json({
      success: true,
      data: {
        range,
        totals: {
          students: rows.length,
          activeStudents: rows.filter((r) => r.studySeconds > 0 || r.practiceRounds > 0).length,
          studySeconds: sum('studySeconds'),
          timerSeconds: sum('timerSeconds'),
          practiceRounds: sum('practiceRounds'),
          answered: sum('answered'),
          accuracy: pct(sum('correct'), sum('correct') + sum('wrong')),
        },
        batches: batchRows,
        trend,
        students: rows,
      },
    });
  })
);

/* ======================================================================
 * One student's activity
 * ==================================================================== */
router.get(
  '/students/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, 'Student not found');
    const range = rangeOf(req.query);
    const student = await M.User.findOne({ _id: req.params.id, role: 'student' }).select('name rollNo batch dailyStudyTargetMinutes createdAt').populate('batch', 'name').lean();
    if (!student) throw new ApiError(404, 'Student not found');
    const sid = student._id;
    const inRange = { $gte: range.from, $lte: range.to };
    const today = dayKey();

    const [logs, sessions, rounds, allDays, dailyDays, milestoneRows, revisions] = await Promise.all([
      M.StudyLog.find({ student: sid, day: inRange }).select('day seconds').lean(),
      M.StudySession.find({ student: sid, day: inRange }).populate('subject', 'name').sort('-startedAt').lean(),
      M.PracticeAttempt.find({ student: sid, day: inRange }).populate('subject', 'name').populate('topic', 'name').populate('items.subject', 'name').sort('-createdAt').lean(),
      M.StudyLog.find({ student: sid, seconds: { $gt: 0 } }).select('day').lean(),
      M.PracticeAttempt.find({ student: sid, mode: 'daily' }).select('day').lean(),
      M.StudentMilestone.find({ student: sid }).select('key done doneAt').lean(),
      M.PersonalEvent.aggregate([
        { $match: { student: sid, kind: 'revision' } },
        { $group: { _id: null, total: { $sum: 1 }, done: { $sum: { $cond: ['$done', 1, 0] } }, overdue: { $sum: { $cond: [{ $and: [{ $not: '$done' }, { $lt: ['$startAt', new Date()] }] }, 1, 0] } } } },
      ]),
    ]);

    const target = student.dailyStudyTargetMinutes || 0;
    const logBy = new Map(logs.map((l) => [l.day, l.seconds]));
    const timerBy = new Map();
    sessions.forEach((s) => timerBy.set(s.day, (timerBy.get(s.day) || 0) + s.seconds));
    const pracBy = new Map();
    rounds.forEach((r) => {
      const x = pracBy.get(r.day) || { answered: 0, correct: 0, wrong: 0 };
      x.answered += r.total - r.skipped;
      x.correct += r.correct;
      x.wrong += r.wrong;
      pracBy.set(r.day, x);
    });
    const daily = [...Array(range.days)].map((_, i) => {
      const d = addDays(range.from, i);
      const s = logBy.get(d) || 0;
      const p = pracBy.get(d) || { answered: 0, correct: 0, wrong: 0 };
      return { day: d, studySeconds: s, timerSeconds: timerBy.get(d) || 0, targetSeconds: target * 60, met: target ? s >= target * 60 : null, practiceAnswered: p.answered, practiceCorrect: p.correct, practiceWrong: p.wrong };
    });

    const weeks = new Map();
    daily.forEach((d) => {
      const w = isoWeek(d.day);
      const x = weeks.get(w) || { week: w, from: d.day, to: d.day, studySeconds: 0, timerSeconds: 0, daysStudied: 0, practiceAnswered: 0, correct: 0, wrong: 0 };
      x.to = d.day;
      x.studySeconds += d.studySeconds;
      x.timerSeconds += d.timerSeconds;
      if (d.studySeconds > 0) x.daysStudied += 1;
      x.practiceAnswered += d.practiceAnswered;
      x.correct += d.practiceCorrect;
      x.wrong += d.practiceWrong;
      weeks.set(w, x);
    });

    // subject-wise: timer time by subject (or what the student typed when no subject was picked) + practice accuracy by subject
    const subj = new Map();
    const slot = (key, name) => subj.get(key) || subj.set(key, { key, name, timerSeconds: 0, sessions: 0, answered: 0, correct: 0, wrong: 0 }).get(key);
    sessions.forEach((s) => {
      const x = s.subject ? slot(String(s.subject._id), s.subject.name) : slot('none', null);
      x.timerSeconds += s.seconds;
      x.sessions += 1;
    });
    rounds.forEach((r) =>
      (r.items || []).forEach((it) => {
        const x = it.subject ? slot(String(it.subject._id), it.subject.name) : slot('none', null);
        if (it.selected === undefined || it.selected === null) return;
        x.answered += 1;
        if (it.correct) x.correct += 1;
        else x.wrong += 1;
      })
    );

    const studySeconds = logs.reduce((a, l) => a + l.seconds, 0);
    const studied = logs.filter((l) => l.seconds > 0);
    const answered = rounds.reduce((a, r) => a + r.total - r.skipped, 0);
    const correct = rounds.reduce((a, r) => a + r.correct, 0);
    const wrong = rounds.reduce((a, r) => a + r.wrong, 0);
    const ms = new Map(milestoneRows.map((m) => [m.key, m]));
    const groups = {};
    MILESTONES.forEach((m) => {
      const g = (groups[m.group] = groups[m.group] || { group: m.group, total: 0, done: 0 });
      g.total += 1;
      if (ms.get(m.key)?.done) g.done += 1;
    });
    const rev = revisions[0] || { total: 0, done: 0, overdue: 0 };

    res.json({
      success: true,
      data: {
        student: { _id: sid, name: student.name, rollNo: student.rollNo, batch: student.batch ? { _id: student.batch._id, name: student.batch.name } : null },
        range,
        summary: {
          studySeconds,
          studyDays: studied.length,
          avgPerDaySeconds: Math.round(studySeconds / range.days),
          avgPerStudyDaySeconds: studied.length ? Math.round(studySeconds / studied.length) : 0,
          todaySeconds: (await M.StudyLog.findOne({ student: sid, day: today }).select('seconds').lean())?.seconds || 0,
          timerSeconds: sessions.reduce((a, s) => a + s.seconds, 0),
          timerSessions: sessions.length,
          pomodoroSessions: sessions.filter((s) => s.mode === 'pomodoro').length,
          targetMinutes: target,
          targetMetDays: target ? studied.filter((l) => l.seconds >= target * 60).length : null,
          practiceRounds: rounds.length,
          dailyQuizzes: rounds.filter((r) => r.mode === 'daily').length,
          answered,
          correct,
          wrong,
          skipped: rounds.reduce((a, r) => a + r.skipped, 0),
          accuracy: pct(correct, correct + wrong),
        },
        streaks: { study: streaks(new Set(allDays.map((d) => d.day))), dailyQuiz: streaks(new Set(dailyDays.map((d) => d.day))) },
        daily,
        weekly: [...weeks.values()].map((w) => ({ ...w, accuracy: pct(w.correct, w.correct + w.wrong) })),
        subjects: [...subj.values()].map((x) => ({ ...x, accuracy: pct(x.correct, x.correct + x.wrong) })).sort((a, b) => b.timerSeconds - a.timerSeconds || b.answered - a.answered),
        sessions: sessions.slice(0, 200).map((s) => ({ _id: s._id, startedAt: s.startedAt, endedAt: s.endedAt, seconds: s.seconds, mode: s.mode, subject: s.subject ? { _id: s.subject._id, name: s.subject.name } : null, label: s.label || '' })),
        practice: rounds.slice(0, 200).map((r) => ({ _id: r._id, at: r.createdAt, day: r.day, mode: r.mode, subject: r.subject ? { _id: r.subject._id, name: r.subject.name } : null, topic: r.topic ? { _id: r.topic._id, name: r.topic.name } : null, difficulty: r.difficulty, total: r.total, correct: r.correct, wrong: r.wrong, skipped: r.skipped, timeTakenSeconds: r.timeTakenSeconds })),
        milestones: { done: Object.values(groups).reduce((a, g) => a + g.done, 0), total: MILESTONES.length, groups: Object.values(groups) },
        revisions: { total: rev.total, done: rev.done, pending: rev.total - rev.done, overdue: rev.overdue }, // counts only
      },
    });
  })
);

module.exports = router;
