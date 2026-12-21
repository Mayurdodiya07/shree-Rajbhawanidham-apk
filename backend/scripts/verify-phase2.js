/**
 * Phase 2 security / integrity verification.
 *
 *   Read-only (safe on the real database):
 *     VERIFY_ADMIN_PW=... VERIFY_TEACHER_PW=... node scripts/verify-phase2.js --api http://localhost:5000
 *   Read + write tests (ONLY against a copy whose name ends with _test):
 *     ... node scripts/verify-phase2.js --api http://localhost:5001 --db rajbhawanidham_test --write
 *
 * Optional: VERIFY_ADMIN_ID / VERIFY_TEACHER_ID (login e-mail or phone), VERIFY_OLD_JWT_SECRET (checks old tokens are dead).
 * Prints PASS / FAIL per check and exits 1 if anything failed.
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
const WRITE = process.argv.includes('--write');
const baseUri = process.env.MONGO_URI;
const dbName = arg('--db', null);
if (WRITE && !(dbName && dbName.endsWith('_test'))) {
  console.error('Write tests only run against a database whose name ends with _test (pass --db <name>_test).');
  process.exit(1);
}

let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const req = async (method, path, { token, body, headers = {}, raw = false } = {}) => {
  const r = await fetch(API + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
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

(async () => {
  // connect to the same database the API under test uses
  const uri = dbName ? baseUri.replace(/\/([^/?]+)(\?|$)/, `/${dbName}$2`) : baseUri;
  await mongoose.connect(uri);
  const M = require('../src/models');
  const db = mongoose.connection.db;
  console.log(`API ${API}  DB ${db.databaseName}  mode ${WRITE ? 'read+write' : 'read-only'}\n`);

  const admin = await login(process.env.VERIFY_ADMIN_ID || 'admin@rajbhavani.com', process.env.VERIFY_ADMIN_PW);
  const teacher = await login(process.env.VERIFY_TEACHER_ID || 'mentor@rajbhavani.com', process.env.VERIFY_TEACHER_PW);
  check('admin login', !!admin);
  check('teacher login', !!teacher);
  const stu = await M.User.findOne({ role: 'student', status: 'active' });
  const student = jwt.sign({ id: stu._id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: '10m' });

  /* ---------- 1. role policy ---------- */
  console.log('\n# Roles');
  const ADMIN_ONLY = ['/api/fees', '/api/payment-requests', '/api/gateway-payments', '/api/admissions', '/api/payment-accounts', '/api/settings/app', '/api/settings/admission', '/api/staff', '/api/ai/settings', '/api/reports/audit'];
  for (const p of ADMIN_ONLY) {
    const [a, t, s, n] = await Promise.all([admin, teacher, student, null].map((tok) => req('GET', p, { token: tok })));
    check(`GET ${p}: admin 200, teacher 403, student 403, anonymous 401`, a.s === 200 && t.s === 403 && s.s === 403 && n.s === 401, `${a.s}/${t.s}/${s.s}/${n.s}`);
  }
  for (const p of ['/api/students', '/api/tests', '/api/questions', '/api/materials', '/api/submissions', '/api/reports/batch']) {
    const [t, s] = await Promise.all([teacher, student].map((tok) => req('GET', p, { token: tok })));
    check(`GET ${p}: teacher 200, student 403`, t.s === 200 && s.s === 403, `${t.s}/${s.s}`);
  }
  const td = await req('GET', '/api/dashboard', { token: teacher });
  check('teacher dashboard has no fee figures', td.s === 200 && td.j.data.fees === null && td.j.data.monthlyCollection.length === 0 && !td.j.data.recentActivity.some((a) => a.type === 'payment'));
  const tn = await req('GET', '/api/notifications', { token: teacher });
  check('teacher notifications: no admissions / payments', tn.s === 200 && tn.j.data.items.every((i) => i.type === 'answer') && tn.j.data.pending.admissions === 0);
  const ts = await req('GET', '/api/search?q=a', { token: teacher });
  check('teacher search: no fee results', ts.s === 200 && !JSON.stringify(ts.j).includes('"group":"fees","items":[{'));
  const to = await req('GET', `/api/students/${stu._id}/overview`, { token: teacher });
  check('teacher student overview: no fee', to.s === 200 && to.j.data.fee === undefined);
  const ao = await req('GET', `/api/students/${stu._id}/overview`, { token: admin });
  check('admin student overview: fee present', ao.s === 200 && 'fee' in ao.j.data);
  for (const [m, p, b] of [['POST', '/api/fees', {}], ['POST', '/api/admissions/000000000000000000000000/review', { action: 'approve' }], ['POST', '/api/payment-requests/000000000000000000000000/review', { action: 'approve' }], ['PUT', '/api/settings/app', {}], ['DELETE', '/api/students/000000000000000000000000']]) {
    const r = await req(m, p, { token: teacher, body: b });
    check(`teacher ${m} ${p} -> 403`, r.s === 403, String(r.s));
  }
  const as = await req('GET', '/api/student/home', { token: admin });
  check('admin token on student API -> 403', as.s === 403);
  if (process.env.VERIFY_OLD_JWT_SECRET) {
    const old = jwt.sign({ id: stu._id, role: 'student' }, process.env.VERIFY_OLD_JWT_SECRET, { expiresIn: '10m' });
    const r = await req('GET', '/api/student/home', { token: old });
    check('token signed with the OLD secret is rejected', r.s === 401, String(r.s));
  }

  /* ---------- 2. private files ---------- */
  console.log('\n# Files');
  const adm = await M.Admission.findOne({ 'documents.0': { $exists: true } });
  const privPath = adm?.documents?.[0]?.url;
  const banner = await M.Banner.findOne({ image: /^\/uploads\// });
  if (privPath) {
    const name = privPath.slice(9);
    const st = async (path, opts) => (await req('GET', path, { ...opts, raw: true })).status;
    check('admission document, no login -> blocked', (await st(privPath)) === 404);
    check('admission document, forged signature -> 403', (await st(`${privPath}?e=9999999999&s=AAAAAAAAAAAAAAAAAAAAAAAAAAA`)) === 403);
    check('admission document, student token -> blocked', (await st(privPath, { token: student })) === 404);
    check('admission document, staff token -> 200', (await st(privPath, { token: admin })) === 200);
    const list = await req('GET', '/api/admissions', { token: admin });
    const signed = JSON.stringify(list.j).match(new RegExp(`/uploads/${name.replace(/[.]/g, '\\.')}\\?e=\\d+&s=[\\w-]+`));
    check('admin API returns a signed link', !!signed);
    if (signed) {
      check('signed link opens without login', (await st(signed[0])) === 200);
      const tampered = signed[0].replace(/e=(\d+)/, (m, e) => `e=${Number(e) + 86400}`);
      check('signed link with changed expiry -> 403', (await st(tampered)) === 403);
    }
    const { signName } = require('../src/utils/fileAccess');
    const past = Math.floor(Date.now() / 1000) - 60;
    const expSig = crypto.createHmac('sha256', process.env.FILE_URL_SECRET || crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('rbsd-file-links').digest('hex')).update(`${name}.${past}`).digest('base64url').slice(0, 27);
    check('expired signed link -> 403', (await st(`${privPath}?e=${past}&s=${expSig}`)) === 403);
    check('signName() output opens', (await st(signName(name))) === 200);
  } else console.log('SKIP  no admission document in this database');
  const pay = await M.PaymentRequest.findOne({ screenshot: /^\/uploads\// });
  if (pay) check('payment screenshot, no login -> blocked', (await req('GET', pay.screenshot, { raw: true })).status === 404);
  if (banner) check('public banner, no login -> 200', (await req('GET', banner.image, { raw: true })).status === 200);
  check('path traversal ../.env -> 404', (await req('GET', '/uploads/..%2f.env', { raw: true })).status === 404);
  check('private/ folder not reachable', (await req('GET', '/uploads/..%2fprivate%2f.gitkeep', { raw: true })).status === 404);
  check('unlinked upload (no record) -> blocked', (await req('GET', '/uploads/1795680193137-2b400737476d.pdf', { raw: true })).status === 404);
  const me = await req('GET', '/api/auth/me', { token: student });
  if (me.j.data?.avatar?.startsWith('/uploads/')) {
    check("student's own photo link is signed", /\?e=\d+&s=/.test(me.j.data.avatar));
    check("student's own photo opens", (await req('GET', me.j.data.avatar, { raw: true })).status === 200);
  }
  const vids = await M.Material.find({ url: /^\/uploads\/.*\.mp4$/ }).limit(1);
  if (vids[0]) {
    const { signName } = require('../src/utils/fileAccess');
    const r = await req('GET', signName(vids[0].url.slice(9)), { raw: true, headers: { Range: 'bytes=0-99' } });
    check('signed video supports Range (in-app player)', r.status === 206, String(r.status));
  }

  /* ---------- 3. dashboard fee totals ---------- */
  console.log('\n# Dashboard');
  const live = await M.User.find({ role: 'student' }).distinct('_id');
  const fees = await M.Fee.find({ student: { $in: live } });
  const want = fees.reduce((a, f) => ({ total: a.total + f.netAmount, collected: a.collected + f.paidAmount, pending: a.pending + f.dueAmount }), { total: 0, collected: 0, pending: 0 });
  const dash = await req('GET', '/api/dashboard', { token: admin });
  check('dashboard fees = existing students only', JSON.stringify(dash.j.data.fees) === JSON.stringify(want), `${JSON.stringify(dash.j.data.fees)} vs ${JSON.stringify(want)}`);
  const t35 = await M.Test.findOne({ 'title.gu': /TEST NO\. 35/ });
  check('Test 35 unchanged (all batches, published)', !!t35 && !t35.batch && t35.status === 'published');

  /* ---------- 4. write tests (test database only) ---------- */
  if (WRITE) {
    console.log('\n# Writes (test database)');
    const tag = `verify-${Date.now()}`;
    const batch = await M.Batch.findOne();
    const mkStudent = (n) => M.User.create({ name: `${tag}-${n}`, phone: `9${String(Date.now()).slice(-8)}${n}`.slice(0, 10), password: crypto.randomBytes(8).toString('hex'), role: 'student', batch: batch._id });

    // safe delete
    const withFee = await M.Fee.findOne({ student: { $in: live } });
    const d1 = await req('DELETE', `/api/students/${withFee.student}`, { token: admin });
    check('delete student with fee records -> 409, kept', d1.s === 409 && !!(await M.User.exists({ _id: withFee.student })), d1.j.message);
    const lone = await mkStudent(1);
    await M.Bookmark.create({ student: lone._id, material: (await M.Material.findOne())._id });
    const d2 = await req('DELETE', `/api/students/${lone._id}`, { token: admin });
    check('delete student without records -> 200, personal rows removed', d2.s === 200 && !(await M.User.exists({ _id: lone._id })) && !(await M.Bookmark.exists({ student: lone._id })));

    // concurrent manual payments cannot exceed the balance
    const s2 = await mkStudent(2);
    const fee = await M.Fee.create({ student: s2._id, batch: batch._id, totalAmount: 1000 });
    const r5 = await Promise.all(Array.from({ length: 5 }, () => req('POST', `/api/fees/${fee._id}/payments`, { token: admin, body: { amount: 400, mode: 'cash' } })));
    const f2 = await M.Fee.findById(fee._id);
    check('5 simultaneous 400 payments on a 1000 fee -> exactly 2 recorded', r5.filter((r) => r.s === 201).length === 2 && f2.payments.length === 2 && f2.paidAmount === 800 && f2.dueAmount === 200, `${r5.map((r) => r.s)} paid=${f2.paidAmount} due=${f2.dueAmount} status=${f2.status}`);

    // concurrent approvals of one payment screenshot
    const pr = await M.PaymentRequest.create({ student: s2._id, fee: fee._id, amount: 100, paidOn: new Date(), screenshot: '/uploads/x.jpg', status: 'pending' });
    const ra = await Promise.all(Array.from({ length: 5 }, () => req('POST', `/api/payment-requests/${pr._id}/review`, { token: admin, body: { action: 'approve' } })));
    const f3 = await M.Fee.findById(fee._id);
    check('5 simultaneous approvals of one screenshot -> credited once', ra.filter((r) => r.s === 200).length === 1 && f3.payments.length === 3 && f3.paidAmount === 900, `${ra.map((r) => r.s)} paid=${f3.paidAmount}`);
    const pr2 = await M.PaymentRequest.create({ student: s2._id, fee: fee._id, amount: 500, paidOn: new Date(), screenshot: '/uploads/x.jpg', status: 'pending' });
    const rb = await req('POST', `/api/payment-requests/${pr2._id}/review`, { token: admin, body: { action: 'approve' } });
    check('approval above the balance -> 400, request stays pending', rb.s === 400 && (await M.PaymentRequest.findById(pr2._id)).status === 'pending', rb.j.message);

    // concurrent approvals of one admission
    const ad = await M.Admission.create({
      fullName: `${tag} Candidate`, whatsapp: `8${String(Date.now()).slice(-9)}`, batch: batch._id, birthDate: new Date('2000-01-01'),
      payment: { amount: 5000, paidOn: new Date(), screenshot: '/uploads/x.jpg' }, rulesAccepted: true, status: 'pending',
    }).catch((e) => ({ err: e.message }));
    if (ad.err) console.log(`SKIP  admission race (could not create test admission: ${ad.err})`);
    else {
      const rr = await Promise.all(Array.from({ length: 5 }, () => req('POST', `/api/admissions/${ad._id}/review`, { token: admin, body: { action: 'approve', amount: 5000 } })));
      const users = await M.User.countDocuments({ phone: ad.whatsapp });
      const createdUser = await M.User.findOne({ phone: ad.whatsapp });
      const feesN = createdUser ? await M.Fee.countDocuments({ student: createdUser._id }) : 0;
      check('5 simultaneous admission approvals -> 1 account, 1 fee', rr.filter((r) => r.s === 200).length === 1 && users === 1 && feesN === 1, `${rr.map((r) => r.s)} users=${users} fees=${feesN}`);
      const t1 = await req('POST', `/api/admissions/${ad._id}/review`, { token: teacher, body: { action: 'reject' } });
      check('teacher cannot review admissions', t1.s === 403);
    }

    // Razorpay settlement: verify + webhook arriving together credit once; real money above the balance is still recorded
    const rzp = require('../src/services/razorpay');
    const s3 = await mkStudent(3);
    const fee3 = await M.Fee.create({ student: s3._id, batch: batch._id, totalAmount: 1000 });
    const gp = await M.GatewayPayment.create({ student: s3._id, fee: fee3._id, amount: 600, orderId: `order_${tag}` });
    const entity = { id: `pay_${tag}`, order_id: gp.orderId, status: 'captured', amount: 60000, method: 'upi' };
    await Promise.all([rzp.settle(entity), rzp.settle(entity), rzp.settle(entity)]);
    const f4 = await M.Fee.findById(fee3._id);
    check('Razorpay captured x3 (verify + webhook) -> credited once', f4.payments.length === 1 && f4.paidAmount === 600, `payments=${f4.payments.length}`);
    const gp2 = await M.GatewayPayment.create({ student: s3._id, fee: fee3._id, amount: 600, orderId: `order2_${tag}` });
    await rzp.settle({ ...entity, id: `pay2_${tag}`, order_id: gp2.orderId });
    const f5 = await M.Fee.findById(fee3._id);
    check('Razorpay payment above balance is recorded, not lost', f5.paidAmount === 1200 && f5.dueAmount === 0 && f5.status === 'paid', `paid=${f5.paidAmount} due=${f5.dueAmount}`);
    const wrong = await M.GatewayPayment.create({ student: s3._id, fee: fee3._id, amount: 600, orderId: `order3_${tag}` });
    const mis = await rzp.settle({ ...entity, id: `pay3_${tag}`, order_id: wrong.orderId, amount: 100 }).catch((e) => e);
    check('Razorpay amount mismatch is refused', mis instanceof Error && (await M.Fee.findById(fee3._id)).payments.length === 2);

    // a signed link sent back in a form is stored as the plain path
    if (banner) {
      const { signName } = require('../src/utils/fileAccess');
      const u = await req('PUT', `/api/banners/${banner._id}`, { token: admin, body: { image: signName(banner.image.slice(9)) } });
      const stored = (await M.Banner.findById(banner._id)).image;
      check('signed link saved back -> stored as plain /uploads path', u.s === 200 && stored === banner.image, stored);
    }
  }

  await mongoose.disconnect();
  console.log(`\n${failures ? `${failures} CHECK(S) FAILED` : 'ALL CHECKS PASSED'}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e);
  process.exit(1);
});
