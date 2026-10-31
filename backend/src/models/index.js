const mongoose = require('mongoose');
const User = require('./User');

const { Schema } = mongoose;
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, ...extra });

/** Localized text: English / Gujarati / Hindi */
const l10n = (requiredEn = false) => ({
  en: { type: String, trim: true, required: requiredEn ? [true, 'English text is required'] : false },
  gu: { type: String, trim: true },
  hi: { type: String, trim: true },
});

const define = (name, definition, options = {}, setup) => {
  const schema = new Schema(definition, { timestamps: true, ...options });
  if (setup) setup(schema);
  return mongoose.models[name] || mongoose.model(name, schema);
};

const Batch = define('Batch', {
  name: { type: String, required: [true, 'Batch name is required'], trim: true },
  code: { type: String, trim: true, unique: true, sparse: true },
  description: String,
  startDate: Date,
  endDate: Date,
  capacity: { type: Number, default: 100 },
  totalFee: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['upcoming', 'active', 'completed'], default: 'active', index: true },
});

const Subject = define('Subject', {
  name: l10n(true),
  paper: {
    type: String,
    enum: ['PRELIMS_GS', 'CSAT', 'GS1', 'GS2', 'GS3', 'GS4', 'ESSAY', 'GUJARATI', 'ENGLISH', 'INTERVIEW', 'OTHER'],
    default: 'OTHER',
    index: true,
  },
  description: String,
  image: String,
  syllabus: ref('Syllabus', { index: true }),
  status: { type: String, enum: ['draft', 'published'], default: 'published', index: true },
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});

/** Admin-defined syllabus (a named group of subjects). Subjects without one are simply "unassigned". */
const Syllabus = define('Syllabus', {
  name: l10n(true),
  description: String,
  status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});

