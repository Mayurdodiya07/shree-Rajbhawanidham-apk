/**
 * Books & Material Management (staff). Mounted at /api/books for admins and for teachers with canManageBooks.
 * Cancelling an issue or a purchase and manual stock adjustments are admin-only.
 * Stock never changes here directly: everything goes through services/bookStock.js (atomic + ledger).
 * Nothing in this module is ever deleted: items become inactive, purchases and issues become cancelled.
 */
const router = require('express').Router();
const mongoose = require('mongoose');
const M = require('../models');
const { ApiError, asyncHandler, escapeRegex, parsePaging, pagedMeta } = require('../utils/helpers');
const { audit } = require('../utils/audit');
const { signQuery, validSignature } = require('../utils/fileAccess');
const stock = require('../services/bookStock');
const { sendSlip } = require('../services/bookSlip');

const oid = (v) => mongoose.isValidObjectId(v);
const toId = (v) => new mongoose.Types.ObjectId(String(v));
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v) => (Number.isInteger(Number(v)) ? Number(v) : NaN);
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const ADMIN = (req, res, next) => (req.user.role === 'admin' ? next() : next(new ApiError(403, 'Only an admin can do this')));

/** admin, or a teacher the admin allowed (Staff -> "Books & material access") */
const canManageBooks = (req, res, next) =>
  req.user.role === 'admin' || (req.user.role === 'teacher' && req.user.canManageBooks)
    ? next()
    : next(new ApiError(403, 'You do not have access to Books & Material. Ask an admin to allow it.'));

const range = (q, field) => {
  const from = DAY_RE.test(String(q.from || '')) ? new Date(`${q.from}T00:00:00+05:30`) : null;
  const to = DAY_RE.test(String(q.to || '')) ? new Date(`${q.to}T23:59:59.999+05:30`) : null;
  return from || to ? { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {};
};

const slipLink = (slipNo) => `/api/book-slip-pdf/${encodeURIComponent(slipNo)}?${signQuery(`bookslip-${slipNo}`)}`;

/** pending / partial / issued / returned for one student and one item */
const statusOf = (held, entitled, everIssued) => {
  if (held >= entitled) return 'issued';
  if (held > 0) return 'partial';
  return everIssued ? 'returned' : 'pending';
};

/** holdings + "was ever given" for students x items, as Maps keyed "student:item" */
const holdingsFor = async (studentIds, itemIds) => {
  const [hold, ever] = await Promise.all([
    M.BookHolding.find({ student: { $in: studentIds }, item: { $in: itemIds } }).lean(),
    M.BookIssue.aggregate([
      { $match: { student: { $in: studentIds }, item: { $in: itemIds }, status: { $ne: 'cancelled' } } },
      { $group: { _id: { s: '$student', i: '$item' }, n: { $sum: '$qty' }, last: { $max: '$issuedAt' } } },
    ]),
  ]);
  return {
    held: new Map(hold.map((h) => [`${h.student}:${h.item}`, h.held])),
    ever: new Map(ever.map((e) => [`${e._id.s}:${e._id.i}`, { n: e.n, last: e.last }])),
  };
};

/* ---------- public slip PDF (signed link, mounted before login in routes/index.js) ---------- */
const slipPdf = asyncHandler(async (req, res) => {
  const slipNo = String(req.params.slipNo || '');
  if (!/^[A-Z]{2}-\d{4}-\d{3,}$/.test(slipNo) || !validSignature(`bookslip-${slipNo}`, req.query.e, req.query.s)) {
    throw new ApiError(403, 'This slip link is not valid or has expired. Open it again from the app or admin panel.');
  }
  const lines = await M.BookIssue.find({ slipNo }).populate('item', 'type').sort({ _id: 1 });
  if (!lines.length) throw new ApiError(404, 'Slip not found');
  sendSlip(res, lines, { download: req.query.download === '1' });
});

router.use(canManageBooks);

/* ======================================================================
 * SUMMARY
 * ==================================================================== */
router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const monthStart = new Date(`${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7)}-01T00:00:00+05:30`);
    const [items, lowStock, issuedMonth, unacked, purchMonth] = await Promise.all([
      M.BookItem.aggregate([{ $match: { status: 'active' } }, { $group: { _id: null, n: { $sum: 1 }, stock: { $sum: '$stock' }, value: { $sum: { $multiply: ['$stock', '$price'] } } } }]),
      M.BookItem.countDocuments({ status: 'active', $expr: { $lte: ['$stock', '$lowStockAt'] } }),
      M.BookIssue.aggregate([{ $match: { status: { $ne: 'cancelled' }, issuedAt: { $gte: monthStart } } }, { $group: { _id: null, copies: { $sum: '$qty' }, students: { $addToSet: '$student' } } }]),
      M.BookIssue.distinct('slipNo', { status: { $ne: 'cancelled' }, 'acknowledged.at': { $exists: false } }),
      M.BookPurchase.aggregate([{ $match: { status: 'active', date: { $gte: monthStart } } }, { $group: { _id: null, amount: { $sum: '$total' }, n: { $sum: 1 } } }]),
    ]);
    res.json({
      success: true,
      data: {
        items: items[0]?.n || 0, inStock: items[0]?.stock || 0, stockValue: items[0]?.value || 0, lowStock,
        issuedThisMonth: issuedMonth[0]?.copies || 0, studentsThisMonth: issuedMonth[0]?.students.length || 0,
        slipsNotAcknowledged: unacked.length, purchasesThisMonth: purchMonth[0]?.n || 0, purchaseAmountThisMonth: purchMonth[0]?.amount || 0,
      },
    });
  })
);

