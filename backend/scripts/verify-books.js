/**
 * End-to-end checks for Books & Material Management: inventory, purchases, single / bulk issue, duplicate and
 * negative-stock protection (also under parallel requests), returns, damage, adjustments, cancellations, the
 * never-edited stock ledger, student-wise / batch-wise reports, slip PDF + acknowledgement, permissions and the
 * separate digital material access log. Finishes with a ledger reconciliation of the test items.
 * WRITES test data (tagged e2e<digits>, removed at the end unless --keep), so it only runs against a *_test database.
 *
 *   node scripts/verify-books.js --api http://localhost:5000
 *   node scripts/verify-books.js --reconcile-only      (checks every item in the database, writes nothing)
 */
require('dotenv').config({ quiet: true });
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { cleanup } = require('./cleanup-e2e');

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
const call = async (method, path, { token, body } = {}) => {
  const r = await fetch(API + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = {};
  try {
    j = await r.json();
  } catch {
    /* pdf / not json */
  }
  return { s: r.status, j, type: r.headers.get('content-type') || '' };
};
const sign = (u) => jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '30m' });

/** ledger sum == live stock, and holdings == copies out, for the given items (all items when none given) */
const reconcile = async (M, itemIds) => {
  const f = itemIds ? { _id: { $in: itemIds } } : {};
  const items = await M.BookItem.find(f).select('code title stock').lean();
  const problems = [];
  for (const it of items) {
    const [led] = await M.BookTxn.aggregate([{ $match: { item: it._id } }, { $group: { _id: null, sum: { $sum: '$qty' }, n: { $sum: 1 } } }]);
    if ((led?.sum || 0) !== it.stock) problems.push(`${it.code}: stock ${it.stock} but ledger adds up to ${led?.sum || 0}`);
    const out = await M.BookIssue.aggregate([
      { $match: { item: it._id, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$student', out: { $sum: { $subtract: ['$qty', '$returnedQty'] } } } },
    ]);
    const hold = new Map((await M.BookHolding.find({ item: it._id }).lean()).map((h) => [String(h.student), h.held]));
    out.forEach((o) => {
      if ((hold.get(String(o._id)) || 0) !== o.out) problems.push(`${it.code}: student ${o._id} holds ${hold.get(String(o._id)) || 0}, issue records say ${o.out}`);
      hold.delete(String(o._id));
    });
    hold.forEach((v, k) => v !== 0 && problems.push(`${it.code}: student ${k} holding ${v} without issue records`));
  }
  return { items: items.length, problems };
};

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const M = require('../src/models');

  if (process.argv.includes('--reconcile-only')) {
    const r = await reconcile(M);
    console.log(`Checked ${r.items} item(s).`);
    r.problems.forEach((p) => console.log(`MISMATCH  ${p}`));
    console.log(r.problems.length ? `${r.problems.length} problem(s) found` : 'Stock, ledger and holdings all agree.');
    await mongoose.disconnect();
    process.exit(r.problems.length ? 1 : 0);
  }

  if (!/_test$/i.test(db.databaseName)) {
    console.error(`Refusing: "${db.databaseName}" is not a *_test database.`);
    process.exit(1);
  }
  const tag = `e2e${Date.now().toString().slice(-7)}`;
  console.log(`API ${API}  DB ${db.databaseName}  tag ${tag}`);

  const adminUser = await M.User.findOne({ role: 'admin', status: 'active' });
  const teacherUser = await M.User.findOne({ role: 'teacher', status: 'active' });
  const admin = sign(adminUser);
  const teacher = teacherUser ? sign(teacherUser) : null;
  const teacherHadAccess = !!teacherUser?.canManageBooks;
  const batch = await M.Batch.findOne();
  const phone = () => `7${crypto.randomInt(100000000, 999999999)}`;
  const mkStudent = async (extra = {}) => {
    const u = await M.User.create({ name: `${tag} Student ${crypto.randomInt(100, 999)}`, phone: phone(), password: `Pw${crypto.randomInt(100000, 999999)}`, role: 'student', batch: batch._id, ...extra });
    return { u, token: sign(u), id: String(u._id) };
  };
  const [s1, s2, s3, s4] = [await mkStudent(), await mkStudent(), await mkStudent(), await mkStudent()];
  const sOff = await mkStudent({ status: 'inactive' });
  const rid = () => `${tag}-${crypto.randomBytes(4).toString('hex')}`;
  const stockOf = async (id) => (await M.BookItem.findById(id)).stock;
  const heldOf = async (st, item) => (await M.BookHolding.findOne({ student: st, item }))?.held || 0;
  const testItems = [];

  try {
    section('permissions');
    check('no login -> 401', (await call('GET', '/api/books/summary')).s === 401);
    check('student -> 403', (await call('GET', '/api/books/summary', { token: s1.token })).s === 403);
    if (teacher) {
      await M.User.updateOne({ _id: teacherUser._id }, { $set: { canManageBooks: false } });
      check('teacher without access -> 403', (await call('GET', '/api/books/summary', { token: teacher })).s === 403);
      await M.User.updateOne({ _id: teacherUser._id }, { $set: { canManageBooks: true } });
      check('teacher allowed by admin -> 200', (await call('GET', '/api/books/summary', { token: teacher })).s === 200);
    }
    check('admin -> 200', (await call('GET', '/api/books/summary', { token: admin })).s === 200);

    section('inventory');
    let r = await call('POST', '/api/books/items', { token: admin, body: { title: `${tag} Polity book`, type: 'book', category: `${tag} GPSC`, batches: [batch._id], price: 250, perStudent: 1, openingStock: 5 } });
    const A = r.j.data;
    check('create item with opening stock', r.s === 201 && A.stock === 5 && /^BK-\d{4,}$/.test(A.code), `${r.s} ${A?.code} stock ${A?.stock}`);
    testItems.push(A._id);
    r = await call('POST', '/api/books/items', { token: admin, body: { title: `${tag} Notes set`, type: 'printed_notes', batches: [batch._id], perStudent: 2, openingStock: 1 } });
    const B = r.j.data;
    testItems.push(B._id);
    check('second item (2 per student, stock 1)', r.s === 201 && B.stock === 1);
    r = await call('POST', '/api/books/items', { token: admin, body: { title: `${tag} Bad`, openingStock: -3 } });
    check('negative opening stock refused', r.s === 400);
    r = await call('PUT', `/api/books/items/${A._id}`, { token: admin, body: { stock: 999, totals: { issued: 0 }, author: 'M. Laxmikanth' } });
    check('edit cannot touch stock', r.s === 200 && r.j.data.stock === 5 && r.j.data.author === 'M. Laxmikanth');
    check('opening stock is in the ledger', (await M.BookTxn.countDocuments({ item: A._id, kind: 'opening', qty: 5, stockAfter: 5 })) === 1);

    section('purchase / stock-in');
    const pReq = rid();
    r = await call('POST', '/api/books/purchases', { token: admin, body: { supplier: `${tag} Supplier`, invoiceNo: 'INV-1', requestId: pReq, lines: [{ item: A._id, qty: 10, unitCost: 180 }] } });
    const P = r.j.data;
    check('purchase adds stock', r.s === 201 && (await stockOf(A._id)) === 15 && P.total === 1800 && /^PO-\d{4}-\d{4}$/.test(P.purchaseNo), `${r.s} ${r.j.message || ''}`);
    r = await call('POST', '/api/books/purchases', { token: admin, body: { supplier: `${tag} Supplier`, requestId: pReq, lines: [{ item: A._id, qty: 10, unitCost: 180 }] } });
    check('same purchase submitted twice -> refused, no extra stock', r.s === 409 && (await stockOf(A._id)) === 15);
    r = await call('POST', '/api/books/purchases', { token: admin, body: { lines: [{ item: A._id, qty: 2 }, { item: A._id, qty: 1 }] } });
    check('duplicate line refused', r.s === 400);
    r = await call('PUT', `/api/books/purchases/${P._id}`, { token: admin, body: { invoiceNo: 'INV-1A', lines: [] } });
    check('purchase correction is logged, lines untouched', r.s === 200 && r.j.data.invoiceNo === 'INV-1A' && r.j.data.edits.length === 1 && r.j.data.edits[0].changes.invoiceNo.from === 'INV-1' && r.j.data.lines.length === 1);

    section('issue: bulk, duplicates, request replay');
    const iReq = rid();
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s1.id, s2.id, sOff.id], lines: [{ item: A._id, qty: 1 }], requestId: iReq } });
    const sum1 = r.j.data?.summary || {};
    check('bulk issue to 2 active students', r.s === 200 && sum1.issued === 2 && sum1.inactive === 1, JSON.stringify(sum1));
    check('stock reduced automatically', (await stockOf(A._id)) === 13);
    check('one slip per student', r.j.data.slips.length === 2 && r.j.data.slips.every((x) => /^BS-\d{4}-\d{5}$/.test(x.slipNo)));
    const slip1 = r.j.data.results.find((x) => x.student === s1.id && x.result === 'issued')?.slipNo;
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s1.id, s2.id], lines: [{ item: A._id, qty: 1 }], requestId: iReq } });
    check('same request replayed -> nothing issued', r.j.data.summary.issued === 0 && r.j.data.summary.alreadyDone === 2 && (await stockOf(A._id)) === 13);
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s1.id], lines: [{ item: A._id, qty: 1 }] } });
    check('duplicate issue blocked (already has 1 of 1)', r.j.data.summary.duplicate === 1 && (await stockOf(A._id)) === 13);
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s4.id], lines: [{ item: A._id, qty: 2 }] } });
    check('more than the entitlement at once blocked', r.j.data.summary.duplicate === 1 && (await heldOf(s4.u._id, A._id)) === 0);

    section('parallel clicks');
    const par = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/books/issue', { token: admin, body: { students: [s3.id], lines: [{ item: A._id, qty: 1 }] } })));
    const parIssued = par.reduce((n, x) => n + (x.j.data?.summary.issued || 0), 0);
    check('6 parallel issues to one student -> exactly 1', parIssued === 1 && (await stockOf(A._id)) === 12 && (await heldOf(s3.u._id, A._id)) === 1, `issued ${parIssued}`);
    const par2 = await Promise.all([s1, s2, s3, s4].map((s) => call('POST', '/api/books/issue', { token: admin, body: { students: [s.id], lines: [{ item: B._id, qty: 1 }] } })));
    const par2Issued = par2.reduce((n, x) => n + (x.j.data?.summary.issued || 0), 0);
    const par2Out = par2.reduce((n, x) => n + (x.j.data?.summary.outOfStock || 0), 0);
    check('4 students race for the last copy -> 1 gets it, stock 0 (never negative)', par2Issued === 1 && par2Out === 3 && (await stockOf(B._id)) === 0, `issued ${par2Issued} oos ${par2Out}`);
    const losers = [s1, s2, s3, s4].filter((s, i) => !par2[i].j.data?.summary.issued);
    check('refused students hold nothing', (await Promise.all(losers.map((s) => heldOf(s.u._id, B._id)))).every((h) => h === 0));

    section('damage, adjustments');
    r = await call('POST', `/api/books/items/${B._id}/damage`, { token: admin, body: { qty: 1, reason: 'torn' } });
    check('damage with no stock -> 409, stock stays 0', r.s === 409 && (await stockOf(B._id)) === 0);
    r = await call('POST', `/api/books/items/${A._id}/damage`, { token: admin, body: { qty: 1 } });
    check('damage needs a reason', r.s === 400);
    r = await call('POST', `/api/books/items/${A._id}/damage`, { token: admin, body: { qty: 1, reason: `${tag} water damage` } });
    check('damage on the shelf reduces stock', r.s === 200 && (await stockOf(A._id)) === 11);
    if (teacher) check('teacher cannot adjust stock', (await call('POST', `/api/books/items/${A._id}/adjust`, { token: teacher, body: { delta: 5, reason: 'x' } })).s === 403);
    r = await call('POST', `/api/books/items/${A._id}/adjust`, { token: admin, body: { delta: -100, reason: 'count' } });
    check('adjustment below zero refused', r.s === 409 && (await stockOf(A._id)) === 11);
    r = await call('POST', `/api/books/items/${B._id}/adjust`, { token: admin, body: { delta: 3, reason: `${tag} physical count` } });
    check('adjustment with reason', r.s === 200 && (await stockOf(B._id)) === 3 && r.j.data.stockAfter === 3);

    section('returns');
    const issS1 = await M.BookIssue.findOne({ student: s1.u._id, item: A._id, status: 'issued' });
    r = await call('POST', `/api/books/issues/${issS1._id}/return`, { token: admin, body: { qty: 2, condition: 'good' } });
    check('return more than given refused', r.s === 409);
    r = await call('POST', `/api/books/issues/${issS1._id}/return`, { token: admin, body: { qty: 1, condition: 'good' } });
    check('good return -> back in stock', r.s === 200 && r.j.data.status === 'returned' && (await stockOf(A._id)) === 12 && (await heldOf(s1.u._id, A._id)) === 0);
    const issS2 = await M.BookIssue.findOne({ student: s2.u._id, item: A._id, status: 'issued' });
    r = await call('POST', `/api/books/issues/${issS2._id}/return`, { token: admin, body: { qty: 1, condition: 'damaged', note: 'cover torn' } });
    const A2 = await M.BookItem.findById(A._id);
    check('damaged return -> not back in stock, counted damaged', r.s === 200 && A2.stock === 12 && A2.totals.damaged === 2 && r.j.data.damagedQty === 1);
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s1.id], lines: [{ item: A._id, qty: 1 }] } });
    check('after a return the student can receive it again', r.j.data.summary.issued === 1 && (await stockOf(A._id)) === 11);

    section('replacement / extra');
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s3.id], lines: [{ item: A._id, qty: 1 }], kind: 'replacement' } });
    check('replacement needs a note', r.s === 400);
    r = await call('POST', '/api/books/issue', { token: admin, body: { students: [s3.id], lines: [{ item: A._id, qty: 1 }], kind: 'replacement', note: 'lost on bus' } });
    check('replacement with note goes beyond the entitlement', r.j.data.summary.issued === 1 && (await heldOf(s3.u._id, A._id)) === 2);

    section('cancel (records are kept)');
    const issS3 = await M.BookIssue.findOne({ student: s3.u._id, item: A._id, kind: 'replacement' });
    if (teacher) check('teacher cannot cancel an issue', (await call('POST', `/api/books/issues/${issS3._id}/cancel`, { token: teacher, body: { reason: 'x' } })).s === 403);
    check('cancel needs a reason', (await call('POST', `/api/books/issues/${issS3._id}/cancel`, { token: admin, body: {} })).s === 400);
    const before = await stockOf(A._id);
    r = await call('POST', `/api/books/issues/${issS3._id}/cancel`, { token: admin, body: { reason: `${tag} wrong student` } });
    check('cancel puts stock back, record kept as cancelled', r.s === 200 && r.j.data.status === 'cancelled' && (await stockOf(A._id)) === before + 1 && !!(await M.BookIssue.findById(issS3._id)));
    check('second cancel refused', (await call('POST', `/api/books/issues/${issS3._id}/cancel`, { token: admin, body: { reason: 'again' } })).s === 409);
    check('cancelling a returned issue refused', (await call('POST', `/api/books/issues/${issS1._id}/cancel`, { token: admin, body: { reason: 'x' } })).s === 409);
    r = await call('POST', '/api/books/items', { token: admin, body: { title: `${tag} Current affairs booklet`, type: 'study_material', perStudent: 1 } });
    const C = r.j.data;
    testItems.push(C._id);
    r = await call('POST', '/api/books/purchases', { token: admin, body: { supplier: `${tag} Supplier 3`, lines: [{ item: C._id, qty: 2, unitCost: 30 }] } });
    const P3 = r.j.data;
    await call('POST', '/api/books/issue', { token: admin, body: { students: [s4.id], lines: [{ item: C._id, qty: 1 }] } });
    r = await call('POST', `/api/books/purchases/${P3._id}/cancel`, { token: admin, body: { reason: 'test' } });
    check('purchase whose copies are already issued cannot be cancelled', r.s === 409 && (await M.BookPurchase.findById(P3._id)).status === 'active' && (await stockOf(C._id)) === 1, r.j.message);
    r = await call('POST', '/api/books/purchases', { token: admin, body: { supplier: `${tag} Supplier 2`, lines: [{ item: B._id, qty: 4, unitCost: 20 }] } });
    const P2 = r.j.data;
    r = await call('POST', `/api/books/purchases/${P2._id}/cancel`, { token: admin, body: { reason: `${tag} entered twice` } });
    check('purchase cancel takes the copies out, record kept', r.s === 200 && r.j.data.status === 'cancelled' && (await stockOf(B._id)) === 3);

    section('stock ledger cannot be changed');
    let blocked = 0;
    for (const op of [() => M.BookTxn.updateOne({ item: A._id }, { $set: { qty: 100 } }), () => M.BookTxn.deleteMany({ item: A._id }), () => M.BookTxn.findOneAndUpdate({ item: A._id }, { qty: 1 })]) {
      try {
        await op();
      } catch {
        blocked += 1;
      }
    }
    check('update / delete of ledger rows refused', blocked === 3);
    const led = await call('GET', `/api/books/ledger?item=${A._id}&limit=100`, { token: admin });
    const kinds = new Set(led.j.data.map((x) => x.kind));
    check('ledger lists every movement', ['opening', 'purchase', 'issue', 'damage', 'return', 'return_damaged', 'issue_cancel'].every((k) => kinds.has(k)), [...kinds].join(','));

    section('student-wise and batch-wise status');
    r = await call('GET', `/api/books/students/${s4.id}`, { token: admin });
    check('student with nothing: both items pending', r.s === 200 && r.j.data.items.filter((i) => [A._id, B._id].includes(String(i.item._id))).every((i) => i.status === 'pending'));
    r = await call('GET', `/api/books/students/${s2.id}`, { token: admin });
    const s2A = r.j.data.items.find((i) => String(i.item._id) === A._id);
    check('student who returned it: "returned"', s2A?.status === 'returned', s2A?.status);
    const bReq = await call('POST', '/api/books/issue', { token: admin, body: { students: [s4.id], lines: [{ item: B._id, qty: 1 }] } });
    r = await call('GET', `/api/books/students/${s4.id}`, { token: admin });
    check('1 of 2 notes copies: "partial"', bReq.j.data.summary.issued === 1 && r.j.data.items.find((i) => String(i.item._id) === B._id)?.status === 'partial');
    r = await call('GET', `/api/books/reports/batch?batch=${batch._id}&item=${A._id}`, { token: admin });
    const row = (st) => r.j.data.students.find((x) => String(x.student._id) === st.id);
    check('batch report cells', r.s === 200 && row(s1)?.cells[A._id].status === 'issued' && row(s4)?.cells[A._id].status === 'pending' && row(s2)?.cells[A._id].status === 'returned');
    check('batch report leaves out inactive students', !row(sOff));
    r = await call('GET', `/api/books/issues?student=${s1.id}&item=${A._id}`, { token: admin });
    check('distribution history keeps student, item, qty, date, issued by', r.s === 200 && r.j.data.length === 2 && r.j.data.every((x) => x.studentName && x.itemTitle && x.qty && x.issuedAt && x.issuedByName === adminUser.name));

    section('slip, receipt, acknowledgement');
    r = await call('GET', '/api/student/books', { token: s1.token });
    const mySlip = r.j.data?.slips?.find((x) => x.slipNo === slip1);
    check('student sees own slips and items', r.s === 200 && !!mySlip && r.j.data.items.some((i) => String(i.item._id) === A._id));
    const pdf = await fetch(API + mySlip.pdf);
    check('slip PDF opens with the signed link', pdf.status === 200 && (pdf.headers.get('content-type') || '').includes('pdf'));
    const bad = await fetch(API + mySlip.pdf.replace(/s=[^&]+/, 's=AAAAAAAAAAAAAAAAAAAAAAAAAAA'));
    check('tampered slip link refused', bad.status === 403);
    check('another student cannot acknowledge my slip', (await call('POST', `/api/student/books/slips/${slip1}/ack`, { token: s2.token })).s === 404);
    r = await call('POST', `/api/student/books/slips/${slip1}/ack`, { token: s1.token });
    const ackd = await M.BookIssue.findOne({ slipNo: slip1 });
    check('student acknowledges in the app', r.s === 200 && ackd.acknowledged?.via === 'app');
    const slip4 = bReq.j.data.slips[0].slipNo;
    r = await call('POST', `/api/books/slips/${slip4}/ack`, { token: admin });
    check('office marks a paper signature', r.s === 200 && (await M.BookIssue.findOne({ slipNo: slip4 })).acknowledged?.via === 'office');
    check('acknowledging twice refused', (await call('POST', `/api/books/slips/${slip4}/ack`, { token: admin })).s === 409);

    section('digital material access is separate');
    const mat = await M.Material.findOne({ $or: [{ batch: batch._id }, { batch: null }, { batch: { $exists: false } }] });
    if (mat) {
      const bookTxnsBefore = await M.BookTxn.countDocuments({});
      await call('POST', `/api/student/materials/${mat._id}/access`, { token: s1.token, body: { action: 'open' } });
      await call('POST', `/api/student/materials/${mat._id}/access`, { token: s1.token, body: { action: 'open' } });
      await call('POST', `/api/student/materials/${mat._id}/access`, { token: s1.token, body: { action: 'download' } });
      const acc = await M.MaterialAccess.find({ student: s1.u._id, material: mat._id });
      check('opens / downloads counted per day', acc.find((a) => a.action === 'open')?.count === 2 && acc.find((a) => a.action === 'download')?.count === 1);
      check('digital access does not touch physical stock', (await M.BookTxn.countDocuments({})) === bookTxnsBefore);
      r = await call('GET', `/api/books/digital?student=${s1.id}`, { token: admin });
      check('digital report', r.s === 200 && r.j.data.some((x) => String(x._id) === String(mat._id) && x.opens === 2 && x.downloads === 1));
    } else {
      console.log('SKIP  no study material in the database for the digital access check');
    }

    section('reconciliation');
    const rec = await reconcile(M, testItems.map((x) => new mongoose.Types.ObjectId(x)));
    rec.problems.forEach((p) => console.log(`      ${p}`));
    check('stock == ledger sum and holdings == copies out', rec.problems.length === 0);
  } finally {
    if (teacherUser) await M.User.updateOne({ _id: teacherUser._id }, { $set: { canManageBooks: teacherHadAccess } });
    if (!process.argv.includes('--keep')) {
      const out = await cleanup(db);
      console.log(`\ncleaned up: ${JSON.stringify(out)}`);
    }
    console.log(`\n${passes} passed, ${failures} failed`);
    await mongoose.disconnect();
    process.exit(failures ? 1 : 0);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
