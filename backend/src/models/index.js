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

/**
 * One part of a course fee as printed on the receipt, e.g. "Academic fee" Rs 3000 + 18% GST, "Study material" Rs 3000,
 * "Hostel / food deposit"... gstRate is a percent (0 = no GST). Used by Batch (the fee plan) and copied onto each Fee.
 */
const GST_RATES = [0, 5, 12, 18, 28];
const feeHeadSchema = new Schema(
  {
    name: { type: String, required: [true, 'Fee head name is required'], trim: true, maxlength: 80 },
    amount: { type: Number, required: [true, 'Fee head amount is required'], min: 0 },
    gstRate: { type: Number, default: 0, enum: { values: GST_RATES, message: 'GST must be 0, 5, 12, 18 or 28 %' } },
  },
  { _id: false }
);
/** Amount + GST of every head, rounded to whole rupees */
const headsTotal = (heads = []) => heads.reduce((sum, h) => sum + Math.round((h.amount || 0) * (1 + (h.gstRate || 0) / 100)), 0);

const Batch = define('Batch', {
  name: { type: String, required: [true, 'Batch name is required'], trim: true },
  code: { type: String, trim: true, unique: true, sparse: true },
  description: String,
  startDate: Date,
  endDate: Date,
  capacity: { type: Number, default: 100 },
  totalFee: { type: Number, default: 0, min: 0 }, // = total of feeHeads (incl. GST) when heads are given
  feeHeads: { type: [feeHeadSchema], default: [] },
  status: { type: String, enum: ['upcoming', 'active', 'completed'], default: 'active', index: true },
  // --- batch page (student app "My Batch") ---
  banner: String, // cover image shown to this batch's students
  examName: { type: String, trim: true }, // target examination, e.g. "GPSC PSI 2026"
  courseDetails: String, // what the course covers, timings, medium, faculty... (plain text, new lines kept)
  // teachers in charge (attendance / assignments). Empty = any teacher may work with this batch.
  teachers: [ref('User')],
}, {}, (s) => {
  s.pre('validate', function feeFromHeads() {
    if (this.feeHeads?.length) this.totalFee = headsTotal(this.feeHeads);
  });
});

/**
 * Official documents of ONE batch: syllabus, study roadmap, exam pattern, course brochure... (PDF / images / Office files).
 * Only students of that batch see them. `section` groups documents (subject / stage / topic, e.g. "Prelims", "Stage 1").
 */
const BATCH_DOC_KINDS = ['syllabus', 'roadmap', 'exam_pattern', 'course', 'other'];
const BatchDocument = define(
  'BatchDocument',
  {
    batch: ref('Batch', { required: [true, 'Batch is required'], index: true }),
    kind: { type: String, enum: BATCH_DOC_KINDS, required: true, index: true },
    title: { type: String, required: [true, 'Title is required'], trim: true },
    description: String,
    section: { type: String, trim: true },
    url: { type: String, required: [true, 'Upload a file'] },
    fileName: String,
    order: { type: Number, default: 0 },
    isPublished: { type: Boolean, default: true },
  },
  {},
  (sc) => sc.index({ batch: 1, kind: 1, order: 1 })
);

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
  /** batches that see this syllabus in the app; empty = every batch (how all older syllabi behave) */
  batches: [ref('Batch')],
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