router.get('/categories', asyncHandler(async (req, res) => res.json({ success: true, data: (await M.BookItem.distinct('category')).filter(Boolean).sort() })));
router.get('/suppliers', asyncHandler(async (req, res) => res.json({ success: true, data: (await M.BookPurchase.distinct('supplier')).filter(Boolean).sort() })));

/* ======================================================================
 * ITEMS (inventory)
 * ==================================================================== */
const ITEM_FIELDS = ['code', 'title', 'type', 'category', 'subject', 'batches', 'author', 'publisher', 'edition', 'language', 'price', 'perStudent', 'lowStockAt', 'status', 'notes'];
const cleanItem = (body) => {
  const d = {};
  ITEM_FIELDS.forEach((k) => {
    if (body[k] !== undefined) d[k] = body[k];
  });
  if (d.subject === '' || d.subject === null) d.subject = undefined;
  if (d.batches !== undefined) d.batches = (Array.isArray(d.batches) ? d.batches : []).filter(oid);
  if (d.code !== undefined) d.code = str(d.code, 40).toUpperCase() || undefined;
  return d;
};
const ITEM_POP = [{ path: 'subject', select: 'name' }, { path: 'batches', select: 'name' }];

router.get(
  '/items',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const f = {};
    if (req.query.status) f.status = req.query.status === 'all' ? { $exists: true } : req.query.status;
    else f.status = 'active';
    ['type', 'category'].forEach((k) => req.query[k] && (f[k] = String(req.query[k])));
    if (oid(req.query.subject)) f.subject = req.query.subject;
    if (oid(req.query.batch)) f.batches = req.query.batch;
    if (req.query.lowStock === '1') f.$expr = { $lte: ['$stock', '$lowStockAt'] };
    const q = str(req.query.q, 80);
    if (q) {
      const re = new RegExp(escapeRegex(q), 'i');
      f.$or = [{ title: re }, { code: re }, { author: re }, { category: re }];
    }
    const [data, total] = await Promise.all([M.BookItem.find(f).populate(ITEM_POP).sort({ title: 1 }).skip(skip).limit(limit), M.BookItem.countDocuments(f)]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

router.get(
  '/items/options',
  asyncHandler(async (req, res) => {
    const f = { status: 'active' };
    if (oid(req.query.batch)) f.$or = [{ batches: req.query.batch }, { batches: { $size: 0 } }];
    const data = await M.BookItem.find(f).select('code title type stock perStudent price batches').sort({ title: 1 }).limit(500);
    res.json({ success: true, data });
  })
);

router.get(
  '/items/:id',
  asyncHandler(async (req, res) => {
    const item = await M.BookItem.findById(req.params.id).populate(ITEM_POP);
    if (!item) throw new ApiError(404, 'Item not found');
    const [ledger, holders] = await Promise.all([
      M.BookTxn.find({ item: item._id }).sort({ at: -1, _id: -1 }).limit(50).populate('student', 'name rollNo').lean(),
      M.BookHolding.countDocuments({ item: item._id, held: { $gt: 0 } }),
    ]);
    res.json({ success: true, data: { item, ledger, holders } });
  })
);

router.post(
  '/items',
  asyncHandler(async (req, res) => {
    const d = cleanItem(req.body);
    const opening = req.body.openingStock === undefined || req.body.openingStock === '' ? 0 : int(req.body.openingStock);
    if (!(opening >= 0)) throw new ApiError(400, 'Opening stock must be 0 or more');
    if (!d.code) d.code = await stock.nextNo('BK', 4, false);
    const item = await M.BookItem.create({ ...d, stock: 0, createdBy: req.user._id });
    if (opening > 0) await stock.moveStock(item._id, opening, 'opening', req.user, { reason: str(req.body.openingNote) || 'Opening stock' });
    audit(req, 'create', 'BookItem', item, `${item.code} ${item.title}${opening ? ` (opening stock ${opening})` : ''}`);
    res.status(201).json({ success: true, data: await M.BookItem.findById(item._id).populate(ITEM_POP) });
  })
);

/** details only: stock, totals and history are never edited from here */
router.put(
  '/items/:id',
  asyncHandler(async (req, res) => {
    const before = await M.BookItem.findById(req.params.id);
    if (!before) throw new ApiError(404, 'Item not found');
    const d = cleanItem(req.body);
    if (d.code === undefined && 'code' in req.body) delete d.code;
    const item = await M.BookItem.findByIdAndUpdate(before._id, { $set: d }, { returnDocument: 'after', runValidators: true }).populate(ITEM_POP);
    const plain = (v) => (Array.isArray(v) ? v.map((x) => String(x?._id ?? x)).sort().join(',') : String(v?._id ?? v ?? ''));
    const changed = Object.keys(d).filter((k) => plain(before[k]) !== plain(item[k]));
    audit(req, 'update', 'BookItem', item, `${item.code} ${item.title}${changed.length ? `: ${changed.join(', ')}` : ''}`);
    res.json({ success: true, data: item });
  })
);

/** copies found damaged / lost on the shelf (not tied to a student) */
router.post(
  '/items/:id/damage',
  asyncHandler(async (req, res) => {
    const qty = int(req.body.qty);
    const reason = str(req.body.reason);
    if (!(qty >= 1)) throw new ApiError(400, 'Quantity must be at least 1');
    if (!reason) throw new ApiError(400, 'Please give a reason (e.g. "water damage", "torn pages")');
    const txn = await stock.moveStock(req.params.id, -qty, 'damage', req.user, { reason });
    audit(req, 'damage', 'BookItem', req.params.id, `${qty} damaged: ${reason}`);
    res.json({ success: true, data: txn });
  })
);

/** stock count correction (admin): +/- with a reason; never below zero */
router.post(
  '/items/:id/adjust',
  ADMIN,
  asyncHandler(async (req, res) => {
    const delta = int(req.body.delta);
    const reason = str(req.body.reason);
    if (!delta) throw new ApiError(400, 'Enter how many copies to add (+) or remove (-)');
    if (!reason) throw new ApiError(400, 'Please give a reason for the adjustment (e.g. "physical count on 1 Dec")');
    const txn = await stock.moveStock(req.params.id, delta, 'adjust', req.user, { reason });
    audit(req, 'adjust', 'BookItem', req.params.id, `${delta > 0 ? '+' : ''}${delta}: ${reason}`);
    res.json({ success: true, data: txn });
  })
);

/* ======================================================================
 * STOCK LEDGER (audit trail of every movement)
 * ==================================================================== */
router.get(
  '/ledger',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 25);
    const f = { ...range(req.query, 'at') };
    if (oid(req.query.item)) f.item = req.query.item;
    if (oid(req.query.student)) f.student = req.query.student;
    if (M.BOOK_TXN_KINDS.includes(req.query.kind)) f.kind = req.query.kind;
    const [data, total] = await Promise.all([
      M.BookTxn.find(f).sort({ at: -1, _id: -1 }).skip(skip).limit(limit).populate('item', 'code title').populate('student', 'name rollNo').populate('purchase', 'purchaseNo').lean(),
      M.BookTxn.countDocuments(f),
    ]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total) });
  })
);

