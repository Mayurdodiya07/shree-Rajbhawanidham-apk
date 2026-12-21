/**
 * Models added for: admission enquiries, attendance, assignments, push notifications and archived records.
 * Exported together with the rest from models/index.js.
 */
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, ...extra });
const define = (name, definition, options = {}, setup) => {
  const schema = new Schema(definition, { timestamps: true, ...options });
  if (setup) setup(schema);
  return mongoose.models[name] || mongoose.model(name, schema);
};

/* ---------- Admission enquiries (admin only) ---------- */
const ENQUIRY_STATUSES = ['new', 'contacted', 'follow_up', 'interested', 'not_interested', 'converted', 'closed'];
const Enquiry = define(
  'Enquiry',
  {
    firstName: { type: String, trim: true },
    middleName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    fullName: { type: String, trim: true, required: [true, 'Name is required'], index: true },
    gender: String,
    birthDate: Date,
    mobile: { type: String, trim: true, index: true },
    whatsapp: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    city: { type: String, trim: true }, // branch / district / native place
    permanentAddress: String,
    currentAddress: String,
    education: String, // degree, university, year, score
    examTarget: String,
    previousCoaching: String,
    facilities: { library: Boolean, meal: Boolean, hostel: Boolean },
    guardianOccupation: String,
    guardianMobile: String,
    // Aadhaar: only the last 4 digits are readable; the full number is AES-256-GCM encrypted (see utils/secure.js)
    aadhaarLast4: String,
    aadhaarEnc: { type: String, select: false },
    source: { type: String, enum: ['registration', 'interview', 'walk_in', 'phone', 'website', 'app', 'other'], default: 'walk_in', index: true },
    batch: ref('Batch'), // batch the candidate is interested in
    status: { type: String, enum: ENQUIRY_STATUSES, default: 'new', index: true },
    nextFollowUpAt: { type: Date, index: true },
    assignedTo: ref('User'),
    remarks: String,
    followUps: [{ at: { type: Date, default: Date.now }, note: String, status: String, by: ref('User'), nextFollowUpAt: Date }],
    student: ref('User'), // the account created when the enquiry is converted
    convertedAt: Date,
    convertedBy: ref('User'),
    legacy: { collection: String, id: Schema.Types.ObjectId }, // original registration / interview record
    extra: Schema.Types.Mixed, // remaining fields of the original form, kept as they were
  },
  {},
  (s) => {
    s.index({ 'legacy.collection': 1, 'legacy.id': 1 }, { unique: true, partialFilterExpression: { 'legacy.id': { $exists: true } } });
    s.index({ fullName: 'text', mobile: 'text', email: 'text' });
  }
);

/* ---------- Attendance: one sheet per batch per day ---------- */
const ATTENDANCE_STATUSES = ['present', 'absent', 'leave'];
const Attendance = define(
  'Attendance',
  {
    batch: ref('Batch', { required: true }),
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // IST calendar day YYYY-MM-DD
    records: [
      {
        _id: false,
        student: ref('User', { required: true }),
        status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
        note: String,
      },
    ],
    markedBy: ref('User'),
    updatedBy: ref('User'),
    corrections: [{ _id: false, at: { type: Date, default: Date.now }, by: ref('User'), student: ref('User'), from: String, to: String, reason: String }],
  },
  {},
  (s) => {
    s.index({ batch: 1, date: 1 }, { unique: true });
    s.index({ 'records.student': 1, date: 1 });
  }
);

/* ---------- Assignments ---------- */
const FILE = { _id: false, url: { type: String, required: true }, name: String, size: Number, mime: String };
const Assignment = define('Assignment', {
  title: { type: String, required: [true, 'Title is required'], trim: true },
  description: String,
  batch: ref('Batch', { required: [true, 'Choose a batch'], index: true },),
  students: [ref('User')], // empty = the whole batch; otherwise only these students
  subject: ref('Subject'),
  attachments: [FILE],
  dueAt: { type: Date, required: [true, 'Set a deadline'], index: true },
  maxMarks: { type: Number, default: 10, min: 0 },
  allowLate: { type: Boolean, default: true },
  status: { type: String, enum: ['draft', 'published', 'closed'], default: 'published', index: true },
  createdBy: ref('User'),
  publishedAt: Date,
});

const AssignmentSubmission = define(
  'AssignmentSubmission',
  {
    assignment: ref('Assignment', { required: true, index: true }),
    student: ref('User', { required: true, index: true }),
    text: String,
    files: [FILE],
    submittedAt: { type: Date, default: Date.now },
    late: { type: Boolean, default: false },
    resubmissions: { type: Number, default: 0 },
    status: { type: String, enum: ['submitted', 'evaluated', 'returned'], default: 'submitted', index: true },
    marks: Number,
    feedback: String,
    evaluatedBy: ref('User'),
    evaluatedAt: Date,
  },
  {},
  (s) => s.index({ assignment: 1, student: 1 }, { unique: true })
);

/* ---------- Push notifications (history + in-app inbox) ---------- */
const NOTIFICATION_TYPES = ['general', 'notice', 'test', 'material', 'fee', 'live', 'assignment', 'attendance', 'exam', 'event', 'doubt', 'reminder'];
const Notification = define('Notification', {
  type: { type: String, enum: NOTIFICATION_TYPES, default: 'general', index: true },
  title: { en: { type: String, trim: true, required: [true, 'Title is required'] }, gu: String, hi: String },
  body: { en: { type: String, trim: true }, gu: String, hi: String },
  target: {
    kind: { type: String, enum: ['all', 'batch', 'students'], default: 'all' },
    batch: ref('Batch'),
    students: [ref('User')],
  },
  data: { route: String, id: String }, // where the app opens when the student taps it
  auto: { type: Boolean, default: false }, // sent by the system (new test, notice...) instead of by hand
  status: { type: String, enum: ['queued', 'sent', 'partial', 'failed', 'not_configured', 'no_devices'], default: 'queued', index: true },
  stats: { recipients: { type: Number, default: 0 }, devices: { type: Number, default: 0 }, success: { type: Number, default: 0 }, failure: { type: Number, default: 0 } },
  failures: [{ _id: false, code: String, message: String, count: Number }],
  dryRun: Boolean,
  createdBy: ref('User'),
  sentAt: Date,
});

/* ---------- Archive: records moved out of the live collections (never deleted) ---------- */
const ArchivedRecord = define('ArchivedRecord', {
  collectionName: { type: String, required: true, index: true },
  originalId: { type: Schema.Types.ObjectId, required: true },
  reason: String,
  doc: Schema.Types.Mixed,
  archivedBy: ref('User'),
}, {}, (s) => s.index({ collectionName: 1, originalId: 1 }, { unique: true }));

module.exports = {
  Enquiry, ENQUIRY_STATUSES, Attendance, ATTENDANCE_STATUSES, Assignment, AssignmentSubmission, Notification, NOTIFICATION_TYPES, ArchivedRecord,
};