const Chapter = define(
  'Chapter',
  {
    subject: ref('Subject', { required: true, index: true }),
    name: l10n(true),
    description: String,
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  {},
  (sc) => sc.index({ subject: 1, 'name.en': 1 }, { unique: true })
);

/** Topic, subtopic, sub-subtopic... one collection: `parent` points at the topic above it (null = a main topic of the chapter) */
const Topic = define(
  'Topic',
  {
    subject: ref('Subject', { required: true, index: true }),
    chapter: ref('Chapter', { required: true, index: true }),
    parent: ref('Topic', { default: null, index: true }),
    level: { type: Number, default: 0, min: 0 },
    name: l10n(true),
    description: String,
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
    estimatedMinutes: { type: Number, min: 0, default: 0 },
    notes: String,
    videoUrl: String,
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  {},
  (sc) => sc.index({ chapter: 1, parent: 1, 'name.en': 1 }, { unique: true })
);

/** Offers / announcements shown as the sliding banners on the student app home screen */
const Banner = define('Banner', {
  title: l10n(true),
  subtitle: l10n(false),
  image: String,
  link: String,
  batch: ref('Batch'),
  order: { type: Number, default: 0 },
  startsAt: Date,
  endsAt: Date,
  isActive: { type: Boolean, default: true },
});

/** Roadmap: 3 years -> 12 quarters, each with topics */
const Quarter = define(
  'Quarter',
  {
    year: { type: Number, min: 1, max: 3, required: true, index: true },
    quarterNo: { type: Number, min: 1, max: 12, required: true },
    monthFrom: Number,
    monthTo: Number,
    title: l10n(true),
    theme: String,
    batch: ref('Batch'),
    startDate: Date,
    endDate: Date,
    targetDate: Date,
    studyHours: { type: Number, min: 0, default: 0 },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    topics: [
      {
        subject: { type: String, trim: true },
        sources: { type: String, trim: true },
        target: { type: String, trim: true },
      },
    ],
    isPublished: { type: Boolean, default: true },
  },
  {},
  (s) => s.index({ batch: 1, quarterNo: 1 }, { unique: true })
);

const QUESTION_TYPES = ['mcq', 'multi', 'truefalse', 'match', 'fill', 'assertion', 'statement', 'passage', 'image', 'descriptive', 'essay'];
/** types answered by picking exactly one option */
const SINGLE_TYPES = ['mcq', 'truefalse', 'assertion', 'statement', 'passage', 'image'];
/** types the app can mark by itself (descriptive / essay need a person) */
const AUTO_TYPES = [...SINGLE_TYPES, 'multi', 'match', 'fill'];
const hasOptions = (q) => [...SINGLE_TYPES, 'multi'].includes(q.type || 'mcq');
const anyText = (x) => !!(x && (x.en || x.gu || x.hi));

const Question = define(
  'Question',
  {
    subject: ref('Subject', { index: true }),
    chapter: ref('Chapter', { index: true }),
    topic: ref('Topic', { index: true }),
    subtopic: ref('Topic'),
    type: { type: String, enum: QUESTION_TYPES, default: 'mcq', index: true },
    language: { type: String, enum: ['', 'en', 'gu', 'hi'], default: '' },
    question: l10n(true),
    passage: l10n(false),
    image: String,
    options: {
      type: [l10n(false)],
      validate: [
        function checkOptions(v) {
          return !hasOptions(this) || (v.length >= 2 && v.length <= 6);
        },
        'Provide between 2 and 6 options',
      ],
    },
    correctIndex: { type: Number, min: 0 },
    correctIndexes: [Number],
    answers: [String],
    pairs: [{ left: l10n(false), right: l10n(false) }],
    explanation: l10n(false),
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium', index: true },
    marks: { type: Number, default: 1, min: 0 },
    negativeMarks: { type: Number, default: 0, min: 0 },
    source: String,
    pyqYear: Number,
    tags: [String],
    status: { type: String, enum: ['draft', 'reviewed', 'published'], default: 'published', index: true },
    isActive: { type: Boolean, default: true },
  },
  {},
  (sc) =>
    sc.pre('validate', function checkAnswer() {
      const type = this.type || 'mcq';
      const n = this.options ? this.options.length : 0;
      if (SINGLE_TYPES.includes(type) && !(Number.isInteger(this.correctIndex) && this.correctIndex >= 0 && this.correctIndex < n)) this.invalidate('correctIndex', 'Select the correct option');
      if (type === 'multi' && !(this.correctIndexes && this.correctIndexes.length && this.correctIndexes.every((i) => Number.isInteger(i) && i >= 0 && i < n))) this.invalidate('correctIndexes', 'Select at least one correct option');
      if (type === 'fill' && !(this.answers || []).some((x) => String(x).trim())) this.invalidate('answers', 'Enter the correct answer');
      if (type === 'match' && (this.pairs || []).filter((x) => anyText(x.left) && anyText(x.right)).length < 2) this.invalidate('pairs', 'Add at least two pairs');
    })
);

const Test = define('Test', {
  title: l10n(true),
  type: { type: String, enum: ['daily', 'subject', 'full_length', 'mains_mock', 'pyq'], default: 'subject', index: true },
  subject: ref('Subject'),
  batch: ref('Batch', { index: true }),
  questions: [ref('Question')],
  durationMinutes: { type: Number, default: 60, min: 1 },
  totalMarks: { type: Number, default: 100, min: 0 },
  negativeMarking: { type: Number, default: 0.33, min: 0 },
  instructions: l10n(false),
  description: String,
  scheduledAt: Date,
  endsAt: Date,
  status: { type: String, enum: ['draft', 'published', 'closed'], default: 'draft', index: true },
  // --- custom paper builder ---
  mode: { type: String, enum: ['manual', 'random', 'mixed', 'blueprint'], default: 'manual' },
  language: { type: String, enum: ['', 'en', 'gu', 'hi'], default: '' },
  topics: [ref('Topic')],
  sections: [{ name: l10n(false), durationMinutes: { type: Number, min: 0, default: 0 } }],
  /** the chosen questions in paper order; marks/negative are per question, `section` is an index into sections */
  picks: [{ question: ref('Question'), section: { type: Number, default: 0 }, marks: Number, negative: Number }],
  blueprint: [{ subject: ref('Subject'), chapter: ref('Chapter'), topic: ref('Topic'), difficulty: String, count: { type: Number, min: 0 }, section: { type: Number, default: 0 } }],
  shuffleQuestions: { type: Boolean, default: false },
  shuffleOptions: { type: Boolean, default: false },
  maxAttempts: { type: Number, min: 1, default: 1 },
  /** frozen copy of every question (text, answer key, marks, subject/chapter/topic) taken when the test is published */
  items: [Schema.Types.Mixed],
  publishedAt: Date,
});

const Attempt = define('Attempt', {
  test: ref('Test', { required: true, index: true }),
  student: ref('User', { required: true, index: true }),
  answers: [{ question: ref('Question'), selected: Number, value: Schema.Types.Mixed }],
  attemptNo: { type: Number, default: 1 },
  maxMarks: Number,
  /** per-question result with the question as it was at attempt time (new-style tests only) */
  review: [Schema.Types.Mixed],
  score: { type: Number, default: 0 },
  correct: { type: Number, default: 0 },
  wrong: { type: Number, default: 0 },
  unanswered: { type: Number, default: 0 },
  timeTakenSeconds: Number,
  submittedAt: { type: Date, default: Date.now },
});

const Material = define('Material', {
  title: l10n(true),
  type: { type: String, enum: ['pdf', 'notes', 'video', 'book', 'current_affairs', 'link'], default: 'pdf', index: true },
  subject: ref('Subject', { index: true }),
  chapter: ref('Chapter'),
  topic: ref('Topic', { index: true }),
  batch: ref('Batch', { index: true }),
  url: String,
  fileName: String,
  description: String,
  instructor: { type: String, trim: true },
  durationMinutes: { type: Number, min: 0 },
  language: { type: String, enum: ['', 'en', 'gu', 'hi', 'all'], default: '' },
  thumbnail: String,
  part: { type: String, trim: true },
  publishedOn: Date,
  isPublished: { type: Boolean, default: true },
});

const Submission = define('Submission', {
  student: ref('User', { required: true, index: true }),
  batch: ref('Batch'),
  paper: { type: String, enum: ['ESSAY', 'GS1', 'GS2', 'GS3', 'GS4', 'GUJARATI', 'ENGLISH'], default: 'GS1', index: true },
  questionText: { type: String, required: [true, 'Question is required'] },
  fileUrl: String,
  fileName: String,
  maxMarks: { type: Number, default: 15 },
  marks: Number,
  grade: { type: String, enum: ['A', 'B', 'C', ''], default: '' },
  feedback: String,
  status: { type: String, enum: ['pending', 'evaluated'], default: 'pending', index: true },
  evaluatedBy: ref('User'),
  evaluatedAt: Date,
});

const Notice = define('Notice', {
  title: l10n(true),
  body: l10n(false),
  audience: { type: String, enum: ['all', 'batch'], default: 'all' },
  batch: ref('Batch'),
  priority: { type: String, enum: ['normal', 'important', 'urgent'], default: 'normal', index: true },
  attachmentUrl: String,
  publishAt: { type: Date, default: Date.now },
  isPublished: { type: Boolean, default: true },
  createdBy: ref('User'),
});

const Event = define('Event', {
  title: l10n(true),
  type: {
    type: String,
    enum: ['guest_lecture', 'mock_interview', 'daf_session', 'workshop', 'mentorship', 'test', 'other'],
    default: 'guest_lecture',
    index: true,
  },
  speaker: String,
  startAt: { type: Date, required: [true, 'Start date/time is required'], index: true },
  endAt: Date,
  venue: String,
  link: String,
  batch: ref('Batch'),
  description: String,
});

const MentorNote = define('MentorNote', {
  student: ref('User', { required: true, index: true }),
  mentor: ref('User'),
  type: { type: String, enum: ['progress', 'error_log', 'milestone', 'counselling'], default: 'progress', index: true },
  milestone: { type: String, enum: ['', 'year1', 'year2', 'year3', 'result'], default: '' },
  note: { type: String, required: [true, 'Note is required'] },
  rating: { type: Number, min: 1, max: 5 },
  date: { type: Date, default: Date.now },
});

/** Per-student tick-list: Day-1 action plan and 3-year milestone tracker */
const StudentMilestone = define(
  'StudentMilestone',
  {
    student: ref('User', { required: true, index: true }),
    key: { type: String, required: true, trim: true },
    done: { type: Boolean, default: false },
    doneAt: Date,
    note: String,
    updatedBy: ref('User'),
  },
  {},
  (s) => s.index({ student: 1, key: 1 }, { unique: true })
);

const Fee = define(
  'Fee',
  {
    student: ref('User', { required: true, index: true }),
    batch: ref('Batch'),
    totalAmount: { type: Number, required: [true, 'Total fee is required'], min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    netAmount: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    dueAmount: { type: Number, default: 0 },
    dueDate: Date,
    status: { type: String, enum: ['pending', 'partial', 'paid'], default: 'pending', index: true },
    payments: [
      {
        amount: { type: Number, required: true, min: 1 },
        date: { type: Date, default: Date.now },
        mode: { type: String, enum: ['cash', 'upi', 'bank', 'cheque', 'online'], default: 'cash' },
        reference: String,
        note: String,
      },
    ],
  },
  {},
  (s) =>
    s.pre('save', function computeFee() {
      this.netAmount = Math.max(this.totalAmount - (this.discount || 0), 0);
      this.paidAmount = this.payments.reduce((sum, p) => sum + p.amount, 0);
      this.dueAmount = Math.max(this.netAmount - this.paidAmount, 0);
      if (this.paidAmount <= 0) this.status = 'pending';
      else if (this.dueAmount > 0) this.status = 'partial';
      else this.status = 'paid';
    })
);

/** Offline-payment QR codes / UPI IDs the admin shows students (Google Pay, PhonePe, bank QR...) */
const PaymentAccount = define('PaymentAccount', {
  label: { type: String, required: [true, 'Name is required'], trim: true },
  app: { type: String, enum: ['gpay', 'phonepe', 'paytm', 'bhim', 'bank', 'other'], default: 'gpay' },
  holderName: { type: String, trim: true },
  upiId: { type: String, trim: true },
  qrImage: String,
  bankDetails: String,
  instructions: String,
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});

/** A student's proof of an offline payment (screenshot + details), reviewed by staff */
const PaymentRequest = define('PaymentRequest', {
  student: ref('User', { required: true, index: true }),
  fee: ref('Fee'),
  account: ref('PaymentAccount'),
  amount: { type: Number, required: [true, 'Amount is required'], min: 1 },
  paidOn: { type: Date, default: Date.now },
  reference: { type: String, trim: true },
  note: String,
  screenshot: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  remark: String,
  reviewedBy: ref('User'),
  reviewedAt: Date,
});

/** Small key/value store for admin-editable content (e.g. the admission rules shown in the app) */
const Setting = define('Setting', { key: { type: String, required: true, unique: true }, value: Schema.Types.Mixed });

/** New-student admission form (mirrors the paper "Pravesh Form") + payment proof, reviewed by the office */
const Admission = define(
  'Admission',
  {
    formNo: { type: String, unique: true, sparse: true },
    batch: ref('Batch'),
    photo: String,
    fullName: { type: String, required: [true, 'Full name is required'], trim: true },
    birthDate: Date,
    caste: { type: String, trim: true },
    education: { type: String, trim: true },
    currentAddress: { type: String, trim: true },
    nativePlace: { type: String, trim: true },
    whatsapp: { type: String, required: [true, 'WhatsApp number is required'], trim: true, index: true },
    email: { type: String, lowercase: true, trim: true },
    parentPhone1: { type: String, trim: true },
    parentPhone2: { type: String, trim: true },
    parentJob: { type: String, trim: true },
    documents: [{ title: String, url: String }],
    rulesAccepted: { type: Boolean, default: false },
    rulesAcceptedAt: Date,
    payment: {
      account: ref('PaymentAccount'),
      amount: Number,
      paidOn: Date,
      reference: String,
      screenshot: String,
    },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    remark: String,
    student: ref('User'),
    reviewedBy: ref('User'),
    reviewedAt: Date,
  },
  {},
  (sc) =>
    sc.pre('save', async function numberForm() {
      if (this.formNo) return;
      const year = new Date().getFullYear().toString().slice(-2);
      const c = await mongoose.connection.collection('counters').findOneAndUpdate(
        { _id: `adm-${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      );
      this.formNo = `ADM-${year}-${String((c.value || c).seq).padStart(4, '0')}`;
    })
);

/** Where a student stopped in a lecture; "completed" only after reaching the end */
const LectureProgress = define(
  'LectureProgress',
  {
    student: ref('User', { required: true, index: true }),
    material: ref('Material', { required: true }),
    positionSeconds: { type: Number, default: 0 },
    durationSeconds: { type: Number, default: 0 },
    watchedSeconds: { type: Number, default: 0 },
    completed: { type: Boolean, default: false },
    lastWatchedAt: { type: Date, default: Date.now },
  },
  {},
  (sc) => sc.index({ student: 1, material: 1 }, { unique: true })
);

const Bookmark = define(
  'Bookmark',
  { student: ref('User', { required: true, index: true }), material: ref('Material', { required: true }) },
  {},
  (sc) => sc.index({ student: 1, material: 1 }, { unique: true })
);

/** Seconds studied per student per day (IST date) - feeds study hours and the streak */
const StudyLog = define(
  'StudyLog',
  { student: ref('User', { required: true }), day: { type: String, required: true }, seconds: { type: Number, default: 0 } },
  {},
  (sc) => sc.index({ student: 1, day: 1 }, { unique: true })
);

/** Roadmap topic ticked off by a student */
const TopicProgress = define(
  'TopicProgress',
  {
    student: ref('User', { required: true, index: true }),
    quarter: ref('Quarter', { required: true }),
    topic: { type: Schema.Types.ObjectId, required: true },
    done: { type: Boolean, default: false },
    doneAt: Date,
  },
  {},
  (sc) => sc.index({ student: 1, quarter: 1, topic: 1 }, { unique: true })
);

/** One roadmap entry: a topic (study/revision) or a test placed in a year > quarter > month > week. A topic may appear in many periods. */
const RoadmapItem = define(
  'RoadmapItem',
  {
    quarter: ref('Quarter', { required: true, index: true }),
    month: { type: Number, min: 0, max: 3, default: 0 }, // month inside the quarter (1-3); 0 = whole quarter
    week: { type: Number, min: 0, max: 5, default: 0 }, // week inside the month (1-5); 0 = whole month
    kind: { type: String, enum: ['study', 'revision', 'test'], default: 'study' },
    subject: ref('Subject', { index: true }),
    chapter: ref('Chapter'),
    topic: ref('Topic', { index: true }),
    test: ref('Test'),
    refKey: { type: String, required: true },
    startDate: Date,
    endDate: Date,
    targetDate: Date,
    studyHours: { type: Number, min: 0, default: 0 },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    note: String,
    order: { type: Number, default: 0 },
  },
  {},
  (sc) => sc.index({ quarter: 1, month: 1, week: 1, refKey: 1 }, { unique: true })
);

/** A student's completion of a syllabus topic (shared by every roadmap period that lists the topic) */
const SyllabusProgress = define(
  'SyllabusProgress',
  {
    student: ref('User', { required: true, index: true }),
    topic: ref('Topic', { required: true }),
    done: { type: Boolean, default: false },
    doneAt: Date,
  },
  {},
  (sc) => sc.index({ student: 1, topic: 1 }, { unique: true })
);

/** Who did what - kept for important admin actions */
const AuditLog = define('AuditLog', {
  user: ref('User', { index: true }),
  userName: String,
  action: { type: String, index: true },
  entity: { type: String, index: true },
  entityId: String,
  summary: String,
});

module.exports = {
  QUESTION_TYPES, SINGLE_TYPES, AUTO_TYPES, Syllabus, Chapter, Topic, RoadmapItem, SyllabusProgress, AuditLog,
  User, Batch, Subject, Banner, Quarter, Question, Test, Attempt, Material,
  Submission, Notice, Event, MentorNote, StudentMilestone, Fee, PaymentAccount, PaymentRequest, Setting, Admission, LectureProgress, Bookmark, StudyLog, TopicProgress,
};