/* ======================================================================
 * PURCHASES / STOCK-IN
 * ==================================================================== */
const cleanPurchase = (body) => {
  const lines = (Array.isArray(body.lines) ? body.lines : []).map((l) => ({ item: l.item, qty: int(l.qty), unitCost: Number(l.unitCost || 0) }));
  if (!lines.length) throw new ApiError(400, 'Add at least one item');
  if (lines.some((l) => !oid(l.item) || !(l.qty >= 1) || !(l.unitCost >= 0))) throw new ApiError(400, 'Each line needs an item, a quantity of 1 or more and a price of 0 or more');
  if (new Set(lines.map((l) => String(l.item))).size !== lines.length) throw new ApiError(400, 'The same item is listed twice: combine the quantities in one line');
  const date = body.date && !Number.isNaN(new Date(body.date).getTime()) ? new Date(body.date) : new Date();
  return { lines, date, supplier: str(body.supplier, 120), invoiceNo: str(body.invoiceNo, 60), note: str(body.note) };
};

router.get(
  '/purchases',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 20);
    const f = { ...range(req.query, 'date') };
    if (['active', 'cancelled'].includes(req.query.status)) f.status = req.query.status;
    if (oid(req.query.item)) f['lines.item'] = req.query.item;
    const q = str(req.query.q, 80);
    if (q) {
      const re = new RegExp(escapeRegex(q), 'i');
      f.$or = [{ purchaseNo: re }, { supplier: re }, { invoiceNo: re }, { 'lines.title': re }];
    }
    const [data, total, sum] = await Promise.all([
      M.BookPurchase.find(f).sort({ date: -1, _id: -1 }).skip(skip).limit(limit),
      M.BookPurchase.countDocuments(f),
      M.BookPurchase.aggregate([{ $match: { ...f, status: 'active' } }, { $group: { _id: null, amount: { $sum: '$total' } } }]),
    ]);
    res.json({ success: true, data, meta: pagedMeta(page, limit, total), summary: { amount: sum[0]?.amount || 0 } });
  })
);

