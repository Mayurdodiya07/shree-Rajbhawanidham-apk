/**
 * End-to-end checks for the new modules and the main workflows. WRITES test data, so it only runs against a
 * database whose name ends with _test.
 *
 *   VERIFY_ADMIN_PW=... VERIFY_TEACHER_PW=... node scripts/verify-modules.js --api http://localhost:5000
 *   (MONGO_URI in .env must point at the same *_test database the API uses)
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
const req = async (method, path, { token, body, form, raw = false } = {}) => {
  const r = await fetch(API + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  if (raw) return r;
  let j = {};
  try {
    j = await r.json();
  } catch {
    /* not json */
  }
  return { s: r.status, j };
};
const login = async (id, pw) => (await req('POST', '/api/auth/login', { body: { identifier: id, password: pw } })).j?.data?.token;
const tinyPdf = () => Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const istDay = (offset = 0) => new Date(Date.now() + 5.5 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);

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

  const admin = await login(process.env.VERIFY_ADMIN_ID || 'admin@rajbhavani.com', process.env.VERIFY_ADMIN_PW);
  const teacher = await login(process.env.VERIFY_TEACHER_ID || 'mentor@rajbhavani.com', process.env.VERIFY_TEACHER_PW);
  check('admin + teacher login', !!admin && !!teacher);
  const batch = await M.Batch.findOne({ name: /Arambh/ }) || (await M.Batch.findOne());
  const otherBatch = await M.Batch.findOne({ _id: { $ne: batch._id } });
  const phone = () => `7${crypto.randomInt(100000000, 999999999)}`;
  const mkStudent = async (b = batch) => {
    const pw = `Pw${crypto.randomInt(100000, 999999)}`;
    const u = await M.User.create({ name: `${tag} Student ${crypto.randomInt(100, 999)}`, phone: phone(), password: pw, role: 'student', batch: b._id });
    return { u, pw, token: jwt.sign({ id: u._id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: '30m' }) };
  };

  /* ---------- A. admission -> account -> login ---------- */
  section('A. Admission workflow');
  const adm = await M.Admission.create({ fullName: `${tag} Candidate`, whatsapp: phone(), batch: batch._id, birthDate: new Date('2001-02-03'), payment: { amount: 3000, paidOn: new Date(), screenshot: '/uploads/x.jpg' }, rulesAccepted: true, status: 'pending' });
  const ap = await req('POST', `/api/admissions/${adm._id}/review`, { token: admin, body: { action: 'approve', amount: 3000 } });
  check('admin approves admission -> credentials', ap.s === 200 && !!ap.j.credentials?.password, String(ap.s));
  const sl = await req('POST', '/api/auth/login', { body: { identifier: ap.j.credentials?.loginId, password: ap.j.credentials?.password } });
  check('new student logs in with those credentials', sl.s === 200 && sl.j.data?.user?.role === 'student');
  const admFee = await M.Fee.findOne({ student: sl.j.data?.user?._id });
  check('admission fee payment got a receipt number', !!admFee?.payments?.[0]?.receiptNo, admFee?.payments?.[0]?.receiptNo);
  check('teacher cannot review admissions', (await req('POST', `/api/admissions/${adm._id}/review`, { token: teacher, body: { action: 'reject' } })).s === 403);

  /* ---------- B. fees + receipts ---------- */
  section('B. Fees and receipts');
  const s1 = await mkStudent();
  const s2 = await mkStudent();
  const fc = await req('POST', '/api/fees', { token: admin, body: { student: s1.u._id, batch: batch._id, totalAmount: 10000 } });
  check('admin creates fee', fc.s === 201, String(fc.s));
  const feeId = fc.j.data?._id;
  const before = await req('GET', '/api/dashboard', { token: admin });
  const pay = await req('POST', `/api/fees/${feeId}/payments`, { token: admin, body: { amount: 4000, mode: 'cash', reference: `R-${tag}` } });
  const p1 = pay.j.data?.payments?.[0];
  check('payment recorded with unique receipt number', pay.s === 201 && /^RBSD\/\d{4}-\d{2}\/\d{6}$/.test(p1?.receiptNo || ''), p1?.receiptNo);
  const after = await req('GET', '/api/dashboard', { token: admin });
  check('dashboard "collected" increased by the payment', after.j.data.fees.collected - before.j.data.fees.collected === 4000);
  const rl = await req('GET', `/api/receipts?q=${encodeURIComponent(`R-${tag}`)}`, { token: admin });
  const row = rl.j.data?.[0];
  check('receipt listed for admin with signed PDF link', rl.s === 200 && row?.payment?.receiptNo === p1?.receiptNo && /\?e=\d+&s=/.test(row?.receiptUrl || ''));
  const pdf = await req('GET', row.receiptUrl, { raw: true });
  const pdfBytes = Buffer.from(await pdf.arrayBuffer());
  check('signed receipt link opens a PDF', pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && pdfBytes.slice(0, 4).toString() === '%PDF');
  check('tampered receipt link -> 403', (await req('GET', row.receiptUrl.replace(/s=[\w-]{4}/, 's=AAAA'), { raw: true })).status === 403);
  check('teacher cannot list receipts', (await req('GET', '/api/receipts', { token: teacher })).s === 403);
  const sr = await req('GET', '/student/receipts'.replace(/^/, '/api'), { token: s1.token });
  check('student sees own receipt', sr.s === 200 && sr.j.data.some((x) => x.payment.receiptNo === p1.receiptNo));
  check('student downloads own receipt PDF', (await req('GET', `/api/student/receipts/${feeId}/${p1._id}/pdf`, { token: s1.token, raw: true })).status === 200);
  check("another student cannot open it", (await req('GET', `/api/student/receipts/${feeId}/${p1._id}/pdf`, { token: s2.token })).s === 404);
  const pr = await M.PaymentRequest.create({ student: s1.u._id, fee: feeId, amount: 1000, paidOn: new Date(), screenshot: '/uploads/x.jpg', status: 'pending', reference: `PR-${tag}` });
  check('pending (unverified) screenshot has no receipt', (await req('GET', `/api/receipts?q=PR-${tag}`, { token: admin })).j.data.length === 0);
  await req('POST', `/api/payment-requests/${pr._id}/review`, { token: admin, body: { action: 'approve' } });
  check('after approval it gets a receipt', (await req('GET', `/api/receipts?q=PR-${tag}`, { token: admin })).j.data.length === 1);
  await wait(400);
  check('student notified of the payment (fee notification)', !!(await M.Notification.findOne({ type: 'fee', 'target.students': s1.u._id })));

  /* ---------- C. MCQ test: build -> publish -> attempt -> result ---------- */
  section('C. MCQ test workflow');
  const qs = await M.Question.find({ status: 'published', isActive: { $ne: false }, type: { $in: ['mcq', null] } }).limit(3);
  const tc = await req('POST', '/api/tests', { token: admin, body: { title: { en: `${tag} MCQ` }, type: 'subject', questions: qs.map((q) => q._id), durationMinutes: 10, batch: batch._id, status: 'draft' } });
  check('admin creates draft test', tc.s === 201, `${tc.s} ${tc.j.message || ''}`);
  const testId = tc.j.data?._id;
  const pub = await req('POST', `/api/tests/${testId}/publish`, { token: admin });
  check('test published', pub.s === 200, pub.j.message);
  const listed = await req('GET', '/api/student/tests', { token: s1.token });
  check('student of the batch sees it', listed.j.data?.some((x) => String(x._id) === String(testId)));
  const otherS = await mkStudent(otherBatch);
  check('student of another batch does not', !(await req('GET', '/api/student/tests', { token: otherS.token })).j.data?.some((x) => String(x._id) === String(testId)));
  const st = await req('GET', `/api/student/tests/${testId}/start`, { token: s1.token });
  check('student starts test (no answers sent)', st.s === 200 && st.j.data.questions.length === qs.length && !JSON.stringify(st.j.data.questions).includes('correctIndex'));
  const frozen = await M.Test.findById(testId);
  const answers = frozen.items.map((it) => ({ question: String(it.q), value: it.correctIndex }));
  const sub = await req('POST', `/api/student/tests/${testId}/submit`, { token: s1.token, body: { answers, timeTakenSeconds: 30 } });
  check('submit -> scored', sub.s === 201 && sub.j.data.score === frozen.totalMarks, `${sub.j.data?.score}/${frozen.totalMarks}`);
  check('result available', (await req('GET', `/api/student/attempts/${sub.j.data._id}`, { token: s1.token })).s === 200);
  check('second attempt refused', (await req('GET', `/api/student/tests/${testId}/start`, { token: s1.token })).s === 409);
  await wait(300);
  check('new-test notification created', !!(await M.Notification.findOne({ type: 'test', 'data.id': String(testId) })));
  const t35 = await M.Test.findOne({ 'title.gu': /TEST NO\. 35/ });
  check('Test 35 untouched (no batch, published, 25 questions)', !!t35 && !t35.batch && t35.status === 'published' && t35.items.length === 25);

  /* ---------- D. document test ---------- */
  section('D. Document (original paper) test');
  const fd = new FormData();
  fd.append('file', new Blob([tinyPdf()], { type: 'application/pdf' }), 'paper.pdf');
  const up = await req('POST', '/api/uploads/private', { token: admin, form: fd });
  check('paper uploaded to the private store', up.s === 201 && !!up.j.data?.key);
  const keyFd = new FormData();
  keyFd.append('file', new Blob([tinyPdf()], { type: 'application/pdf' }), 'key.pdf');
  const upKey = await req('POST', '/api/uploads/private', { token: admin, form: keyFd });
  const dc = await req('POST', '/api/tests', { token: admin, body: { title: { en: `${tag} Paper` }, type: 'subject', format: 'document', durationMinutes: 20, batch: batch._id, status: 'draft', paper: { questionCount: 3, optionCount: 4, marks: 1, files: [{ key: up.j.data.key, name: 'paper.pdf' }], keyFiles: [{ key: upKey.j.data.key, name: 'key.pdf' }], answers: [0, 1, 2] } } });
  check('document test created', dc.s === 201, `${dc.s} ${dc.j.message || ''}`);
  const docId = dc.j.data?._id;
  const dp = await req('POST', `/api/tests/${docId}/publish`, { token: admin });
  check('document test published (no AI)', dp.s === 200, dp.j.message);
  check('answer key blocked before submitting', (await req('GET', `/api/student/tests/${docId}/files/key/0`, { token: s1.token })).s === 403);
  check('downloads not available during the test', (await req('GET', `/api/student/tests/${docId}/download/paper/0?purpose=download`, { token: s1.token })).s === 403);
  const ds = await req('GET', `/api/student/tests/${docId}/start`, { token: s1.token });
  check('student starts: paper meta, no key', ds.s === 200 && ds.j.data.paper?.files?.length === 1 && !JSON.stringify(ds.j.data).includes(upKey.j.data.key));
  const paperFile = await req('GET', `/api/student/tests/${docId}/files/paper/0`, { token: s1.token, raw: true });
  check('paper streams in-app (inline, no-store)', paperFile.status === 200 && paperFile.headers.get('cache-control')?.includes('no-store') && paperFile.headers.get('content-disposition')?.startsWith('inline'));
  check('private store not reachable via /uploads', (await req('GET', `/uploads/${up.j.data.key}`, { raw: true })).status === 404);
  const dsub = await req('POST', `/api/student/tests/${docId}/submit`, { token: s1.token, body: { answers: [{ question: 'p1', value: 0 }, { question: 'p2', value: 1 }, { question: 'p3', value: 3 }] } });
  check('submitted: 2 of 3 right', dsub.s === 201 && dsub.j.data.score === 2, String(dsub.j.data?.score));
  check('answer key opens after submitting', (await req('GET', `/api/student/tests/${docId}/files/key/0`, { token: s1.token, raw: true })).status === 200);
  const fix = await req('PUT', `/api/tests/${docId}/document`, { token: admin, body: { answers: [0, 1, 3] } });
  const remarked = await M.Attempt.findById(dsub.j.data._id);
  check('answer key changed -> attempt re-marked', fix.s === 200 && remarked.score === 3, `${fix.s} score=${remarked?.score}`);

  /* ---------- E. academics / syllabus endpoints ---------- */
  section('E. Academics');
  const subj = await req('POST', '/api/subjects', { token: teacher, body: { name: { en: `${tag} Polity` }, paper: 'GS2', isActive: true } });
  check('teacher creates subject', subj.s === 201, subj.j.message);
  for (const p of ['/api/student/subjects', '/api/student/syllabus', '/api/student/roadmap/plan', '/api/student/roadmap', '/api/student/progress']) {
    check(`student ${p} responds`, (await req('GET', p, { token: s1.token })).s === 200);
  }

  /* ---------- F. assignments ---------- */
  section('F. Assignments');
  const t2pw = `T2${crypto.randomInt(100000, 999999)}`;
  const t2 = await M.User.create({ name: `${tag} Teacher Two`, email: `${tag}@t2.test`, password: t2pw, role: 'teacher' });
  const teacher2 = await login(`${tag}@t2.test`, t2pw);
  const due = new Date(Date.now() + 86400e3).toISOString();
  const ac = await req('POST', '/api/assignments', { token: teacher, body: { title: `${tag} Essay`, description: 'Write 250 words', batch: batch._id, dueAt: due, maxMarks: 10, allowLate: false } });
  check('teacher creates assignment', ac.s === 201, ac.j.message);
  const aid = ac.j.data?._id;
  await wait(300);
  check('assignment notification created', !!(await M.Notification.findOne({ type: 'assignment', 'data.id': String(aid) })));
  const sa = await req('GET', '/api/student/assignments', { token: s1.token });
  check('student sees it as pending', sa.j.data?.find((x) => String(x._id) === String(aid))?.state === 'pending');
  check('student of other batch does not', !(await req('GET', '/api/student/assignments', { token: otherS.token })).j.data?.some((x) => String(x._id) === String(aid)));
  const sfd = new FormData();
  sfd.append('text', 'My answer');
  sfd.append('files', new Blob([tinyPdf()], { type: 'application/pdf' }), 'answer.pdf');
  const ss = await req('POST', `/api/student/assignments/${aid}/submit`, { token: s1.token, form: sfd });
  check('student submits with a file', ss.s === 201 && ss.j.data?.files?.length === 1 && ss.j.data.late === false, ss.j.message);
  const sfd2 = new FormData();
  sfd2.append('text', 'Better answer');
  check('resubmit before deadline', (await req('POST', `/api/student/assignments/${aid}/submit`, { token: s1.token, form: sfd2 })).s === 200);
  const subFile = (await M.AssignmentSubmission.findOne({ assignment: aid, student: s1.u._id })).files[0].url;
  check('submitted file is private (no link without signature)', (await req('GET', subFile, { raw: true })).status === 404);
  const subs = await req('GET', `/api/assignments/${aid}/submissions`, { token: teacher });
  const mine = subs.j.data?.rows?.find((r) => String(r.student._id) === String(s1.u._id));
  check('teacher sees submission (signed file link)', mine?.state === 'submitted' && /\?e=\d+&s=/.test(mine.submission.files[0].url));
  check('teacher opens the file via signed link', (await req('GET', mine.submission.files[0].url, { raw: true })).status === 200);
  check('marks above max refused', (await req('PUT', `/api/assignment-submissions/${mine.submission._id}`, { token: teacher, body: { marks: 11 } })).s === 400);
  check('teacher evaluates (8/10 + feedback)', (await req('PUT', `/api/assignment-submissions/${mine.submission._id}`, { token: teacher, body: { marks: 8, feedback: 'Good' } })).s === 200);
  const sd = await req('GET', `/api/student/assignments/${aid}`, { token: s1.token });
  check('student sees marks and feedback', sd.j.data?.state === 'evaluated' && sd.j.data.mySubmission.marks === 8 && sd.j.data.mySubmission.feedback === 'Good');
  const lateA = await M.Assignment.create({ title: `${tag} Late`, batch: batch._id, dueAt: new Date(Date.now() - 3600e3), allowLate: false, status: 'published' });
  const lfd = new FormData();
  lfd.append('text', 'late');
  check('after deadline (late not allowed) -> refused', (await req('POST', `/api/student/assignments/${lateA._id}/submit`, { token: s1.token, form: lfd })).s === 400);
  lateA.allowLate = true;
  await lateA.save();
  const lfd2 = new FormData();
  lfd2.append('text', 'late');
  const lateSub = await req('POST', `/api/student/assignments/${lateA._id}/submit`, { token: s1.token, form: lfd2 });
  check('late allowed -> accepted and flagged late', lateSub.s === 201 && lateSub.j.data.late === true);
  const rep = await req('GET', `/api/assignments-report?batch=${batch._id}`, { token: teacher });
  check('assignment report: late + average counted', rep.s === 200 && rep.j.data.byAssignment.some((x) => String(x._id) === String(lateA._id) && x.late === 1) && rep.j.data.byStudent.find((x) => String(x._id) === String(s1.u._id))?.averagePercent === 80);

  /* ---------- G. attendance ---------- */
  section('G. Attendance');
  const roster = await req('GET', `/api/attendance/sheet?batch=${batch._id}`, { token: teacher });
  check('teacher opens today\'s sheet', roster.s === 200 && roster.j.data.canEdit === true && roster.j.data.rows.length > 0);
  const recs = roster.j.data.rows.map((r) => ({ student: r._id, status: String(r._id) === String(s1.u._id) ? 'absent' : 'present' }));
  const sv = await req('PUT', '/api/attendance/sheet', { token: teacher, body: { batch: batch._id, date: istDay(), records: recs } });
  check('teacher saves today', sv.s === 201 || sv.s === 200, sv.j.message);
  check('teacher cannot mark yesterday', (await req('PUT', '/api/attendance/sheet', { token: teacher, body: { batch: batch._id, date: istDay(-1), records: recs } })).s === 403);
  check('nobody marks the future', (await req('PUT', '/api/attendance/sheet', { token: admin, body: { batch: batch._id, date: istDay(1), records: recs } })).s === 400);
  check('student from another batch rejected', (await req('PUT', '/api/attendance/sheet', { token: teacher, body: { batch: batch._id, date: istDay(), records: [{ student: otherS.u._id, status: 'present' }] } })).s === 400);
  await req('PUT', '/api/attendance/sheet', { token: admin, body: { batch: batch._id, date: istDay(-1), records: recs.map((r) => ({ ...r, status: 'present' })) } });
  const corr = await req('PUT', '/api/attendance/sheet', { token: admin, body: { batch: batch._id, date: istDay(-1), records: [{ student: s1.u._id, status: 'leave' }], reason: 'Medical leave' } });
  const ysheet = await M.Attendance.findOne({ batch: batch._id, date: istDay(-1) });
  check('admin corrects yesterday; change logged with reason', corr.s === 200 && ysheet.corrections.some((c) => String(c.student) === String(s1.u._id) && c.from === 'present' && c.to === 'leave' && c.reason === 'Medical leave'));
  const ar = await req('GET', `/api/attendance/report?batch=${batch._id}&from=${istDay(-1)}&to=${istDay()}`, { token: teacher });
  const me = ar.j.data?.rows?.find((r) => String(r._id) === String(s1.u._id));
  check('report: 1 absent + 1 leave = 0%', me?.absent === 1 && me?.leave === 1 && me?.percentage === 0, JSON.stringify(me));
  const sAtt = await req('GET', '/api/student/attendance', { token: s1.token });
  check('student sees own attendance', sAtt.s === 200 && sAtt.j.data.overall.days === 2);
  check('student cannot use staff attendance API', (await req('GET', `/api/attendance/sheet?batch=${batch._id}`, { token: s1.token })).s === 403);
  const dash = await req('GET', '/api/dashboard', { token: admin });
  check('dashboard today\'s attendance counts the sheet', dash.j.data.attendanceToday.batchesMarked >= 1 && dash.j.data.attendanceToday.absent >= 1);
  // teacher scope: batch assigned to teacher two -> the first teacher is refused
  await M.Batch.updateOne({ _id: otherBatch._id }, { $set: { teachers: [t2._id] } });
  check('teacher not assigned to a batch is refused', (await req('GET', `/api/attendance/sheet?batch=${otherBatch._id}`, { token: teacher })).s === 403);
  check('assigned teacher allowed', (await req('GET', `/api/attendance/sheet?batch=${otherBatch._id}`, { token: teacher2 })).s === 200);
  check('teacher cannot assign teachers to a batch', (await req('PUT', `/api/batches/${otherBatch._id}`, { token: teacher, body: { teachers: [] } })).s === 200 && (await M.Batch.findById(otherBatch._id)).teachers.length === 1);
  await M.Batch.updateOne({ _id: otherBatch._id }, { $set: { teachers: [] } });

  /* ---------- H. enquiries ---------- */
  section('H. Admission enquiries');
  const el = await req('GET', '/api/enquiries?limit=5', { token: admin });
  check('274 imported enquiries listed', el.s === 200 && el.j.summary.total >= 274);
  const withA = await M.Enquiry.findOne({ aadhaarLast4: { $exists: true } });
  const one = await req('GET', `/api/enquiries/${withA._id}`, { token: admin });
  check('Aadhaar masked, encrypted value never sent', /^XXXX-XXXX-\d{4}$/.test(one.j.data.aadhaar) && !JSON.stringify(one.j).includes('aadhaarEnc') && !JSON.stringify(el.j).includes('v1:'));
  const raw = await M.Enquiry.collection.findOne({ _id: withA._id });
  check('database holds only encrypted Aadhaar', /^v1:/.test(raw.aadhaarEnc) && !/\b\d{12}\b/.test(JSON.stringify({ ...raw, legacy: undefined })));
  const rv = await req('GET', `/api/enquiries/${withA._id}/aadhaar`, { token: admin });
  check('admin reveals full number (audited)', rv.s === 200 && /^\d{4} \d{4} \d{4}$/.test(rv.j.data.aadhaar) && rv.j.data.aadhaar.endsWith(withA.aadhaarLast4) && !!(await M.AuditLog.findOne({ entity: 'Enquiry', action: 'view', entityId: withA._id })));
  check('teacher has no enquiry access', (await req('GET', `/api/enquiries/${withA._id}/aadhaar`, { token: teacher })).s === 403);
  const dupE = await req('POST', '/api/enquiries', { token: admin, body: { fullName: `${tag} Dup`, mobile: s1.u.phone } });
  check('convert refused when phone already has an account', (await req('POST', `/api/enquiries/${dupE.j.data._id}/convert`, { token: admin, body: { batch: batch._id } })).s === 409);
  const ne = await req('POST', '/api/enquiries', { token: admin, body: { fullName: `${tag} New Lead`, mobile: phone(), source: 'phone', aadhaar: '1234 5678 9012' } });
  check('new enquiry with Aadhaar stored masked', ne.s === 201 && ne.j.data.aadhaar === 'XXXX-XXXX-9012');
  check('follow-up added', (await req('POST', `/api/enquiries/${ne.j.data._id}/follow-ups`, { token: admin, body: { note: 'Called, interested', status: 'interested', nextFollowUpAt: istDay(2) } })).s === 201);
  const conv = await Promise.all(Array.from({ length: 5 }, () => req('POST', `/api/enquiries/${ne.j.data._id}/convert`, { token: admin, body: { batch: batch._id } })));
  const okConv = conv.filter((c) => c.s === 201);
  const accounts = await M.User.countDocuments({ phone: (await M.Enquiry.findById(ne.j.data._id)).mobile });
  check('5 simultaneous conversions -> exactly 1 account', okConv.length === 1 && accounts === 1, `${conv.map((c) => c.s)} accounts=${accounts}`);
  check('converted student can log in', (await req('POST', '/api/auth/login', { body: { identifier: okConv[0]?.j.credentials?.loginId, password: okConv[0]?.j.credentials?.password } })).s === 200);
  const convFee = await M.Fee.findOne({ student: okConv[0]?.j.data?.studentId });
  check('fee plan created without any payment', !batch.totalFee || (convFee && convFee.payments.length === 0));

  /* ---------- I. notifications ---------- */
  section('I. Notifications');
  const nc = await req('POST', '/api/notices', { token: admin, body: { title: { en: `${tag} Holiday notice` }, body: { en: 'Closed tomorrow' }, audience: 'all', isPublished: true } });
  await wait(400);
  check('notice -> automatic notification', nc.s === 201 && !!(await M.Notification.findOne({ type: 'notice', 'data.id': String(nc.j.data._id) })));
  const inbox = await req('GET', '/api/student/notifications', { token: s1.token });
  check('student inbox shows it', inbox.s === 200 && inbox.j.data.some((n) => n.data?.id === String(nc.j.data._id)));
  const mp = await req('POST', '/api/push', { token: admin, body: { title: { en: `${tag} Manual`, gu: 'ટેસ્ટ' }, body: { en: 'Hello' }, target: { kind: 'batch', batch: batch._id }, type: 'general' } });
  check('manual push saved (Firebase not configured -> inbox only)', mp.s === 201 && ['not_configured', 'no_devices', 'sent', 'partial'].includes(mp.j.data.status), mp.j.data?.status);
  check('teacher cannot send manual push', (await req('POST', '/api/push', { token: teacher, body: { title: { en: 'x' } } })).s === 403);
  check('other batch student does not get the batch push', !(await req('GET', '/api/student/notifications', { token: otherS.token })).j.data.some((n) => String(n._id) === String(mp.j.data._id)));
  const token = `fcm_${tag}_${crypto.randomBytes(16).toString('hex')}`;
  await req('POST', '/api/student/devices', { token: s1.token, body: { token, platform: 'android', lang: 'gu' } });
  check('device token registered', (await M.User.findById(s1.u._id)).devices.some((d) => d.token === token && d.lang === 'gu'));
  await req('POST', '/api/student/devices', { token: s2.token, body: { token, platform: 'android' } });
  check('same phone signing in as another student moves the token', !(await M.User.findById(s1.u._id)).devices.some((d) => d.token === token) && (await M.User.findById(s2.u._id)).devices.some((d) => d.token === token));
  await req('DELETE', `/api/student/devices?token=${encodeURIComponent(token)}`, { token: s2.token });
  check('logout removes token', !(await M.User.findById(s2.u._id)).devices.some((d) => d.token === token));

  /* ---------- J. archive + dashboard + permissions ---------- */
  section('J. Archive, dashboard, permissions');
  check('14 orphan fees + 2 attempts archived', (await M.ArchivedRecord.countDocuments({ collectionName: 'fees' })) === 14 && (await M.ArchivedRecord.countDocuments({ collectionName: 'attempts' })) === 2);
  const live = new Set((await M.User.find({}).distinct('_id')).map(String));
  check('no orphan fees left', (await M.Fee.find({}).select('student')).every((f) => live.has(String(f.student))));
  const td = await req('GET', '/api/dashboard', { token: teacher });
  check('teacher dashboard: no fees, no enquiries', td.j.data.fees === null && td.j.data.enquiries === null);
  const ad = await req('GET', '/api/dashboard', { token: admin });
  check('admin dashboard enquiries = database count', ad.j.data.enquiries.total === (await M.Enquiry.countDocuments()));
  for (const [m, p] of [['GET', '/api/staff'], ['GET', '/api/reports/audit'], ['PUT', '/api/ai/settings'], ['PUT', '/api/settings/app'], ['POST', '/api/fees'], ['GET', '/api/enquiries'], ['GET', '/api/receipts']]) {
    check(`teacher ${m} ${p} -> 403`, (await req(m, p, { token: teacher, body: m === 'GET' ? undefined : {} })).s === 403);
  }
  for (const p of ['/api/attendance/today', '/api/assignments', '/api/enquiries', '/api/push']) check(`student ${p} -> 403`, (await req('GET', p, { token: s1.token })).s === 403);

  // remove everything this run created, so test data never appears in the apps (--keep to inspect it)
  if (!process.argv.includes('--keep')) console.log('cleanup:', JSON.stringify(await require('./cleanup-e2e').cleanup(db)));
  await mongoose.disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
