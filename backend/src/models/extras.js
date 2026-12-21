/**
 * Models for: test sessions (server timing + auto-save), doubts, personal calendar / revision reminders, personal notes,
 * daily quiz / practice and study timer sessions. Exported together with the rest from models/index.js.
 * All additions are new collections, so existing data is untouched.
 */
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, ...extra });
const define = (name, definition, options = {}, setup) => {
  const schema = new Schema(definition, { timestamps: true, ...options });
  if (setup) setup(schema);
  return mongoose.models[name] || mongoose.model(name, schema);
};

/**
 * One running attempt. Created when the student opens the test; the deadline is fixed on the SERVER clock, answers are
 * auto-saved here, and the row is deleted once the attempt is submitted. Lets the app resume after a crash / network loss
 * with the true remaining time, and lets the server ignore answers changed after the deadline.
 */
const TestSession = define(
  'TestSession',
  {
    test: ref('Test', { required: true }),
    student: ref('User', { required: true, index: true }),
    attemptNo: { type: Number, required: true },
    startedAt: { type: Date, required: true },
    deadline: { type: Date, required: true },
    answers: [{ _id: false, question: String, value: Schema.Types.Mixed }],
    savedAt: Date,
    saves: { type: Number, default: 0 },
  },
  {},
  (s) => s.index({ test: 1, student: 1, attemptNo: 1 }, { unique: true })
);

/* ---------- Doubts (student <-> teacher) ---------- */
const DOUBT_STATUSES = ['open', 'answered', 'closed'];
const FILE = { _id: false, url: { type: String, required: true }, name: String, size: Number, mime: String };
const Doubt = define('Doubt', {
  student: ref('User', { required: true, index: true }),
  batch: ref('Batch', { index: true }),
  subject: ref('Subject'),
  title: { type: String, required: [true, 'Write your question'], trim: true, maxlength: 200 },
  status: { type: String, enum: DOUBT_STATUSES, default: 'open', index: true },
  assignedTo: ref('User', { index: true }),
  messages: [
    {
      by: ref('User', { required: true }),
      role: { type: String, enum: ['student', 'teacher', 'admin'], required: true },
      text: { type: String, trim: true, maxlength: 5000 },
      files: [FILE],
      at: { type: Date, default: Date.now },
    },
  ],
  lastActivityAt: { type: Date, default: Date.now, index: true },
  unreadForStudent: { type: Boolean, default: false },
  unreadForStaff: { type: Boolean, default: true },
  closedAt: Date,
  closedBy: ref('User'),
});

/**
 * A student's own calendar entry: study block, revision reminder or personal event. `clientId` is made on the phone so
 * an entry created offline and synced twice is stored once.
 */
const PERSONAL_KINDS = ['study', 'revision', 'personal'];
const PersonalEvent = define(
  'PersonalEvent',
  {
    student: ref('User', { required: true, index: true }),
    clientId: { type: String, trim: true, maxlength: 64 },
    kind: { type: String, enum: PERSONAL_KINDS, default: 'study', index: true },
    title: { type: String, required: [true, 'Title is required'], trim: true, maxlength: 200 },
    note: { type: String, maxlength: 2000 },
    subject: ref('Subject'),
    topic: ref('Topic'),
    startAt: { type: Date, required: [true, 'Choose a date'], index: true },
    endAt: Date,
    allDay: { type: Boolean, default: false },
    remindMinutes: { type: Number, min: 0, max: 10080 }, // minutes before start; empty = no reminder
    done: { type: Boolean, default: false },
    doneAt: Date,
  },
  {},
  (s) => s.index({ student: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } })
);

/** Personal notes. Soft-deleted (deletedAt) so a phone that was offline learns about the delete on its next sync. */
const StudentNote = define(
  'StudentNote',
  {
    student: ref('User', { required: true, index: true }),
    clientId: { type: String, trim: true, maxlength: 64 },
    title: { type: String, trim: true, maxlength: 200, default: '' },
    body: { type: String, maxlength: 50000, default: '' },
    subject: ref('Subject'),
    topic: ref('Topic'),
    important: { type: Boolean, default: false },
    bookmarked: { type: Boolean, default: false },
    deletedAt: Date,
  },
  {},
  (s) => {
    s.index({ student: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });
    s.index({ student: 1, updatedAt: -1 });
  }
);

/** One finished practice / daily quiz round, marked on the server */
const PracticeAttempt = define(
  'PracticeAttempt',
  {
    student: ref('User', { required: true, index: true }),
    mode: { type: String, enum: ['daily', 'subject', 'topic', 'mixed'], default: 'mixed', index: true },
    day: { type: String, required: true }, // IST day YYYY-MM-DD
    subject: ref('Subject'),
    topic: ref('Topic'),
    difficulty: String,
    items: [{ _id: false, question: ref('Question'), selected: Number, correct: Boolean, subject: ref('Subject'), topic: ref('Topic') }],
    total: { type: Number, default: 0 },
    correct: { type: Number, default: 0 },
    wrong: { type: Number, default: 0 },
    skipped: { type: Number, default: 0 },
    timeTakenSeconds: Number,
  },
  {},
  (s) => {
    s.index({ student: 1, day: 1 });
    // one daily quiz per student per day
    s.index({ student: 1, day: 1, mode: 1 }, { unique: true, partialFilterExpression: { mode: 'daily' } });
  }
);

/** Study timer / pomodoro session. Its seconds are also added to StudyLog (study hours + streak). */
const StudySession = define(
  'StudySession',
  {
    student: ref('User', { required: true, index: true }),
    clientId: { type: String, required: true, trim: true, maxlength: 64 },
    mode: { type: String, enum: ['timer', 'pomodoro'], default: 'timer' },
    subject: ref('Subject'),
    label: { type: String, trim: true, maxlength: 120 },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, required: true },
    seconds: { type: Number, required: true, min: 1, max: 6 * 3600 },
    day: { type: String, required: true },
  },
  {},
  (s) => s.index({ student: 1, clientId: 1 }, { unique: true })
);

module.exports = { TestSession, Doubt, DOUBT_STATUSES, PersonalEvent, PERSONAL_KINDS, StudentNote, PracticeAttempt, StudySession };