router.post(
  '/purchases',
  asyncHandler(async (req, res) => {
    const data = cleanPurchase(req.body);
    if (!(await stock.claimRequest(req.body.requestId && `purchase:${req.body.requestId}`, 'purchase', req.user))) {
      throw new ApiError(409, 'This purchase was already saved (the form was submitted twice).');
    }
    const p = await stock.addPurchase({ data, user: req.user });
    audit(req, 'create', 'BookPurchase', p, `${p.purchaseNo} ${data.supplier || ''} (${p.lines.length} item(s), total ${p.total})`);
    res.status(201).json({ success: true, data: p });
  })
);

/** supplier / invoice / date / note can be corrected (logged); quantities cannot: cancel and enter again */
router.put(
  '/purchases/:id',
  asyncHandler(async (req, res) => {
    const p = await M.BookPurchase.findById(req.params.id);
    if (!p) throw new ApiError(404, 'Purchase not found');
    const next = {};
    ['supplier', 'invoiceNo', 'note'].forEach((k) => typeof req.body[k] === 'string' && (next[k] = str(req.body[k], k === 'note' ? 500 : 120)));
    if (req.body.date && !Number.isNaN(new Date(req.body.date).getTime())) next.date = new Date(req.body.date);
    const changes = {};
    Object.entries(next).forEach(([k, v]) => {
      if (String(p[k] ?? '') !== String(v ?? '')) changes[k] = { from: p[k] ?? '', to: v };
    });
    if (!Object.keys(changes).length) return res.json({ success: true, data: p });
    const out = await M.BookPurchase.findByIdAndUpdate(p._id, { $set: next, $push: { edits: { at: new Date(), by: req.user._id, byName: req.user.name, changes } } }, { returnDocument: 'after' });
    audit(req, 'update', 'BookPurchase', out, `${out.purchaseNo}: ${Object.keys(changes).join(', ')}`);
    res.json({ success: true, data: out });
  })
);

