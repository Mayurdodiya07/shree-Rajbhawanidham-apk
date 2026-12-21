/**
 * Every change to physical book stock goes through this file.
 *
 * The database is a single MongoDB server (no multi-document transactions), so each step is one atomic,
 * conditional update and a failed later step undoes the earlier ones:
 *   - stock only goes down with   { stock: { $gte: n } }  ->  it can never become negative, even with two clicks at once
 *   - a student's copies only go up with   { held: { $lte: limit - n } }  ->  no duplicate issue beyond the entitlement
 *   - every movement writes one BookTxn ledger row with the stock right after it; ledger rows are never changed
 *   - request ids are claimed once (BookRequest), so a retried / double-submitted form does nothing the second time
 * scripts/verify-books.js re-adds the ledger and checks it against the live counters.
 */
const mongoose = require('mongoose');
const M = require('../models');
const { ApiError } = require('../utils/helpers');

const Counter = mongoose.models.Counter;
const year = () => new Date(Date.now() + 5.5 * 3600 * 1000).getUTCFullYear();

/** BS-2026-00001 / PO-2026-0001 / BK-0001 */
const nextNo = async (prefix, pad, perYear = true) => {
  const key = perYear ? `${prefix}-${year()}` : prefix;
  const c = await Counter.findByIdAndUpdate(`book-${key}`, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return `${key}-${String(c.seq).padStart(pad, '0')}`;
};

const actor = (user) => ({ by: user?._id, byName: user?.name || '' });

/** totals.<field> counters that a ledger kind moves */
const TOTALS = {
  opening: (n) => ({ 'totals.purchased': n }),
  purchase: (n) => ({ 'totals.purchased': n }),
  purchase_cancel: (n) => ({ 'totals.purchased': n }),
  issue: (n) => ({ 'totals.issued': -n }),
  issue_cancel: (n) => ({ 'totals.issued': -n }),
  return: (n) => ({ 'totals.returned': n }),
  return_damaged: (_n, copies) => ({ 'totals.returned': copies, 'totals.damaged': copies }),
  damage: (n) => ({ 'totals.damaged': -n }),
  adjust: (n) => ({ 'totals.adjusted': n }),
};

/**
 * Moves stock of one item by `delta` (negative = out) and writes the ledger row.
 * Throws 409 when there is not enough stock. Returns the ledger row.
 */
const moveStock = async (itemId, delta, kind, user, extra = {}) => {
  const n = Math.trunc(Number(delta));
  if (!Number.isFinite(n)) throw new ApiError(400, 'Invalid quantity');
  const copies = extra.copies ?? Math.abs(n);
  const filter = { _id: itemId, ...(n < 0 ? { stock: { $gte: -n } } : {}) };
  const item = await M.BookItem.findOneAndUpdate(filter, { $inc: { stock: n, ...TOTALS[kind](n, copies) } }, { returnDocument: 'after' });
  if (!item) {
    const cur = await M.BookItem.findById(itemId).select('stock title');
    if (!cur) throw new ApiError(404, 'Item not found');
    throw new ApiError(409, `Not enough stock of "${cur.title}": ${cur.stock} available, ${-n} needed`, { code: 'out_of_stock', available: cur.stock });
  }
  try {
    return await M.BookTxn.create({ item: item._id, kind, qty: n, copies, stockAfter: item.stock, at: new Date(), ...actor(user), ...extra });
  } catch (e) {
    // the ledger row could not be written: put the stock back so counter and ledger stay equal
    await M.BookItem.updateOne({ _id: item._id }, { $inc: { stock: -n, ...TOTALS[kind](-n, -copies) } });
    throw e;
  }
};

/**
 * Adds `qty` copies of an item to a student's holding. With a `limit` (normal issue) it refuses when the student
 * would hold more than the limit; replacement / extra copies pass `limit = null`. Returns the holding or null if blocked.
 */
const reserve = async (student, item, qty, limit) => {
  if (limit == null) {
    return M.BookHolding.findOneAndUpdate({ student, item }, { $inc: { held: qty } }, { upsert: true, returnDocument: 'after' });
  }
  if (qty > limit) return null;
  const tryOnce = (upsert) =>
    M.BookHolding.findOneAndUpdate({ student, item, held: { $lte: limit - qty } }, { $inc: { held: qty } }, { upsert, returnDocument: 'after' });
  try {
    return await tryOnce(true);
  } catch (e) {
    if (e.code !== 11000) throw e;
    // a holding exists but is already at the limit (or another request created it a moment ago): one plain retry
    return tryOnce(false);
  }
};

const release = (student, item, qty) =>
  M.BookHolding.updateOne({ student, item, held: { $gte: qty } }, { $inc: { held: -qty } });

/** Claims a request id once. false = this exact request was already handled. */
const claimRequest = async (id, kind, user) => {
  if (!id) return true;
  try {
    await M.BookRequest.create({ _id: String(id).slice(0, 120), kind, by: user?._id });
    return true;
  } catch (e) {
    if (e.code === 11000) return false;
    throw e;
  }
};

/**
 * Issues lines [{ item, qty }] to each student. Never stops halfway on one problem: every student/item gets its own
 * result: issued | duplicate (already has the copies) | out_of_stock | inactive | error.
 * One slip number per student per call (the acknowledgement / receipt covers that slip).
 */
const issue = async ({ students, lines, kind = 'regular', note = '', issuedAt, user, requestId }) => {
  const items = await M.BookItem.find({ _id: { $in: lines.map((l) => l.item) } });
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const results = [];
  for (const st of students) {
    let slipNo = null;
    for (const line of lines) {
      const it = byId.get(String(line.item));
      const base = { student: st._id, studentName: st.name, rollNo: st.rollNo, item: line.item, itemTitle: it?.title, qty: line.qty };
      if (!it) {
        results.push({ ...base, result: 'error', message: 'Item not found' });
        continue;
      }
      if (it.status !== 'active') {
        results.push({ ...base, result: 'inactive', message: 'This item is inactive' });
        continue;
      }
      if (requestId && !(await claimRequest(`issue:${requestId}:${st._id}:${it._id}`, 'issue', user))) {
        results.push({ ...base, result: 'already_done', message: 'Already handled (same request)' });
        continue;
      }
      const limit = kind === 'regular' ? it.perStudent : null;
      const holding = await reserve(st._id, it._id, line.qty, limit);
      if (!holding) {
        const h = await M.BookHolding.findOne({ student: st._id, item: it._id });
        results.push({ ...base, result: 'duplicate', held: h?.held || 0, limit, message: `Already has ${h?.held || 0} of ${limit}` });
        continue;
      }
      const issueId = new mongoose.Types.ObjectId();
      slipNo = slipNo || (await nextNo('BS', 5));
      try {
        await moveStock(it._id, -line.qty, 'issue', user, { student: st._id, issue: issueId, slipNo });
      } catch (e) {
        await release(st._id, it._id, line.qty);
        results.push({ ...base, result: e.details?.code === 'out_of_stock' ? 'out_of_stock' : 'error', available: e.details?.available, message: e.message });
        continue;
      }
      try {
        const doc = await M.BookIssue.create({
          _id: issueId, slipNo, student: st._id, studentName: st.name, rollNo: st.rollNo, batch: st.batch?._id || st.batch, batchName: st.batch?.name,
          item: it._id, itemTitle: it.title, itemCode: it.code, qty: line.qty, unitPrice: it.price, kind, note,
          issuedAt: issuedAt || new Date(), issuedBy: user?._id, issuedByName: user?.name,
        });
        results.push({ ...base, result: 'issued', issue: doc._id, slipNo });
      } catch (e) {
        // undo: stock back (a visible ledger correction) and the holding
        await moveStock(it._id, line.qty, 'issue_cancel', user, { student: st._id, issue: issueId, slipNo, reason: 'System: issue record could not be saved' });
        await release(st._id, it._id, line.qty);
        results.push({ ...base, result: 'error', message: e.message });
      }
    }
  }
  return results;
};

/** Takes back `qty` copies of one issue (good = back on the shelf, damaged = written off). */
const returnIssue = async ({ issueId, qty, condition, note, user }) => {
  const n = Math.trunc(Number(qty));
  if (!(n >= 1)) throw new ApiError(400, 'Quantity must be at least 1');
  const damaged = condition === 'damaged';
  const doc = await M.BookIssue.findOneAndUpdate(
    { _id: issueId, status: { $ne: 'cancelled' }, $expr: { $gte: [{ $subtract: ['$qty', '$returnedQty'] }, n] } },
    { $inc: { returnedQty: n, damagedQty: damaged ? n : 0 }, $push: { returns: { qty: n, condition: damaged ? 'damaged' : 'good', note, at: new Date(), ...actor(user) } } },
    { returnDocument: 'after' }
  );
  if (!doc) {
    const cur = await M.BookIssue.findById(issueId);
    if (!cur) throw new ApiError(404, 'Issue record not found');
    if (cur.status === 'cancelled') throw new ApiError(409, 'This issue was cancelled');
    throw new ApiError(409, `Only ${cur.qty - cur.returnedQty} copy/copies can still be returned`);
  }
  await M.BookIssue.updateOne({ _id: doc._id }, [{ $set: { status: { $cond: [{ $gte: ['$returnedQty', '$qty'] }, 'returned', 'partially_returned'] } } }], { updatePipeline: true });
  await release(doc.student, doc.item, n);
  if (damaged) await moveStock(doc.item, 0, 'return_damaged', user, { copies: n, student: doc.student, issue: doc._id, slipNo: doc.slipNo, reason: note || 'Returned damaged' });
  else await moveStock(doc.item, n, 'return', user, { student: doc.student, issue: doc._id, slipNo: doc.slipNo, reason: note });
  return M.BookIssue.findById(doc._id);
};

/** Cancels an issue entered by mistake (nothing returned yet). The record stays, marked cancelled. */
const cancelIssue = async ({ issueId, reason, user }) => {
  const doc = await M.BookIssue.findOneAndUpdate(
    { _id: issueId, status: 'issued', returnedQty: 0 },
    { $set: { status: 'cancelled', cancelled: { at: new Date(), ...actor(user), reason } } },
    { returnDocument: 'after' }
  );
  if (!doc) {
    const cur = await M.BookIssue.findById(issueId);
    if (!cur) throw new ApiError(404, 'Issue record not found');
    throw new ApiError(409, cur.status === 'cancelled' ? 'Already cancelled' : 'Copies were already returned: record a return instead of cancelling');
  }
  await release(doc.student, doc.item, doc.qty);
  await moveStock(doc.item, doc.qty, 'issue_cancel', user, { student: doc.student, issue: doc._id, slipNo: doc.slipNo, reason });
  return doc;
};

/** Stocks in a purchase (all lines). */
const addPurchase = async ({ data, user }) => {
  const items = await M.BookItem.find({ _id: { $in: data.lines.map((l) => l.item) } });
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const lines = data.lines.map((l) => {
    const it = byId.get(String(l.item));
    if (!it) throw new ApiError(400, 'One of the items was not found');
    return { item: it._id, title: it.title, code: it.code, qty: l.qty, unitCost: l.unitCost, amount: Math.round(l.qty * l.unitCost * 100) / 100 };
  });
  const purchase = await M.BookPurchase.create({
    ...data, lines, purchaseNo: await nextNo('PO', 4), total: lines.reduce((s, l) => s + l.amount, 0), createdBy: user?._id, createdByName: user?.name,
  });
  const done = [];
  try {
    for (const l of lines) {
      await moveStock(l.item, l.qty, 'purchase', user, { purchase: purchase._id, unitCost: l.unitCost, reason: data.supplier ? `From ${data.supplier}` : '' });
      done.push(l);
      if (l.unitCost > 0) await M.BookItem.updateOne({ _id: l.item }, { $set: { costPrice: l.unitCost } });
    }
  } catch (e) {
    for (const l of done) await moveStock(l.item, -l.qty, 'purchase_cancel', user, { purchase: purchase._id, reason: 'System: purchase could not be completed' }).catch(() => {});
    await M.BookPurchase.updateOne({ _id: purchase._id }, { $set: { status: 'cancelled', cancelled: { at: new Date(), ...actor(user), reason: `System: ${e.message}` } } });
    throw e;
  }
  return purchase;
};

/** Cancels a purchase: takes its copies out of stock again (refused if they were already issued). */
const cancelPurchase = async ({ id, reason, user }) => {
  const p = await M.BookPurchase.findOneAndUpdate(
    { _id: id, status: 'active' },
    { $set: { status: 'cancelled', cancelled: { at: new Date(), ...actor(user), reason } } },
    { returnDocument: 'after' }
  );
  if (!p) throw new ApiError(409, 'Purchase not found or already cancelled');
  const done = [];
  try {
    for (const l of p.lines) {
      await moveStock(l.item, -l.qty, 'purchase_cancel', user, { purchase: p._id, reason });
      done.push(l);
    }
  } catch (e) {
    for (const l of done) await moveStock(l.item, l.qty, 'purchase', user, { purchase: p._id, reason: 'System: purchase cancellation undone' }).catch(() => {});
    await M.BookPurchase.updateOne({ _id: p._id }, { $set: { status: 'active' }, $unset: { cancelled: 1 } });
    throw new ApiError(409, `Cannot cancel: ${e.message}. Those copies were already issued; use a stock adjustment instead.`);
  }
  return p;
};

module.exports = { nextNo, moveStock, reserve, release, claimRequest, issue, returnIssue, cancelIssue, addPurchase, cancelPurchase };