/** Pop-up shown on top of the student app when it opens (offer, announcement). Managed by the admin. */
const AppPopup = define('AppPopup', {
  title: l10n(true),
  image: String,
  link: String, // opened in the app's reader / browser when the student taps the pop-up
  target: { type: String, enum: ['none', 'fees', 'tests', 'study', 'roadmap', 'current_affairs', 'events', 'ai_tutor', 'live', 'downloads'], default: 'none' },
  batch: ref('Batch'),
  /** how often one student sees it */
  frequency: { type: String, enum: ['every_open', 'daily', 'once'], default: 'daily' },
  order: { type: Number, default: 0 },
  startsAt: Date,
  endsAt: Date,
  isActive: { type: Boolean, default: true },
  /**
   * How the app draws the pop-up (the admin preview uses the same rules). Sizes are in phone "dp" (= CSS px on the
   * preview phone); percentages are of the usable screen. Older pop-ups without this get the defaults below.
   */
  display: {
    fit: { type: String, enum: ['contain', 'cover', 'original'], default: 'contain' },
    widthMode: { type: String, enum: ['auto', 'percent', 'custom'], default: 'percent' },
    width: { type: Number, min: 10, max: 2000, default: 90 },
    heightMode: { type: String, enum: ['auto', 'percent', 'custom'], default: 'auto' },
    height: { type: Number, min: 10, max: 3000, default: 70 },
    maxWidth: { type: Number, min: 100, max: 2000, default: 480 }, // dp
    maxHeight: { type: Number, min: 20, max: 100, default: 85 }, // % of the usable screen height
    position: { type: String, enum: ['center', 'top', 'bottom'], default: 'center' },
    overlay: { type: Boolean, default: true },
    overlayOpacity: { type: Number, min: 0, max: 100, default: 75 },
    radius: { type: Number, min: 0, max: 60, default: 16 },
    border: { type: Boolean, default: false },
    borderWidth: { type: Number, min: 1, max: 12, default: 2 },
    borderColor: { type: String, match: /^#[0-9a-fA-F]{6}$/, default: '#ffffff' },
    showClose: { type: Boolean, default: true },
    closePosition: { type: String, enum: ['top_right', 'top_left', 'outside', 'below'], default: 'outside' },
  },
});

/** A scheduled live class. The stream itself is a link (YouTube Live etc.) that plays inside the app. */
const LiveClass = define(
  'LiveClass',
  {
    title: l10n(true),
    subject: ref('Subject'),
    batch: ref('Batch', { index: true }),
    instructor: { type: String, trim: true },
    thumbnail: String,
    description: String,
    streamUrl: { type: String, trim: true }, // YouTube live / video link or any web player page
    scheduledAt: { type: Date, required: [true, 'Start time is required'], index: true },
    endsAt: Date,
    /** admin can force the state; "auto" works it out from the times */
    state: { type: String, enum: ['auto', 'live', 'ended', 'cancelled'], default: 'auto' },
    recording: ref('Material'), // lecture recording attached after the class
    isPublished: { type: Boolean, default: true },
  },
  {}
);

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
    // text in at least one language (a Gujarati-only paper is fine); checked in the pre-validate hook below
    question: l10n(false),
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
    /** staff opened this question for the Daily Quiz / practice (questions of finished tests are used automatically) */
    practice: { type: Boolean, default: false, index: true },
  },
  {},
  (sc) =>
    sc.pre('validate', function checkAnswer() {
      if (!anyText(this.question)) this.invalidate('question', 'Question text is required');
      const type = this.type || 'mcq';
      const n = this.options ? this.options.length : 0;
      if (SINGLE_TYPES.includes(type) && !(Number.isInteger(this.correctIndex) && this.correctIndex >= 0 && this.correctIndex < n)) this.invalidate('correctIndex', 'Select the correct option');
      if (type === 'multi' && !(this.correctIndexes && this.correctIndexes.length && this.correctIndexes.every((i) => Number.isInteger(i) && i >= 0 && i < n))) this.invalidate('correctIndexes', 'Select at least one correct option');
      if (type === 'fill' && !(this.answers || []).some((x) => String(x).trim())) this.invalidate('answers', 'Enter the correct answer');
      if (type === 'match' && (this.pairs || []).filter((x) => anyText(x.left) && anyText(x.right)).length < 2) this.invalidate('pairs', 'Add at least two pairs');
    })
);

/** a file in the private upload store (backend/private); `key` is the stored file name, never a public URL */
const PRIVATE_FILE = { key: { type: String, required: true }, name: String, size: Number, mime: String };