router.post(
  '/purchases/:id/cancel',
  ADMIN,
  asyncHandler(async (req, res) => {
    const reason = str(req.body.reason);
    if (!reason) throw new ApiError(400, 'Please give a reason for cancelling this purchase');
    const p = await stock.cancelPurchase({ id: req.params.id, reason, user: req.user });
    audit(req, 'cancel', 'BookPurchase', p, `${p.purchaseNo}: ${reason}`);
    res.json({ success: true, data: await M.BookPurchase.findById(p._id) });
  })
);

/* ======================================================================
 * ISSUE TO STUDENTS (single or bulk)
 * ==================================================================== */
/**
 * Roster of a batch (or chosen students) with what each already holds of the given items, so the office sees
 * before issuing who will receive and who already has it.
 */
router.get(
  '/issue/preview',
  asyncHandler(async (req, res) => {
    const itemIds = String(req.query.items || '').split(',').filter(oid).map(toId);
    const studentF = { role: 'student', status: 'active' };
    if (oid(req.query.batch)) studentF.batch = req.query.batch;
    else if (req.query.students) studentF._id = { $in: String(req.query.students).split(',').filter(oid) };
    else throw new ApiError(400, 'Choose a batch or students');
    const [students, items] = await Promise.all([
      M.User.find(studentF).select('name rollNo batch').populate('batch', 'name').sort({ name: 1 }).limit(1000).lean(),
      M.BookItem.find({ _id: { $in: itemIds } }).select('code title stock perStudent status').lean(),
    ]);
    const h = await holdingsFor(students.map((s) => s._id), itemIds);
    const rows = students.map((s) => ({
      student: s,
      items: Object.fromEntries(items.map((i) => {
        const held = h.held.get(`${s._id}:${i._id}`) || 0;
        return [i._id, { held, limit: i.perStudent, status: statusOf(held, i.perStudent, h.ever.has(`${s._id}:${i._id}`)) }];
      })),
    }));
    res.json({ success: true, data: { students: rows, items } });
  })
);

router.post(
  '/issue',
  asyncHandler(async (req, res) => {
    const kind = M.ISSUE_KINDS.includes(req.body.kind) ? req.body.kind : 'regular';
    const note = str(req.body.note);
    if (kind !== 'regular' && !note) throw new ApiError(400, 'A replacement or extra copy needs a note explaining why');
    const lines = (Array.isArray(req.body.lines) ? req.body.lines : []).map((l) => ({ item: l.item, qty: int(l.qty || 1) }));
    if (!lines.length || lines.some((l) => !oid(l.item) || !(l.qty >= 1) || l.qty > 100)) throw new ApiError(400, 'Choose at least one item with a quantity between 1 and 100');
    if (new Set(lines.map((l) => String(l.item))).size !== lines.length) throw new ApiError(400, 'The same item is listed twice');
    const ids = (Array.isArray(req.body.students) ? req.body.students : []).filter(oid);
    if (!ids.length) throw new ApiError(400, 'Choose at least one student');
    if (ids.length > 1000) throw new ApiError(400, 'At most 1000 students at once');
    const students = await M.User.find({ _id: { $in: [...new Set(ids.map(String))] }, role: 'student' }).select('name rollNo batch status').populate('batch', 'name');
    const inactive = students.filter((s) => s.status !== 'active');
    const issuedAt = req.body.issuedAt && !Number.isNaN(new Date(req.body.issuedAt).getTime()) && new Date(req.body.issuedAt) <= new Date() ? new Date(req.body.issuedAt) : new Date();
    const results = await stock.issue({ students: students.filter((s) => s.status === 'active'), lines, kind, note, issuedAt, user: req.user, requestId: str(req.body.requestId, 80) });
    inactive.forEach((s) => lines.forEach((l) => results.push({ student: s._id, studentName: s.name, rollNo: s.rollNo, item: l.item, qty: l.qty, result: 'inactive', message: 'Student account is inactive' })));
    const count = (r) => results.filter((x) => x.result === r).length;
    const summary = { issued: count('issued'), duplicate: count('duplicate'), outOfStock: count('out_of_stock'), alreadyDone: count('already_done'), inactive: count('inactive'), error: count('error') };
    const slips = [...new Set(results.filter((r) => r.slipNo).map((r) => r.slipNo))];
    if (summary.issued) audit(req, 'issue', 'BookIssue', slips[0], `${summary.issued} line(s) to ${new Set(results.filter((r) => r.result === 'issued').map((r) => String(r.student))).size} student(s)${kind !== 'regular' ? ` [${kind}]` : ''}`);
    res.json({ success: true, data: { results, summary, slips: slips.map((s) => ({ slipNo: s, pdf: slipLink(s) })) } });
  })
);

