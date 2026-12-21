/**
 * Books & Material Management: physical books, printed notes and study material kept by the office.
 *
 *   BookItem      one title in the store, with its live stock count (changed ONLY through services/bookStock.js)
 *   BookTxn       stock ledger: one row per stock movement, never edited or deleted (the source of truth;
 *                 BookItem.stock must always equal the sum of its BookTxn.qty, see scripts/verify-books.js)
 *   BookPurchase  purchase / stock-in record (supplier, invoice, lines); cancelled, never deleted
 *   BookIssue     one item given to one student; returns and cancellations are added to it, it is never deleted
 *   BookHolding   how many copies of an item a student holds right now (guards against duplicate issue)
 *   BookRequest   used request ids, so a double click / retry never issues or stocks in twice
 *   MaterialAccess  DIGITAL study material opens / downloads in the app. Kept apart from the physical store on purpose.
 */
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, ...extra });
const define = (name, definition, options = {}, setup) => {
  const schema = new Schema(definition, { timestamps: true, ...options });
  if (setup) setup(schema);
  return mongoose.models[name] || mongoose.model(name, schema);
};
const who = { at: Date, by: ref('User'), byName: String };

const BOOK_TYPES = ['book', 'printed_notes', 'study_material', 'other'];
const BOOK_TXN_KINDS = ['opening', 'purchase', 'purchase_cancel', 'issue', 'issue_cancel', 'return', 'return_damaged', 'damage', 'adjust'];
const ISSUE_KINDS = ['regular', 'replacement', 'extra'];
const ISSUE_STATUSES = ['issued', 'partially_returned', 'returned', 'cancelled'];

const BookItem = define(
  'BookItem',
  {
    code: { type: String, trim: true, unique: true }, // BK-0001 (auto) or the office's own code
    title: { type: String, trim: true, required: [true, 'Title is required'] },
    type: { type: String, enum: BOOK_TYPES, default: 'book', index: true },
    category: { type: String, trim: true, index: true },
    subject: ref('Subject', { index: true }),
    batches: { type: [ref('Batch')], index: true }, // students of these batches should receive it (pending until issued)
    author: { type: String, trim: true },
    publisher: { type: String, trim: true },
    edition: { type: String, trim: true },
    language: { type: String, trim: true },
    price: { type: Number, min: 0, default: 0 }, // value of one copy for the student (shown on the slip)
    costPrice: { type: Number, min: 0, default: 0 }, // last purchase price per copy
    perStudent: { type: Number, min: [1, 'Copies per student must be at least 1'], default: 1 }, // normal entitlement
    lowStockAt: { type: Number, min: 0, default: 5 },
    // live counters: written only by services/bookStock.js with atomic $inc (never by the edit form)
    stock: { type: Number, min: [0, 'Stock cannot go below zero'], default: 0 },
    totals: {
      purchased: { type: Number, default: 0 },
      issued: { type: Number, default: 0 },
      returned: { type: Number, default: 0 },
      damaged: { type: Number, default: 0 },
      adjusted: { type: Number, default: 0 },
    },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    notes: String,
    createdBy: ref('User'),
  },
  {},
  (s) => s.index({ title: 'text', code: 'text', author: 'text' })
);

