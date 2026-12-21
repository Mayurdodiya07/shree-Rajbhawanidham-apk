/**
 * End-to-end checks for the feature-expansion modules: server-timed tests (auto-save, resume, deadline, double submit),
 * doubts, calendar, notes sync, daily quiz / practice security, study timer, preferences, analytics, search.
 * WRITES test data (tagged e2e<digits>, removed at the end unless --keep), so it only runs against a *_test database.
 *
 *   node scripts/verify-extras.js --api http://localhost:5000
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
const section = (s) => console.log(`\n# ${s}`);
const req = async (method, path, { token, body, form } = {}) => {
  const r = await fetch(API + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  let j = {};
  try {
    j = await r.json();
  } catch {
    /* not json */
  }
  return { s: r.status, j };
};
const sign = (u) => jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '30m' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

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

  const adminUser = await M.User.findOne({ role: 'admin', status: 'active' });
  const teacherUser = await M.User.findOne({ role: 'teacher', status: 'active' });
  const admin = sign(adminUser);
  const teacher = teacherUser ? sign(teacherUser) : null;
  const batch = (await M.Batch.findOne({ name: /Arambh/ })) || (await M.Batch.findOne());
  const phone = () => `7${crypto.randomInt(100000000, 999999999)}`;
  const mkStudent = async () => {
    const u = await M.User.create({ name: `${tag} Student ${crypto.randomInt(100, 999)}`, phone: phone(), password: `Pw${crypto.randomInt(100000, 999999)}`, role: 'student', batch: batch._id });
    return { u, token: sign(u) };
  };
  const s1 = await mkStudent();
  const s2 = await mkStudent();
  const subject = await M.Subject.findOne({ isActive: { $ne: false } });
  const mkQ = (extra = {}) =>
    M.Question.create({ question: { en: `${tag} Q ${crypto.randomInt(1000, 9999)}` }, options: [{ en: 'A' }, { en: 'B' }, { en: 'C' }, { en: 'D' }], correctIndex: 1, explanation: { en: 'Because B' }, subject: subject?._id, ...extra });

  /* ---------- A. server-timed tests ---------- */
  section('A. Test sessions: server timer, auto-save, resume, deadline, double submit');
  const q1 = await mkQ();
  const q2 = await mkQ();
  const t1 = await M.Test.create({ title: { en: `${tag} Timed` }, batch: batch._id, questions: [q1._id, q2._id], durationMinutes: 1, totalMarks: 2, negativeMarking: 0, status: 'published', allowCalculator: true });
  const st = await req('GET', `/api/student/tests/${t1._id}/start`, { token: s1.token });
  check('start returns server remaining time', st.s === 200 && st.j.data.remainingSeconds > 50 && st.j.data.remainingSeconds <= 60, `${st.s} ${st.j.data?.remainingSeconds}`);
  check('start reports calculator permission', st.j.data?.allowCalculator === true);
  check('start never sends the answer key', !JSON.stringify(st.j.data?.questions || []).includes('correctIndex'));
  const sv = await req('POST', `/api/student/tests/${t1._id}/save`, { token: s1.token, body: { answers: [{ question: String(q1._id), value: 1 }, { bad: 1 }] } });
  check('auto-save accepted (bad rows dropped)', sv.s === 200 && sv.j.data.saved === 1, `${sv.s} ${JSON.stringify(sv.j.data)}`);
  await wait(1100);
  const st2 = await req('GET', `/api/student/tests/${t1._id}/start`, { token: s1.token });
  check('re-open resumes the same clock', st2.j.data?.startedAt === st.j.data?.startedAt && st2.j.data.remainingSeconds < st.j.data.remainingSeconds);
  check('re-open returns the saved answers', (st2.j.data?.saved || []).some((a) => a.question === String(q1._id) && a.value === 1));
  const body = { answers: [{ question: String(q1._id), value: 1 }, { question: String(q2._id), value: 1 }], timeTakenSeconds: 99999 };
  const [a, b] = await Promise.all([req('POST', `/api/student/tests/${t1._id}/submit`, { token: s1.token, body }), req('POST', `/api/student/tests/${t1._id}/submit`, { token: s1.token, body })]);
  const codes = [a.s, b.s].sort();
  check('two simultaneous submits store ONE attempt', codes[0] === 201 && codes[1] === 409, codes.join(','));
  const dup = a.s === 409 ? a : b;
  check('the refused submit points at the stored attempt', !!dup.j.details?.attemptId);
  check('exactly one attempt row', (await M.Attempt.countDocuments({ test: t1._id, student: s1.u._id })) === 1);
  const att = await M.Attempt.findOne({ test: t1._id, student: s1.u._id });
  check('time taken comes from the server clock, not the phone', att.timeTakenSeconds <= 61, String(att.timeTakenSeconds));
  check('session removed after submit', (await M.TestSession.countDocuments({ test: t1._id, student: s1.u._id })) === 0);

  // late submit: only answers saved before the deadline count
  const t2 = await M.Test.create({ title: { en: `${tag} Late` }, batch: batch._id, questions: [q1._id, q2._id], durationMinutes: 1, totalMarks: 2, negativeMarking: 0, status: 'published' });
  await req('GET', `/api/student/tests/${t2._id}/start`, { token: s1.token });
  await req('POST', `/api/student/tests/${t2._id}/save`, { token: s1.token, body: { answers: [{ question: String(q1._id), value: 0 }] } }); // wrong answer saved
  check('calculator off unless staff enable it', (await req('GET', `/api/student/tests/${t2._id}/start`, { token: s1.token })).j.data?.allowCalculator === false);
  await M.TestSession.updateOne({ test: t2._id, student: s1.u._id }, { $set: { deadline: new Date(Date.now() - 5 * 60 * 1000), startedAt: new Date(Date.now() - 6 * 60 * 1000) } });
  check('save after the deadline is refused', (await req('POST', `/api/student/tests/${t2._id}/save`, { token: s1.token, body: { answers: [{ question: String(q1._id), value: 1 }] } })).s === 409);
  const late = await req('POST', `/api/student/tests/${t2._id}/submit`, { token: s1.token, body: { answers: [{ question: String(q1._id), value: 1 }, { question: String(q2._id), value: 1 }] } });
  check('late submit is graded on the answers saved in time', late.s === 201 && late.j.data.correct === 0 && late.j.data.wrong === 1, `${late.s} ${JSON.stringify(late.j.data)}`);
  check('save on a test not opened is refused', (await req('POST', `/api/student/tests/${t1._id}/save`, { token: s2.token, body: { answers: [] } })).s === 404);

  /* ---------- B. doubts ---------- */
  section('B. Doubts');
  const fd = new FormData();
  fd.append('title', `${tag} How to solve Q5?`);
  fd.append('text', 'Please explain the second step');
  if (subject) fd.append('subject', String(subject._id));
  fd.append('files', new Blob([PNG], { type: 'image/png' }), 'step.png');
  const dc = await req('POST', '/api/student/doubts', { token: s1.token, form: fd });
  check('student submits a doubt with a photo', dc.s === 201, `${dc.s} ${dc.j.message || ''}`);
  const did = dc.j.data?._id;
  const bad = new FormData();
  bad.append('title', 'x');
  bad.append('files', new Blob(['MZ'], { type: 'application/octet-stream' }), 'virus.exe');
  check('non-image attachment refused', (await req('POST', '/api/student/doubts', { token: s1.token, form: bad })).s === 400);
  check('other student cannot open it', (await req('GET', `/api/student/doubts/${did}`, { token: s2.token })).s === 404);
  const al = await req('GET', '/api/doubts?status=open', { token: admin });
  check('admin sees the doubt', (al.j.data || []).some((d) => d._id === did));
  if (teacher) {
    const tl = await req('GET', '/api/doubts', { token: teacher });
    check('teacher of the batch sees the doubt', tl.s === 200 && (tl.j.data || []).some((d) => d._id === did), String(tl.s));
    const rf = new FormData();
    rf.append('text', 'Use the formula in chapter 3');
    const tr = await req('POST', `/api/doubts/${did}/reply`, { token: teacher, form: rf });
    check('teacher replies', tr.s === 200, String(tr.s));
    check('teacher cannot assign doubts', (await req('PUT', `/api/doubts/${did}`, { token: teacher, body: { assignedTo: String(teacherUser._id) } })).s === 403);
    check('admin assigns doubt to teacher', (await req('PUT', `/api/doubts/${did}`, { token: admin, body: { assignedTo: String(teacherUser._id) } })).s === 200);
  } else {
    const rf = new FormData();
    rf.append('text', 'Use the formula in chapter 3');
    check('admin replies', (await req('POST', `/api/doubts/${did}/reply`, { token: admin, form: rf })).s === 200);
  }
  const sl = await req('GET', '/api/student/doubts', { token: s1.token });
  const row = (sl.j.data || []).find((d) => d._id === did);
  check('student sees "answered" + unread', row?.status === 'answered' && row?.unread === true, JSON.stringify(row && { s: row.status, u: row.unread }));
  const sd = await req('GET', `/api/student/doubts/${did}`, { token: s1.token });
  check('thread has both messages, photo link signed', sd.j.data?.messages?.length === 2 && /sig=|[?&]s=|expires|exp=/.test(JSON.stringify(sd.j.data.messages[0].files)), JSON.stringify(sd.j.data?.messages?.[0]?.files));
  check('opening clears unread', (await M.Doubt.findById(did)).unreadForStudent === false);
  check('reply notification stored for the student', !!(await M.Notification.findOne({ type: 'doubt', 'data.id': did })));
  const sr = new FormData();
  sr.append('text', 'Still not clear');
  await req('POST', `/api/student/doubts/${did}/reply`, { token: s1.token, form: sr });
  check('student follow-up re-opens the doubt', (await M.Doubt.findById(did)).status === 'open');
  check('student marks it solved', (await req('PUT', `/api/student/doubts/${did}/close`, { token: s1.token })).s === 200 && (await M.Doubt.findById(did)).status === 'closed');

  /* ---------- C. calendar ---------- */
  section('C. Calendar');
  const inTwoDays = new Date(Date.now() + 2 * 86400000);
  const ev = await req('POST', '/api/events', { token: admin, body: { title: { en: `${tag} Holiday` }, type: 'holiday', startAt: inTwoDays, batch: batch._id, allDay: true, remindMinutes: 60 } });
  check('admin adds a holiday', ev.s === 201, `${ev.s} ${ev.j.message || ''}`);
  const tEx = await M.Test.create({ title: { en: `${tag} Mock` }, type: 'full_length', batch: batch._id, questions: [q1._id], status: 'published', scheduledAt: new Date(Date.now() + 3 * 86400000) });
  const cid = crypto.randomUUID();
  const p1 = await req('POST', '/api/student/calendar/personal', { token: s1.token, body: { clientId: cid, title: `${tag} Revise polity`, kind: 'revision', startAt: inTwoDays, remindMinutes: 30 } });
  const p2 = await req('POST', '/api/student/calendar/personal', { token: s1.token, body: { clientId: cid, title: `${tag} Revise polity`, kind: 'revision', startAt: inTwoDays } });
  check('personal entry synced twice is stored once', p1.s === 201 && p2.j.duplicate === true && (await M.PersonalEvent.countDocuments({ student: s1.u._id })) === 1);
  const cal = await req('GET', `/api/student/calendar?from=${new Date().toISOString()}&to=${new Date(Date.now() + 10 * 86400000).toISOString()}`, { token: s1.token });
  const kinds = new Set((cal.j.data || []).filter((x) => JSON.stringify(x.title).includes(tag)).map((x) => x.kind));
  check('calendar merges holiday, test and personal revision', kinds.has('holiday') && kinds.has('test') && kinds.has('revision'), [...kinds].join(','));
  const other = await req('GET', `/api/student/calendar?from=${new Date().toISOString()}&to=${new Date(Date.now() + 10 * 86400000).toISOString()}`, { token: s2.token });
  check("another student never sees someone's personal entry", !(other.j.data || []).some((x) => x.source === 'personal'));
  const up = await req('GET', '/api/student/calendar/upcoming', { token: s1.token });
  check('home "upcoming" gives next exam + events', up.s === 200 && !!up.j.data.nextExam && Array.isArray(up.j.data.events), JSON.stringify(up.j.data?.nextExam?.title));
  const pid = p1.j.data._id;
  check('mark revision done', (await req('PUT', `/api/student/calendar/personal/${pid}`, { token: s1.token, body: { done: true } })).j.data?.done === true);
  check('pending revision list excludes done ones', !((await req('GET', '/api/student/calendar/personal?kind=revision&status=pending', { token: s1.token })).j.data || []).some((x) => x._id === pid));
  check('other student cannot edit it', (await req('PUT', `/api/student/calendar/personal/${pid}`, { token: s2.token, body: { title: 'hack' } })).s === 404);
  check('end before start refused', (await req('POST', '/api/student/calendar/personal', { token: s1.token, body: { title: 'x', startAt: inTwoDays, endAt: new Date() } })).s === 400);

  /* ---------- D. notes ---------- */
  section('D. Notes sync');
  const ncid = crypto.randomUUID();
  const n1 = await req('POST', '/api/student/notes', { token: s1.token, body: { clientId: ncid, title: `${tag} Polity note`, body: 'Article 21 - ગુજરાતી - हिंदी', important: true } });
  const n2 = await req('POST', '/api/student/notes', { token: s1.token, body: { clientId: ncid, title: `${tag} Polity note`, body: 'dup' } });
  check('note created once even if sent twice', n1.s === 201 && n2.j.duplicate === true);
  check('Gujarati / Hindi text kept', n1.j.data?.body?.includes('ગુજરાતી') && n1.j.data.body.includes('हिंदी'));
  const nid = n1.j.data._id;
  const base = n1.j.data.updatedAt;
  await wait(1200);
  const u1 = await req('PUT', `/api/student/notes/${nid}`, { token: s1.token, body: { body: 'edited on phone A', baseUpdatedAt: base } });
  check('edit with current version accepted', u1.s === 200);
  const u2 = await req('PUT', `/api/student/notes/${nid}`, { token: s1.token, body: { body: 'edited on phone B (stale)', baseUpdatedAt: base } });
  check('stale edit -> 409 conflict with the server copy', u2.s === 409 && u2.j.details?.server?.body === 'edited on phone A', String(u2.s));
  const since = new Date().toISOString();
  await wait(50);
  await req('DELETE', `/api/student/notes/${nid}`, { token: s1.token });
  const sync = await req('GET', `/api/student/notes?since=${encodeURIComponent(since)}`, { token: s1.token });
  check('sync reports the delete', (sync.j.data || []).some((x) => x._id === nid && x.deletedAt));
  check('live list hides deleted notes', !((await req('GET', '/api/student/notes', { token: s1.token })).j.data || []).some((x) => x._id === nid));
  check("another student's note list is empty of ours", !((await req('GET', '/api/student/notes', { token: s2.token })).j.data || []).length);

  /* ---------- E. quiz / practice security ---------- */
  section('E. Daily quiz + practice');
  const open = await mkQ({ practice: true });
  const secret = await mkQ({ practice: true }); // opened for practice BUT used in an upcoming exam -> must stay hidden
  await M.Test.create({ title: { en: `${tag} Future exam` }, batch: batch._id, questions: [secret._id], status: 'published', scheduledAt: new Date(Date.now() + 5 * 86400000) });
  await wait(100);
  const pr = await req('GET', `/api/student/quiz/practice?count=30${subject ? `&subject=${subject._id}` : ''}`, { token: s1.token });
  const got = new Set((pr.j.data?.questions || []).map((q) => q._id));
  check('practice offers opened questions', got.has(String(open._id)), `${(pr.j.data?.questions || []).length} questions`);
  check('practice NEVER returns a question of an upcoming test', !got.has(String(secret._id)));
  check('instant feedback refused for that question', (await req('POST', '/api/student/quiz/check', { token: s1.token, body: { question: String(secret._id), selected: 1 } })).s === 404);
  check('practice questions carry no answer key', !JSON.stringify(pr.j.data?.questions || []).includes('correctIndex'));
  const chk = await req('POST', '/api/student/quiz/check', { token: s1.token, body: { question: String(open._id), selected: 1 } });
  check('instant feedback with explanation', chk.s === 200 && chk.j.data.correct === true && !!chk.j.data.explanation, String(chk.s));
  const leak = await req('POST', '/api/student/quiz/check', { token: s1.token, body: { question: String(q2._id), selected: 1 } }); // q2 is only in running tests t1/t2
  check('feedback refused for a question of a running test', leak.s === 404, String(leak.s));
  const daily = await req('GET', '/api/student/quiz/daily', { token: s1.token });
  check('daily quiz served without keys', daily.s === 200 && !JSON.stringify(daily.j.data).includes('correctIndex'));
  const fin = await req('POST', '/api/student/quiz/finish', { token: s1.token, body: { mode: 'daily', items: [{ question: String(open._id), selected: 1 }] } });
  check('daily quiz graded on the server', fin.s === 201 && fin.j.data.correct === 1, `${fin.s} ${fin.j.message || ''}`);
  check('daily quiz only once per day', (await req('POST', '/api/student/quiz/finish', { token: s1.token, body: { mode: 'daily', items: [{ question: String(open._id), selected: 1 }] } })).s === 409);
  const hist = await req('GET', '/api/student/quiz/history', { token: s1.token });
  check('practice history + streak', hist.j.data?.stats?.rounds === 1 && hist.j.data.stats.dailyStreak === 1, JSON.stringify(hist.j.data?.stats && { r: hist.j.data.stats.rounds, d: hist.j.data.stats.dailyStreak }));
  const tg = await req('POST', '/api/questions/practice', { token: teacher || admin, body: { ids: [String(q1._id)], practice: true } });
  check('staff open questions for practice', tg.s === 200 && (await M.Question.findById(q1._id)).practice === true);

  /* ---------- F. study timer ---------- */
  section('F. Study timer');
  const scid = crypto.randomUUID();
  const now = Date.now();
  const sess = { clientId: scid, startedAt: new Date(now - 25 * 60000), endedAt: new Date(now), seconds: 1500, mode: 'pomodoro' };
  const ss1 = await req('POST', '/api/student/study/sessions', { token: s1.token, body: sess });
  const ss2 = await req('POST', '/api/student/study/sessions', { token: s1.token, body: sess });
  check('session stored once', ss1.s === 201 && ss2.j.duplicate === true);
  const log = await M.StudyLog.findOne({ student: s1.u._id });
  check('study hours counted once', log?.seconds === 1500, String(log?.seconds));
  check('inflated seconds are capped to the real span', (await req('POST', '/api/student/study/sessions', { token: s1.token, body: { clientId: crypto.randomUUID(), startedAt: new Date(now - 60000), endedAt: new Date(now), seconds: 99999 } })).j.data?.seconds <= 65);
  check('future session refused', (await req('POST', '/api/student/study/sessions', { token: s1.token, body: { clientId: crypto.randomUUID(), startedAt: new Date(now), endedAt: new Date(now + 3600000) } })).s === 400);
  const sum = await req('GET', '/api/student/study/sessions', { token: s1.token });
  check('weekly report + streak', sum.j.data?.week >= 1500 && sum.j.data.streak >= 1 && sum.j.data.last7.length === 7);

  /* ---------- G. preferences ---------- */
  section('G. Preferences');
  const pf = await req('PUT', '/api/student/prefs', { token: s1.token, body: { mutedNotifications: ['test', 'nonsense', 'general'], dailyStudyTargetMinutes: 180 } });
  check('mute list saved (unknown / general dropped)', JSON.stringify(pf.j.data?.mutedNotifications) === '["test"]' && pf.j.data.dailyStudyTargetMinutes === 180, JSON.stringify(pf.j.data));
  const { recipients } = require('../src/services/push');
  const rc = await recipients({ kind: 'students', students: [s1.u._id] });
  check('push layer reads the mute list', (rc[0]?.mutedNotifications || []).includes('test'));

  /* ---------- H. analytics + search + overview ---------- */
  section('H. Analytics, search, study overview, batch');
  const an = await req('GET', '/api/student/analytics', { token: s1.token });
  check('analytics from real attempts', an.s === 200 && an.j.data.overall.tests >= 1 && an.j.data.overall.average !== null && Array.isArray(an.j.data.tips), JSON.stringify(an.j.data?.overall));
  check('rank shows position only, no names', !an.j.data?.rank || (typeof an.j.data.rank.position === 'number' && !JSON.stringify(an.j.data.rank).includes('name')));
  const empty = await req('GET', '/api/student/analytics', { token: s2.token });
  check('no fake numbers for a student without tests', empty.j.data?.overall?.tests === 0 && empty.j.data.overall.average === null);
  await req('POST', '/api/student/notes', { token: s1.token, body: { clientId: crypto.randomUUID(), title: `${tag} searchable`, body: 'federalism' } });
  const se = await req('GET', `/api/student/search?q=${tag}`, { token: s1.token });
  check('search finds notes, events and tests', (se.j.data?.notes || []).length >= 1 && (se.j.data?.events || []).length >= 1 && (se.j.data?.tests || []).length >= 1, JSON.stringify(Object.fromEntries(Object.entries(se.j.data || {}).map(([k, v]) => [k, v.length]))));
  const se2 = await req('GET', `/api/student/search?q=${tag}`, { token: s2.token });
  check("search never returns another student's notes", (se2.j.data?.notes || []).length === 0);
  check('study overview per subject', (await req('GET', '/api/student/study/overview', { token: s1.token })).j.data?.subjects?.length >= 0);
  check('batch extra (teachers, schedule, announcements)', Array.isArray((await req('GET', '/api/student/batch/extra', { token: s1.token })).j.data?.schedule));
  check('students cannot reach staff doubt API', (await req('GET', '/api/doubts', { token: s1.token })).s === 403);

  await M.Test.deleteOne({ _id: tEx._id });
  console.log(`\n${passes} passed, ${failures} failed`);
  if (!process.argv.includes('--keep')) console.log('cleanup:', JSON.stringify(await require('./cleanup-e2e').cleanup(db)));
  await mongoose.disconnect();
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