/* ======================================================================
 * DISTRIBUTION HISTORY
 * ==================================================================== */
const issueFilter = (q) => {
  const f = { ...range(q, 'issuedAt') };
  ['student', 'item', 'batch', 'issuedBy'].forEach((k) => oid(q[k]) && (f[k] = toId(q[k])));
  if (M.ISSUE_STATUSES.includes(q.status)) f.status = q.status;
  if (M.ISSUE_KINDS.includes(q.kind)) f.kind = q.kind;
  if (q.ack === 'yes') f['acknowledged.at'] = { $exists: true };
  if (q.ack === 'no') Object.assign(f, { 'acknowledged.at': { $exists: false }, status: f.status || { $ne: 'cancelled' } });
  const s = str(q.q, 80);
  if (s) {
    const re = new RegExp(escapeRegex(s), 'i');
    f.$or = [{ studentName: re }, { rollNo: re }, { slipNo: re }, { itemTitle: re }, { itemCode: re }];
  }
  return f;
};

router.get(
  '/issues',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePaging(req.query, 25);
    const f = issueFilter(req.query);
    const [data, total, sum] = await Promise.all([
      M.BookIssue.find(f).sort({ issuedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      M.BookIssue.countDocuments(f),
      M.BookIssue.aggregate([{ $match: { ...f, ...(f.status ? {} : { status: { $ne: 'cancelled' } }) } }, { $group: { _id: null, copies: { $sum: '$qty' }, returned: { $sum: '$returnedQty' } } }]),
    ]);
    res.json({ success: true, data: data.map((d) => ({ ...d, slipPdf: slipLink(d.slipNo) })), meta: pagedMeta(page, limit, total), summary: { copies: sum[0]?.copies || 0, returned: sum[0]?.returned || 0 } });
  })
);

router.post(
  '/issues/:id/return',
  asyncHandler(async (req, res) => {
    const condition = req.body.condition === 'damaged' ? 'damaged' : 'good';
    const doc = await stock.returnIssue({ issueId: req.params.id, qty: req.body.qty, condition, note: str(req.body.note), user: req.user });
    audit(req, 'return', 'BookIssue', doc, `${doc.slipNo} ${doc.studentName}: ${req.body.qty} x ${doc.itemTitle} (${condition})`);
    res.json({ success: true, data: doc });
  })
);

router.post(
  '/issues/:id/cancel',
  ADMIN,
  asyncHandler(async (req, res) => {
    const reason = str(req.body.reason);
    if (!reason) throw new ApiError(400, 'Please give a reason for cancelling (e.g. "issued to the wrong student")');
    const doc = await stock.cancelIssue({ issueId: req.params.id, reason, user: req.user });
    audit(req, 'cancel', 'BookIssue', doc, `${doc.slipNo} ${doc.studentName}: ${doc.qty} x ${doc.itemTitle}: ${reason}`);
    res.json({ success: true, data: await M.BookIssue.findById(doc._id) });
  })
);

/** only the note can be corrected; the change is kept in edits[] */
router.put(
  '/issues/:id',
  asyncHandler(async (req, res) => {
    const cur = await M.BookIssue.findById(req.params.id);
    if (!cur) throw new ApiError(404, 'Issue record not found');
    const note = str(req.body.note);
    if (note === (cur.note || '')) return res.json({ success: true, data: cur });
    const doc = await M.BookIssue.findByIdAndUpdate(cur._id, { $set: { note }, $push: { edits: { at: new Date(), by: req.user._id, byName: req.user.name, changes: { note: { from: cur.note || '', to: note } } } } }, { returnDocument: 'after' });
    audit(req, 'update', 'BookIssue', doc, `${doc.slipNo}: note`);
    res.json({ success: true, data: doc });
  })
);