/** Ledger rows are written once. Any update / delete through mongoose is refused. */
const LOCKED_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'];
const BookTxn = define(
  'BookTxn',
  {
    item: ref('BookItem', { required: true, index: true }),
    kind: { type: String, enum: BOOK_TXN_KINDS, required: true, index: true },
    qty: { type: Number, required: true }, // signed change of stock (0 for a damaged return: the copy never goes back on the shelf)
    copies: { type: Number, default: 0 }, // copies involved (for damaged returns, where qty is 0)
    stockAfter: { type: Number, required: true },
    student: ref('User', { index: true }),
    issue: ref('BookIssue'),
    purchase: ref('BookPurchase'),
    slipNo: String,
    unitCost: Number,
    reason: String,
    by: ref('User'),
    byName: String,
    at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
  (s) => {
    LOCKED_OPS.forEach((op) =>
      s.pre(op, function blockLedgerChange() {
        throw new Error('Stock ledger entries cannot be changed or deleted');
      })
    );
    s.pre('save', function onlyNew() {
      if (!this.isNew) throw new Error('Stock ledger entries cannot be changed');
    });
  }
);

const BookPurchase = define(
  'BookPurchase',
  {
    purchaseNo: { type: String, unique: true },
    date: { type: Date, default: Date.now, index: true },
    supplier: { type: String, trim: true },
    invoiceNo: { type: String, trim: true },
    lines: [
      {
        item: ref('BookItem', { required: true }),
        title: String,
        code: String,
        qty: { type: Number, min: 1, required: true },
        unitCost: { type: Number, min: 0, default: 0 },
        amount: { type: Number, min: 0, default: 0 },
      },
    ],
    total: { type: Number, min: 0, default: 0 },
    note: String,
    status: { type: String, enum: ['active', 'cancelled'], default: 'active', index: true },
    cancelled: { ...who, reason: String },
    edits: [{ ...who, changes: Schema.Types.Mixed }], // what was corrected and from what
    createdBy: ref('User'),
    createdByName: String,
  }
);

const BookIssue = define(
  'BookIssue',
  {
    slipNo: { type: String, required: true, index: true }, // one slip = everything given to one student in one go
    student: ref('User', { required: true, index: true }),
    studentName: String,
    rollNo: String,
    batch: ref('Batch', { index: true }),
    batchName: String,
    item: ref('BookItem', { required: true, index: true }),
    itemTitle: String,
    itemCode: String,
    qty: { type: Number, min: 1, required: true },
    unitPrice: { type: Number, default: 0 },
    kind: { type: String, enum: ISSUE_KINDS, default: 'regular' },
    note: String,
    issuedAt: { type: Date, default: Date.now, index: true },
    issuedBy: ref('User'),
    issuedByName: String,
    returnedQty: { type: Number, default: 0, min: 0 },
    damagedQty: { type: Number, default: 0, min: 0 }, // part of returnedQty that came back damaged
    returns: [{ qty: Number, condition: { type: String, enum: ['good', 'damaged'] }, note: String, ...who }],
    status: { type: String, enum: ISSUE_STATUSES, default: 'issued', index: true },
    cancelled: { ...who, reason: String },
    acknowledged: { at: Date, via: { type: String, enum: ['app', 'office'] }, byName: String },
    edits: [{ ...who, changes: Schema.Types.Mixed }],
  },
  {},
  (s) => s.index({ student: 1, item: 1 })
);

const BookHolding = define(
  'BookHolding',
  {
    student: ref('User', { required: true }),
    item: ref('BookItem', { required: true }),
    held: { type: Number, default: 0, min: 0 },
  },
  {},
  (s) => s.index({ student: 1, item: 1 }, { unique: true })
);

const BookRequest = define('BookRequest', { _id: String, kind: String, by: ref('User') }, { timestamps: { createdAt: true, updatedAt: false } });

const MaterialAccess = define(
  'MaterialAccess',
  {
    student: ref('User', { required: true, index: true }),
    material: ref('Material', { required: true, index: true }),
    action: { type: String, enum: ['open', 'download'], required: true },
    day: { type: String, required: true }, // YYYY-MM-DD (India time): one row per student / material / action / day
    count: { type: Number, default: 0 },
    firstAt: Date,
    lastAt: Date,
  },
  {},
  (s) => s.index({ student: 1, material: 1, action: 1, day: 1 }, { unique: true })
);

module.exports = { BookItem, BookTxn, BookPurchase, BookIssue, BookHolding, BookRequest, MaterialAccess, BOOK_TYPES, BOOK_TXN_KINDS, ISSUE_KINDS, ISSUE_STATUSES };