const Test = define('Test', {
  title: l10n(false), // at least one language, see the hook at the end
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
  /** an on-screen calculator is offered during this test only when staff switch it on */
  allowCalculator: { type: Boolean, default: false },
  /** frozen copy of every question (text, answer key, marks, subject/chapter/topic) taken when the test is published */
  items: [Schema.Types.Mixed],
  publishedAt: Date,
  /**
   * 'questions' = built from the question bank (builder / AI import); 'document' = the ORIGINAL paper (PDF / images) is
   * shown to students as-is and they fill an OMR-style answer sheet. No AI is involved.
   */
  format: { type: String, enum: ['questions', 'document'], default: 'questions', index: true },
  /** document tests only. Files live in the private store (never public); students get them through checked routes. */
  paper: {
    files: [PRIVATE_FILE], // question paper pages, in order
    keyFiles: [PRIVATE_FILE], // answer key (released after submit, per answerMode)
    solutionFiles: [PRIVATE_FILE], // detailed solutions (same rule)
    extraFiles: [PRIVATE_FILE], // extra study material (same rule)
    questionCount: { type: Number, min: 0, max: 500, default: 0 },
    optionCount: { type: Number, min: 2, max: 6, default: 4 },
    /** correct option per question (0 = A); null = not known yet -> that question waits for manual evaluation */
    answers: [{ type: Number, default: null }],
    marks: { type: Number, min: 0, default: 1 }, // per question
    negative: { type: Number, min: 0, default: 0 }, // per wrong answer
    /** auto = every answer must be entered before publishing; manual = publish now, enter / complete the key later */
    evaluation: { type: String, enum: ['auto', 'manual'], default: 'auto' },
  },
  /** when the student sees the score: right after submitting, after the end time, or when staff release it */
  resultMode: { type: String, enum: ['immediate', 'after_end', 'manual'], default: 'immediate' },
  resultsReleased: { type: Boolean, default: false },
  /** when correct answers / explanations / key and solution files are shown */
  answerMode: { type: String, enum: ['after_submit', 'after_end', 'never'], default: 'after_submit' },
  /**
   * Original-paper tests: whether students may DOWNLOAD / PRINT files to keep (a hard copy). Everything is off by default
   * and is only ever allowed after the scheduled end time (checked on the server clock); before that the paper stays
   * view-only inside the app exactly as before.
   */
  release: {
    when: { type: String, enum: ['after_end'], default: 'after_end' },
    paperDownload: { type: Boolean, default: false },
    paperPrint: { type: Boolean, default: false },
    keyDownload: { type: Boolean, default: false },
    solutionDownload: { type: Boolean, default: false },
  },
}, {}, (sc) =>
  sc.pre('validate', function checkTitle() {
    if (!anyText(this.title)) this.invalidate('title', 'Test title is required');
  })
);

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
  /** answered questions that have no answer key yet (document tests with manual evaluation) */
  pending: { type: Number, default: 0 },
  timeTakenSeconds: Number,
  submittedAt: { type: Date, default: Date.now },
}, {}, (sc) => sc.index({ test: 1, student: 1, attemptNo: 1 }, { unique: true, name: 'one_row_per_attempt' })); // a double submit can never store two rows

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
  /** students may save this file inside the app (encrypted, viewable only there); never shared out */
  allowDownload: { type: Boolean, default: false },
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
  // page of the student app a tap on this notice opens; 'none' = show the full notice
  target: { type: String, enum: ['none', 'fees', 'tests', 'study', 'roadmap', 'current_affairs', 'events', 'ai_tutor'], default: 'none' },
  publishAt: { type: Date, default: Date.now },
  isPublished: { type: Boolean, default: true },
  createdBy: ref('User'),
});