/* ---------- slips (receipt + acknowledgement) ---------- */
router.get(
  '/slips/:slipNo',
  asyncHandler(async (req, res) => {
    const lines = await M.BookIssue.find({ slipNo: req.params.slipNo }).sort({ _id: 1 }).lean();
    if (!lines.length) throw new ApiError(404, 'Slip not found');
    res.json({ success: true, data: { slipNo: req.params.slipNo, lines, pdf: slipLink(req.params.slipNo) } });
  })
);

/** the student signed the paper slip at the office */
router.post(
  '/slips/:slipNo/ack',
  asyncHandler(async (req, res) => {
    const r = await M.BookIssue.updateMany(
      { slipNo: req.params.slipNo, status: { $ne: 'cancelled' }, 'acknowledged.at': { $exists: false } },
      { $set: { acknowledged: { at: new Date(), via: 'office', byName: req.user.name } } }
    );
    if (!r.matchedCount) throw new ApiError(409, 'Nothing to acknowledge on this slip (already acknowledged or cancelled)');
    audit(req, 'acknowledge', 'BookIssue', req.params.slipNo, `${req.params.slipNo} signed at the office`);
    res.json({ success: true, data: { updated: r.modifiedCount } });
  })
);

/* ======================================================================
 * STUDENT-WISE STATUS
 * ==================================================================== */
const studentStatus = async (studentId) => {
  const st = await M.User.findOne({ _id: studentId, role: 'student' }).select('name rollNo batch phone status').populate('batch', 'name').lean();
  if (!st) throw new ApiError(404, 'Student not found');
  const issues = await M.BookIssue.find({ student: st._id }).sort({ issuedAt: -1, _id: -1 }).lean();
  const items = await M.BookItem.find({
    $or: [{ _id: { $in: issues.map((i) => i.item) } }, ...(st.batch ? [{ batches: st.batch._id, status: 'active' }] : [])],
  }).select('code title type perStudent batches status price').lean();
  const h = await holdingsFor([st._id], items.map((i) => i._id));
  const rows = items
    .map((i) => {
      const forBatch = !!st.batch && (i.batches || []).some((b) => String(b) === String(st.batch._id));
      const held = h.held.get(`${st._id}:${i._id}`) || 0;
      const ever = h.ever.get(`${st._id}:${i._id}`);
      return { item: { _id: i._id, code: i.code, title: i.title, type: i.type, price: i.price }, forBatch, entitled: forBatch ? i.perStudent : 0, held, everIssued: ever?.n || 0, lastIssuedAt: ever?.last, status: forBatch ? statusOf(held, i.perStudent, !!ever) : held > 0 ? 'issued' : 'returned' };
    })
    .sort((a, b) => ({ pending: 0, partial: 1, issued: 2, returned: 3 })[a.status] - ({ pending: 0, partial: 1, issued: 2, returned: 3 })[b.status] || a.item.title.localeCompare(b.item.title));
  const count = (s) => rows.filter((r) => r.forBatch && r.status === s).length;
  return { student: st, items: rows, summary: { issued: count('issued'), partial: count('partial'), pending: count('pending'), returned: count('returned') }, issues };
};

router.get(
  '/students/:id',
  asyncHandler(async (req, res) => {
    if (!oid(req.params.id)) throw new ApiError(400, 'Invalid student');
    const data = await studentStatus(req.params.id);
    data.issues = data.issues.map((d) => ({ ...d, slipPdf: slipLink(d.slipNo) }));
    res.json({ success: true, data });
  })
);

/* ======================================================================
 * REPORTS
 * ==================================================================== */
