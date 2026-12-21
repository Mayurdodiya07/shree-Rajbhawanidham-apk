/**
 * Checks the admin Student Activity dashboard against activity created through the real student APIs
 * (study timer sessions, daily quiz / practice, study target, goal checklist, revision plans, a personal note).
 * Also checks: admin only (teacher / student refused) and that personal note content never appears.
 * Writes tagged e2e data to a *_test database and removes it at the end (unless --keep).
 *   node scripts/verify-activity.js --api http://localhost:5000
 */
require('dotenv').config();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const API = arg('--api', 'http://localhost:5000');
let failures = 0;
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes += 1;
  else failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const req = async (method, path, { token, body } = {}) => {
  const r = await fetch(API + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {};
  try {
    j = await r.json();
  } catch {
    /* not json */
  }
  return { s: r.status, j };
};
const sign = (u) => jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '30m' });
const dayKey = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  if (!/_test$/i.test(db.databaseName)) {
    console.error(`Refusing: "${db.databaseName}" is not a *_test database.`);
    process.exit(1);
  }
  const M = require('../src/models');
  const tag = `e2e${Date.now().toString().slice(-7)}`;
  console.log(`API ${API}  DB ${db.databaseName}  tag ${tag}`);
  const admin = sign(await M.User.findOne({ role: 'admin', status: 'active' }));
  const teacherUser = await M.User.findOne({ role: 'teacher', status: 'active' });
  const batch = (await M.Batch.findOne({ name: /Arambh/ })) || (await M.Batch.findOne());
  const subject = await M.Subject.create({ name: { en: `${tag} Polity` }, status: 'published' }); // removed by cleanup-e2e (tagged)
  const u = await M.User.create({ name: `${tag} Student`, phone: `7${crypto.randomInt(100000000, 999999999)}`, password: `Pw${crypto.randomInt(100000, 999999)}`, role: 'student', batch: batch._id });
  const st = sign(u);
  const today = dayKey();
  const now = Date.now();

  // --- activity through the student APIs ---
  await req('PUT', '/api/student/prefs', { token: st, body: { dailyStudyTargetMinutes: 60 } });
  const s1 = await req('POST', '/api/student/study/sessions', { token: st, body: { clientId: crypto.randomUUID(), startedAt: new Date(now - 3 * 3600e3), endedAt: new Date(now - 3 * 3600e3 + 1500e3), seconds: 1500, mode: 'pomodoro', subject: String(subject._id), label: 'Polity' } });
  const s2 = await req('POST', '/api/student/study/sessions', { token: st, body: { clientId: crypto.randomUUID(), startedAt: new Date(now - 3600e3), endedAt: new Date(now - 3600e3 + 2700e3), seconds: 2700, mode: 'timer', label: 'Revision' } });
  check('student saved two timer sessions', s1.s === 201 && s2.s === 201, `${s1.s},${s2.s}`);
  const q1 = await M.Question.create({ question: { en: `${tag} Q1` }, options: [{ en: 'A' }, { en: 'B' }, { en: 'C' }], correctIndex: 0, subject: subject._id, practice: true });
  const q2 = await M.Question.create({ question: { en: `${tag} Q2` }, options: [{ en: 'A' }, { en: 'B' }, { en: 'C' }], correctIndex: 1, subject: subject._id, practice: true });
  const q3 = await M.Question.create({ question: { en: `${tag} Q3` }, options: [{ en: 'A' }, { en: 'B' }, { en: 'C' }], correctIndex: 2, subject: subject._id, practice: true });
  const fin = await req('POST', '/api/student/quiz/finish', { token: st, body: { mode: 'subject', subject: String(subject._id), items: [{ question: String(q1._id), selected: 0 }, { question: String(q2._id), selected: 0 }, { question: String(q3._id) }] } });
  check('student finished a practice round (1 right, 1 wrong, 1 skipped)', fin.s === 201 && fin.j.data.correct === 1 && fin.j.data.wrong === 1 && fin.j.data.skipped === 1, JSON.stringify(fin.j.data && { c: fin.j.data.correct, w: fin.j.data.wrong, s: fin.j.data.skipped }));
  const daily = await req('POST', '/api/student/quiz/finish', { token: st, body: { mode: 'daily', items: [{ question: String(q1._id), selected: 0 }] } });
  check('student finished today\'s daily quiz', daily.s === 201);
  await M.StudentMilestone.create({ student: u._id, key: require('../src/utils/milestones')[0].key, done: true, doneAt: new Date() });
  await req('POST', '/api/student/calendar/personal', { token: st, body: { clientId: crypto.randomUUID(), title: `${tag} private revision title`, kind: 'revision', startAt: new Date(now - 86400e3) } });
  const SECRET = `${tag}-SECRET-NOTE-TEXT`;
  await req('POST', '/api/student/notes', { token: st, body: { clientId: crypto.randomUUID(), title: SECRET, body: SECRET } });

  // --- admin overview ---
  const ov = await req('GET', `/api/activity/overview?batch=${batch._id}&from=${today}&to=${today}`, { token: admin });
  check('admin overview loads', ov.s === 200, String(ov.s));
  const row = (ov.j.data?.students || []).find((r) => r._id === String(u._id));
  check('student row: study time = 70 min (both sessions)', row?.studySeconds === 4200, String(row?.studySeconds));
  check('student row: timer time + session count', row?.timerSeconds === 4200 && row.timerSessions === 2);
  check('student row: target 60 min met today', row?.targetMinutes === 60 && row.targetMetDays === 1);
  check('student row: practice answered / right / wrong / accuracy', row?.practiceRounds === 2 && row.answered === 3 && row.correct === 2 && row.wrong === 1 && row.accuracy === 67, JSON.stringify(row && { r: row.practiceRounds, a: row.answered, c: row.correct, w: row.wrong, acc: row.accuracy }));
  check('student row: study + daily quiz streak 1', row?.studyStreak === 1 && row.quizStreak === 1);
  const b = (ov.j.data?.batches || []).find((x) => x.batch && x.batch._id === String(batch._id));
  check('batch summary includes the student\'s time', b && b.studySeconds >= 4200 && b.activeStudents >= 1);
  check('trend covers the range', ov.j.data?.trend?.length === 1 && ov.j.data.trend[0].studySeconds >= 4200);

  // --- admin student detail ---
  const d = await req('GET', `/api/activity/students/${u._id}?from=${today}&to=${today}`, { token: admin });
  check('admin student activity loads', d.s === 200, String(d.s));
  const sm = d.j.data?.summary || {};
  check('summary: study, timer, pomodoro, target', sm.studySeconds === 4200 && sm.timerSessions === 2 && sm.pomodoroSessions === 1 && sm.targetMetDays === 1);
  check('summary: practice accuracy 67% and 1 daily quiz', sm.accuracy === 67 && sm.dailyQuizzes === 1 && sm.skipped === 1);
  const subj = (d.j.data?.subjects || []).find((x) => x.key === String(subject._id));
  check('subject-wise: 25 min timer + 3 answered in the subject', subj?.timerSeconds === 1500 && subj.answered === 3, JSON.stringify(subj && { t: subj.timerSeconds, a: subj.answered }));
  check('sessions without a subject grouped separately', (d.j.data?.subjects || []).some((x) => x.key === 'none' && x.timerSeconds === 2700));
  check('daily row: met target', d.j.data?.daily?.[0]?.met === true);
  check('milestones: 1 done', d.j.data?.milestones?.done === 1 && d.j.data.milestones.total > 1);
  check('revision plans counted (1 pending, 1 overdue)', d.j.data?.revisions?.total === 1 && d.j.data.revisions.overdue === 1);
  const all = JSON.stringify([ov.j, d.j]);
  check('personal note content never returned', !all.includes(SECRET));
  check('personal plan titles never returned', !all.includes('private revision title'));
  check('bad date range refused', (await req('GET', `/api/activity/overview?from=2026-12-01&to=2026-11-01`, { token: admin })).s === 400);

  // --- permissions ---
  if (teacherUser) check('teacher refused (admin only)', (await req('GET', '/api/activity/overview', { token: sign(teacherUser) })).s === 403);
  check('student refused', (await req('GET', '/api/activity/overview', { token: st })).s === 403);
  check('no token refused', (await req('GET', '/api/activity/overview')).s === 401);

  console.log(`\n${passes} passed, ${failures} failed`);
  if (!process.argv.includes('--keep')) console.log('cleanup:', JSON.stringify(await require('./cleanup-e2e').cleanup(db)));
  await mongoose.disconnect();
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