const Event = define('Event', {
  title: l10n(true),
  type: {
    type: String,
    enum: ['guest_lecture', 'mock_interview', 'daf_session', 'workshop', 'mentorship', 'test', 'exam', 'lecture', 'holiday', 'important', 'other'],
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
  allDay: { type: Boolean, default: false },
  /** minutes before start the app reminds students (empty = no reminder) */
  remindMinutes: { type: Number, min: 0, max: 10080 },
  /** optional page in the app this event opens: a lecture / study material, or a live class */
  material: ref('Material'),
  liveClass: ref('LiveClass'),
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
    heads: { type: [feeHeadSchema], default: [] }, // the batch's fee plan when this record was made (for the receipt)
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
        receiptNo: { type: String, index: true, sparse: true }, // RBSD/2026-27/000001, given when the payment is recorded
      },
    ],
  },
  {},
  (s) => {
    // every recorded (= verified) payment gets a unique receipt number, numbered per financial year (April-March)
    s.pre('save', async function numberReceipts() {
      const Counter = mongoose.model('Counter');
      for (const p of this.payments) {
        if (p.receiptNo) continue;
        const d = new Date(p.date || Date.now());
        const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
        const label = `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
        const c = await Counter.findByIdAndUpdate(`receipt-${label}`, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
        p.receiptNo = `RBSD/${label}/${String(c.seq).padStart(6, '0')}`;
      }
    });
    // keep the batch's fee breakdown with the record, so later changes to the batch never alter old receipts
    s.pre('save', async function copyHeads() {
      if (!this.isNew || this.heads?.length || !this.batch) return;
      const batch = await mongoose.model('Batch').findById(this.batch).select('feeHeads totalFee').lean();
      if (batch?.feeHeads?.length && batch.totalFee === this.totalAmount) this.heads = batch.feeHeads;
    });
    s.pre('save', function computeFee() {
      this.netAmount = Math.max(this.totalAmount - (this.discount || 0), 0);
      this.paidAmount = this.payments.reduce((sum, p) => sum + p.amount, 0);
      this.dueAmount = Math.max(this.netAmount - this.paidAmount, 0);
      if (this.paidAmount <= 0) this.status = 'pending';
      else if (this.dueAmount > 0) this.status = 'partial';
      else this.status = 'paid';
    });
  }
);

/** A feed we pull current-affairs content from: a YouTube playlist/channel (videos) or a news RSS feed (headlines). */
const CurrentAffairsSource = define('CurrentAffairsSource', {
  title: { type: String, required: [true, 'Name is required'], trim: true },
  kind: { type: String, enum: ['youtube', 'rss'], default: 'youtube' },
  category: { type: String, enum: ['video', 'news'], default: 'video' },
  url: { type: String, required: [true, 'Link is required'], trim: true }, // feed URL (a YouTube link is converted to its feed)
  language: { type: String, enum: ['en', 'hi', 'gu'], default: 'gu' },
  isActive: { type: Boolean, default: true },
  lastFetchedAt: Date,
  lastError: String,
  itemCount: { type: Number, default: 0 },
});

/** One video / headline pulled from a source. Refreshed automatically; the admin can hide or delete items. */
const CurrentAffairsItem = define(
  'CurrentAffairsItem',
  {
    source: ref('CurrentAffairsSource', { required: true, index: true }),
    category: { type: String, enum: ['video', 'news'], required: true, index: true },
    language: { type: String, enum: ['en', 'hi', 'gu'], default: 'gu', index: true },
    title: { type: String, required: true, trim: true },
    link: { type: String, required: true },
    videoId: String,
    thumbnail: String,
    summary: String,
    sourceName: String,
    guid: { type: String, required: true },
    publishedAt: { type: Date, default: Date.now, index: true },
    isHidden: { type: Boolean, default: false },
  },
  {},
  (s) => s.index({ source: 1, guid: 1 }, { unique: true })
);

/** Newspapers (read inside the app) and free books / official study sites that the admin curates. */
const ReadingLink = define('ReadingLink', {
  kind: { type: String, enum: ['newspaper', 'book'], default: 'newspaper', index: true },
  title: { type: String, required: [true, 'Name is required'], trim: true },
  url: { type: String, required: [true, 'Link is required'], trim: true },
  language: { type: String, enum: ['en', 'hi', 'gu', 'all'], default: 'en' },
  description: { type: String, trim: true },
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});

/** One Razorpay checkout attempt (UPI / card / netbanking / EMI). Becomes a Fee payment once captured. */
const GatewayPayment = define(
  'GatewayPayment',
  {
    student: ref('User', { required: true, index: true }),
    fee: ref('Fee', { required: true, index: true }),
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, default: 'INR' },
    orderId: { type: String, required: true, unique: true },
    paymentId: { type: String, index: true, sparse: true },
    status: { type: String, enum: ['created', 'paid', 'failed', 'refunded'], default: 'created', index: true },
    method: { type: String, index: true }, // upi | card | netbanking | wallet | emi | ...
    cardNetwork: String,
    cardType: String, // credit | debit
    cardLast4: String,
    bank: String,
    wallet: String,
    vpa: String,
    emi: Boolean,
    gatewayFee: { type: Number, default: 0 }, // rupees, incl. GST
    gatewayTax: { type: Number, default: 0 },
    errorDescription: String,
    paidAt: Date,
    settled: { type: Boolean, default: false }, // already added to the Fee's payments
  },
  {}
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
    /** AI reading of the leaving / caste / birth certificate against the chosen caste (a helper; the office still verifies) */
    aiCheck: {
      status: { type: String, enum: ['pending', 'verified', 'partial', 'mismatch', 'not_found', 'unreadable', 'error'] },
      caste: String,
      docTitle: String,
      docUrl: String,
      documentType: String,
      casteFound: String,
      matchedSamaj: String,
      nameFound: String,
      nameMatches: Boolean,
      confidence: Number,
      reason: String,
      model: String,
      checkedAt: Date,
      /** checked live in the app while the form was filled (else on the server after submission) */
      atForm: Boolean,
    },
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

/** One row per AI request: who, what, tokens, outcome. Cost stays 0 on the free tier. */
const AiUsage = define('AiUsage', {
  student: ref('User', { index: true }),
  user: ref('User'),
  kind: { type: String, enum: ['ask', 'practice', 'admin_test', 'admin_questions', 'admin_assistant', 'admin_import', 'admission_check'], index: true },
  provider: String,
  model: String,
  inputTokens: { type: Number, default: 0 },
  outputTokens: { type: Number, default: 0 },
  ok: { type: Boolean, default: true, index: true },
  errorCode: String,
  errorMessage: String,
  ms: Number,
  estimatedCostUsd: { type: Number, default: 0 },
}, {}, (sc) => sc.index({ createdAt: -1 }));

/** A student's AI tutor conversation. Answers here are AI-generated, never official material. */
const AiChat = define('AiChat', {
  student: ref('User', { required: true, index: true }),
  title: String,
  topic: ref('Topic'),
  messages: [{ role: { type: String, enum: ['user', 'assistant'] }, text: String, sources: [Schema.Types.Mixed], at: { type: Date, default: Date.now } }],
});

module.exports = {
  BatchDocument, BATCH_DOC_KINDS, AiUsage, AiChat, QUESTION_TYPES, SINGLE_TYPES, AUTO_TYPES, Syllabus, Chapter, Topic, RoadmapItem, SyllabusProgress, AuditLog,
  GST_RATES, headsTotal,
  User, Batch, Subject, Banner, AppPopup, LiveClass, Quarter, Question, Test, Attempt, Material,
  Submission, Notice, Event, MentorNote, StudentMilestone, Fee, GatewayPayment, CurrentAffairsSource, CurrentAffairsItem, ReadingLink, PaymentAccount, PaymentRequest, Setting, Admission, LectureProgress, Bookmark, StudyLog, TopicProgress,
  ...require('./modules'),
  ...require('./extras'),
  ...require('./books'),
};