/** batch-wise: every item meant for the batch x every active student of it */
router.get(
  '/reports/batch',
  asyncHandler(async (req, res) => {
    if (!oid(req.query.batch)) throw new ApiError(400, 'Choose a batch');
    const batch = await M.Batch.findById(req.query.batch).select('name').lean();
    if (!batch) throw new ApiError(404, 'Batch not found');
    const itemF = { batches: batch._id, status: 'active' };
    if (oid(req.query.item)) itemF._id = req.query.item;
    const [items, students] = await Promise.all([
      M.BookItem.find(itemF).select('code title type perStudent stock').sort({ title: 1 }).lean(),
      M.User.find({ role: 'student', status: 'active', batch: batch._id }).select('name rollNo').sort({ name: 1 }).lean(),
    ]);
    const h = await holdingsFor(students.map((s) => s._id), items.map((i) => i._id));
    const perItem = items.map((i) => ({ ...i, issued: 0, partial: 0, pending: 0, returned: 0, copiesOut: 0 }));
    const rows = students.map((s) => {
      const cells = {};
      let pending = 0;
      perItem.forEach((i) => {
        const held = h.held.get(`${s._id}:${i._id}`) || 0;
        const st = statusOf(held, i.perStudent, h.ever.has(`${s._id}:${i._id}`));
        cells[i._id] = { held, status: st };
        i[st] += 1;
        i.copiesOut += held;
        if (st === 'pending' || st === 'partial' || st === 'returned') pending += 1;
      });
      return { student: s, cells, outstanding: pending };
    });
    const status = ['pending', 'partial', 'issued', 'returned'].includes(req.query.status) ? req.query.status : '';
    const filtered = status ? rows.filter((r) => Object.values(r.cells).some((c) => c.status === status)) : rows;
    res.json({ success: true, data: { batch, items: perItem, students: filtered, totalStudents: students.length } });
  })
);

/** item-wise totals over a period (all batches), for the stock / distribution overview */
router.get(
  '/reports/items',
  asyncHandler(async (req, res) => {
    const f = { status: { $ne: 'cancelled' }, ...range(req.query, 'issuedAt') };
    if (oid(req.query.batch)) f.batch = toId(req.query.batch);
    const rows = await M.BookIssue.aggregate([
      { $match: f },
      { $group: { _id: '$item', title: { $first: '$itemTitle' }, code: { $first: '$itemCode' }, copies: { $sum: '$qty' }, returned: { $sum: '$returnedQty' }, damaged: { $sum: '$damagedQty' }, students: { $addToSet: '$student' } } },
      { $lookup: { from: 'bookitems', localField: '_id', foreignField: '_id', as: 'it', pipeline: [{ $project: { stock: 1, totals: 1 } }] } },
      { $project: { title: 1, code: 1, copies: 1, returned: 1, damaged: 1, students: { $size: '$students' }, stock: { $arrayElemAt: ['$it.stock', 0] } } },
      { $sort: { title: 1 } },
    ]);
    res.json({ success: true, data: rows });
  })
);

/* ======================================================================
 * DIGITAL MATERIAL ACCESS (separate from the physical store: read-only report)
 * ==================================================================== */
router.get(
  '/digital',
  asyncHandler(async (req, res) => {
    const match = {};
    const from = DAY_RE.test(String(req.query.from || '')) ? req.query.from : null;
    const to = DAY_RE.test(String(req.query.to || '')) ? req.query.to : null;
    if (from || to) match.day = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    if (oid(req.query.material)) match.material = toId(req.query.material);
    if (oid(req.query.student)) match.student = toId(req.query.student);
    if (oid(req.query.batch)) match.student = { $in: (await M.User.find({ role: 'student', batch: req.query.batch }).select('_id').lean()).map((s) => s._id) };
    const by = req.query.by === 'student' ? 'student' : 'material';
    const rows = await M.MaterialAccess.aggregate([
      { $match: match },
      {
        $group: {
          _id: `$${by}`,
          opens: { $sum: { $cond: [{ $eq: ['$action', 'open'] }, '$count', 0] } },
          downloads: { $sum: { $cond: [{ $eq: ['$action', 'download'] }, '$count', 0] } },
          people: { $addToSet: by === 'student' ? '$material' : '$student' },
          lastAt: { $max: '$lastAt' },
        },
      },
      { $sort: { opens: -1, downloads: -1 } },
      { $limit: 300 },
      ...(by === 'student'
        ? [{ $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'x', pipeline: [{ $project: { name: 1, rollNo: 1 } }] } }]
        : [{ $lookup: { from: 'materials', localField: '_id', foreignField: '_id', as: 'x', pipeline: [{ $project: { title: 1, type: 1 } }] } }]),
      { $project: { opens: 1, downloads: 1, lastAt: 1, count: { $size: '$people' }, info: { $arrayElemAt: ['$x', 0] } } },
    ]);
    res.json({ success: true, data: rows, by });
  })
);

module.exports = { router, slipPdf, studentStatus, slipLink };
